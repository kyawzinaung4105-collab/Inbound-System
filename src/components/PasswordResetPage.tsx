import { FormEvent, useState } from 'react';
import { LockKeyhole, PhoneCall } from 'lucide-react';
import { supabase } from '@/lib/supabase';

export default function PasswordResetPage({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError('Password က အနည်းဆုံး 8 လုံးရှိရပါမယ်။');
      return;
    }
    if (password !== confirmPassword) {
      setError('Password နှစ်ခု မတူပါ။');
      return;
    }
    setLoading(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (updateError) {
      setError(`Password ပြောင်းမရပါ: ${updateError.message}`);
      return;
    }
    onDone();
  }

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="bg-teal-800 text-white shadow-lg">
        <div className="mx-auto flex max-w-5xl items-center gap-4 px-5 py-6 sm:px-8">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-700 ring-1 ring-teal-600"><PhoneCall className="h-6 w-6" /></div>
          <div><h1 className="text-lg font-semibold leading-tight">Inbound Call System</h1><p className="text-sm text-teal-200">Set a new password</p></div>
        </div>
      </header>
      <main className="flex min-h-[calc(100vh-88px)] items-center justify-center px-4">
        <section className="w-full max-w-md rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
          <div className="mb-6 flex items-center gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-700 text-white"><LockKeyhole className="h-6 w-6" /></div><div><h2 className="text-lg font-semibold text-slate-900">New password</h2><p className="text-sm text-slate-500">Set a new password for your account.</p></div></div>
          <form className="space-y-4" onSubmit={handleSubmit}>
            <div><label className="mb-1.5 block text-sm font-medium text-slate-700">New password</label><input required minLength={8} type="password" value={password} onChange={(event) => setPassword(event.target.value)} className="w-full rounded-lg border border-slate-300 px-4 py-3 text-base text-slate-900 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40" placeholder="At least 8 characters" /></div>
            <div><label className="mb-1.5 block text-sm font-medium text-slate-700">Confirm new password</label><input required minLength={8} type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="w-full rounded-lg border border-slate-300 px-4 py-3 text-base text-slate-900 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40" placeholder="Repeat your new password" /></div>
            {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">{error}</div>}
            <button type="submit" disabled={loading} className="w-full rounded-lg bg-teal-700 px-6 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60">{loading ? 'Saving...' : 'Save new password'}</button>
          </form>
        </section>
      </main>
    </div>
  );
}
