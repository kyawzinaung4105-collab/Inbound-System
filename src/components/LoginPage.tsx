import { FormEvent, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, LockKeyhole, PhoneCall } from 'lucide-react';
import { supabase } from '@/lib/supabase';

export default function LoginPage() {
  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function switchMode(nextMode: 'login' | 'forgot') {
    setMode(nextMode);
    setMessage(null);
    setError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setMessage(null);
    setError(null);

    if (mode === 'forgot') {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin,
      });
      if (resetError) setError(`Password reset email မပို့နိုင်ပါ: ${resetError.message}`);
      else setMessage('Password reset link ကို သင့် email ထဲ ပို့ပြီးပါပြီ။ Inbox မရရင် Spam/Junk ကို စစ်ပါ။');
      setLoading(false);
      return;
    }

    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    if (signInError) {
      const message = signInError.message.toLowerCase();
      if (message.includes('email not confirmed')) setError('ဒီ account ရဲ့ email ကို အရင် confirm လုပ်ပေးပါ။ Supabase confirmation email ကို inbox/spam ထဲမှာ စစ်ပါ။');
      else if (message.includes('invalid login credentials')) setError('Email သို့မဟုတ် password မှားနေပါတယ်။');
      else if (message.includes('failed to fetch') || message.includes('network')) setError('Supabase server ကို ချိတ်ဆက်မရပါ။ Internet connection ကို စစ်ပြီး ထပ်ကြိုးစားပါ။');
      else setError(`Login မအောင်မြင်ပါ: ${signInError.message}`);
    }
    setLoading(false);
  }

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="bg-teal-800 text-white shadow-lg">
        <div className="mx-auto flex max-w-5xl items-center gap-4 px-5 py-6 sm:px-8">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-700 ring-1 ring-teal-600"><PhoneCall className="h-6 w-6" /></div>
          <div className="flex-1"><h1 className="text-lg font-semibold leading-tight">Inbound Call System</h1><p className="text-sm text-teal-200">Call centre record management</p></div>
          <nav aria-label="Authentication menu" className="rounded-lg bg-teal-900/30 p-1"><span className="flex items-center gap-2 rounded-md bg-white/10 px-3 py-2 text-xs font-semibold text-white"><LockKeyhole className="h-4 w-4" />{mode === 'forgot' ? 'Reset password' : 'Login'}</span></nav>
        </div>
      </header>

      <main className="flex min-h-[calc(100vh-88px)] items-center justify-center px-4">
        <section className="w-full max-w-md rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
          <div className="mb-7 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-700 text-white ring-1 ring-teal-600"><PhoneCall className="h-6 w-6" /></div>
            <div><h1 className="text-lg font-semibold leading-tight text-slate-900">Inbound Call System</h1><p className="text-sm text-slate-500">{mode === 'forgot' ? 'Reset your password' : 'Sign in to continue'}</p></div>
          </div>

          <form className="space-y-4" onSubmit={handleSubmit}>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">Email</label>
              <input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40" placeholder="Enter account email" />
            </div>
            {mode === 'login' && <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">Password</label>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400" />
                <input required type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white py-3 pl-10 pr-11 text-base text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40" placeholder="Enter password" />
                <button type="button" onClick={() => setShowPassword((visible) => !visible)} className="absolute right-3 top-3.5 text-slate-400 transition hover:text-slate-600" aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
              </div>
            </div>}
            {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">{error}</div>}
            {message && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">{message}</div>}
            <button type="submit" disabled={loading} className="w-full rounded-lg bg-teal-700 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-60">{loading ? (mode === 'forgot' ? 'Sending...' : 'Signing in...') : (mode === 'forgot' ? 'Send reset link' : 'Login')}</button>
          </form>
          <div className="mt-5 text-center text-sm">
            {mode === 'login' ? <button type="button" onClick={() => switchMode('forgot')} className="font-semibold text-teal-700 hover:text-teal-900">Forgot password?</button> : <button type="button" onClick={() => switchMode('login')} className="inline-flex items-center gap-1.5 font-semibold text-teal-700 hover:text-teal-900"><ArrowLeft className="h-4 w-4" />Back to login</button>}
          </div>
        </section>
      </main>
    </div>
  );
}
