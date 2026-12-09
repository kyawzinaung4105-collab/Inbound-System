import { useEffect, useState } from 'react';
import { ArrowLeft, Plus, Search, Trash2 } from 'lucide-react';
import RecordPagination from '@/components/RecordPagination';
import { supabase, type CallOption } from '@/lib/supabase';

type OptionCategory = 'call_type' | 'call_reason';

const categoryLabels: Record<OptionCategory, string> = {
  call_type: 'Call Type',
  call_reason: 'Call Reason',
};

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40';

export default function OptionManagement({ onBack }: { onBack: () => void }) {
  const [options, setOptions] = useState<Record<OptionCategory, CallOption[]>>({ call_type: [], call_reason: [] });
  const [values, setValues] = useState<Record<OptionCategory, string>>({ call_type: '', call_reason: '' });
  const [search, setSearch] = useState<Record<OptionCategory, string>>({ call_type: '', call_reason: '' });
  const [page, setPage] = useState<Record<OptionCategory, number>>({ call_type: 1, call_reason: 1 });
  const [pageSize, setPageSize] = useState(10);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<OptionCategory | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadOptions() {
    setLoading(true);
    const { data, error: loadError } = await supabase.from('call_options').select('*').order('label');
    if (loadError) setError('Could not load dropdown options.');
    else {
      setOptions({
        call_type: (data ?? []).filter((option) => option.category === 'call_type') as CallOption[],
        call_reason: (data ?? []).filter((option) => option.category === 'call_reason') as CallOption[],
      });
      setPage({ call_type: 1, call_reason: 1 });
    }
    setLoading(false);
  }

  useEffect(() => { void loadOptions(); }, []);

  async function addOption(category: OptionCategory) {
    const label = values[category].trim();
    if (!label) return;
    setSaving(category);
    setMessage(null);
    setError(null);
    const { error: insertError } = await supabase.from('call_options').insert({ category, label });
    setSaving(null);
    if (insertError) {
      setError(insertError.code === '23505' ? `${categoryLabels[category]} already exists.` : 'Could not add the dropdown option.');
      return;
    }
    setValues((current) => ({ ...current, [category]: '' }));
    setMessage(`${categoryLabels[category]} added.`);
    await loadOptions();
  }

  async function deleteOption(option: CallOption) {
    if (!window.confirm(`Delete “${option.label}” from ${categoryLabels[option.category as OptionCategory]}?`)) return;
    setMessage(null);
    setError(null);
    const { data: deletedCount, error: deleteError } = await supabase.rpc('delete_call_option', { option_id: option.id });
    if (deleteError) {
      setError(`Could not delete the dropdown option. ${deleteError.message}`);
      return;
    }
    if (deletedCount !== 1) {
      setError('The dropdown option was not deleted. Check that your account is Admin or Supervisor and that the latest Supabase permissions are applied.');
      return;
    }
    setMessage(`${categoryLabels[option.category as OptionCategory]} deleted.`);
    await loadOptions();
  }

  function renderGroup(category: OptionCategory) {
    const filteredOptions = options[category].filter((option) => option.label.toLowerCase().includes(search[category].trim().toLowerCase()));
    const currentPage = page[category];
    const pageOptions = filteredOptions.slice((currentPage - 1) * pageSize, currentPage * pageSize);

    return (
      <div className="rounded-xl border border-slate-200 p-4">
        <h3 className="font-semibold text-slate-900">{categoryLabels[category]}</h3>
        <form className="mt-3 flex gap-2" onSubmit={(event) => { event.preventDefault(); void addOption(category); }}>
          <input className={inputCls} value={values[category]} onChange={(event) => setValues((current) => ({ ...current, [category]: event.target.value }))} placeholder={`Add ${categoryLabels[category].toLowerCase()}`} />
          <button type="submit" disabled={saving === category || !values[category].trim()} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"><Plus className="h-4 w-4" />Add</button>
        </form>
        <label className="relative mt-3 block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className={`${inputCls} pl-9`} type="search" value={search[category]} onChange={(event) => {
            const value = event.target.value;
            setSearch((current) => ({ ...current, [category]: value }));
            setPage((current) => ({ ...current, [category]: 1 }));
          }} placeholder={`Search ${categoryLabels[category].toLowerCase()}`} aria-label={`Search ${categoryLabels[category]}`} />
        </label>
        <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
          <span>{filteredOptions.length} {categoryLabels[category].toLowerCase()} option{filteredOptions.length === 1 ? '' : 's'}</span>
        </div>
        {filteredOptions.length > 0 && <div className="mt-2"><RecordPagination page={currentPage} pageSize={pageSize} total={filteredOptions.length} onPageChange={(nextPage) => setPage((current) => ({ ...current, [category]: nextPage }))} onPageSizeChange={(size) => { setPageSize(size); setPage({ call_type: 1, call_reason: 1 }); }} /></div>}
        <div className="mt-4 divide-y divide-slate-100">
          {pageOptions.map((option) => (
            <div key={option.id} className="flex items-center justify-between gap-3 py-3 text-sm text-slate-700">
              <span>{option.label}</span>
              <button type="button" onClick={() => void deleteOption(option)} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" />Delete</button>
            </div>
          ))}
          {!options[category].length && <p className="py-3 text-sm text-slate-500">No options yet.</p>}
          {options[category].length > 0 && !filteredOptions.length && <p className="py-3 text-sm text-slate-500">No matching options.</p>}
        </div>
      </div>
    );
  }

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <div className="mb-6 flex items-center gap-3">
        <button type="button" onClick={onBack} className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50" title="Back"><ArrowLeft className="h-4 w-4" /></button>
        <div><h2 className="text-base font-semibold text-slate-900">Dropdown Management</h2><p className="text-sm text-slate-500">Admin and supervisors can add or remove Call Type and Call Reason values. Removing an option does not delete existing call reports.</p></div>
      </div>
      {message && <div className="mb-4 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-800">{message}</div>}
      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">{error}</div>}
      {loading ? <p className="text-sm text-slate-500">Loading dropdowns...</p> : <div className="grid gap-5 md:grid-cols-2">{renderGroup('call_type')}{renderGroup('call_reason')}</div>}
    </section>
  );
}
