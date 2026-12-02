import { IdCard, FileText, MapPin, Home, Building2, UserRound } from 'lucide-react';

interface CustomerFormProps {
  mode: 'new' | 'existing';
  values: {
    customer_name: string;
    client_id: string;
    nrc_no: string;
    detail_address: string;
    village: string;
    branch_name: string;
  };
  onChange: (field: string, value: string) => void;
}

const labelCls = 'block text-sm font-medium text-slate-700 mb-1.5';
const inputCls =
  'w-full rounded-lg border border-slate-300 bg-white px-3.5 py-3 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500 transition disabled:bg-slate-50 disabled:text-slate-500';

export default function CustomerForm({ mode, values, onChange }: CustomerFormProps) {
  return (
    <div className="space-y-4">
      <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
        {mode === 'existing' ? 'Customer details (loaded from history)' : 'Customer information'}
      </span>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelCls}>
            <UserRound className="inline h-3.5 w-3.5 mr-1 text-slate-400" />
            Customer Name
          </label>
          <input
            className={inputCls}
            value={values.customer_name}
            onChange={(e) => onChange('customer_name', e.target.value)}
            placeholder="Enter customer name"
          />
        </div>
        <div>
          <label className={labelCls}>
            <IdCard className="inline h-3.5 w-3.5 mr-1 text-slate-400" />
            Client ID
          </label>
          <input
            className={inputCls}
            value={values.client_id}
            onChange={(e) => onChange('client_id', e.target.value)}
            placeholder="Enter client ID"
          />
        </div>
        <div>
          <label className={labelCls}>
            <FileText className="inline h-3.5 w-3.5 mr-1 text-slate-400" />
            NRC No
          </label>
          <input
            className={inputCls}
            value={values.nrc_no}
            onChange={(e) => onChange('nrc_no', e.target.value)}
            placeholder="e.g. 12/AB(C)123456"
          />
        </div>
        <div>
          <label className={labelCls}>
            <Building2 className="inline h-3.5 w-3.5 mr-1 text-slate-400" />
            Branch Name
          </label>
          <input
            className={inputCls}
            value={values.branch_name}
            onChange={(e) => onChange('branch_name', e.target.value)}
            placeholder="Enter branch name"
          />
        </div>
        <div>
          <label className={labelCls}>
            <MapPin className="inline h-3.5 w-3.5 mr-1 text-slate-400" />
            Village
          </label>
          <input
            className={inputCls}
            value={values.village}
            onChange={(e) => onChange('village', e.target.value)}
            placeholder="Enter village"
          />
        </div>
        <div>
          <label className={labelCls}>
            <Home className="inline h-3.5 w-3.5 mr-1 text-slate-400" />
            Detail Address
          </label>
          <input
            className={inputCls}
            value={values.detail_address}
            onChange={(e) => onChange('detail_address', e.target.value)}
            placeholder="Enter detail address"
          />
        </div>
      </div>
    </div>
  );
}
