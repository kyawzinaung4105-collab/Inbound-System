import { useState } from 'react';
import { ArrowLeft, Download, FileUp, History } from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase } from '@/lib/supabase';
import { getMyanmarPhoneError, normalizeMyanmarPhone } from '@/lib/phone';
import { deletePendingImportRecovery, savePendingImportRecovery, uploadStagedCustomerImport, type CustomerImportRow } from '@/lib/customerJobs';

export type ImportProgressStatus = 'running' | 'completed' | 'failed';
export type ImportProgressPhase = 'staging' | 'processing';

export interface ImportProgress {
  jobId: string;
  fileName: string;
  totalRows: number;
  stagedRows: number;
  importedRows: number;
  phase: ImportProgressPhase;
  status: ImportProgressStatus;
  startedAt: string;
  error: string | null;
}

type CustomerRow = CustomerImportRow;

const fields: Array<keyof CustomerRow> = ['phone', 'customer_name', 'client_id', 'nrc_no', 'detail_address', 'village', 'branch_name'];
const aliases: Record<keyof CustomerRow, string[]> = {
  phone: ['phone', 'phone no', 'phone number', 'customer ph no', 'cuastomer ph no', 'ph no', 'mobile', 'ဖုန်း', 'ဖုန်းနံပါတ်'],
  customer_name: ['customer name', 'name', 'customer', 'အမည်'],
  client_id: ['client id', 'clientid', 'client', 'client no', 'client number'],
  nrc_no: ['nrc no', 'nrc', 'nrc number', 'မှတ်ပုံတင်'],
  detail_address: ['detail address', 'address', 'adress', 'လိပ်စာ'],
  village: ['village', 'ရပ်ကွက်', 'ကျေးရွာ'],
  branch_name: ['branch name', 'branch', 'ဘဏ်ခွဲ'],
};

const emptyRow = (): CustomerRow => ({ phone: '', customer_name: '', client_id: '', nrc_no: '', detail_address: '', village: '', branch_name: '' });
const normalizeHeader = (value: unknown) => String(value ?? '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
const textValue = (value: unknown) => value === null || value === undefined ? '' : String(value).trim();

function makeTemplate() {
  const worksheet = XLSX.utils.json_to_sheet([{ 'Phone No': '95057907', 'Customer Name': 'Example Customer', 'Client ID': 'C-0001', 'NRC No': '', 'Detail Address': '', Village: '', 'Branch Name': '' }]);
  worksheet['!cols'] = fields.map(() => ({ wch: 22 }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Customers');
  XLSX.writeFile(workbook, 'customer-import-template.xlsx');
}

export default function CustomerImport({ onBack, onOpenHistory, onImportProgress, isImporting, userEmail, userId }: {
  onBack: () => void;
  onOpenHistory: () => void;
  onImportProgress: (progress: ImportProgress) => void;
  isImporting: boolean;
  userEmail: string;
  userId: string;
}) {
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function readFile(file: File) {
    setFileName(file.name);
    setMessage(null);
    setError(null);
    setRows([]);
    setErrors([]);
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
      if (!rawRows.length) {
        setError('Excel file is empty.');
        return;
      }
      const headers = Object.keys(rawRows[0]);
      const columnMap = Object.fromEntries(fields.map((field) => {
        const index = headers.findIndex((header) => aliases[field].includes(normalizeHeader(header)));
        return [field, index >= 0 ? headers[index] : ''];
      })) as Record<keyof CustomerRow, string>;
      if (!columnMap.phone) {
        setError('Phone No column is required. Download the template to see the correct format.');
        return;
      }
      const parsed: CustomerRow[] = [];
      const rowErrors: string[] = [];
      rawRows.forEach((raw, index) => {
        const row = emptyRow();
        fields.forEach((field) => { row[field] = textValue(columnMap[field] ? raw[columnMap[field]] : ''); });
        const originalPhone = row.phone;
        row.phone = normalizeMyanmarPhone(originalPhone);
        const phoneError = getMyanmarPhoneError(originalPhone);
        if (phoneError) rowErrors.push(`Row ${index + 2}: ${phoneError}`);
        else parsed.push(row);
      });
      setRows(rowErrors.length > 0 ? [] : parsed);
      setErrors(rowErrors);
      if (rowErrors.length > 0) setError('Import blocked. Fix every invalid Phone No row and upload the Excel file again.');
      else if (!parsed.length) setError('No valid customer rows found.');
    } catch {
      setError('Could not read this file. Please use .xlsx or .xls format.');
    }
  }

  async function importRows() {
    if (!rows.length || isImporting || loading) return;
    setLoading(true);
    setMessage(null);
    setError(null);

    const { data: managedBranches, error: branchesError } = await supabase.from('branches').select('name');
    if (branchesError || !managedBranches) {
      setError(`Could not verify Branch Names against Branch Management. ${branchesError?.message ?? ''}`.trim());
      setLoading(false);
      return;
    }
    const managedBranchNames = new Set(managedBranches.map((branch) => String(branch.name).trim().toLowerCase()));
    const unmatchedBranchNames = Array.from(new Set(rows
      .map((row) => row.branch_name.trim())
      .filter((branchName) => branchName && !managedBranchNames.has(branchName.toLowerCase()))));
    if (unmatchedBranchNames.length > 0) {
      const shownNames = unmatchedBranchNames.slice(0, 10).join(', ');
      const extraCount = unmatchedBranchNames.length > 10 ? `, and ${unmatchedBranchNames.length - 10} more` : '';
      setError(`Add these Branch Names to Branch Management before importing so Branch Type can be matched: ${shownNames}${extraCount}.`);
      setLoading(false);
      return;
    }

    const jobId = crypto.randomUUID();
    const startedAt = new Date().toISOString();
    const progress: ImportProgress = {
      jobId,
      fileName,
      totalRows: rows.length,
      stagedRows: 0,
      importedRows: 0,
      phase: 'staging',
      status: 'running',
      startedAt,
      error: null,
    };

    try {
      // Keep a same-browser recovery copy until every row has reached Postgres.
      await savePendingImportRecovery(jobId, userId, fileName, rows);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save recovery data for this import.');
      setLoading(false);
      return;
    }

    const { error: historyInsertError } = await supabase
      .from('customer_import_history')
      .insert({
        id: jobId,
        file_name: fileName || 'customer-import.xlsx',
        total_rows: rows.length,
        imported_rows: 0,
        status: 'running',
        user_id: userId,
        user_email: userEmail || null,
      });

    if (historyInsertError) {
      await deletePendingImportRecovery(jobId).catch(() => undefined);
      setError(`Could not start durable import tracking. Apply the latest Supabase migration and check database permissions. ${historyInsertError.message}`);
      setLoading(false);
      return;
    }

    onImportProgress(progress);
    try {
      const stagedRows = await uploadStagedCustomerImport(jobId, rows, (count) => {
        onImportProgress({ ...progress, stagedRows: count, phase: count >= rows.length ? 'processing' : 'staging' });
      });
      if (stagedRows !== rows.length) throw new Error(`Only ${stagedRows} of ${rows.length} rows were saved for background import.`);
      onImportProgress({ ...progress, stagedRows, phase: 'processing' });
      setMessage(`${rows.length.toLocaleString()} rows are safely queued. Importing will continue if you switch tabs, reload, or close this page.`);
      setRows([]);
    } catch (stageError) {
      const messageText = stageError instanceof Error ? stageError.message : 'Could not save import rows for background processing.';
      await supabase.from('customer_import_history').update({ error_message: messageText }).eq('id', jobId);
      onImportProgress({ ...progress, error: messageText });
      setError(`${messageText} Recovery data is saved in this browser and will resume when the app is opened again.`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <button type="button" onClick={onBack} className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50" title="Back"><ArrowLeft className="h-4 w-4" /></button>
        <div className="min-w-0 flex-1"><h2 className="text-base font-semibold text-slate-900">Import Customer Data</h2><p className="text-sm text-slate-500">Upload an Excel file to add customer records in bulk. Phone numbers can repeat; each provided Client ID and Customer Name must be unique.</p></div>
        <button type="button" onClick={onOpenHistory} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"><History className="h-4 w-4" />Import History</button>
      </div>
      {message && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">{message}</div>}
      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">{error}</div>}
      <div className="rounded-xl border border-dashed border-teal-300 bg-teal-50/50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-semibold text-slate-800">Excel file</p><p className="mt-1 text-sm text-slate-500">{fileName || 'Choose .xlsx or .xls file'}</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={makeTemplate} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"><Download className="h-4 w-4" />Download Template</button><label className={`inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2.5 text-sm font-semibold text-white ${isImporting ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-teal-800'}`}><FileUp className="h-4 w-4" />Choose Excel<input type="file" accept=".xlsx,.xls" disabled={isImporting} className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) void readFile(file); event.target.value = ''; }} /></label></div></div>
      </div>
      <div className="mt-5 rounded-xl border border-slate-200 p-4"><h3 className="font-semibold text-slate-900">Excel columns</h3><p className="mt-1 text-sm text-slate-500">Use: Phone No, Customer Name, Client, NRC, Adress, Branch Name, Village. Branch Type is matched automatically from Branch Management using Branch Name, so any Branch Type column in this file is ignored. Phone No must be a Myanmar mobile number with 8 to 10 digits in canonical format, such as 95057907 or 979556238. Repeated Phone No values are allowed; provided Customer Name and Client ID values must be unique.</p></div>
      {errors.length > 0 && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4"><p className="text-sm font-semibold text-rose-900">Invalid rows ({errors.length}) — import is blocked</p><ul className="mt-2 max-h-40 list-disc overflow-y-auto pl-5 text-xs text-rose-800">{errors.slice(0, 50).map((item) => <li key={item}>{item}</li>)}</ul></div>}
      {rows.length > 0 && <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50 p-4"><p className="text-sm font-semibold text-teal-900">{rows.length.toLocaleString()} valid row{rows.length === 1 ? '' : 's'} ready to import</p><button type="button" onClick={() => void importRows()} disabled={loading || isImporting} className="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60">{loading || isImporting ? 'Preparing import…' : 'Import to Database'}</button></div>}
    </section>
  );
}
