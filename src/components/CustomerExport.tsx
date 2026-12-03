import { useState } from 'react';
import { ArrowLeft, Download, FileSpreadsheet } from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase } from '@/lib/supabase';

type CustomerRow = {
  phone: string;
  customer_name: string;
  client_id: string;
  nrc_no: string;
  detail_address: string;
  village: string;
  branch_name: string;
  branch_type: string;
};

const exportFields = ['Customer Ph No', 'Customer Name', 'Client', 'NRC', 'Adress', 'Branch Name', 'Branch Type', 'Village'];

export default function CustomerExport({ onBack }: { onBack: () => void }) {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function exportCustomers() {
    setLoading(true);
    setMessage(null);
    setError(null);
    const allCustomers: CustomerRow[] = [];
    for (let start = 0; ; start += 1000) {
      const { data, error: queryError } = await supabase
        .from('customers')
        .select('phone, customer_name, client_id, nrc_no, detail_address, village, branch_name, branch_type')
        .order('phone')
        .range(start, start + 999);
      if (queryError) {
        setError(`Could not export customer data. ${queryError.message}`);
        setLoading(false);
        return;
      }
      allCustomers.push(...((data ?? []) as CustomerRow[]));
      if (!data || data.length < 1000) break;
    }
    const exportRows = allCustomers.map((row) => ({
      'Customer Ph No': row.phone,
      'Customer Name': row.customer_name,
      Client: row.client_id,
      NRC: row.nrc_no,
      Adress: row.detail_address,
      'Branch Name': row.branch_name,
      'Branch Type': row.branch_type,
      Village: row.village,
    }));
    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    worksheet['!cols'] = exportFields.map(() => ({ wch: 22 }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Customers');
    XLSX.writeFile(workbook, `customer-data-${new Date().toISOString().slice(0, 10)}.xlsx`);
    setLoading(false);
    setMessage(`${allCustomers.length} customer record${allCustomers.length === 1 ? '' : 's'} exported to Excel.`);
  }

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-8">
      <div className="mb-6 flex items-center gap-3">
        <button type="button" onClick={onBack} className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50" title="Back"><ArrowLeft className="h-4 w-4" /></button>
        <div><h2 className="text-base font-semibold text-slate-900">Export Customer Data</h2><p className="text-sm text-slate-500">Download all customer records as an Excel file for editing or backup.</p></div>
      </div>
      {message && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">{message}</div>}
      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">{error}</div>}
      <div className="rounded-xl border border-dashed border-emerald-300 bg-emerald-50/50 p-6 text-center">
        <FileSpreadsheet className="mx-auto h-10 w-10 text-emerald-700" />
        <h3 className="mt-3 font-semibold text-slate-900">Export the customer database</h3>
        <p className="mx-auto mt-1 max-w-lg text-sm text-slate-500">The Excel file uses the same columns as the customer import format, so you can edit it and import it again later.</p>
        <button type="button" onClick={() => void exportCustomers()} disabled={loading} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"><Download className="h-4 w-4" />{loading ? 'Exporting...' : 'Export Customer Data'}</button>
      </div>
      <div className="mt-5 rounded-xl border border-slate-200 p-4"><h3 className="font-semibold text-slate-900">Excel columns</h3><p className="mt-1 text-sm text-slate-500">Customer Ph No, Customer Name, Client, NRC, Adress, Branch Name, Village. Phone numbers are exported in the canonical 9-digit format, such as 979556238.</p></div>
    </section>
  );
}
