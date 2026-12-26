import React from 'react';

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    'Synced':'bg-green-100 text-green-800','Pending Sync':'bg-amber-100 text-amber-800','Conflict':'bg-orange-100 text-orange-800',
    'Accepted':'bg-green-100 text-green-800','Paid':'bg-emerald-100 text-emerald-800','Released':'bg-green-100 text-green-800','Completed':'bg-green-100 text-green-800','Delivered':'bg-green-100 text-green-800','Done':'bg-green-100 text-green-800','OK':'bg-green-100 text-green-800','Running':'bg-blue-100 text-blue-800','In Progress':'bg-blue-100 text-blue-800','Dispatched':'bg-blue-100 text-blue-800','Approved':'bg-indigo-100 text-indigo-800','Scheduled':'bg-indigo-100 text-indigo-800',
    'Pending':'bg-amber-100 text-amber-800','Pending QC':'bg-amber-100 text-amber-800','Planned':'bg-slate-100 text-slate-700','Open':'bg-amber-100 text-amber-800','Low':'bg-amber-100 text-amber-800','Near Expiry':'bg-orange-100 text-orange-800',
    'Held':'bg-red-100 text-red-800','Rejected':'bg-red-100 text-red-800','Overdue':'bg-red-100 text-red-800','High':'bg-red-100 text-red-800','Breakdown':'bg-red-100 text-red-800','Out':'bg-red-100 text-red-800',
    'Medium':'bg-amber-100 text-amber-800','PM':'bg-sky-100 text-sky-800','Corrective':'bg-purple-100 text-purple-800','Inspection':'bg-cyan-100 text-cyan-800',
    'Changeover':'bg-violet-100 text-violet-800','CIP/Sanitation':'bg-teal-100 text-teal-800','Material Shortage':'bg-orange-100 text-orange-800','Quality Hold':'bg-rose-100 text-rose-800','Utility':'bg-slate-100 text-slate-700','No Demand':'bg-slate-100 text-slate-700','Other':'bg-slate-100 text-slate-700',
    'Daily':'bg-green-100 text-green-800','Weekly':'bg-sky-100 text-sky-800','Monthly':'bg-indigo-100 text-indigo-800','Quarterly':'bg-purple-100 text-purple-800',
    'Partial':'bg-orange-100 text-orange-800','Returned':'bg-red-100 text-red-800','Cash':'bg-emerald-100 text-emerald-800','Credit':'bg-indigo-100 text-indigo-800',
    'Mobile Money':'bg-sky-100 text-sky-800','Pending Approval':'bg-amber-100 text-amber-800','Sent':'bg-green-100 text-green-800','Failed':'bg-red-100 text-red-800',
    'Active':'bg-green-100 text-green-800','Inactive':'bg-slate-100 text-slate-700',
  };
  return <span className={`badge ${map[status] || 'bg-slate-100 text-slate-700'}`}>{status}</span>;
}

export function StatCard({ label, value, change, tone }: { label: string; value: string; change: string; tone: 'good'|'warn'|'bad'|'neutral' }) {
  const toneMap = { good: 'text-green-700', warn: 'text-amber-700', bad: 'text-red-700', neutral: 'text-slate-600' };
  const bar = { good:'bg-green-500', warn:'bg-amber-500', bad:'bg-red-500', neutral:'bg-slate-400' };
  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm text-slate-500 font-medium">{label}</p>
        <span className={`w-2 h-2 rounded-full mt-1.5 ${bar[tone]}`}></span>
      </div>
      <p className="mt-2 text-2xl font-bold text-slate-800">{value}</p>
      <p className={`mt-1 text-xs font-medium ${toneMap[tone]}`}>{change}</p>
    </div>
  );
}

export function PageHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="mb-4">
      <h2 className="text-lg font-semibold text-slate-800">{title}</h2>
      {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
    </div>
  );
}

export function ProgressBar({ value, max, color='bg-amber-600' }: { value: number; max: number; color?: string }) {
  const pct = Math.min(100, Math.round((value/max)*100));
  return (
    <div className="w-full bg-slate-100 rounded-full h-2">
      <div className={`${color} h-2 rounded-full`} style={{width:`${pct}%`}}></div>
    </div>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: ()=>void; title: string; children: React.ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <h3 className="font-semibold text-slate-800">{title}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 text-xl leading-none">&times;</button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
