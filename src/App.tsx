import { useEffect, useState } from 'react';
import { ChevronDown, FileSpreadsheet, LogOut, MessageSquare, PhoneCall, ShieldCheck, UserCircle2 } from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase, type AppRole, type Customer, type CallOption } from '@/lib/supabase';
import CustomerForm from '@/components/CustomerForm';
import LoginPage from '@/components/LoginPage';
import UserManagement from '@/components/UserManagement';
import type { Session } from '@supabase/supabase-js';

const emptyCustomer = {
  customer_name: '',
  client_id: '',
  nrc_no: '',
  detail_address: '',
  village: '',
  branch_name: '',
};

const labelCls = 'block text-sm font-medium text-slate-700 mb-1.5';
const inputCls =
  'w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500 transition';
const selectCls =
  'w-full appearance-none rounded-lg border border-slate-300 bg-white px-4 py-3 pr-10 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500 transition';

function normalizePhone(value: string) {
  return value.replace(/\D/g, '');
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [role, setRole] = useState<AppRole>('user');
  const [roleLoading, setRoleLoading] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthLoading(false);
    });

    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthLoading(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) {
      setRoleLoading(false);
      return;
    }
    setRoleLoading(true);
    supabase.from('profiles').select('role').eq('id', session.user.id).maybeSingle().then(({ data }) => {
      setRole((data?.role as AppRole | undefined) ?? 'user');
      setRoleLoading(false);
    });
  }, [session]);

  if (authLoading || roleLoading) return null;
  if (!session) return <LoginPage />;

  return <CallLoggingApp role={role} onSignOut={() => supabase.auth.signOut()} />;
}

function CallLoggingApp({ role, onSignOut }: { role: AppRole; onSignOut: () => Promise<{ error: unknown }> }) {
  const [phone, setPhone] = useState('');
  const [lookupState, setLookupState] = useState<'idle' | 'found' | 'notfound'>('idle');
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [details, setDetails] = useState(emptyCustomer);
  const [callType, setCallType] = useState('');
  const [callReason, setCallReason] = useState('');
  const [remark, setRemark] = useState('');
  const [creatorName, setCreatorName] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState(false);
  const [reportMsg, setReportMsg] = useState<string | null>(null);
  const [view, setView] = useState<'calls' | 'users'>('calls');
  const [options, setOptions] = useState<{ call_type: CallOption[]; call_reason: CallOption[] }>({
    call_type: [],
    call_reason: [],
  });

  async function loadOptions() {
    const { data, error } = await supabase.from('call_options').select('*').order('label');
    if (error || !data) return;
    setOptions({
      call_type: data.filter((option) => option.category === 'call_type'),
      call_reason: data.filter((option) => option.category === 'call_reason'),
    });
  }

  useEffect(() => {
    void loadOptions();
  }, []);

  async function handleLookup() {
    const digits = normalizePhone(phone);
    if (!digits) return;
    setSavedMsg(false);
    setSaveError(null);
    const { data, error } = await supabase.from('customers').select('*').eq('phone', digits).maybeSingle();
    if (error) {
      setLookupState('notfound');
      return;
    }
    if (data) {
      setCustomer(data);
      setDetails({
        customer_name: data.customer_name ?? '',
        client_id: data.client_id ?? '',
        nrc_no: data.nrc_no ?? '',
        detail_address: data.detail_address ?? '',
        village: data.village ?? '',
        branch_name: data.branch_name ?? '',
      });
      setLookupState('found');
    } else {
      setCustomer(null);
      setDetails(emptyCustomer);
      setLookupState('notfound');
    }
  }

  async function handleSave(saveAndNew: boolean) {
    if (!callType || !callReason) {
      setSaveError('Please choose Call Type and Call Reason.');
      return;
    }
    setSaving(true);
    setSaveError(null);

    let customerId = customer?.id;
    if (customerId) {
      const { error } = await supabase
        .from('customers')
        .update({ ...details, updated_at: new Date().toISOString() })
        .eq('id', customerId);
      if (error) {
        setSaving(false);
        setSaveError('Could not update customer details.');
        return;
      }
    } else {
      const { data, error } = await supabase
        .from('customers')
        .insert({ phone: normalizePhone(phone), ...details })
        .select()
        .maybeSingle();
      if (error || !data) {
        setSaving(false);
        setSaveError('Could not save customer details.');
        return;
      }
      customerId = data.id;
      setCustomer(data);
    }

    const { error: logError } = await supabase.from('call_logs').insert({
      customer_id: customerId,
      call_type: callType,
      call_reason: callReason,
      remark: remark || null,
      creator_name: creatorName || null,
    });
    setSaving(false);
    if (logError) {
      setSaveError('Could not save the call record.');
      return;
    }

    setCallType('');
    setCallReason('');
    setRemark('');
    setSavedMsg(true);
    if (!saveAndNew) {
      setPhone('');
      setCustomer(null);
      setDetails(emptyCustomer);
      setLookupState('idle');
      setTimeout(() => setSavedMsg(false), 4000);
    }
  }

  async function exportReport() {
    if (role === 'user') return;
    setReportMsg(null);
    const { data, error } = await supabase
      .from('call_logs')
      .select('created_at, call_type, call_reason, remark, creator_name, customers(phone, customer_name, client_id, nrc_no, detail_address, branch_name, village)')
      .order('created_at', { ascending: false });

    if (error || !data) {
      setReportMsg('Could not export the report.');
      return;
    }

    const headers = [
      'Cuastomer Ph No',
      'Client',
      'NRC',
      'Adress',
      'Branch Name',
      'Village',
      'Call Type',
      'Creator Name',
      'Call Reason',
      'Created Date',
      'Remark',
    ];
    const rows = data.map((row) => {
      const customerData = Array.isArray(row.customers) ? row.customers[0] : row.customers;
      return {
        'Cuastomer Ph No': customerData?.phone ?? '',
        Client: customerData?.client_id ?? '',
        NRC: customerData?.nrc_no ?? '',
        Adress: customerData?.detail_address ?? '',
        'Branch Name': customerData?.branch_name ?? '',
        Village: customerData?.village ?? '',
        'Call Type': row.call_type ?? '',
        'Creator Name': row.creator_name ?? '',
        'Call Reason': row.call_reason ?? '',
        'Created Date': row.created_at ? new Date(row.created_at).toLocaleString() : '',
        Remark: row.remark ?? '',
      };
    });

    const sheet = XLSX.utils.json_to_sheet(rows, { header: headers });
    sheet['!cols'] = headers.map((header) => ({ wch: Math.max(header.length + 2, 18) }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Call Report');
    XLSX.writeFile(workbook, `inbound-call-report-${new Date().toISOString().slice(0, 10)}.xlsx`);
    setReportMsg(`${rows.length} call records exported.`);
  }

  const isNewCustomer = lookupState === 'notfound';
  const canReport = role === 'admin' || role === 'supervisor';

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="bg-teal-800 text-white shadow-lg">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-5 sm:px-6">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-700 ring-1 ring-teal-600">
            <PhoneCall className="h-6 w-6" />
          </div>
          <div className="flex-1">
            <h1 className="text-lg font-semibold leading-tight">Inbound Call System</h1>
            <p className="text-sm text-teal-200">Call centre record management</p>
          </div>
          <nav aria-label="Application menu" className="flex items-center gap-2 rounded-lg bg-teal-900/30 p-1">
            {canReport && <button type="button" onClick={exportReport} className="flex items-center gap-2 rounded-md bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20"><FileSpreadsheet className="h-4 w-4" />Report</button>}
            {role === 'admin' && <button type="button" onClick={() => setView('users')} className="flex items-center gap-2 rounded-md bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20"><ShieldCheck className="h-4 w-4" />Users</button>}
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="flex items-center gap-2 rounded-md bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
              title="Logout"
            >
              <LogOut className="h-4 w-4" />
              Login / Logout
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        {view === 'users' && role === 'admin' ? (
          <UserManagement onBack={() => setView('calls')} />
        ) : (
          <>
        {savedMsg && (
          <div className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
            Call record saved successfully.
          </div>
        )}
        {reportMsg && (
          <div className="mb-6 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-800">
            {reportMsg}
          </div>
        )}

        <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
          <h2 className="text-base font-semibold text-slate-900">Customer Phone Number</h2>
          <p className="mt-1 text-sm text-slate-500">Enter the caller's phone number. If they called before, their details appear automatically.</p>
          <form className="mt-4 flex flex-col gap-3 sm:flex-row" onSubmit={(event) => { event.preventDefault(); void handleLookup(); }}>
            <input className={inputCls + ' flex-1'} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Enter phone number" inputMode="tel" />
            <button type="submit" className="rounded-lg bg-teal-700 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-500/50 active:scale-[0.98]">Search</button>
          </form>
        </section>

        {lookupState !== 'idle' && (
          <section className="mt-6 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
            <div className="mb-5 flex items-center gap-2.5">
              <UserCircle2 className={`h-5 w-5 ${isNewCustomer ? 'text-amber-600' : 'text-teal-700'}`} />
              <h2 className="text-base font-semibold text-slate-900">{isNewCustomer ? 'New customer' : 'Returning customer'}</h2>
              {isNewCustomer && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">Please fill in the details below</span>}
            </div>

            <CustomerForm mode={isNewCustomer ? 'new' : 'existing'} values={details} onChange={(field, value) => setDetails((current) => ({ ...current, [field]: value }))} />

            <div className="mt-8 grid grid-cols-1 gap-4 border-t border-slate-100 pt-6 sm:grid-cols-2">
              <div className="relative">
                <label className={labelCls}>Call Type</label>
                <select className={selectCls} value={callType} onChange={(event) => setCallType(event.target.value)}>
                  <option value="">Select call type</option>
                  {options.call_type.map((option) => <option key={option.id} value={option.label}>{option.label}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute bottom-3.5 right-3 h-4 w-4 text-slate-400" />
              </div>
              <div className="relative">
                <label className={labelCls}>Call Reason</label>
                <select className={selectCls} value={callReason} onChange={(event) => setCallReason(event.target.value)}>
                  <option value="">Select call reason</option>
                  {options.call_reason.map((option) => <option key={option.id} value={option.label}>{option.label}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute bottom-3.5 right-3 h-4 w-4 text-slate-400" />
              </div>
            </div>

            <div className="mt-4">
              <label className={labelCls}><MessageSquare className="mr-1 inline h-3.5 w-3.5 text-slate-400" />Remark</label>
              <textarea className={inputCls + ' min-h-[88px] resize-y'} value={remark} onChange={(event) => setRemark(event.target.value)} placeholder="Call notes, remarks..." />
            </div>

            <div className="mt-4 max-w-xs">
              <label className={labelCls}>Creator Name</label>
              <input className={inputCls} value={creatorName} onChange={(event) => setCreatorName(event.target.value)} placeholder="Your name" />
            </div>

            {saveError && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">{saveError}</div>}

            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <button type="button" disabled={saving} onClick={() => void handleSave(true)} className="rounded-lg bg-teal-700 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-500/50 active:scale-[0.98] disabled:opacity-60">{saving ? 'Saving...' : 'Save & Add Another Call'}</button>
              <button type="button" disabled={saving} onClick={() => void handleSave(false)} className="rounded-lg border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.98] disabled:opacity-60">Save & New Customer</button>
            </div>
          </section>
        )}
          </>
        )}
      </main>
    </div>
  );
}
