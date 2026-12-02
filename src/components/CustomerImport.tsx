import { useState } from 'react';
import { ArrowLeft, Download, FileSpreadsheet, FileUp } from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase } from '@/lib/supabase';

type CustomerRow = {
  phone: string;
  customer_name: string;
  client_id: string;
  nrc_no: string;
  detail_address: string;
  village: string;
  branch_name: string;
};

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
const normalizePhone = (value: unknown) => textValue(value).replace(/\D/g, '');

function makeTemplate() {
  const worksheet = XLSX.utils.json_to_sheet([{ 'Phone No': '09790000000', 'Customer Name': 'Example Customer', 'Client ID': 'C-0001', 'NRC No': '', 'Detail Address': '', Village: '', 'Branch Name': '' }]);
  worksheet['!cols'] = fields.map(() => ({ wch: 22 }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Customers');
  XLSX.writeFile(workbook, 'customer-import-template.xlsx');
}

export default function CustomerImport({ onBack }: { onBack: () => void }) {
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
        row.phone = normalizePhone(row.phone);
        if (!row.phone) rowErrors.push(`Row ${index + 2}: Phone No is empty.`);
        else if (row.phone.length < 7) rowErrors.push(`Row ${index + 2}: Phone No looks invalid (${row.phone}).`);
        else parsed.push(row);
      });
      setRows(parsed);
      setErrors(rowErrors);
      if (!parsed.length) setError('No valid customer rows found.');
    } catch {
      setError('Could not read this file. Please use .xlsx or .xls format.');
    }
  }

  async function importRows() {
    if (!rows.length) return;
    setLoading(true);
    setMessage(null);
    setError(null);
    let imported = 0;
    for (let start = 0; start < rows.length; start += 200) {
      const batch = rows.slice(start, start + 200).map((row) => ({ ...row, updated_at: new Date().toISOString() }));
      const { error: importError } = await supabase.from('customers').upsert(batch, { onConflict: 'phone' });
      if (importError) {
        setError(`Import stopped after ${imported} rows. ${importError.message}`);
        setLoading(false);
        return;
      }
      imported += batch.length;
    }
    setLoading(false);
    setMessage(`${imported} customer record${imported === 1 ? '' : 's'} imported successfully. Existing phone numbers were updated.`);
    setRows([]);
  }

  async function exportCustomers() {
    setLoading(true);
    setMessage(null);
    setError(null);
    const allCustomers: CustomerRow[] = [];
    for (let start = 0; ; start += 1000) {
      const { data, error: queryError } = await supabase
        .from('customers')
        .select('phone, customer_name, client_id, nrc_no, detail_address, village, branch_name')
        .order('phone')
        .range(start, start + 999);
      if (queryError) {
        setError(`Could not export customer data. ${queryError.message}`);
        setLoading(false);
        return;
      }
      allCustomers.push(...((data ?? []) as CustomerRow[]));
      if (!data || data.length < 1000) break;
    }
    const exportRows = allCustomers.map((row) => ({
      'Customer Ph No': row.phone,
      'Customer Name': row.customer_name,
      Client: row.client_id,
      NRC: row.nrc_no,
      Adress: row.detail_address,
      'Branch Name': row.branch_name,
      Village: row.village,
    }));
    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    worksheet['!cols'] = fields.map(() => ({ wch: 22 }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Customers');
    XLSX.writeFile(workbook, `customer-data-${new Date().toISOString().slice(0, 10)}.xlsx`);
    setLoading(false);
    setMessage(`${allCustomers.length} customer record${allCustomers.length === 1 ? '' : 's'} exported to Excel.`);
  }

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <div className="mb-6 flex items-center gap-3">
        <button type="button" onClick={onBack} className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50" title="Back"><ArrowLeft className="h-4 w-4" /></button>
        <div><h2 className="text-base font-semibold text-slate-900">Import Customer Data</h2><p className="text-sm text-slate-500">Upload an Excel file to add or update many customer records at once.</p></div>
      </div>
      {message && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">{message}</div>}
      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">{error}</div>}
      <div className="rounded-xl border border-dashed border-teal-300 bg-teal-50/50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-semibold text-slate-800">Excel file</p><p className="mt-1 text-sm text-slate-500">{fileName || 'Choose .xlsx or .xls file'}</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => void exportCustomers()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"><FileSpreadsheet className="h-4 w-4" />Export Customer Data</button><button type="button" onClick={makeTemplate} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"><Download className="h-4 w-4" />Download Template</button><label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"><FileUp className="h-4 w-4" />Choose Excel<input type="file" accept=".xlsx,.xls" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) void readFile(file); event.target.value = ''; }} /></label></div></div>
      </div>
      <div className="mt-5 rounded-xl border border-slate-200 p-4"><h3 className="font-semibold text-slate-900">Excel columns</h3><p className="mt-1 text-sm text-slate-500">Use: Phone No, Customer Name, Client, NRC, Adress, Branch Name, Village. Phone No is required; the other columns may be blank.</p></div>
      {errors.length > 0 && <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4"><p className="text-sm font-semibold text-amber-900">Skipped rows ({errors.length})</p><ul className="mt-2 max-h-32 list-disc overflow-y-auto pl-5 text-xs text-amber-800">{errors.slice(0, 20).map((item) => <li key={item}>{item}</li>)}</ul></div>}
      {rows.length > 0 && <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50 p-4"><p className="text-sm font-semibold text-teal-900">{rows.length} valid row{rows.length === 1 ? '' : 's'} ready to import</p><button type="button" onClick={() => void importRows()} disabled={loading} className="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60">{loading ? 'Importing...' : 'Import to Database'}</button></div>}
    </section>
  );
}
