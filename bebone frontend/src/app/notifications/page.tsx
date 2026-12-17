"use client";
import AppShell from "@/components/AppShell";
import { StatusBadge } from "@/components/Ui";
import { useDB, addAudit } from "@/lib/store";

const TYPE_ICON: Record<string, string> = { downtime: "⚙", qa: "✓", stock: "▤", sync: "↻", payout: "₿", default: "●" };

export default function NotificationsPage() {
  const { db, update } = useDB();

  const clearAll = () => update(d => {
    d.alerts = [];
    addAudit(d, "CLEAR", "Alerts", "All notifications cleared");
  });

  const dismissAlert = (id: string) => update(d => {
    d.alerts = d.alerts.filter(a => a.id !== id);
  });

  const syncNow = () => update(d => {
    d.syncQueue = d.syncQueue.map(s => s.status === "Pending Sync" ? { ...s, status: "Synced" as const } : s);
    addAudit(d, "SYNC", "SyncQueue", "Manual sync completed for pending records");
    d.alerts.unshift({ id: `A-${Date.now()}`, type: "sync", message: "Pending offline records synced successfully.", time: "Just now", severity: "low" });
  });

  const markConflict = (id: string) => update(d => {
    const s = d.syncQueue.find(x => x.id === id);
    if (s) { s.status = s.status === "Conflict" ? "Synced" : "Conflict"; addAudit(d, "SYNC_CONFLICT", `Sync ${id}`, `Marked as ${s.status}`); }
  });

  const high = db.alerts.filter(a => a.severity === "high").length;
  const medium = db.alerts.filter(a => a.severity === "medium").length;
  const pending = db.syncQueue.filter(s => s.status === "Pending Sync").length;

  return (
    <AppShell title="Notifications" action={
      db.alerts.length > 0
        ? <button className="btn-ghost text-sm" onClick={clearAll}>Clear all</button>
        : undefined
    }>
      {/* Summary strip */}
      <div className="flex flex-wrap gap-3 mb-5">
        <div className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium ${high > 0 ? "bg-red-50 text-red-700 border border-red-200" : "bg-slate-100 text-slate-500"}`}>
          <span className="w-2 h-2 rounded-full bg-red-500"></span>{high} high priority
        </div>
        <div className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium ${medium > 0 ? "bg-amber-50 text-amber-700 border border-amber-200" : "bg-slate-100 text-slate-500"}`}>
          <span className="w-2 h-2 rounded-full bg-amber-500"></span>{medium} medium
        </div>
        <div className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium ${pending > 0 ? "bg-blue-50 text-blue-700 border border-blue-200" : "bg-slate-100 text-slate-500"}`}>
          <span className="w-2 h-2 rounded-full bg-blue-500"></span>{pending} pending sync
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Alerts */}
        <div className="card">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-slate-800">Alerts & Exceptions</h3>
              <p className="text-xs text-slate-500">Downtime, stock, QA, payouts, expiry, sync events</p>
            </div>
            {high > 0 && <span className="badge bg-red-100 text-red-700">{high} high</span>}
          </div>
          <div className="divide-y divide-slate-100 max-h-[560px] overflow-y-auto">
            {db.alerts.map(a => (
              <div key={a.id} className="flex gap-3 px-4 py-3 hover:bg-slate-50 group">
                <span className="mt-1 text-base flex-shrink-0">{TYPE_ICON[a.type] || TYPE_ICON.default}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-slate-700 leading-snug">{a.message}</p>
                  <div className="flex gap-2 mt-1 text-[11px] text-slate-400">
                    <span className="uppercase font-medium">{a.type}</span>
                    <span>·</span>
                    <span>{a.time}</span>
                    <span className={`font-semibold ${a.severity === "high" ? "text-red-600" : a.severity === "medium" ? "text-amber-600" : "text-slate-400"}`}>{a.severity}</span>
                  </div>
                </div>
                <button onClick={() => dismissAlert(a.id)} className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-slate-600 text-lg leading-none flex-shrink-0 transition-opacity" aria-label="Dismiss">×</button>
              </div>
            ))}
            {!db.alerts.length && (
              <div className="px-4 py-12 text-center">
                <p className="text-2xl mb-2">🔔</p>
                <p className="text-sm font-medium text-slate-600">All clear</p>
                <p className="text-xs text-slate-400 mt-1">No alerts or exceptions right now.</p>
              </div>
            )}
          </div>
        </div>

        {/* Sync Queue */}
        <div className="card">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold text-slate-800">Offline Sync Queue</h3>
              <p className="text-xs text-slate-500">Offline queue with idempotency & conflict handling</p>
            </div>
            <button className="btn-primary text-xs" onClick={syncNow}>Sync Now</button>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>ID</th><th>Type</th><th>Summary</th><th>Status</th><th className="hidden md:table-cell">Created</th><th>Action</th></tr></thead>
              <tbody>
                {db.syncQueue.map(s => (
                  <tr key={s.id}>
                    <td className="font-mono text-xs">{s.id}</td>
                    <td>{s.type}</td>
                    <td className="whitespace-normal min-w-[160px] max-w-[240px]">{s.summary}</td>
                    <td><StatusBadge status={s.status} /></td>
                    <td className="hidden md:table-cell text-xs">{s.createdAt}</td>
                    <td><button className="text-xs text-amber-700 font-semibold" onClick={() => markConflict(s.id)}>{s.status === "Conflict" ? "Resolve" : "Flag"}</button></td>
                  </tr>
                ))}
                {!db.syncQueue.length && <tr><td colSpan={6} className="text-center text-slate-500 py-8">No sync items.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
