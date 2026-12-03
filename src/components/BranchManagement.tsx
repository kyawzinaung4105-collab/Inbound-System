import { useEffect, useState } from 'react';
import { ArrowLeft, Building2, Download, FileUp, Plus, Trash2 } from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase } from '@/lib/supabase';

interface Branch {
  id: string;
  name: string;
  branch_type: string | null;
}

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40';

export default function BranchManagement({ onBack }: { onBack: () => void }) {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [name, setName] = useState('');
  const [branchType, setBranchType] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadBranches() {
    setLoading(true);
    const { data, error: loadError } = await supabase.from('branches').select('id, name, branch_type').order('name');
    if (loadError) setError(`Could not load branches. ${loadError.message}`);
    else setBranches((data ?? []) as Branch[]);
    setLoading(false);
  }

  useEffect(() => { void loadBranches(); }, []);

  async function addBranch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    const { error: insertError } = await supabase.from('branches').insert({ name: trimmed, branch_type: branchType.trim() || null });
    setSaving(false);
    if (insertError) {
      setError(insertError.code === '23505' ? 'This Branch Name already exists.' : `Could not add Branch Name. ${insertError.message}`);
      return;
    }
    setName('');
    setBranchType('');
    setMessage(`Branch “${trimmed}” added.`);
    await loadBranches();
  }

  async function deleteBranch(branch: Branch) {
    if (!window.confirm(`Delete “${branch.name}” from the Branch dropdown? Existing customer and call records will be kept.`)) return;
    setMessage(null);
    setError(null);
    const { error: deleteError } = await supabase.from('branches').delete().eq('id', branch.id);
    if (deleteError) {
      setError(`Could not delete Branch Name. ${deleteError.message}`);
      return;
    }
    setMessage(`Branch “${branch.name}” deleted.`);
    await loadBranches();
  }

  function downloadTemplate() {
    const sheet = XLSX.utils.json_to_sheet([{ 'Branch Name': 'Yangon Branch', 'Branch Type': 'Main Branch' }]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Branches');
    XLSX.writeFile(workbook, 'branch-name-import-template.xlsx');
  }

  async function importBranches(file: File) {
    setMessage(null);
    setError(null);
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      if (!rawRows.length) {
        setError('The Branch Excel file is empty.');
        return;
      }
      const headers = Object.keys(rawRows[0]);
      const normalizeHeader = (header: string) => header.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
      const branchHeader = headers.find((header) => ['branch name', 'branch', 'name'].includes(normalizeHeader(String(header))));
      const typeHeader = headers.find((header) => ['branch type', 'type'].includes(normalizeHeader(String(header))));
      if (!branchHeader) {
        setError('Branch Excel file must contain a Branch Name or Name column.');
        return;
      }
      const importedRows = Array.from(rawRows.reduce<Map<string, { name: string; branch_type: string | null }>>((map, row) => { const branchName = String(row[branchHeader] ?? '').trim(); if (branchName) map.set(branchName.toLowerCase(), { name: branchName, branch_type: typeHeader ? String(row[typeHeader] ?? '').trim() || null : null }); return map; }, new Map()).values());
      if (!importedRows.length) {
        setError('No Branch Names were found in the Excel file.');
        return;
      }
      setSaving(true);
      const { error: importError } = await supabase.from('branches').upsert(importedRows, { onConflict: 'name' });
      setSaving(false);
      if (importError) {
        setError(`Could not import Branch Names. ${importError.message}`);
        return;
      }
      setMessage(`${importedRows.length} Branch Name${importedRows.length === 1 ? '' : 's'} imported successfully.`);
      await loadBranches();
    } catch {
      setError('Could not read this file. Please use .xlsx or .xls format.');
    }
  }

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <div className="mb-6 flex items-center gap-3">
        <button type="button" onClick={onBack} className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50" title="Back"><ArrowLeft className="h-4 w-4" /></button>
        <div><h2 className="text-base font-semibold text-slate-900">Branch Management</h2><p className="text-sm text-slate-500">Admin and supervisors can add or remove Branch Names used by Customer Information.</p></div>
      </div>
      {message && <div className="mb-4 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-800">{message}</div>}
      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">{error}</div>}
      <form className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(event) => void addBranch(event)}>
        <input className={inputCls} value={name} onChange={(event) => setName(event.target.value)} placeholder="Add Branch Name" />
        <input className={inputCls} value={branchType} onChange={(event) => setBranchType(event.target.value)} placeholder="Add Branch Type" />
        <button type="submit" disabled={saving || !name.trim()} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"><Plus className="h-4 w-4" />Add</button>
      </form>
      <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-teal-300 bg-teal-50/50 p-4">
        <p className="mr-auto text-sm text-slate-600">Import many Branch Names from Excel</p>
        <button type="button" onClick={downloadTemplate} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Download className="h-3.5 w-3.5" />Template</button>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"><FileUp className="h-3.5 w-3.5" />Import Excel<input type="file" accept=".xlsx,.xls" className="hidden" disabled={saving} onChange={(event) => { const file = event.target.files?.[0]; if (file) void importBranches(file); event.target.value = ''; }} /></label>
      </div>
      {loading ? <p className="mt-5 text-sm text-slate-500">Loading branches...</p> : (
        <div>
          <div className="mt-5 flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50 px-4 py-3"><span className="text-sm font-semibold text-teal-900">Total Branches</span><span className="rounded-full bg-teal-700 px-3 py-1 text-sm font-bold text-white">{branches.length}</span></div>
          <div className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
          {branches.map((branch) => <div key={branch.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-slate-700"><span className="flex items-center gap-2"><Building2 className="h-4 w-4 text-teal-700" /><span><span className="block">{branch.name}</span>{branch.branch_type && <span className="block text-xs text-slate-400">{branch.branch_type}</span>}</span></span><button type="button" onClick={() => void deleteBranch(branch)} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" />Delete</button></div>)}
          {!branches.length && <p className="px-4 py-4 text-sm text-slate-500">No Branch Names yet.</p>}
          </div>
        </div>
      )}
    </section>
  );
}
