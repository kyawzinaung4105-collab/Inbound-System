import { useEffect, useState } from 'react';
import { ArrowLeft, Building2, Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';

interface Branch {
  id: string;
  name: string;
}

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40';

export default function BranchManagement({ onBack }: { onBack: () => void }) {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadBranches() {
    setLoading(true);
    const { data, error: loadError } = await supabase.from('branches').select('id, name').order('name');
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
    const { error: insertError } = await supabase.from('branches').insert({ name: trimmed });
    setSaving(false);
    if (insertError) {
      setError(insertError.code === '23505' ? 'This Branch Name already exists.' : `Could not add Branch Name. ${insertError.message}`);
      return;
    }
    setName('');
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

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <div className="mb-6 flex items-center gap-3">
        <button type="button" onClick={onBack} className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50" title="Back"><ArrowLeft className="h-4 w-4" /></button>
        <div><h2 className="text-base font-semibold text-slate-900">Branch Management</h2><p className="text-sm text-slate-500">Admin and supervisors can add or remove Branch Names used by Customer Information.</p></div>
      </div>
      {message && <div className="mb-4 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-800">{message}</div>}
      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">{error}</div>}
      <form className="flex gap-2" onSubmit={(event) => void addBranch(event)}>
        <input className={inputCls} value={name} onChange={(event) => setName(event.target.value)} placeholder="Add Branch Name" />
        <button type="submit" disabled={saving || !name.trim()} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"><Plus className="h-4 w-4" />Add</button>
      </form>
      {loading ? <p className="mt-5 text-sm text-slate-500">Loading branches...</p> : (
        <div className="mt-5 divide-y divide-slate-100 rounded-xl border border-slate-200">
          {branches.map((branch) => <div key={branch.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-slate-700"><span className="flex items-center gap-2"><Building2 className="h-4 w-4 text-teal-700" />{branch.name}</span><button type="button" onClick={() => void deleteBranch(branch)} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" />Delete</button></div>)}
          {!branches.length && <p className="px-4 py-4 text-sm text-slate-500">No Branch Names yet.</p>}
        </div>
      )}
    </section>
  );
}
