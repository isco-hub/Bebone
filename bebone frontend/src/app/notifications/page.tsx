"use client";
import { useMemo, useState } from "react";
import AppShell from "@/components/AppShell";
import { StatusBadge, Modal } from "@/components/Ui";
import { useDB, addAudit, markAlertRead, archiveAlert, flushSyncQueue } from "@/lib/store";
import type { Alert } from "@/lib/types";

// ── helpers ───────────────────────────────────────────────────────────────────

const TYPE_ICON: Record<Alert["type"] | "default", string> = {
  downtime: "⚙",
  qa: "✓",
  stock: "▤",
  sync: "↻",
  payout: "₿",
  expiry: "⏱",
  default: "●",
};

const MODULE_HREF: Record<string, string> = {
  production: "/production",
  maintenance: "/maintenance",
  qa: "/qa",
  inventory: "/inventory",
  sales: "/sales",
  intake: "/intake",
};

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000) return "Just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(iso).toLocaleDateString();
}

const PAGE = 20;

type SeverityFilter = "all" | "high" | "medium" | "low";
type TypeFilter = Alert["type"] | "all";

// ── component ─────────────────────────────────────────────────────────────────

export default function NotificationsPage() {
  const { db, update, refresh } = useDB();

  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [readFilter, setReadFilter] = useState<"all" | "unread">("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [confirmClear, setConfirmClear] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);

  // ── derived alert data ────────────────────────────────────────────────────
  const alerts = db.alerts ?? [];
  const syncQueue = db.syncQueue ?? [];

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return alerts.filter(a => {
      if (severityFilter !== "all" && a.severity !== severityFilter) return false;
      if (typeFilter !== "all" && a.type !== typeFilter) return false;
      if (readFilter === "unread" && a.readAt) return false;
      if (q && !a.message.toLowerCase().includes(q) && !a.type.includes(q)) return false;
      return true;
    });
  }, [alerts, severityFilter, typeFilter, readFilter, search]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const paged = filtered.slice((page - 1) * PAGE, page * PAGE);

  const unreadCount = alerts.filter(a => !a.readAt).length;
  const highCount = alerts.filter(a => a.severity === "high" && !a.readAt).length;
  const mediumCount = alerts.filter(a => a.severity === "medium" && !a.readAt).length;
  const pendingSync = syncQueue.filter(s => s.status === "Pending Sync").length;
  const conflictCount = syncQueue.filter(s => s.status === "Conflict").length;

  // ── handlers ──────────────────────────────────────────────────────────────

  const dismiss = (id: string) => update(d => { archiveAlert(d, id); });

  const markRead = (id: string) => update(d => { markAlertRead(d, id); });

  const markAllRead = () => update(d => {
    d.alerts.forEach(a => { if (!a.readAt) a.readAt = new Date().toISOString(); });
    addAudit(d, "MARK_READ", "Alerts", "All alerts marked as read");
  });

  const clearAll = () => {
    update(d => {
      d.alerts = [];
      addAudit(d, "CLEAR", "Alerts", "All notifications cleared");
    });
    setConfirmClear(false);
  };

  const syncNow = async () => {
    setSyncingNow(true);
    try {
      await flushSyncQueue();
      update(d => {
        d.syncQueue = d.syncQueue.map(s =>
          s.status === "Pending Sync" ? { ...s, status: "Synced" as const } : s
        );
        addAudit(d, "SYNC", "SyncQueue", "Manual sync completed for pending records");
        d.alerts.unshift({
          id: `A-${Date.now()}`,
          type: "sync",
          message: `${pendingSync} pending offline record(s) synced successfully.`,
          time: new Date().toISOString(),
          severity: "low",
          sourceModule: "sync",
        });
      });
      await refresh();
    } finally {
      setSyncingNow(false);
    }
  };

  const markConflict = (id: string) => update(d => {
    const s = d.syncQueue.find(x => x.id === id);
    if (!s) return;
    s.status = s.status === "Conflict" ? "Synced" : "Conflict";
    addAudit(d, "SYNC_CONFLICT", `Sync ${id}`, `Marked as ${s.status}`);
  });

  const retrySync = (id: string) => update(d => {
    const s = d.syncQueue.find(x => x.id === id);
    if (s && s.status === "Pending Sync") s.status = "Synced";
    addAudit(d, "SYNC_RETRY", `Sync ${id}`, "Manually retried");
  });

  return (
    <AppShell
      title="Notifications"
      action={
        <div className="flex gap-2">
          {unreadCount > 0 && (
            <button className="btn-ghost text-sm" onClick={markAllRead}>
              Mark all read
            </button>
          )}
          {alerts.length > 0 && (
            <button className="btn-ghost text-sm text-red-600" onClick={() => setConfirmClear(true)}>
              Clear all
            </button>
          )}
        </div>
      }
    >
      {/* ── Summary strip ── */}
      <div className="flex flex-wrap gap-3 mb-5">
        {[
          { label: `${highCount} high priority`, dot: "bg-red-500", active: highCount > 0, bg: "bg-red-50 text-red-700 border-red-200" },
          { label: `${mediumCount} medium`, dot: "bg-amber-500", active: mediumCount > 0, bg: "bg-amber-50 text-amber-700 border-amber-200" },
          { label: `${unreadCount} unread`, dot: "bg-blue-500", active: unreadCount > 0, bg: "bg-blue-50 text-blue-700 border-blue-200" },
          { label: `${pendingSync} pending sync`, dot: "bg-violet-500", active: pendingSync > 0, bg: "bg-violet-50 text-violet-700 border-violet-200" },
          ...(conflictCount > 0 ? [{ label: `${conflictCount} conflict`, dot: "bg-orange-500", active: true, bg: "bg-orange-50 text-orange-700 border-orange-200" }] : []),
        ].map(({ label, dot, active, bg }) => (
          <div key={label} className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium border ${active ? bg : "bg-slate-100 text-slate-500 border-transparent"}`}>
            <span className={`w-2 h-2 rounded-full ${dot}`} />
            {label}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* ── Alerts panel ── */}
        <div className="card flex flex-col">
          <div className="p-4 border-b border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="font-semibold text-slate-800">Alerts & Exceptions</h3>
                <p className="text-xs text-slate-500">{filtered.length} of {alerts.length} alerts</p>
              </div>
              {highCount > 0 && <span className="badge bg-red-100 text-red-700">{highCount} high</span>}
            </div>

            {/* Filters */}
            <div className="flex flex-wrap gap-2">
              <input
                type="search"
                placeholder="Search alerts…"
                value={search}
                onChange={e => { setSearch(e.target.value); setPage(1); }}
                className="input text-xs flex-1 min-w-[140px]"
              />
              <select
                className="input text-xs !w-auto"
                value={severityFilter}
                onChange={e => { setSeverityFilter(e.target.value as SeverityFilter); setPage(1); }}
              >
                <option value="all">All severity</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
              <select
                className="input text-xs !w-auto"
                value={typeFilter}
                onChange={e => { setTypeFilter(e.target.value as TypeFilter); setPage(1); }}
              >
                <option value="all">All types</option>
                <option value="downtime">Downtime</option>
                <option value="qa">QA</option>
                <option value="stock">Stock</option>
                <option value="sync">Sync</option>
                <option value="payout">Payout</option>
                <option value="expiry">Expiry</option>
              </select>
              <select
                className="input text-xs !w-auto"
                value={readFilter}
                onChange={e => { setReadFilter(e.target.value as "all" | "unread"); setPage(1); }}
              >
                <option value="all">All</option>
                <option value="unread">Unread</option>
              </select>
            </div>
          </div>

          <div className="divide-y divide-slate-100 flex-1 overflow-y-auto max-h-[520px]">
            {paged.map(a => (
              <div
                key={a.id}
                className={`flex gap-3 px-4 py-3 group transition-colors ${a.readAt ? "bg-white" : "bg-blue-50/40"} hover:bg-slate-50`}
                onClick={() => !a.readAt && markRead(a.id)}
              >
                <span className="mt-1 text-base flex-shrink-0">{TYPE_ICON[a.type] ?? TYPE_ICON.default}</span>
                <div className="min-w-0 flex-1">
                  <p className={`text-sm leading-snug ${a.readAt ? "text-slate-600" : "text-slate-800 font-medium"}`}>
                    {a.message}
                  </p>
                  <div className="flex flex-wrap gap-2 mt-1 text-[11px] text-slate-400 items-center">
                    <span className="uppercase font-medium">{a.type}</span>
                    <span>·</span>
                    <span title={new Date(a.time).toLocaleString()}>{relativeTime(a.time)}</span>
                    <span className={`font-semibold ${a.severity === "high" ? "text-red-600" : a.severity === "medium" ? "text-amber-600" : "text-slate-400"}`}>
                      {a.severity}
                    </span>
                    {a.sourceModule && MODULE_HREF[a.sourceModule] && (
                      <a
                        href={MODULE_HREF[a.sourceModule]}
                        className="text-amber-700 font-semibold hover:underline"
                        onClick={e => e.stopPropagation()}
                      >
                        → {a.sourceModule}
                      </a>
                    )}
                    {!a.readAt && <span className="w-1.5 h-1.5 rounded-full bg-blue-500 inline-block" />}
                  </div>
                </div>
                <button
                  onClick={e => { e.stopPropagation(); dismiss(a.id); }}
                  className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-slate-600 text-lg leading-none flex-shrink-0 transition-opacity"
                  aria-label="Dismiss"
                >
                  ×
                </button>
              </div>
            ))}

            {!paged.length && (
              <div className="px-4 py-12 text-center">
                <p className="text-2xl mb-2">🔔</p>
                <p className="text-sm font-medium text-slate-600">
                  {alerts.length ? "No alerts match your filters" : "All clear"}
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  {alerts.length ? "Try adjusting the filters above." : "No alerts or exceptions right now."}
                </p>
              </div>
            )}
          </div>

          {/* Pagination */}
          {pages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 text-xs text-slate-500">
              <span>{filtered.length} alerts · page {page} of {pages}</span>
              <div className="flex gap-1">
                <button disabled={page === 1} onClick={() => setPage(p => p - 1)} className="px-2 py-1 rounded border border-slate-200 disabled:opacity-40">‹</button>
                <button disabled={page === pages} onClick={() => setPage(p => p + 1)} className="px-2 py-1 rounded border border-slate-200 disabled:opacity-40">›</button>
              </div>
            </div>
          )}
        </div>

        {/* ── Sync Queue panel ── */}
        <div className="card flex flex-col">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold text-slate-800">Offline Sync Queue</h3>
              <p className="text-xs text-slate-500">
                {syncQueue.length} item(s) · {pendingSync} pending · {conflictCount} conflict(s)
              </p>
            </div>
            <button
              className="btn-primary text-xs"
              onClick={syncNow}
              disabled={syncingNow || pendingSync === 0}
            >
              {syncingNow ? "Syncing…" : `Sync Now${pendingSync > 0 ? ` (${pendingSync})` : ""}`}
            </button>
          </div>

          {/* Online indicator */}
          <div className="px-4 py-2 border-b border-slate-100 flex items-center gap-2 text-xs">
            <span className={`w-2 h-2 rounded-full ${typeof navigator !== "undefined" && !navigator.onLine ? "bg-amber-500" : "bg-green-500"}`} />
            <span className="text-slate-500">
              {typeof navigator !== "undefined" && !navigator.onLine ? "Offline — changes will sync when reconnected" : "Online — changes sync in real time"}
            </span>
          </div>

          <div className="table-wrap flex-1 overflow-y-auto max-h-[480px]">
            <table className="data">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Type</th>
                  <th>Summary</th>
                  <th>Status</th>
                  <th className="hidden md:table-cell">Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {syncQueue.map(s => (
                  <tr key={s.id}>
                    <td className="font-mono text-xs">{s.id}</td>
                    <td>{s.type}</td>
                    <td className="whitespace-normal min-w-[140px] max-w-[220px] text-xs">{s.summary}</td>
                    <td><StatusBadge status={s.status} /></td>
                    <td className="hidden md:table-cell text-xs">{s.createdAt}</td>
                    <td>
                      <div className="flex gap-2">
                        <button
                          className="text-xs text-amber-700 font-semibold"
                          onClick={() => markConflict(s.id)}
                        >
                          {s.status === "Conflict" ? "Resolve" : "Flag"}
                        </button>
                        {s.status === "Pending Sync" && (
                          <button
                            className="text-xs text-blue-700 font-semibold"
                            onClick={() => retrySync(s.id)}
                          >
                            Retry
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {!syncQueue.length && (
                  <tr>
                    <td colSpan={6} className="text-center text-slate-500 py-8">No sync items.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Sync stats footer */}
          {syncQueue.length > 0 && (
            <div className="px-4 py-3 border-t border-slate-100 flex gap-4 text-xs text-slate-500">
              <span className="text-green-700 font-medium">{syncQueue.filter(s => s.status === "Synced").length} synced</span>
              <span className="text-amber-700 font-medium">{pendingSync} pending</span>
              {conflictCount > 0 && <span className="text-orange-700 font-medium">{conflictCount} conflict</span>}
            </div>
          )}
        </div>
      </div>

      {/* ── Confirm clear modal ── */}
      <Modal open={confirmClear} onClose={() => setConfirmClear(false)} title="Clear all notifications?">
        <p className="text-sm text-slate-600 mb-4">
          This will permanently remove all {alerts.length} alert(s), including {highCount} high-priority ones. This cannot be undone.
        </p>
        <div className="flex gap-2 justify-end">
          <button className="btn-ghost" onClick={() => setConfirmClear(false)}>Cancel</button>
          <button className="btn-primary bg-red-600 hover:bg-red-700" onClick={clearAll}>Clear all</button>
        </div>
      </Modal>
    </AppShell>
  );
}
