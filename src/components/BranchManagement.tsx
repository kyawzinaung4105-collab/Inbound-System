import { useEffect, useState } from 'react';
import { ArrowLeft, Building2, Check, Download, FileUp, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import * as XLSX from 'xlsx';
import RecordPagination from '@/components/RecordPagination';
import { supabase } from '@/lib/supabase';

interface Branch {
  id: string;
  name: string;
  branch_type: string | null;
}

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40';

export default function BranchManagement({ onBack }: { onBack: () => void }) {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [search, setSearch] = useState('');
  const [branchTypeFilter, setBranchTypeFilter] = useState('');
  const [name, setName] = useState('');
  const [branchType, setBranchType] = useState('');
  const [editingBranchId, setEditingBranchId] = useState<string | null>(null);
  const [editingBranchType, setEditingBranchType] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingBranchType, setUpdatingBranchType] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const branchTypeCounts = new Map<string, { label: string; count: number }>();
  for (const branch of branches) {
    const label = branch.branch_type?.trim() || 'No Branch Type';
    const key = branch.branch_type?.trim() ? `type:${label.toLowerCase()}` : 'no-type';
    const existing = branchTypeCounts.get(key);
    if (existing) existing.count += 1;
    else branchTypeCounts.set(key, { label, count: 1 });
  }
  const sortedBranchTypeCounts = [...branchTypeCounts.entries()].sort((a, b) => a[1].label.localeCompare(b[1].label));
  const visibleBranches = branches.filter((branch) => {
    const normalizedSearch = search.trim().toLowerCase();
    const matchesSearch = !normalizedSearch
      || branch.name.toLowerCase().includes(normalizedSearch)
      || (branch.branch_type ?? '').toLowerCase().includes(normalizedSearch);
    const type = branch.branch_type?.trim();
    const typeKey = type ? `type:${type.toLowerCase()}` : 'no-type';
    return matchesSearch && (!branchTypeFilter || typeKey === branchTypeFilter);
  });

  async function loadBranches() {
    setLoading(true);
    const { data, error: loadError } = await supabase.from('branches').select('id, name, branch_type').order('name');
    if (loadError) setError(`Could not load branches. ${loadError.message}`);
    else setBranches((data ?? []) as Branch[]);
    setPage(1);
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

  function startEditingBranchType(branch: Branch) {
    setEditingBranchId(branch.id);
    setEditingBranchType(branch.branch_type ?? '');
    setMessage(null);
    setError(null);
  }

  async function saveBranchType(branch: Branch) {
    setUpdatingBranchType(true);
    setMessage(null);
    setError(null);
    const { error: updateError } = await supabase
      .from('branches')
      .update({ branch_type: editingBranchType.trim() || null })
      .eq('id', branch.id);
    setUpdatingBranchType(false);
    if (updateError) {
      setError(`Could not update Branch Type. Apply the latest Supabase migration and check database permissions. ${updateError.message}`);
      return;
    }
    setEditingBranchId(null);
    setEditingBranchType('');
    setMessage(`Branch Type for “${branch.name}” updated. Matching customer records were synchronized.`);
    await loadBranches();
  }

  async function deleteBranch(branch: Branch) {
    if (!window.confirm(`Delete “${branch.name}” from Branch Management? Customer and call records will be kept, but the managed Branch Type will be cleared from matching customers.`)) return;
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
        <div><h2 className="text-base font-semibold text-slate-900">Branch Management</h2><p className="text-sm text-slate-500">Admin and supervisors can add Branch Names, edit Branch Types, and remove mappings used by Customer Information.</p></div>
      </div>
      {message && <div className="mb-4 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-800">{message}</div>}
      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">{error}</div>}
      <form className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(event) => void addBranch(event)}>
        <input className={inputCls} value={name} onChange={(event) => setName(event.target.value)} placeholder="Add Branch Name" />
        <input className={inputCls} value={branchType} onChange={(event) => setBranchType(event.target.value)} placeholder="Add Branch Type" />
        <button type="submit" disabled={saving || !name.trim()} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"><Plus className="h-4 w-4" />Add</button>
      </form>
      <p className="mt-2 text-xs text-slate-500">Branch Type is managed here and synchronized automatically to customer records with the matching Branch Name.</p>
      <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-teal-300 bg-teal-50/50 p-4">
        <p className="mr-auto text-sm text-slate-600">Import many Branch Names from Excel</p>
        <button type="button" onClick={downloadTemplate} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Download className="h-3.5 w-3.5" />Template</button>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"><FileUp className="h-3.5 w-3.5" />Import Excel<input type="file" accept=".xlsx,.xls" className="hidden" disabled={saving} onChange={(event) => { const file = event.target.files?.[0]; if (file) void importBranches(file); event.target.value = ''; }} /></label>
      </div>
      {loading ? <p className="mt-5 text-sm text-slate-500">Loading branches...</p> : (
        <div>
          <div className="mt-5 flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50 px-4 py-3"><span className="text-sm font-semibold text-teal-900">Total Branches</span><span className="rounded-full bg-teal-700 px-3 py-1 text-sm font-bold text-white">{branches.length}</span></div>
          {sortedBranchTypeCounts.length > 0 && (
            <div className="mt-3">
              <p className="mb-2 text-sm font-semibold text-slate-700">Branches by Type</p>
              <div className="flex flex-wrap gap-2">
                {sortedBranchTypeCounts.map(([key, group]) => (
                  <span key={key} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                    <span className="font-medium">{group.label}</span><span className="ml-2 text-slate-500">{group.count} branch{group.count === 1 ? '' : 'es'}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className={`${inputCls} pl-9`} type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search Branch Name or Type" aria-label="Search Branch Name or Type" />
            </label>
            <select className={inputCls} value={branchTypeFilter} onChange={(event) => { setBranchTypeFilter(event.target.value); setPage(1); }} aria-label="Filter by Branch Type">
              <option value="">All Branch Types</option>
              {sortedBranchTypeCounts.map(([key, group]) => <option key={key} value={key}>{group.label} ({group.count} branch{group.count === 1 ? '' : 'es'})</option>)}
            </select>
          </div>
          {visibleBranches.length > 0 && <div className="mt-3"><RecordPagination page={page} pageSize={pageSize} total={visibleBranches.length} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} /></div>}
          <div className={`mt-3 divide-y divide-slate-100 border border-slate-200 ${visibleBranches.length ? 'rounded-b-xl' : 'rounded-xl'}`}>
          {visibleBranches.slice((page - 1) * pageSize, page * pageSize).map((branch) => (
            <div key={branch.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-slate-700">
              <span className="flex min-w-40 items-center gap-2"><Building2 className="h-4 w-4 shrink-0 text-teal-700" /><span className="block break-words">{branch.name}</span></span>
              {editingBranchId === branch.id ? (
                <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
                  <input className={`${inputCls} min-w-40 flex-1`} value={editingBranchType} onChange={(event) => setEditingBranchType(event.target.value)} placeholder="Branch Type (blank to clear)" aria-label={`Branch Type for ${branch.name}`} />
                  <button type="button" onClick={() => void saveBranchType(branch)} disabled={updatingBranchType} className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"><Check className="h-3.5 w-3.5" />Save</button>
                  <button type="button" onClick={() => { setEditingBranchId(null); setEditingBranchType(''); }} disabled={updatingBranchType} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"><X className="h-3.5 w-3.5" />Cancel</button>
                </div>
              ) : (
                <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
                  <span className="mr-auto text-xs text-slate-500">{branch.branch_type || 'No Branch Type set'}</span>
                  <button type="button" onClick={() => startEditingBranchType(branch)} className="inline-flex items-center gap-1 rounded-lg border border-teal-200 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50"><Pencil className="h-3.5 w-3.5" />Edit Type</button>
                  <button type="button" onClick={() => void deleteBranch(branch)} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" />Delete</button>
                </div>
              )}
            </div>
          ))}
          {!branches.length && <p className="px-4 py-4 text-sm text-slate-500">No Branch Names yet.</p>}
          {branches.length > 0 && !visibleBranches.length && <p className="px-4 py-4 text-sm text-slate-500">No branches match these filters.</p>}
          </div>
        </div>
      )}
    </section>
  );
}
