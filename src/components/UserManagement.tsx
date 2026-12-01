import { useEffect, useState } from 'react';
import { ArrowLeft, ShieldCheck, UserCog } from 'lucide-react';
import { supabase, type AppRole, type Profile } from '@/lib/supabase';

export default function UserManagement({ onBack }: { onBack: () => void }) {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  async function loadProfiles() {
    setLoading(true);
    const { data, error } = await supabase.from('profiles').select('*').order('email');
    if (!error) setProfiles((data ?? []) as Profile[]);
    setLoading(false);
  }

  useEffect(() => {
    void loadProfiles();
  }, []);

  async function changeRole(id: string, role: AppRole) {
    setMessage(null);
    const { error } = await supabase.from('profiles').update({ role }).eq('id', id);
    if (error) {
      setMessage('Role update failed.');
      return;
    }
    setMessage('Role updated successfully.');
    await loadProfiles();
  }

  return (
    <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <div className="mb-6 flex items-center gap-3">
        <button type="button" onClick={onBack} className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50" title="Back">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h2 className="text-base font-semibold text-slate-900">User Management</h2>
          <p className="text-sm text-slate-500">Assign User or Supervisor access to existing accounts.</p>
        </div>
      </div>
      {message && <div className="mb-4 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-800">{message}</div>}
      {loading ? (
        <p className="text-sm text-slate-500">Loading users...</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {profiles.map((profile) => (
            <div key={profile.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                {profile.role === 'admin' ? <ShieldCheck className="h-5 w-5 text-teal-700" /> : <UserCog className="h-5 w-5 text-slate-500" />}
                <div>
                  <p className="text-sm font-medium text-slate-800">{profile.email}</p>
                  <p className="text-xs text-slate-500">Current role: {profile.role}</p>
                </div>
              </div>
              {profile.role !== 'admin' && (
                <select value={profile.role} onChange={(event) => void changeRole(profile.id, event.target.value as AppRole)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40">
                  <option value="user">User</option>
                  <option value="supervisor">Supervisor</option>
                </select>
              )}
            </div>
          ))}
          {!profiles.length && <p className="py-4 text-sm text-slate-500">No user profiles found.</p>}
        </div>
      )}
    </section>
  );
}
