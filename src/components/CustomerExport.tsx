import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Download, FileSpreadsheet, RefreshCw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { downloadCustomerExport } from '@/lib/customerExport';

export type ExportProgressStatus = 'running' | 'completed' | 'failed';
export type ExportProgressPhase = 'fetching' | 'building';

export interface ExportProgress {
  jobId: string;
  status: ExportProgressStatus;
  phase: ExportProgressPhase;
  fileName: string;
  totalRows: number | null;
  exportedRows: number;
  error: string | null;
  createdAt: string;
}

type ExportJobRow = {
  id: string;
  file_name: string;
  total_rows: number;
  exported_rows: number;
  status: ExportProgressStatus;
  error_message: string | null;
  created_at: string;
};

function toProgress(job: ExportJobRow): ExportProgress {
  return {
    jobId: job.id,
    status: job.status,
    phase: job.status === 'completed' ? 'building' : 'fetching',
    fileName: job.file_name,
    totalRows: Number(job.total_rows),
    exportedRows: Number(job.exported_rows),
    error: job.error_message,
    createdAt: job.created_at,
  };
}

export default function CustomerExport({ onBack, onExportProgress, isExporting, userEmail }: {
  onBack: () => void;
  onExportProgress: (progress: ExportProgress) => void;
  isExporting: boolean;
  userEmail: string;
}) {
  const [jobs, setJobs] = useState<ExportJobRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const currentJobId = useRef<string | null>(null);
  const autoDownloadId = useRef<string | null>(null);
  const autoDownloadedId = useRef<string | null>(null);

  const loadJobs = useCallback(async () => {
    const { data, error: queryError } = await supabase
      .from('customer_export_jobs')
      .select('id, file_name, total_rows, exported_rows, status, error_message, created_at')
      .order('created_at', { ascending: false })
      .limit(20);

    if (queryError) {
      setError(`Could not load export jobs. Apply the latest Supabase migration and check database permissions. ${queryError.message}`);
      return;
    }

    const nextJobs = (data ?? []) as ExportJobRow[];
    setJobs(nextJobs);
    setError(null);
    const current = nextJobs.find((job) => job.id === currentJobId.current)
      ?? nextJobs.find((job) => job.status === 'running');
    if (current) onExportProgress(toProgress(current));

    const readyToAutoDownload = nextJobs.find((job) => job.id === autoDownloadId.current && job.status === 'completed');
    if (readyToAutoDownload && autoDownloadedId.current !== readyToAutoDownload.id) {
      autoDownloadedId.current = readyToAutoDownload.id;
      setDownloadingId(readyToAutoDownload.id);
      try {
        await downloadCustomerExport(readyToAutoDownload.id, readyToAutoDownload.file_name);
        setMessage(`${Number(readyToAutoDownload.exported_rows).toLocaleString()} customer records exported to Excel.`);
      } catch (downloadError) {
        setError(downloadError instanceof Error ? downloadError.message : 'Could not prepare the Excel file.');
      } finally {
        setDownloadingId(null);
      }
    }
  }, [onExportProgress]);

  function refreshJobs() {
    setLoading(true);
    void loadJobs().finally(() => setLoading(false));
  }

  useEffect(() => {
    void loadJobs();
    const interval = window.setInterval(() => void loadJobs(), 5000);
    return () => window.clearInterval(interval);
  }, [loadJobs]);

  async function startExport() {
    if (creating || isExporting) return;
    setCreating(true);
    setMessage(null);
    setError(null);
    const fileName = `customer-data-${new Date().toISOString().slice(0, 10)}.xlsx`;
    const { data, error: createError } = await supabase.rpc('create_customer_export_job', {
      p_file_name: fileName,
      p_user_email: userEmail || null,
    });
    if (createError || !data) {
      setError(`Could not start the durable export. Apply the latest Supabase migration and check database permissions. ${createError?.message ?? ''}`.trim());
      setCreating(false);
      return;
    }

    const created = data as { id: string; file_name: string; total_rows: number; exported_rows: number; status: ExportProgressStatus; created_at: string };
    currentJobId.current = created.id;
    autoDownloadId.current = created.id;
    onExportProgress(toProgress({
      id: created.id,
      file_name: created.file_name,
      total_rows: Number(created.total_rows),
      exported_rows: Number(created.exported_rows),
      status: created.status,
      error_message: null,
      created_at: created.created_at,
    }));
    setMessage('Export job saved. It will keep running if you change pages, switch tabs, or reload. The Excel download will be ready when processing finishes.');
    await loadJobs();
    setCreating(false);
  }

  async function downloadJob(job: ExportJobRow) {
    if (job.status !== 'completed' || downloadingId) return;
    setDownloadingId(job.id);
    setError(null);
    setMessage(null);
    try {
      const count = await downloadCustomerExport(job.id, job.file_name);
      setMessage(`${count.toLocaleString()} customer records exported to Excel.`);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'Could not prepare the Excel file.');
    } finally {
      setDownloadingId(null);
    }
  }

  const progressJob = jobs.find((job) => job.id === currentJobId.current)
    ?? jobs.find((job) => job.status === 'running');
  const progressPercent = progressJob
    ? progressJob.status === 'completed'
      ? 100
      : progressJob.total_rows > 0
        ? Math.min(99, Math.floor((progressJob.exported_rows / progressJob.total_rows) * 100))
        : 0
    : 0;

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <div className="mb-6 flex items-center gap-3">
        <button type="button" onClick={onBack} className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50" title="Back"><ArrowLeft className="h-4 w-4" /></button>
        <div className="flex-1"><h2 className="text-base font-semibold text-slate-900">Export Customer Data</h2><p className="text-sm text-slate-500">Prepare and download a saved Excel snapshot of customer records.</p></div>
        <button type="button" onClick={refreshJobs} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60" title="Refresh export jobs"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></button>
      </div>
      {message && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">{message}</div>}
      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">{error}</div>}
      <div className="rounded-xl border border-dashed border-emerald-300 bg-emerald-50/50 p-6 text-center">
        <FileSpreadsheet className="mx-auto h-10 w-10 text-emerald-700" />
        <h3 className="mt-3 font-semibold text-slate-900">Export the customer database</h3>
        <p className="mx-auto mt-1 max-w-lg text-sm text-slate-500">The database saves export progress and a snapshot. You can return after a reload or from another tab and download the completed file.</p>
        <button type="button" onClick={() => void startExport()} disabled={creating || isExporting} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"><Download className="h-4 w-4" />{creating || isExporting ? 'Exporting…' : 'Export Customer Data'}</button>
      </div>
      {progressJob?.status === 'running' && <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4"><div className="flex items-center justify-between gap-3"><p className="text-sm font-semibold text-emerald-950">{progressJob.file_name}</p><p className="text-sm font-bold text-emerald-800">{progressPercent}%</p></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-white"><div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${progressPercent}%` }} /></div><p className="mt-2 text-xs text-emerald-800">{Number(progressJob.exported_rows).toLocaleString()} / {Number(progressJob.total_rows).toLocaleString()} rows saved. Processing continues on the server.</p></div>}
      <div className="mt-6">
        <h3 className="font-semibold text-slate-900">Export jobs</h3>
        {jobs.length === 0 ? <p className="mt-3 rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">No export jobs yet.</p> : <div className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">{jobs.map((job) => <div key={job.id} className="flex flex-wrap items-center gap-3 p-4"><div className="min-w-0 flex-1"><p className="break-all text-sm font-semibold text-slate-800">{job.file_name}</p><p className="mt-1 text-xs text-slate-500">{Number(job.exported_rows).toLocaleString()} / {Number(job.total_rows).toLocaleString()} rows · {new Date(job.created_at).toLocaleString()}</p>{job.error_message && <p className="mt-1 text-xs text-rose-700">{job.error_message}</p>}</div><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${job.status === 'completed' ? 'bg-emerald-100 text-emerald-800' : job.status === 'failed' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>{job.status === 'running' ? 'In progress' : job.status === 'completed' ? 'Completed' : 'Failed'}</span>{job.status === 'completed' && <button type="button" onClick={() => void downloadJob(job)} disabled={downloadingId !== null} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60"><Download className="h-3.5 w-3.5" />{downloadingId === job.id ? 'Preparing…' : 'Download Excel'}</button>}</div>)}</div>}
      </div>
      <div className="mt-5 rounded-xl border border-slate-200 p-4"><h3 className="font-semibold text-slate-900">Excel columns</h3><p className="mt-1 text-sm text-slate-500">Customer Ph No, Customer Name, Client, NRC, Adress, Branch Name, Branch Type, Village. Phone numbers are exported in the canonical format.</p></div>
    </section>
  );
}
