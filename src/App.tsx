import { useEffect, useState } from 'react';
import { PhoneCall, MessageSquare, ChevronDown, UserCircle2, History } from 'lucide-react';
import { supabase, type Customer, type CallLog, type CallOption } from '@/lib/supabase';
import CustomerForm from '@/components/CustomerForm';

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
  const [history, setHistory] = useState<CallLog[]>([]);
  const [options, setOptions] = useState<{ call_type: CallOption[]; call_reason: CallOption[] }>({
    call_type: [],
    call_reason: [],
  });
  const [addingOption, setAddingOption] = useState<{ category: 'call_type' | 'call_reason'; label: string } | null>(
    null
  );

  async function loadOptions() {
    const { data, error } = await supabase.from('call_options').select('*').order('label');
    if (error || !data) return;
    setOptions({
      call_type: data.filter((o) => o.category === 'call_type'),
      call_reason: data.filter((o) => o.category === 'call_reason'),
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
    const { data, error } = await supabase
      .from('customers')
      .select('*')
      .eq('phone', digits)
      .maybeSingle();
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
      const { data: logs } = await supabase
        .from('call_logs')
        .select('*')
        .eq('customer_id', data.id)
        .order('created_at', { ascending: false });
      setHistory(logs ?? []);
      setLookupState('found');
    } else {
      setCustomer(null);
      setDetails(emptyCustomer);
      setHistory([]);
      setLookupState('notfound');
    }
    loadOptions();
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

    if (saveAndNew) {
      setCallType('');
      setCallReason('');
      setRemark('');
      const { data: logs } = await supabase
        .from('call_logs')
        .select('*')
        .eq('customer_id', customerId)
        .order('created_at', { ascending: false });
      setHistory(logs ?? []);
      setLookupState('found');
      setSavedMsg(true);
    } else {
      setPhone('');
      setCustomer(null);
      setDetails(emptyCustomer);
      setCallType('');
      setCallReason('');
      setRemark('');
      setHistory([]);
      setLookupState('idle');
      setSavedMsg(true);
      setTimeout(() => setSavedMsg(false), 4000);
    }
  }

  async function handleAddOption() {
    if (!addingOption || !addingOption.label.trim()) return;
    const { error } = await supabase.from('call_options').insert({
      category: addingOption.category,
      label: addingOption.label.trim(),
    });
    if (error) return;
    await loadOptions();
    if (addingOption.category === 'call_type') setCallType(addingOption.label.trim());
    else setCallReason(addingOption.label.trim());
    setAddingOption(null);
  }

  const isNewCustomer = lookupState === 'notfound';

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="bg-teal-800 text-white shadow-lg">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-5 sm:px-6">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-700 ring-1 ring-teal-600">
            <PhoneCall className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-lg font-semibold leading-tight">Inbound Call System</h1>
            <p className="text-sm text-teal-200">Call centre record management</p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        {savedMsg && (
          <div className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
            Call record saved successfully.
          </div>
        )}

        <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
          <h2 className="text-base font-semibold text-slate-900">Customer Phone Number</h2>
          <p className="mt-1 text-sm text-slate-500">
            Enter the caller's phone number. If they called before, their details appear automatically.
          </p>
          <form
            className="mt-4 flex flex-col gap-3 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              handleLookup();
            }}
          >
            <input
              className={inputCls + ' flex-1'}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Enter phone number"
              inputMode="tel"
            />
            <button
              type="submit"
              className="rounded-lg bg-teal-700 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-500/50 active:scale-[0.98]"
            >
              Search
            </button>
          </form>
        </section>

        {lookupState !== 'idle' && (
          <section className="mt-6 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
            <div className="mb-5 flex items-center gap-2.5">
              <UserCircle2
                className={`h-5 w-5 ${isNewCustomer ? 'text-amber-600' : 'text-teal-700'}`}
              />
              <h2 className="text-base font-semibold text-slate-900">
                {isNewCustomer ? 'New customer' : 'Returning customer'}
              </h2>
              {isNewCustomer && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                  Please fill in the details below
                </span>
              )}
            </div>

            <CustomerForm
              mode={isNewCustomer ? 'new' : 'existing'}
              values={details}
              onChange={(field, value) => setDetails((d) => ({ ...d, [field]: value }))}
            />

            <div className="mt-8 grid grid-cols-1 gap-4 border-t border-slate-100 pt-6 sm:grid-cols-2">
              <div className="relative">
                <label className={labelCls}>Call Type</label>
                <select
                  className={selectCls}
                  value={callType}
                  onChange={(e) => setCallType(e.target.value)}
                >
                  <option value="">Select call type</option>
                  {options.call_type.map((o) => (
                    <option key={o.id} value={o.label}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute bottom-3.5 right-3 h-4 w-4 text-slate-400" />
                <button
                  type="button"
                  onClick={() => setAddingOption({ category: 'call_type', label: '' })}
                  className="mt-2 text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline transition"
                >
                  + Add new call type
                </button>
              </div>

              <div className="relative">
                <label className={labelCls}>Call Reason</label>
                <select
                  className={selectCls}
                  value={callReason}
                  onChange={(e) => setCallReason(e.target.value)}
                >
                  <option value="">Select call reason</option>
                  {options.call_reason.map((o) => (
                    <option key={o.id} value={o.label}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute bottom-3.5 right-3 h-4 w-4 text-slate-400" />
                <button
                  type="button"
                  onClick={() => setAddingOption({ category: 'call_reason', label: '' })}
                  className="mt-2 text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline transition"
                >
                  + Add new call reason
                </button>
              </div>
            </div>

            {addingOption && (
              <div className="mt-3 flex flex-col gap-2 rounded-xl border border-teal-200 bg-teal-50 p-4 sm:flex-row">
                <input
                  className={inputCls + ' flex-1 !py-2.5 !text-sm'}
                  value={addingOption.label}
                  autoFocus
                  onChange={(e) => setAddingOption({ ...addingOption, label: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddOption();
                    }
                  }}
                  placeholder={`New ${addingOption.category === 'call_type' ? 'call type' : 'call reason'}`}
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleAddOption}
                    className="rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800"
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddingOption(null)}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="mt-4">
              <label className={labelCls}>
                <MessageSquare className="inline h-3.5 w-3.5 mr-1 text-slate-400" />
                Remark
              </label>
              <textarea
                className={inputCls + ' min-h-[88px] resize-y'}
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
                placeholder="Call notes, remarks..."
              />
            </div>

            <div className="mt-4 max-w-xs">
              <label className={labelCls}>Creator Name</label>
              <input
                className={inputCls}
                value={creatorName}
                onChange={(e) => setCreatorName(e.target.value)}
                placeholder="Your name"
              />
            </div>

            {saveError && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
                {saveError}
              </div>
            )}

            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(true)}
                className="rounded-lg bg-teal-700 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-500/50 active:scale-[0.98] disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save & Add Another Call'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(false)}
                className="rounded-lg border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.98] disabled:opacity-60"
              >
                Save & New Customer
              </button>
            </div>
          </section>
        )}

        {lookupState === 'found' && history.length > 0 && (
          <section className="mt-6 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
            <div className="mb-4 flex items-center gap-2.5">
              <History className="h-5 w-5 text-slate-500" />
              <h2 className="text-base font-semibold text-slate-900">Previous calls</h2>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                {history.length}
              </span>
            </div>
            <ul className="divide-y divide-slate-100">
              {history.map((log) => (
                <li key={log.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:gap-4">
                  <span className="w-40 shrink-0 text-xs text-slate-500">
                    {new Date(log.created_at).toLocaleString()}
                  </span>
                  <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
                    {log.call_type}
                  </span>
                  <span className="text-sm font-medium text-slate-700">{log.call_reason}</span>
                  {log.remark && <span className="truncate text-sm text-slate-500">{log.remark}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
