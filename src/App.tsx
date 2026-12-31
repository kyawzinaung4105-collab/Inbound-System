import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, BarChart3, Building2, ChevronDown, ClipboardList, Download, FileSpreadsheet, ListFilter, LogOut, Menu, MessageSquare, PhoneCall, Settings, UserCircle2, Users, X } from 'lucide-react';
import { supabase, type AppRole, type CallOption, type Customer } from '@/lib/supabase';
import CustomerForm from '@/components/CustomerForm';
import PhoneCallHistory from '@/components/PhoneCallHistory';
import LoginPage from '@/components/LoginPage';
import UserManagement from '@/components/UserManagement';
import CallHistory from '@/components/CallHistory';
import CallReport from '@/components/CallReport';
import Dashboard from '@/components/Dashboard';
import OptionManagement from '@/components/OptionManagement';
import BranchManagement from '@/components/BranchManagement';
import CustomerImport, { type ImportProgress } from '@/components/CustomerImport';
import CustomerImportHistory from '@/components/CustomerImportHistory';
import CustomerExport, { type ExportProgress } from '@/components/CustomerExport';
import { downloadCustomerExport } from '@/lib/customerExport';
import { getPendingImportRecovery, uploadStagedCustomerImport } from '@/lib/customerJobs';
import PasswordResetPage from '@/components/PasswordResetPage';
import { getMyanmarPhoneError, normalizeMyanmarPhone } from '@/lib/phone';
import type { Session } from '@supabase/supabase-js';

const emptyCustomer = {
  customer_name: '',
  client_id: '',
  nrc_no: '',
  detail_address: '',
  village: '',
  branch_name: '',
  branch_type: '',
};

type LookupState = 'idle' | 'found' | 'notfound';
type CallView = 'dashboard' | 'calls' | 'users' | 'history' | 'report' | 'options' | 'branches' | 'import' | 'import-history' | 'export';

interface CallDraft {
  phone: string;
  lookupState: LookupState;
  customerId: string | null;
  details: typeof emptyCustomer;
  callType: string;
  callReason: string;
  customerType: 'Old' | 'New';
  remark: string;
  view: CallView;
  scrollY: number;
}

function getDraftKey(userId: string) {
  return `inbound-call-draft:${userId}`;
}

function readCallDraft(userId: string): CallDraft {
  const fallback: CallDraft = {
    phone: '',
    lookupState: 'idle',
    customerId: null,
    details: { ...emptyCustomer },
    callType: '',
    callReason: '',
    customerType: 'New',
    remark: '',
    view: 'calls',
    scrollY: 0,
  };

  if (typeof window === 'undefined') return fallback;

  try {
    const stored = window.sessionStorage.getItem(getDraftKey(userId));
    if (!stored) return fallback;

    const parsed = JSON.parse(stored) as Partial<CallDraft>;
    const savedDetails = (parsed.details && typeof parsed.details === 'object'
      ? parsed.details
      : {}) as Partial<typeof emptyCustomer>;
    const asText = (value: unknown) => (typeof value === 'string' ? value : '');

    return {
      phone: asText(parsed.phone),
      lookupState: parsed.lookupState === 'found' && typeof parsed.customerId !== 'string'
        ? 'idle'
        : parsed.lookupState === 'found' || parsed.lookupState === 'notfound' ? parsed.lookupState : 'idle',
      customerId: typeof parsed.customerId === 'string' ? parsed.customerId : null,
      details: {
        customer_name: asText(savedDetails.customer_name),
        client_id: asText(savedDetails.client_id),
        nrc_no: asText(savedDetails.nrc_no),
        detail_address: asText(savedDetails.detail_address),
        village: asText(savedDetails.village),
        branch_name: asText(savedDetails.branch_name),
        branch_type: asText(savedDetails.branch_type),
      },
      callType: asText(parsed.callType),
      callReason: asText(parsed.callReason),
      customerType: parsed.customerType === 'Old' ? 'Old' : 'New',
      remark: asText(parsed.remark),
      view: parsed.view === 'dashboard' || parsed.view === 'users' || parsed.view === 'history' || parsed.view === 'report' || parsed.view === 'options' || parsed.view === 'branches' || parsed.view === 'import' || parsed.view === 'import-history' || parsed.view === 'export' ? parsed.view : 'calls',
      scrollY: typeof parsed.scrollY === 'number' && Number.isFinite(parsed.scrollY) ? Math.max(0, parsed.scrollY) : 0,
    };
  } catch {
    return fallback;
  }
}

function persistCallDraft(userId: string, draft: CallDraft) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(getDraftKey(userId), JSON.stringify(draft));
  } catch {
    // Continue normally if browser storage is unavailable.
  }
}

function clearCallDraft(userId: string) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(getDraftKey(userId));
  } catch {
    // Continue with sign-out if browser storage is unavailable.
  }
}

const labelCls = 'block text-sm font-medium text-slate-700 mb-1.5';
const inputCls =
  'w-full rounded-lg border border-slate-300 bg-white px-4 py-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500 transition';
const selectCls =
  'w-full appearance-none rounded-lg border border-slate-300 bg-white px-4 py-3.5 pr-10 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500 transition';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [role, setRole] = useState<AppRole>('user');
  const [roleLoading, setRoleLoading] = useState(false);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [recoveryMode, setRecoveryMode] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthLoading(false);
    });

    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'PASSWORD_RECOVERY') setRecoveryMode(true);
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
    supabase.from('profiles').select('role').eq('id', session.user.id).maybeSingle().then(({ data, error }) => {
      setRole((data?.role as AppRole | undefined) ?? 'user');
      setRoleError(error ? `Could not load your account permissions. ${error.message}` : null);
      setRoleLoading(false);
    });
  }, [session]);

  if (authLoading) return null;
  if (recoveryMode) return <PasswordResetPage onDone={() => { setRecoveryMode(false); void supabase.auth.signOut(); }} />;
  if (roleLoading) return null;
  if (!session) return <LoginPage />;

  return (
    <CallLoggingApp
      key={session.user.id}
      role={role}
      userId={session.user.id}
      userEmail={session.user.email ?? ''}
      userName={String(session.user.user_metadata?.full_name ?? session.user.user_metadata?.name ?? session.user.email ?? 'User')}
      initialError={roleError}
      onSignOut={async () => {
        clearCallDraft(session.user.id);
        return supabase.auth.signOut();
      }}
    />
  );
}

function CallLoggingApp({ role, userId, userEmail, userName, initialError, onSignOut }: { role: AppRole; userId: string; userEmail: string; userName: string; initialError: string | null; onSignOut: () => Promise<{ error: unknown }> }) {
  const [initialDraft] = useState(() => readCallDraft(userId));
  const [phone, setPhone] = useState(initialDraft.phone);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [lookupState, setLookupState] = useState<LookupState>(initialDraft.lookupState);
  const [customerId, setCustomerId] = useState<string | null>(initialDraft.customerId);
  const [matchingCustomers, setMatchingCustomers] = useState<Customer[]>([]);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [details, setDetails] = useState(initialDraft.details);
  const [callType, setCallType] = useState(initialDraft.callType);
  const [callReason, setCallReason] = useState(initialDraft.callReason);
  const [customerType, setCustomerType] = useState<'Old' | 'New'>(initialDraft.customerType);
  const [remark, setRemark] = useState(initialDraft.remark);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState(false);
  const [view, setView] = useState<CallView>(initialDraft.view);
  const [importProgress, setImportProgress] = useState<ImportProgress | null>(null);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [exportDownloadLoading, setExportDownloadLoading] = useState(false);
  const importProgressRef = useRef<ImportProgress | null>(null);
  const exportProgressRef = useRef<ExportProgress | null>(null);
  const recoveryAttempted = useRef(new Set<string>());
  const dismissedImportJobs = useRef(new Set<string>());
  const dismissedExportJobs = useRef(new Set<string>());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [options, setOptions] = useState<{ call_type: CallOption[]; call_reason: CallOption[] }>({
    call_type: [],
    call_reason: [],
  });
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [branches, setBranches] = useState<Array<{ name: string; branch_type: string | null }>>([]);
  const [branchesError, setBranchesError] = useState<string | null>(null);

  async function loadOptions() {
    const { data, error } = await supabase.from('call_options').select('*').order('label');
    if (error || !data) {
      setOptionsError(error ? `Could not load call options. ${error.message}` : 'Could not load call options.');
      return;
    }
    setOptionsError(null);
    setOptions({
      call_type: data.filter((option) => option.category === 'call_type'),
      call_reason: data.filter((option) => option.category === 'call_reason'),
    });
  }

  useEffect(() => {
    void loadOptions();
  }, []);

  async function loadBranches() {
    const { data, error } = await supabase.from('branches').select('name, branch_type').order('name');
    if (error) setBranchesError(`Could not load Branch Names. ${error.message}`);
    else {
      setBranchesError(null);
      setBranches((data ?? []).map((branch) => ({ name: branch.name, branch_type: branch.branch_type ?? null })));
    }
  }

  useEffect(() => {
    void loadBranches();
  }, []);

  useEffect(() => {
    if (view === 'calls') void loadBranches();
  }, [view]);

  useEffect(() => { importProgressRef.current = importProgress; }, [importProgress]);
  useEffect(() => { exportProgressRef.current = exportProgress; }, [exportProgress]);

  useEffect(() => {
    if (role !== 'admin' && role !== 'supervisor') return;
    let cancelled = false;

    async function refreshBackgroundJobs() {
      const [{ data: imports }, { data: exports }] = await Promise.all([
        supabase.from('customer_import_history')
          .select('id, file_name, total_rows, staged_rows, worker_ready, imported_rows, status, error_message, created_at')
          .order('created_at', { ascending: false })
          .limit(20),
        supabase.from('customer_export_jobs')
          .select('id, file_name, total_rows, exported_rows, status, error_message, created_at')
          .order('created_at', { ascending: false })
          .limit(20),
      ]);
      if (cancelled) return;

      const importRows = (imports ?? []) as Array<{
        id: string; file_name: string; total_rows: number; staged_rows: number; worker_ready: boolean; imported_rows: number;
        status: ImportProgress['status']; error_message: string | null; created_at: string;
      }>;
      const trackedImportId = importProgressRef.current?.jobId;
      const selectedImport = importRows.find((job) => job.id === trackedImportId && job.status === 'running')
        ?? importRows.find((job) => job.status === 'running')
        ?? importRows.find((job) => job.id === trackedImportId);
      if (selectedImport && !dismissedImportJobs.current.has(selectedImport.id)) {
        setImportProgress({
          jobId: selectedImport.id,
          fileName: selectedImport.file_name,
          totalRows: Number(selectedImport.total_rows),
          stagedRows: Number(selectedImport.staged_rows ?? 0),
          importedRows: Number(selectedImport.imported_rows),
          phase: Number(selectedImport.staged_rows ?? 0) < Number(selectedImport.total_rows) ? 'staging' : 'processing',
          status: selectedImport.status,
          startedAt: selectedImport.created_at,
          error: selectedImport.error_message,
        });
      }

      for (const job of importRows) {
        if (job.status !== 'running' || Number(job.staged_rows ?? 0) >= Number(job.total_rows) || recoveryAttempted.current.has(job.id)) continue;
        recoveryAttempted.current.add(job.id);
        try {
          const recovery = await getPendingImportRecovery(job.id);
          if (cancelled || !recovery || recovery.userId !== userId) continue;
          void uploadStagedCustomerImport(job.id, recovery.rows, (stagedRows) => {
            if (cancelled) return;
            setImportProgress((current) => current?.jobId === job.id ? {
              ...current,
              stagedRows,
              phase: stagedRows >= current.totalRows ? 'processing' : 'staging',
              error: null,
            } : current);
          }).catch((stagingError: unknown) => {
            const message = stagingError instanceof Error ? stagingError.message : 'Could not resume saved import rows.';
            setImportProgress((current) => current?.jobId === job.id ? { ...current, error: message } : current);
          });
        } catch (recoveryError) {
          const message = recoveryError instanceof Error ? recoveryError.message : 'Could not read saved import recovery data.';
          setImportProgress((current) => current?.jobId === job.id ? { ...current, error: message } : current);
        }
      }

      const exportRows = (exports ?? []) as Array<{
        id: string; file_name: string; total_rows: number; exported_rows: number;
        status: ExportProgress['status']; error_message: string | null; created_at: string;
      }>;
      if (importRows.some((job) => job.status === 'running' && job.worker_ready) || exportRows.some((job) => job.status === 'running')) {
        void supabase.rpc('kick_customer_data_worker');
      }
      const trackedExportId = exportProgressRef.current?.jobId;
      const selectedExport = exportRows.find((job) => job.id === trackedExportId && job.status === 'running')
        ?? exportRows.find((job) => job.status === 'running')
        ?? exportRows.find((job) => job.id === trackedExportId);
      if (selectedExport && !dismissedExportJobs.current.has(selectedExport.id)) {
        setExportProgress({
          jobId: selectedExport.id,
          status: selectedExport.status,
          phase: selectedExport.status === 'completed' ? 'building' : 'fetching',
          fileName: selectedExport.file_name,
          totalRows: Number(selectedExport.total_rows),
          exportedRows: Number(selectedExport.exported_rows),
          error: selectedExport.error_message,
          createdAt: selectedExport.created_at,
        });
      }
    }

    void refreshBackgroundJobs();
    const interval = window.setInterval(() => void refreshBackgroundJobs(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [role, userId]);

  useEffect(() => {
    const draft: CallDraft = {
      phone,
      lookupState: lookupState === 'found' && !customerId ? 'idle' : lookupState,
      customerId,
      details,
      callType,
      callReason,
      customerType,
      remark,
      view,
      scrollY: window.scrollY,
    };
    persistCallDraft(userId, draft);

    const saveScrollPosition = () => persistCallDraft(userId, { ...draft, scrollY: window.scrollY });
    window.addEventListener('pagehide', saveScrollPosition);
    return () => window.removeEventListener('pagehide', saveScrollPosition);
  }, [userId, phone, lookupState, customerId, details, callType, callReason, customerType, remark, view]);

  useEffect(() => {
    if (initialDraft.scrollY > 0) {
      window.requestAnimationFrame(() => window.scrollTo(0, initialDraft.scrollY));
    }
  }, [initialDraft.scrollY]);

  function handlePhoneInputChange(value: string) {
    setPhone(value);
    setPhoneError(null);
    setSaveError(null);
    setLookupState('idle');
    setMatchingCustomers([]);
    setCustomerId(null);
    setDetails({ ...emptyCustomer });
    setCallType('');
    setCallReason('');
    setCustomerType('New');
    setRemark('');
  }

  async function handleLookup() {
    const digits = normalizeMyanmarPhone(phone);
    const validationError = getMyanmarPhoneError(phone);
    if (validationError) {
      setPhoneError(validationError);
      setLookupState('idle');
      setMatchingCustomers([]);
      return;
    }
    setPhoneError(null);
    setPhone(digits);
    setSavedMsg(false);
    setSaveError(null);
    setLookupState('idle');
    setMatchingCustomers([]);
    setCustomerId(null);
    setDetails({ ...emptyCustomer });
    setCallType('');
    setCallReason('');
    setCustomerType('New');
    setRemark('');
    setLookupLoading(true);
    const { data, error } = await supabase
      .from('customers')
      .select('*')
      .eq('phone', digits)
      .order('customer_name', { ascending: true })
      .order('client_id', { ascending: true });
    setLookupLoading(false);
    if (error) {
      setLookupState('idle');
      setPhoneError(`Could not search customer records. ${error.message}`);
      return;
    }
    const customers = (data ?? []) as Customer[];
    if (customers.length > 0) {
      setMatchingCustomers(customers);
      setCustomerId(null);
      setDetails({ ...emptyCustomer });
      setCustomerType('Old');
      setLookupState('found');
    } else {
      setMatchingCustomers([]);
      setCustomerId(null);
      setCustomerType('New');
      setDetails(emptyCustomer);
      setLookupState('notfound');
    }
  }

  function handleSelectCustomer(customer: Customer) {
    const matchingBranch = branches.find((branch) => branch.name.toLowerCase() === String(customer.branch_name ?? '').trim().toLowerCase());
    setCustomerId(customer.id);
    setCustomerType('Old');
    setDetails({
      customer_name: customer.customer_name ?? '',
      client_id: customer.client_id ?? '',
      nrc_no: customer.nrc_no ?? '',
      detail_address: customer.detail_address ?? '',
      village: customer.village ?? '',
      branch_name: customer.branch_name ?? '',
      branch_type: customer.branch_type ?? matchingBranch?.branch_type ?? '',
    });
    setCallType('');
    setCallReason('');
    setRemark('');
    setLookupState('found');
  }

  function handleChooseDifferentCustomer() {
    setCustomerId(null);
    setDetails({ ...emptyCustomer });
    setCallType('');
    setCallReason('');
    setRemark('');
    setSaveError(null);
  }

  function handleStartAdditionalCustomer() {
    setCustomerId(null);
    setDetails({ ...emptyCustomer });
    setCustomerType('New');
    setCallType('');
    setCallReason('');
    setRemark('');
    setSaveError(null);
    setLookupState('notfound');
  }

  function handleBackToCustomerMatches() {
    setCustomerId(null);
    setDetails({ ...emptyCustomer });
    setCustomerType('Old');
    setCallType('');
    setCallReason('');
    setRemark('');
    setSaveError(null);
    setLookupState('found');
  }

  function handleBackToPhone() {
    setLookupState('idle');
    setPhoneError(null);
    setMatchingCustomers([]);
    setCustomerId(null);
    setDetails({ ...emptyCustomer });
    setCallType('');
    setCallReason('');
    setCustomerType('New');
    setRemark('');
    setSaveError(null);
    window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }
  async function handleSave() {
    const normalizedPhone = normalizeMyanmarPhone(phone);
    const phoneValidationError = getMyanmarPhoneError(phone);
    if (phoneValidationError) {
      setPhoneError(phoneValidationError);
      setSaveError(null);
      return;
    }
    if (lookupState === 'idle') {
      setSaveError('Search the phone number before saving the call.');
      return;
    }
    if (lookupState === 'found' && !customerId) {
      setSaveError('Select the correct customer for this phone number before saving.');
      return;
    }
    if (!callType || !callReason) {
      setSaveError('Please choose Call Type and Call Reason.');
      return;
    }
    setSaving(true);
    setSaveError(null);

    const customerValues = {
      customer_name: details.customer_name.trim() || null,
      client_id: details.client_id.trim() || null,
      nrc_no: details.nrc_no.trim() || null,
      detail_address: details.detail_address.trim() || null,
      village: details.village.trim() || null,
      branch_name: details.branch_name.trim() || null,
      branch_type: details.branch_type.trim() || null,
    };
    let savedCustomerId = customerId;
    if (savedCustomerId) {
      const { error } = await supabase
        .from('customers')
        .update({ ...customerValues, updated_at: new Date().toISOString() })
        .eq('id', savedCustomerId);
      if (error) {
        setSaving(false);
        setSaveError(error.code === '23505'
          ? 'A customer record with conflicting unique information already exists.'
          : `Could not update customer details. ${error.message}`);
        return;
      }
    } else {
      const { data, error } = await supabase
        .from('customers')
        .insert({ phone: normalizedPhone, ...customerValues, updated_at: new Date().toISOString() })
        .select()
        .single();
      if (error || !data) {
        setSaving(false);
        setSaveError(error?.code === '23505'
          ? 'A customer record with conflicting unique information already exists.'
          : `Could not save customer details. ${error?.message ?? ''}`.trim());
        return;
      }
      savedCustomerId = data.id;
      setCustomerId(data.id);
    }

    const { error: logError } = await supabase.from('call_logs').insert({
      customer_id: savedCustomerId,
      user_id: userId,
      call_type: callType,
      call_reason: callReason,
      customer_type: customerType,
      remark: remark || null,
      creator_name: userEmail || null,
      phone_snapshot: normalizedPhone,
      customer_name_snapshot: customerValues.customer_name,
      branch_name_snapshot: customerValues.branch_name,
      branch_type_snapshot: customerValues.branch_type,
    });
    setSaving(false);
    if (logError) {
      setSaveError('Could not save the call record.');
      return;
    }

    setCallType('');
    setCallReason('');
    setCustomerType('New');
    setRemark('');
    setPhone('');
    setCustomerId(null);
    setMatchingCustomers([]);
    setDetails({ ...emptyCustomer });
    setLookupState('idle');
    setSavedMsg(true);
    setTimeout(() => setSavedMsg(false), 4000);
  }

  const isNewCustomer = lookupState === 'notfound';
  const canReport = role === 'admin' || role === 'supervisor';
  const importPercent = importProgress
    ? importProgress.status === 'completed'
      ? 100
      : importProgress.phase === 'staging'
        ? Math.floor((importProgress.stagedRows / Math.max(importProgress.totalRows, 1)) * 10)
        : 10 + Math.floor((importProgress.importedRows / Math.max(importProgress.totalRows, 1)) * 90)
    : 0;
  const exportPercent = exportProgress
    ? exportProgress.status === 'completed'
      ? 100
      : exportProgress.totalRows
        ? Math.min(99, Math.floor((exportProgress.exportedRows / exportProgress.totalRows) * 100))
        : 0
    : 0;

  async function downloadCompletedExport() {
    if (!exportProgress || exportProgress.status !== 'completed' || exportDownloadLoading) return;
    setExportDownloadLoading(true);
    try {
      await downloadCustomerExport(exportProgress.jobId, exportProgress.fileName);
    } catch (downloadError) {
      setExportProgress({
        ...exportProgress,
        error: downloadError instanceof Error ? downloadError.message : 'Could not prepare the Excel file.',
      });
    } finally {
      setExportDownloadLoading(false);
    }
  }

  function navigate(nextView: CallView) {
    setView(nextView);
    setMobileMenuOpen(false);
    setSettingsOpen(false);
  }

  return (
    <div className="min-h-screen bg-slate-100 lg:pl-64">
      <header className="bg-teal-800 text-white shadow-lg lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:w-64 lg:shadow-xl">
        <div className="mx-auto flex w-full max-w-5xl items-center gap-4 px-5 py-6 sm:px-8 lg:h-full lg:max-w-none lg:flex-col lg:items-stretch lg:gap-8 lg:px-5 lg:py-6">
          <div className="flex min-w-0 flex-1 items-center gap-3 lg:flex-none">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-700 ring-1 ring-teal-600">
            <PhoneCall className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold leading-tight">Inbound Call System</h1>
            <p className="text-sm text-teal-200">Call centre record management</p>
          </div>
          </div>
          <nav aria-label="Application menu" className="relative lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">
            <button type="button" onClick={() => setMobileMenuOpen((open) => !open)} className="rounded-lg bg-teal-900/40 p-2.5 text-white transition hover:bg-teal-900/70 lg:hidden" aria-label="Open menu">
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <div className="hidden items-center gap-1 rounded-xl bg-teal-900/30 p-1 lg:flex lg:flex-1 lg:flex-col lg:items-stretch lg:justify-start lg:rounded-xl lg:bg-transparent lg:p-0">
              <button type="button" onClick={() => navigate('dashboard')} className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/15 lg:w-full lg:px-4 lg:py-3 lg:text-left lg:text-sm"><BarChart3 className="h-4 w-4" />Dashboard</button>
              <button type="button" onClick={() => navigate('calls')} className="rounded-lg px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/15 lg:w-full lg:px-4 lg:py-3 lg:text-left lg:text-sm">Home</button>
              <button type="button" onClick={() => navigate('history')} className="rounded-lg px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/15 lg:w-full lg:px-4 lg:py-3 lg:text-left lg:text-sm">History</button>
              {canReport && <button type="button" onClick={() => navigate('report')} className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/15 lg:w-full lg:px-4 lg:py-3 lg:text-left lg:text-sm"><FileSpreadsheet className="h-4 w-4" />Report</button>}
              <div className="relative lg:w-full">
                <button type="button" onClick={() => setSettingsOpen((open) => !open)} className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/15 lg:w-full lg:px-4 lg:py-3 lg:text-left lg:text-sm ${settingsOpen ? 'bg-white/15' : ''}`}><Settings className="h-4 w-4" />Settings</button>
                {settingsOpen && (
                  <div className="absolute right-0 top-12 z-20 w-72 rounded-2xl bg-white p-2 text-slate-700 shadow-xl ring-1 ring-slate-200 lg:left-full lg:right-auto lg:top-0 lg:ml-2">
                    <p className="px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">System Settings</p>
                    {canReport && <button type="button" onClick={() => navigate('options')} className="group flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-3 text-left transition hover:border-teal-100 hover:bg-teal-50"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-100 text-amber-700"><ListFilter className="h-4 w-4" /></span><span><span className="block text-sm font-semibold text-slate-800">Dropdown Management</span><span className="mt-0.5 block text-xs text-slate-500">Manage call types and reasons</span></span></button>}
                    {canReport && <button type="button" onClick={() => navigate('branches')} className="group mt-1 flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-3 text-left transition hover:border-teal-100 hover:bg-teal-50"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-100 text-teal-700"><Building2 className="h-4 w-4" /></span><span><span className="block text-sm font-semibold text-slate-800">Branch Management</span><span className="mt-0.5 block text-xs text-slate-500">Manage Branch Name values</span></span></button>}
                    {canReport && <button type="button" onClick={() => navigate('import')} className="group mt-1 flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-3 text-left transition hover:border-emerald-100 hover:bg-emerald-50"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700"><FileSpreadsheet className="h-4 w-4" /></span><span><span className="block text-sm font-semibold text-slate-800">Import Customers</span><span className="mt-0.5 block text-xs text-slate-500">Upload customer data from Excel</span></span></button>}
                    {canReport && <button type="button" onClick={() => navigate('export')} className="group mt-1 flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-3 text-left transition hover:border-emerald-100 hover:bg-emerald-50"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700"><Download className="h-4 w-4" /></span><span><span className="block text-sm font-semibold text-slate-800">Export Customers</span><span className="mt-0.5 block text-xs text-slate-500">Download customer data as Excel</span></span></button>}
                    {role === 'admin' && <button type="button" onClick={() => navigate('users')} className="group mt-1 flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-3 text-left transition hover:border-indigo-100 hover:bg-indigo-50"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700"><Users className="h-4 w-4" /></span><span><span className="block text-sm font-semibold text-slate-800">User Management</span><span className="mt-0.5 block text-xs text-slate-500">Manage accounts and access roles</span></span></button>}
                  </div>
                )}
              </div>
              <div className="flex max-w-40 items-center gap-1.5 px-2 text-xs font-medium text-teal-100 lg:mt-auto lg:max-w-full lg:border-t lg:border-teal-700 lg:px-3 lg:pt-4" title={userName}><UserCircle2 className="h-4 w-4 shrink-0" /><span className="truncate">{userName}</span></div>
              <button type="button" onClick={() => void onSignOut()} className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/15 lg:w-full lg:px-3 lg:py-3" title="Logout"><LogOut className="h-4 w-4" />Logout</button>
            </div>
            {mobileMenuOpen && (
              <div className="absolute right-0 top-12 z-20 w-64 rounded-2xl bg-white p-2 shadow-xl ring-1 ring-slate-200 lg:hidden">
                <div className="mb-1 flex items-center gap-2 rounded-xl bg-teal-50 px-4 py-3 text-sm font-semibold text-teal-900"><UserCircle2 className="h-4 w-4" /><span className="truncate">{userName}</span></div>
                <button type="button" onClick={() => navigate('dashboard')} className="flex w-full items-center gap-2 rounded-xl px-4 py-3 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50"><BarChart3 className="h-4 w-4 text-teal-700" />Dashboard</button>
                <button type="button" onClick={() => navigate('calls')} className="w-full rounded-xl px-4 py-3 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50">Home</button>
                <button type="button" onClick={() => navigate('history')} className="w-full rounded-xl px-4 py-3 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50">History</button>
                {canReport && <button type="button" onClick={() => navigate('report')} className="flex w-full items-center gap-2 rounded-xl px-4 py-3 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50"><FileSpreadsheet className="h-4 w-4 text-teal-700" />Report</button>}
                {canReport && <div className="my-1 border-t border-slate-100 pt-1"><p className="px-4 py-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">Settings</p><button type="button" onClick={() => navigate('options')} className="flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-3 text-left hover:border-teal-100 hover:bg-teal-50"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-100 text-amber-700"><ListFilter className="h-4 w-4" /></span><span><span className="block text-sm font-semibold text-slate-800">Dropdown Management</span><span className="block text-xs font-normal text-slate-500">Manage call types and reasons</span></span></button><button type="button" onClick={() => navigate('branches')} className="mt-1 flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-3 text-left hover:border-teal-100 hover:bg-teal-50"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-100 text-teal-700"><Building2 className="h-4 w-4" /></span><span><span className="block text-sm font-semibold text-slate-800">Branch Management</span><span className="block text-xs font-normal text-slate-500">Manage Branch Name values</span></span></button><button type="button" onClick={() => navigate('import')} className="mt-1 flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-3 text-left hover:border-emerald-100 hover:bg-emerald-50"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700"><FileSpreadsheet className="h-4 w-4" /></span><span><span className="block text-sm font-semibold text-slate-800">Import Customers</span><span className="block text-xs font-normal text-slate-500">Upload customer data from Excel</span></span></button><button type="button" onClick={() => navigate('export')} className="mt-1 flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-3 text-left hover:border-emerald-100 hover:bg-emerald-50"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700"><Download className="h-4 w-4" /></span><span><span className="block text-sm font-semibold text-slate-800">Export Customers</span><span className="block text-xs font-normal text-slate-500">Download customer data from Excel</span></span></button>{role === 'admin' && <button type="button" onClick={() => navigate('users')} className="mt-1 flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-3 text-left hover:border-indigo-100 hover:bg-indigo-50"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700"><Users className="h-4 w-4" /></span><span><span className="block text-sm font-semibold text-slate-800">User Management</span><span className="block text-xs font-normal text-slate-500">Manage accounts and access roles</span></span></button>}</div>}
                <button type="button" onClick={() => void onSignOut()} className="mt-1 flex w-full items-center gap-2 rounded-xl border-t border-slate-100 px-4 py-3 pt-4 text-left text-sm font-semibold text-rose-700 hover:bg-rose-50"><LogOut className="h-4 w-4" />Logout</button>
              </div>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1600px] px-5 py-10 sm:px-8">
        {(initialError || optionsError || branchesError) && (
          <div className="mb-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <p className="font-semibold">Some system functions are unavailable.</p>
            {initialError && <p className="mt-1">{initialError}</p>}
            {optionsError && <p className="mt-1">{optionsError}</p>}
            {branchesError && <p className="mt-1">{branchesError}</p>}
            <button type="button" onClick={() => void loadOptions()} className="mt-3 rounded-lg bg-rose-700 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-800">Retry</button>
          </div>
        )}
        {view === 'dashboard' ? (
          <Dashboard role={role} userId={userId} />
        ) : view === 'users' && role === 'admin' ? (
          <UserManagement onBack={() => setView('calls')} />
        ) : view === 'import' && canReport ? (
          <CustomerImport onBack={() => setView('calls')} onOpenHistory={() => setView('import-history')} onImportProgress={setImportProgress} isImporting={importProgress?.status === 'running'} userEmail={userEmail} userId={userId} />
        ) : view === 'import-history' && canReport ? (
          <CustomerImportHistory onBack={() => setView('import')} />
        ) : view === 'export' && canReport ? (
          <CustomerExport onBack={() => setView('calls')} onExportProgress={setExportProgress} isExporting={exportProgress?.status === 'running'} userEmail={userEmail} />
        ) : view === 'options' && canReport ? (
          <OptionManagement onBack={() => { void loadOptions(); setView('calls'); }} />
        ) : view === 'branches' && canReport ? (
          <BranchManagement onBack={() => { void loadBranches(); setView('calls'); }} />
        ) : view === 'history' ? (
          <CallHistory
            onBack={() => setView('calls')}
            callTypes={options.call_type}
            callReasons={options.call_reason}
            role={role}
            userId={userId}
          />
        ) : view === 'report' && canReport ? (
          <CallReport onBack={() => setView('calls')} />
        ) : (
          <>
        {savedMsg && (
          <div className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
            Call record saved successfully.
          </div>
        )}
        <section className="rounded-2xl bg-white p-7 shadow-sm ring-1 ring-slate-200 sm:p-9">
          <h2 className="text-base font-semibold text-slate-900">Customer Phone Number</h2>
          <form className="mt-4 flex flex-col gap-3 sm:flex-row" onSubmit={(event) => { event.preventDefault(); void handleLookup(); }}>
            <input className={inputCls + ' flex-1'} value={phone} onChange={(event) => handlePhoneInputChange(event.target.value)} disabled={lookupLoading} placeholder="Enter Phone No (e.g. 95057907 or 979556238)" inputMode="tel" />
            <button type="submit" disabled={lookupLoading} className="rounded-lg bg-teal-700 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-500/50 active:scale-[0.98] disabled:opacity-60">{lookupLoading ? 'Searching…' : 'Search'}</button>
          </form>
          {phoneError && <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{phoneError}</p>}
        </section>

        {lookupState !== 'idle' && (
          <section className="mt-6 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
            <div className="mb-5 flex flex-wrap items-center gap-2.5">
              <UserCircle2 className={`h-5 w-5 ${isNewCustomer ? 'text-amber-600' : 'text-teal-700'}`} />
              <h2 className="flex-1 text-base font-semibold text-slate-900">{isNewCustomer ? matchingCustomers.length > 0 ? 'Add another customer with this phone' : 'New customer' : customerId ? 'Selected customer' : 'Customers found for this phone'}</h2>
              {isNewCustomer && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">{matchingCustomers.length > 0 ? 'Fill in this new client’s details' : 'No existing profile found — fill in the details below'}</span>}
              {customerId && matchingCustomers.length > 1 && <button type="button" onClick={handleChooseDifferentCustomer} className="text-xs font-semibold text-teal-700 hover:text-teal-900">Choose a different client</button>}
              {isNewCustomer && matchingCustomers.length > 0 && <button type="button" onClick={handleBackToCustomerMatches} className="text-xs font-semibold text-teal-700 hover:text-teal-900">Back to matching clients</button>}
              <button type="button" onClick={handleBackToPhone} disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-100 px-3 py-2 text-xs font-semibold text-amber-900 shadow-sm hover:bg-amber-200 hover:shadow-md disabled:opacity-60"><ArrowLeft className="h-3.5 w-3.5" />Back to Phone Number</button>
            </div>

            {lookupState === 'found' && !customerId && (
              <div className="space-y-3">
                <p className="text-sm text-slate-600">Found {matchingCustomers.length} customer {matchingCustomers.length === 1 ? 'profile' : 'profiles'}. Select the correct client to continue.</p>
                <div className="grid gap-2">
                  {matchingCustomers.map((customer) => (
                    <button type="button" key={customer.id} onClick={() => handleSelectCustomer(customer)} className="flex w-full items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-teal-400 hover:bg-teal-50/60 focus:outline-none focus:ring-2 focus:ring-teal-500/40">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-slate-900">{customer.customer_name || 'Name not provided'}</span>
                        <span className="mt-1 block text-sm text-slate-600">Client ID: {customer.client_id || 'Not provided'}</span>
                        {customer.branch_name && <span className="mt-0.5 block text-xs text-slate-500">{customer.branch_name}</span>}
                      </span>
                      <span className="shrink-0 rounded-lg bg-teal-100 px-3 py-2 text-xs font-semibold text-teal-800">Select</span>
                    </button>
                  ))}
                </div>
                <button type="button" onClick={handleStartAdditionalCustomer} className="w-full rounded-xl border border-dashed border-teal-400 bg-teal-50/60 p-4 text-sm font-semibold text-teal-800 transition hover:bg-teal-100">+ Add another customer with this phone number</button>
              </div>
            )}

            {(isNewCustomer || Boolean(customerId)) && <>
            <CustomerForm mode={isNewCustomer ? 'new' : 'existing'} values={details} branches={branches} onChange={(field, value) => setDetails((current) => ({ ...current, [field]: value }))} />

            <div className="mt-8 grid grid-cols-1 gap-4 border-t border-slate-100 pt-6 sm:grid-cols-2 lg:grid-cols-3">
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
              <div className="relative">
                <label className={labelCls}>Customer Type</label>
                <select className={selectCls} value={customerType} onChange={(event) => setCustomerType(event.target.value as 'Old' | 'New')}>
                  <option value="Old">Old</option>
                  <option value="New">New</option>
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
              <input className={inputCls + ' bg-slate-50'} value={userEmail} readOnly aria-readonly="true" />
            </div>

            {saveError && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">{saveError}</div>}

            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <button type="button" disabled={saving} onClick={() => void handleSave()} className="rounded-lg bg-teal-700 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-500/50 active:scale-[0.98] disabled:opacity-60">{saving ? 'Saving...' : 'Save Call'}</button>
            </div>
            <PhoneCallHistory phone={phone} />
            </>}
          </section>
        )}
          </>
        )}
      </main>
      {importProgress && (
        <aside className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-lg rounded-2xl bg-white p-4 shadow-2xl ring-1 ring-slate-200 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[28rem]" role="status" aria-live="polite">
          <div className="flex items-start gap-3">
            <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${importProgress.status === 'failed' ? 'bg-rose-100 text-rose-700' : 'bg-teal-100 text-teal-700'}`}><ClipboardList className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-900">{importProgress.status === 'running' ? importProgress.phase === 'staging' ? 'Saving import data' : 'Customer import in progress' : importProgress.status === 'completed' ? 'Customer import complete' : 'Customer import stopped'}</p>
              <p className="truncate text-xs text-slate-500" title={importProgress.fileName}>{importProgress.fileName}</p>
            </div>
            {importProgress.status !== 'running' && <button type="button" onClick={() => { dismissedImportJobs.current.add(importProgress.jobId); setImportProgress(null); }} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Dismiss import status"><X className="h-4 w-4" /></button>}
          </div>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Customer import progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={importPercent}>
            <div className={`h-full rounded-full transition-all duration-300 ${importProgress.status === 'failed' ? 'bg-rose-500' : 'bg-teal-600'}`} style={{ width: `${importPercent}%` }} />
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-600"><span>{importProgress.phase === 'staging' ? `Saving rows: ${importProgress.stagedRows.toLocaleString()} / ${importProgress.totalRows.toLocaleString()}` : `${importProgress.importedRows.toLocaleString()} / ${importProgress.totalRows.toLocaleString()} rows imported`}</span><span className="font-semibold">{importProgress.status === 'failed' ? `${importPercent}% · stopped` : `${importPercent}%`}</span></div>
          {importProgress.error && <p className="mt-2 text-xs text-rose-700">{importProgress.error}</p>}
        </aside>
      )}
      {exportProgress && (
        <aside className={`fixed inset-x-3 z-50 mx-auto max-w-lg rounded-2xl bg-white p-4 shadow-2xl ring-1 ring-slate-200 ${importProgress ? 'bottom-36 sm:bottom-36' : 'bottom-3 sm:bottom-5'} sm:inset-x-auto sm:right-5 sm:w-[28rem]`} role="status" aria-live="polite">
          <div className="flex items-start gap-3">
            <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${exportProgress.status === 'failed' ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}><Download className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-900">{exportProgress.status === 'running' ? 'Saving customer export snapshot' : exportProgress.status === 'completed' ? 'Customer export complete' : 'Customer export stopped'}</p>
              <p className="truncate text-xs text-slate-500" title={exportProgress.fileName}>{exportProgress.fileName}</p>
            </div>
            {exportProgress.status === 'completed' && <button type="button" onClick={() => void downloadCompletedExport()} disabled={exportDownloadLoading} className="rounded-lg border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60">{exportDownloadLoading ? 'Preparing…' : 'Download Excel'}</button>}
            {exportProgress.status !== 'running' && <button type="button" onClick={() => { dismissedExportJobs.current.add(exportProgress.jobId); setExportProgress(null); }} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Dismiss export status"><X className="h-4 w-4" /></button>}
          </div>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Customer export progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={exportPercent}>
            <div className={`h-full rounded-full transition-all duration-300 ${exportProgress.status === 'failed' ? 'bg-rose-500' : 'bg-emerald-600'}`} style={{ width: `${exportPercent}%` }} />
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-600"><span>{exportProgress.status === 'completed' ? `${exportProgress.exportedRows.toLocaleString()} rows ready to download` : `${exportProgress.exportedRows.toLocaleString()} / ${(exportProgress.totalRows ?? 0).toLocaleString()} rows saved`}</span><span className="font-semibold">{exportProgress.status === 'failed' ? `${exportPercent}% · stopped` : `${exportPercent}%`}</span></div>
          {exportProgress.error && <p className="mt-2 text-xs text-rose-700">{exportProgress.error}</p>}
        </aside>
      )}
    </div>
  );
}
