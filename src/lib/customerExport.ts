import * as XLSX from 'xlsx';
import { supabase } from '@/lib/supabase';

type ExportCustomerRow = {
  phone: string;
  customer_name: string | null;
  client_id: string | null;
  nrc_no: string | null;
  detail_address: string | null;
  village: string | null;
  branch_name: string | null;
  branch_type: string | null;
};

const exportFields = ['Customer Ph No', 'Customer Name', 'Client', 'NRC', 'Adress', 'Branch Name', 'Branch Type', 'Village'];

export async function downloadCustomerExport(jobId: string, fileName: string) {
  const pageSize = 1000;
  const allRows: ExportCustomerRow[] = [];
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await supabase
      .from('customer_export_job_rows')
      .select('phone, customer_name, client_id, nrc_no, detail_address, village, branch_name, branch_type')
      .eq('job_id', jobId)
      .order('row_number')
      .range(start, start + pageSize - 1);
    if (error) throw new Error(`Could not read the saved export file. ${error.message}`);
    const page = (data ?? []) as ExportCustomerRow[];
    allRows.push(...page);
    if (page.length < pageSize) break;
  }

  const exportRows = allRows.map((row) => ({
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
  XLSX.writeFile(workbook, fileName);
  return allRows.length;
}
