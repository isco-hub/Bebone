"use client";
import { useState, useMemo, useEffect } from "react";
import AppShell from "@/components/AppShell";
import { StatCard, StatusBadge, ProgressBar } from "@/components/Ui";
import { useDB, addAudit, notify, newId } from "@/lib/store";
import { todayISO, localDateISO, dailySummary, computeLineOEE, plantOEE, fmtDuration, batchQuality, eventMinutes, nowHHMM, currentShift, nextPMDate, LINES } from "@/lib/production";
import { Modal } from "@/components/Ui";
import type { PMSchedule, WorkOrder, WorkOrderType, SpareUsage } from "@/lib/types";

/* ── role config ─────────────────────────────────────────────────────── */
const roleConfig: Record<string, { title: string; subtitle: string; cards: string[] }> = {
  gm:          { title: "Executive Dashboard",          subtitle: "Company-wide KPIs across plant, supply, sales, and compliance", cards: ["production","oee","orders","stock","payouts","sync"] },
  plant:       { title: "Production Manager Dashboard", subtitle: "Production, line performance, QC holds, and stock readiness",   cards: ["production","oee","batches","stock","orders","sync"] },
  finance:     { title: "Finance Dashboard",            subtitle: "Payouts, receivables, collections, and approvals",              cards: ["payouts","receivables","orders","stock","sync","batches"] },
  sales:       { title: "Sales & Distribution Dashboard", subtitle: "Orders, dispatches, branch performance, and receivables",    cards: ["orders","receivables","stock","production","payouts","sync"] },
  default:     { title: "Operations Dashboard",         subtitle: "Role-based operations overview",                               cards: ["production","orders","stock","payouts","sync","batches"] },
};
function pick(role: string) {
  const r = role.toLowerCase();
  if (r.includes("gm") || r.includes("executive")) return roleConfig.gm;
  if (r.includes("production")) return roleConfig.plant;
  if (r.includes("finance")) return roleConfig.finance;
  if (r.includes("sales")) return roleConfig.sales;
  return roleConfig.default;
}

/* ── inventory manager dashboard ───────────────────────────────────────── */
function InventoryDashboard() {
  const { db } = useDB();
  const today = todayISO();

  const totalOnHand    = db.stock.reduce((s, x) => s + x.onHand, 0);
  const totalReserved  = db.stock.reduce((s, x) => s + x.reserved, 0);
  const lowItems       = db.stock.filter(s => s.status === "Low");
  const nearExpiry     = db.stock.filter(s => s.status === "Near Expiry");
  const unpostedLots   = db.lots.filter(l => l.type === "Finished" && l.qc === "Released" && !l.stockPosted);
  const pendingOrders  = db.orders.filter(o => o.status !== "Delivered" && o.status !== "Dispatched");
  const overdueOrders  = db.orders.filter(o => o.status === "Overdue");
  const recentDispatches = [...db.dispatches].reverse().slice(0, 6);

  const branchStock = db.stock.reduce<Record<string, number>>((acc, s) => {
    acc[s.branch] = (acc[s.branch] || 0) + s.onHand; return acc;
  }, {});
  const branchRows = Object.entries(branchStock).sort((a, b) => b[1] - a[1]);
  const maxBranch  = Math.max(1, ...branchRows.map(b => b[1]));

  const kpis = [
    { label: "Total On Hand",      value: totalOnHand.toLocaleString(),    change: `${totalReserved.toLocaleString()} reserved`,          tone: "neutral" },
    { label: "Low Stock Items",    value: String(lowItems.length),         change: lowItems.map(s => s.product).slice(0,2).join(", ") || "All stocked", tone: lowItems.length ? "bad" : "good" },
    { label: "Near Expiry",        value: String(nearExpiry.length),       change: nearExpiry.map(s => s.product).slice(0,2).join(", ") || "None", tone: nearExpiry.length ? "warn" : "good" },
    { label: "Pending Goods Receipt", value: String(unpostedLots.length),  change: "Released lots awaiting posting",                       tone: unpostedLots.length ? "warn" : "good" },
    { label: "Open Orders",        value: String(pendingOrders.length),    change: `${overdueOrders.length} overdue`,                     tone: overdueOrders.length ? "bad" : pendingOrders.length ? "warn" : "good" },
    { label: "SKUs Tracked",       value: String(new Set(db.stock.map(s => s.sku)).size), change: `Across ${new Set(db.stock.map(s => s.branch)).size} branches`, tone: "neutral" },
  ] as { label: string; value: string; change: string; tone: "good"|"warn"|"bad"|"neutral" }[];

  return (
    <AppShell
      title="Inventory Dashboard"
      action={
        <div className="flex gap-2">
          <span className="hidden md:inline text-xs text-slate-500 self-center">Stock levels, lots &amp; dispatches</span>
          <a className="btn-primary" href="/inventory">Open Inventory</a>
        </div>
      }
    >
      <p className="md:hidden text-xs text-slate-500 -mt-2 mb-4">Stock levels, lots &amp; dispatches</p>

      {/* KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 md:gap-4 mb-5">
        {kpis.map(k => <StatCard key={k.label} {...k} />)}
      </div>

      {/* Alert banners */}
      {lowItems.length > 0 && (
        <div className="mb-3 rounded-xl bg-red-50 border border-red-200 px-4 py-3 flex flex-wrap gap-2">
          <span className="text-red-700 font-semibold text-sm">🔴 {lowItems.length} low stock item{lowItems.length > 1 ? "s" : ""}</span>
          {lowItems.slice(0, 4).map(s => (
            <span key={s.sku + s.branch} className="text-xs bg-red-100 text-red-800 rounded-full px-2 py-0.5">{s.product} @ {s.branch} · {s.onHand}</span>
          ))}
          {lowItems.length > 4 && <span className="text-xs text-red-600">+{lowItems.length - 4} more</span>}
        </div>
      )}
      {nearExpiry.length > 0 && (
        <div className="mb-4 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 flex flex-wrap gap-2">
          <span className="text-amber-700 font-semibold text-sm">⚠ {nearExpiry.length} near-expiry item{nearExpiry.length > 1 ? "s" : ""}</span>
          {nearExpiry.slice(0, 4).map(s => (
            <span key={s.sku + s.branch} className="text-xs bg-amber-100 text-amber-800 rounded-full px-2 py-0.5">{s.product} @ {s.branch} · exp {s.expiry}</span>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
        {/* Stock table */}
        <div className="card lg:col-span-2">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-slate-800">Stock Levels</h3>
              <p className="text-xs text-slate-500">All SKUs across branches</p>
            </div>
            <a href="/inventory" className="text-xs font-semibold text-amber-700">Manage</a>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Product</th>
                  <th>Branch</th>
                  <th>On Hand</th>
                  <th>Reserved</th>
                  <th>Available</th>
                  <th>Expiry</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {db.stock.slice(0, 10).map((s, i) => (
                  <tr key={i}>
                    <td className="font-mono text-xs font-medium text-slate-800">{s.sku}</td>
                    <td>{s.product}</td>
                    <td>{s.branch}</td>
                    <td>{s.onHand.toLocaleString()}</td>
                    <td>{s.reserved.toLocaleString()}</td>
                    <td className="font-semibold">{(s.onHand - s.reserved).toLocaleString()}</td>
                    <td>{s.expiry}</td>
                    <td><StatusBadge status={s.status} /></td>
                  </tr>
                ))}
                {!db.stock.length && <tr><td colSpan={8} className="text-center text-slate-500 py-6">No stock records yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right column */}
        <div className="space-y-4">
          {/* Stock by branch */}
          <div className="card p-4">
            <h3 className="font-semibold text-slate-800 mb-3">Stock by Branch</h3>
            <div className="space-y-3">
              {branchRows.map(([branch, qty]) => (
                <div key={branch} className="flex items-center gap-3">
                  <div className="w-20 text-xs text-slate-600 truncate">{branch}</div>
                  <div className="flex-1 bg-slate-100 rounded-full h-2">
                    <div className="bg-amber-500 h-2 rounded-full" style={{ width: `${(qty / maxBranch) * 100}%` }} />
                  </div>
                  <div className="w-16 text-xs font-medium text-slate-700 text-right">{qty.toLocaleString()}</div>
                </div>
              ))}
              {!branchRows.length && <p className="text-sm text-slate-500">No stock data.</p>}
            </div>
          </div>

          {/* Pending goods receipt */}
          <div className="card p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-slate-800">Pending Receipt</h3>
              {unpostedLots.length > 0 && <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />}
            </div>
            <div className="space-y-2">
              {unpostedLots.slice(0, 5).map(l => (
                <div key={l.id} className="border-b border-slate-100 last:border-0 pb-2 last:pb-0">
                  <p className="text-sm font-medium text-slate-800">{l.product}</p>
                  <p className="text-xs text-slate-500">{l.id} · {l.qty} {l.unit} · exp {l.expiry}</p>
                </div>
              ))}
              {!unpostedLots.length && <p className="text-sm text-slate-500">No lots pending receipt.</p>}
            </div>
            {unpostedLots.length > 0 && <a href="/inventory" className="text-xs font-semibold text-amber-700 mt-2 block">Post to stock →</a>}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Recent dispatches */}
        <div className="card lg:col-span-2">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-semibold text-slate-800">Recent Dispatches</h3>
            <a href="/sales" className="text-xs font-semibold text-amber-700">View all</a>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Dispatch</th>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Branch</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {recentDispatches.map(d => (
                  <tr key={d.id}>
                    <td className="font-medium text-slate-800">{d.id}</td>
                    <td>{d.orderId}</td>
                    <td>{d.customer}</td>
                    <td>{d.branch}</td>
                    <td><StatusBadge status={d.status} /></td>
                  </tr>
                ))}
                {!db.dispatches.length && <tr><td colSpan={5} className="text-center text-slate-500 py-6">No dispatches yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        {/* Open orders */}
        <div className="card p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-slate-800">Open Orders</h3>
            <a href="/sales" className="text-xs font-semibold text-amber-700">View all</a>
          </div>
          <div className="space-y-2">
            {pendingOrders.slice(0, 6).map(o => (
              <div key={o.id} className="flex items-center justify-between gap-2 border-b border-slate-100 last:border-0 pb-2 last:pb-0">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-800 truncate">{o.id} · {o.customer}</p>
                  <p className="text-[11px] text-slate-500">{o.branch} · {o.items} items</p>
                </div>
                <StatusBadge status={o.status} />
              </div>
            ))}
            {!pendingOrders.length && <p className="text-sm text-slate-500">No open orders.</p>}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

/* ── pm compliance helper ────────────────────────────────────────────── */
function pmCompliance(schedule: PMSchedule[], today: string) {
  if (!schedule.length) return 1;
  return schedule.filter(p => p.nextDue >= today).length / schedule.length;
}

/* ── maintenance dashboard ───────────────────────────────────────────── */
function MaintenanceDashboard({ canEdit }: { canEdit: boolean }) {
  const { db, update } = useDB();
  const [, setTick] = useState(0);
  const [woOpen, setWoOpen]           = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [spareOpen, setSpareOpen]     = useState(false);
  const [woForm, setWoForm] = useState({ asset: "", line: "PET Line 1", type: "PM" as WorkOrderType, priority: "Medium" as "High"|"Medium"|"Low", due: "", technician: "", description: "" });
  const [completeForm, setCompleteForm] = useState({ woId: "", downtimeMin: "0", notes: "", spareSku: "", spareQty: "0" });
  const [spareForm, setSpareForm] = useState({ sku: "", mode: "issue" as "issue"|"receive", qty: "1", reason: "", woId: "" });

  useEffect(() => {
    const t = setInterval(() => setTick(x => x + 1), 30000);
    return () => clearInterval(t);
  }, []);

  const today = todayISO();
  const openWOs          = db.workOrders.filter(w => w.status !== "Done");
  const overdueWOs       = db.workOrders.filter(w => w.status !== "Done" && w.due < today);
  const activeBreakdowns = db.workOrders.filter(w => w.type === "Breakdown" && w.status !== "Done");
  const activeDowntime   = db.downtimeEvents.filter(d => !d.end);
  const lowSpares        = db.spareParts.filter(s => s.onHand <= s.reorderPoint);
  const lines            = computeLineOEE(db.batches, db.downtimeEvents, today, db.settings.shiftMinutes);
  const oee              = plantOEE(lines);
  const compliance       = pmCompliance(db.pmSchedule, today);
  const pmDue            = db.pmSchedule.filter(p => p.nextDue <= today);
  const totalDowntimeMin = db.downtimeEvents.filter(d => d.date === today).reduce((s, e) => s + eventMinutes(e), 0);
  const recentWOs        = [...db.workOrders].sort((a, b) => (b.openedAt || b.due).localeCompare(a.openedAt || a.due)).slice(0, 8);

  /* actions */
  const openWOForm = (type: WorkOrderType = "PM") => {
    setWoForm({ asset: "", line: "PET Line 1", type, priority: type === "Breakdown" ? "High" : "Medium", due: today, technician: db.session?.name || "", description: "" });
    setWoOpen(true);
  };

  const submitWO = (e: React.FormEvent) => {
    e.preventDefault();
    const id = newId("WO", db.workOrders.map(w => w.id));
    const openedAt = new Date().toLocaleString();
    update(d => {
      const wo: WorkOrder = { id, asset: woForm.asset || `${woForm.line} - Equipment`, line: woForm.line, type: woForm.type, priority: woForm.priority, status: woForm.type === "Breakdown" ? "In Progress" : "Open", due: woForm.due, technician: woForm.technician || "Unassigned", description: woForm.description, openedAt, startedAt: woForm.type === "Breakdown" ? openedAt : undefined, source: "Dashboard" };
      d.workOrders.unshift(wo);
      if (woForm.type === "Breakdown") {
        d.downtimeEvents.unshift({ id: newId("DT", d.downtimeEvents.map(x => x.id)), line: woForm.line, category: "Breakdown", reason: woForm.description || woForm.asset || "Breakdown reported", date: today, start: nowHHMM(), durationMin: 0, shift: currentShift(), loggedBy: d.session?.name || "Maintenance", workOrderId: id, impact: woForm.priority === "High" ? "High" : "Medium" });
        notify(d, "downtime", `Breakdown on ${woForm.line}. WO ${id} in progress.`, "high");
      }
      addAudit(d, "CREATE", `Work order ${id}`, `${wo.type} · ${wo.asset} · ${wo.priority}`);
    });
    setWoOpen(false);
  };

  const startWO = (id: string) => update(d => {
    const w = d.workOrders.find(x => x.id === id);
    if (!w) return;
    w.status = "In Progress"; w.startedAt = new Date().toLocaleString();
    addAudit(d, "START", `Work order ${id}`, `${w.asset}`);
  });

  const openComplete = (w: WorkOrder) => {
    setCompleteForm({ woId: w.id, downtimeMin: String(w.downtimeMin || 0), notes: "", spareSku: "", spareQty: "0" });
    setCompleteOpen(true);
  };

  const submitComplete = (e: React.FormEvent) => {
    e.preventDefault();
    update(d => {
      const w = d.workOrders.find(x => x.id === completeForm.woId);
      if (!w) return;
      const mins = Math.max(0, Number(completeForm.downtimeMin) || 0);
      w.status = "Done"; w.completedAt = new Date().toLocaleString(); w.downtimeMin = mins; w.notes = completeForm.notes;
      const qty = Math.max(0, Number(completeForm.spareQty) || 0);
      if (completeForm.spareSku && qty > 0) {
        const part = d.spareParts.find(s => s.sku === completeForm.spareSku);
        if (part) { part.onHand = Math.max(0, part.onHand - qty); w.spares = [...(w.spares || []), { sku: part.sku, name: part.name, qty, unitCost: part.unitCost } as SpareUsage]; if (part.onHand <= part.reorderPoint) notify(d, "stock", `${part.name} at/below reorder point.`, "high"); }
      }
      const active = d.downtimeEvents.find(x => x.workOrderId === w.id && !x.end);
      if (active) { active.end = nowHHMM(); active.durationMin = Math.max(eventMinutes(active), mins); }
      addAudit(d, "COMPLETE", `Work order ${w.id}`, `${w.asset} · ${fmtDuration(mins)}`);
    });
    setCompleteOpen(false);
  };

  const generatePM = (p: PMSchedule) => {
    if (db.workOrders.find(w => w.source === `PMS ${p.id}` && w.status !== "Done")) return;
    const id = newId("WO", db.workOrders.map(w => w.id));
    update(d => {
      d.workOrders.unshift({ id, asset: p.asset, line: p.line, type: "PM", priority: "Medium", status: "Open", due: p.nextDue, technician: p.assignedTo || "Unassigned", description: p.task, openedAt: new Date().toLocaleString(), source: `PMS ${p.id}` });
      addAudit(d, "CREATE", `Work order ${id}`, `PM from ${p.id}: ${p.task}`);
    });
  };

  const markPMDone = (p: PMSchedule) => update(d => {
    const row = d.pmSchedule.find(x => x.id === p.id);
    if (!row) return;
    row.lastDone = today; row.nextDue = nextPMDate(today, row.frequency);
    addAudit(d, "PM DONE", `PM ${p.id}`, `${row.task} · next ${row.nextDue}`);
  });

  const openSpareForm = (mode: "issue"|"receive") => {
    const first = db.spareParts[0];
    setSpareForm({ sku: first?.sku || "", mode, qty: "1", reason: "", woId: "" });
    setSpareOpen(true);
  };

  const submitSpare = (e: React.FormEvent) => {
    e.preventDefault();
    update(d => {
      const part = d.spareParts.find(s => s.sku === spareForm.sku);
      if (!part) return;
      const qty = Math.max(1, Number(spareForm.qty) || 1);
      if (spareForm.mode === "issue") part.onHand = Math.max(0, part.onHand - qty);
      else part.onHand += qty;
      addAudit(d, spareForm.mode === "issue" ? "SPARES ISSUE" : "SPARES RECEIVE", part.sku, `${qty} × ${part.name}`);
      if (part.onHand <= part.reorderPoint) notify(d, "stock", `${part.name} at/below reorder point.`, "high");
      if (spareForm.woId && spareForm.mode === "issue") {
        const wo = d.workOrders.find(w => w.id === spareForm.woId);
        if (wo) { wo.spares = [...(wo.spares || []), { sku: part.sku, name: part.name, qty, unitCost: part.unitCost } as SpareUsage]; }
      }
    });
    setSpareOpen(false);
  };

  const kpis = [
    { label: "Open Work Orders",  value: String(openWOs.length),            change: `${overdueWOs.length} overdue`,                                    tone: overdueWOs.length ? "bad" : openWOs.length ? "warn" : "good" },
    { label: "Active Breakdowns", value: String(activeBreakdowns.length),   change: activeBreakdowns.length ? "Lines affected" : "No active breakdowns", tone: activeBreakdowns.length ? "bad" : "good" },
    { label: "Active Stops",      value: String(activeDowntime.length),     change: activeDowntime.length ? activeDowntime.map(d => d.line).join(", ") : "All lines running", tone: activeDowntime.length ? "bad" : "good" },
    { label: "Plant OEE",         value: `${Math.round(oee * 100)}%`,       change: `${fmtDuration(totalDowntimeMin)} downtime today`,                  tone: oee >= 0.85 ? "good" : oee >= 0.7 ? "warn" : "bad" },
    { label: "PM Compliance",     value: `${Math.round(compliance * 100)}%`, change: `${pmDue.length} due / overdue`,                                  tone: compliance >= 0.9 ? "good" : compliance >= 0.7 ? "warn" : "bad" },
    { label: "Low Spare Parts",   value: String(lowSpares.length),          change: lowSpares.length ? lowSpares.map(s => s.name).slice(0, 2).join(", ") + (lowSpares.length > 2 ? "…" : "") : "All stocked", tone: lowSpares.length ? "warn" : "good" },
  ] as { label: string; value: string; change: string; tone: "good"|"warn"|"bad"|"neutral" }[];

  return (
    <AppShell
      title="Maintenance Dashboard"
      action={
        <div className="flex gap-2">
          {!canEdit && <span className="text-xs bg-slate-100 text-slate-500 px-2 py-1 rounded-full">View only</span>}
          {canEdit && <button className="btn-ghost" onClick={() => openWOForm("Breakdown")}>Log Breakdown</button>}
          {canEdit && <button className="btn-primary" onClick={() => openWOForm("PM")}>+ Work Order</button>}
          <a className="btn-primary" href="/maintenance">Open Maintenance</a>
        </div>
      }
    >
      <p className="md:hidden text-xs text-slate-500 -mt-2 mb-4">Work orders, PM schedule, breakdowns &amp; spare parts</p>

      {/* KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 md:gap-4 mb-5">
        {kpis.map(k => <StatCard key={k.label} {...k} />)}
      </div>

      {/* Active stops alert banner */}
      {activeDowntime.length > 0 && (
        <div className="mb-4 rounded-xl bg-red-50 border border-red-200 px-4 py-3 flex flex-wrap gap-3">
          <span className="text-red-700 font-semibold text-sm">🔴 {activeDowntime.length} active stop{activeDowntime.length > 1 ? "s" : ""}</span>
          {activeDowntime.map(e => (
            <span key={e.id} className="text-xs bg-red-100 text-red-800 rounded-full px-2 py-0.5">
              {e.line} · {e.reason} · {fmtDuration(eventMinutes(e))}
            </span>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
        {/* Work orders table */}
        <div className="card lg:col-span-2">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-slate-800">Recent Work Orders</h3>
              <p className="text-xs text-slate-500">Open, in-progress, and overdue jobs</p>
            </div>
            <a href="/maintenance" className="text-xs font-semibold text-amber-700">View all</a>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>WO</th>
                  <th>Asset / Line</th>
                  <th>Type</th>
                  <th>Priority</th>
                  <th>Due</th>
                  <th>Technician</th>
                  <th>Status</th>
                  {canEdit && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {recentWOs.map(w => (
                  <tr key={w.id}>
                    <td className="font-medium text-slate-800">{w.id}</td>
                    <td>
                      <span className="block">{w.asset}</span>
                      <span className="text-[11px] text-slate-500">{w.line || "—"}</span>
                    </td>
                    <td><StatusBadge status={w.type} /></td>
                    <td><StatusBadge status={w.priority} /></td>
                    <td className={w.status !== "Done" && w.due < today ? "text-red-700 font-semibold" : ""}>{w.due}</td>
                    <td>{w.technician}</td>
                    <td><StatusBadge status={w.status} /></td>
                    {canEdit && (
                      <td>
                        <div className="flex gap-2">
                          {(w.status === "Open" || w.status === "Scheduled" || w.status === "Overdue") && (
                            <button className="text-xs text-blue-700 font-semibold" onClick={() => startWO(w.id)}>Start</button>
                          )}
                          {w.status !== "Done" && (
                            <button className="text-xs text-green-700 font-semibold" onClick={() => openComplete(w)}>Complete</button>
                          )}
                          {w.status === "Done" && <span className="text-[11px] text-slate-400">Done</span>}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
                {!db.workOrders.length && (
                  <tr><td colSpan={canEdit ? 8 : 7} className="text-center text-slate-500 py-6">No work orders yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right column */}
        <div className="space-y-4">
          {/* Line OEE */}
          <div className="card p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-slate-800">Line OEE</h3>
              <span className="text-xs text-slate-500">Today</span>
            </div>
            <div className="space-y-3">
              {lines.map(l => (
                <div key={l.line}>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="font-medium text-slate-700 truncate">{l.line}</span>
                    <span className={`font-bold ml-2 ${l.oee < 0.7 ? "text-red-700" : l.oee < 0.85 ? "text-amber-700" : "text-green-700"}`}>
                      {Math.round(l.oee * 100)}%
                    </span>
                  </div>
                  <ProgressBar value={l.oee * 100} max={100} color={l.oee < 0.7 ? "bg-red-500" : l.oee < 0.85 ? "bg-amber-500" : "bg-green-500"} />
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    A {Math.round(l.availability * 100)}% · P {Math.round(l.performance * 100)}% · Q {Math.round(l.quality * 100)}% · {fmtDuration(l.downtimeMin)} down
                  </p>
                </div>
              ))}
              {!lines.length && <p className="text-sm text-slate-500">No line data today.</p>}
            </div>
          </div>

          {/* Active downtime events */}
          <div className="card p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-slate-800">Live Stops</h3>
              {activeDowntime.length > 0 && <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />}
            </div>
            <div className="space-y-2">
              {activeDowntime.map(e => (
                <div key={e.id} className="border-b border-slate-100 last:border-0 pb-2 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-800">{e.line}</span>
                    <StatusBadge status={e.impact} />
                  </div>
                  <p className="text-xs text-slate-500">{e.reason}</p>
                  <p className="text-[11px] text-slate-400">Since {e.start} · {fmtDuration(eventMinutes(e))}</p>
                </div>
              ))}
              {!activeDowntime.length && <p className="text-sm text-slate-500">No active stops.</p>}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* PM schedule */}
        <div className="card lg:col-span-2">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="font-semibold text-slate-800">PM Schedule</h3>
              <p className="text-xs text-slate-500">Preventive maintenance — due & upcoming</p>
            </div>
            <a href="/maintenance" className="text-xs font-semibold text-amber-700">Manage</a>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>PM</th>
                  <th>Asset / Line</th>
                  <th>Task</th>
                  <th>Frequency</th>
                  <th>Last Done</th>
                  <th>Next Due</th>
                  <th>Assigned</th>
                  {canEdit && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {[...db.pmSchedule]
                  .sort((a, b) => a.nextDue.localeCompare(b.nextDue))
                  .slice(0, 8)
                  .map(p => (
                    <tr key={p.id}>
                      <td className="font-medium text-slate-800">{p.id}</td>
                      <td>
                        <span className="block">{p.asset}</span>
                        <span className="text-[11px] text-slate-500">{p.line}</span>
                      </td>
                      <td className="max-w-[200px] whitespace-normal">{p.task}</td>
                      <td><StatusBadge status={p.frequency} /></td>
                      <td>{p.lastDone}</td>
                      <td className={p.nextDue <= today ? "text-red-700 font-semibold" : ""}>{p.nextDue}</td>
                      <td>{p.assignedTo}</td>
                      {canEdit && (
                        <td>
                          <div className="flex gap-2">
                            <button className="text-xs text-amber-700 font-semibold" onClick={() => generatePM(p)}>Gen WO</button>
                            <button className="text-xs text-green-700 font-semibold" onClick={() => markPMDone(p)}>Mark done</button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                {!db.pmSchedule.length && (
                  <tr><td colSpan={canEdit ? 8 : 7} className="text-center text-slate-500 py-6">No PM schedules configured.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Spare parts & PM compliance */}
        <div className="space-y-4">
          {/* PM compliance */}
          <div className="card p-4">
            <h3 className="font-semibold text-slate-800 mb-2">PM Compliance</h3>
            <p className="text-3xl font-bold text-slate-800">{Math.round(compliance * 100)}%</p>
            <p className="text-xs text-slate-500 mb-2">
              {db.pmSchedule.filter(p => p.nextDue >= today).length}/{db.pmSchedule.length} schedules on time
            </p>
            <ProgressBar
              value={compliance * 100}
              max={100}
              color={compliance >= 0.9 ? "bg-green-500" : compliance >= 0.7 ? "bg-amber-500" : "bg-red-500"}
            />
            {pmDue.length > 0 && (
              <div className="mt-3 space-y-1">
                {pmDue.slice(0, 3).map(p => (
                  <p key={p.id} className="text-xs text-red-700">⚠ {p.asset} — {p.task}</p>
                ))}
                {pmDue.length > 3 && <p className="text-xs text-slate-500">+{pmDue.length - 3} more overdue</p>}
              </div>
            )}
          </div>

          {/* Low spare parts */}
          <div className="card p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-slate-800">Spare Parts Alert</h3>
              <a href="/maintenance" className="text-xs font-semibold text-amber-700">View all</a>
            </div>
            <div className="space-y-2">
              {lowSpares.map(s => (
                <div key={s.sku} className="flex items-center justify-between gap-2 border-b border-slate-100 last:border-0 pb-2 last:pb-0">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-800 truncate">{s.name}</p>
                    <p className="text-[11px] text-slate-500">{s.asset} · {s.location}</p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <StatusBadge status={s.onHand <= 0 ? "Out" : "Low"} />
                    <p className="text-[11px] text-slate-500 mt-0.5">{s.onHand}/{s.reorderPoint} {s.unit}</p>
                  </div>
                </div>
              ))}
              {!lowSpares.length && <p className="text-sm text-slate-500">All spare parts adequately stocked.</p>}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

/* ── chart period helpers ────────────────────────────────────────────── */
type Period = "weekly" | "monthly" | "yearly";

function buildBars(batches: any[], downtime: any[], today: string, target: number, shiftMinutes: number, period: Period) {
  const base = new Date(`${today}T00:00:00`);

  if (period === "weekly") {
    // last 7 days
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(base); d.setDate(d.getDate() - (6 - i));
      const date = localDateISO(d);
      const s = dailySummary(batches, downtime, date, target);
      return {
        label: d.toLocaleDateString("en-US", { weekday: "short" }),
        sublabel: `${d.getDate()}/${d.getMonth()+1}`,
        actual: s.actual,
        target,
      };
    });
  }

  if (period === "monthly") {
    // last 8 weeks (Mon–Sun buckets)
    return Array.from({ length: 8 }, (_, i) => {
      const weekEnd = new Date(base); weekEnd.setDate(weekEnd.getDate() - i * 7);
      const weekStart = new Date(weekEnd); weekStart.setDate(weekEnd.getDate() - 6);
      let actual = 0;
      for (let d = new Date(weekStart); d <= weekEnd; d.setDate(d.getDate() + 1)) {
        actual += dailySummary(batches, downtime, localDateISO(new Date(d)), target).actual;
      }
      return {
        label: `W${8 - i}`,
        sublabel: `${weekStart.getDate()}/${weekStart.getMonth()+1}`,
        actual,
        target: target * 7,
      };
    }).reverse();
  }

  // yearly — last 12 months
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(base.getFullYear(), base.getMonth() - (11 - i), 1);
    const year = d.getFullYear(); const month = d.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    let actual = 0;
    for (let day = 1; day <= daysInMonth; day++) {
      const date = `${year}-${String(month+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
      actual += dailySummary(batches, downtime, date, target).actual;
    }
    return {
      label: d.toLocaleDateString("en-US", { month: "short" }),
      sublabel: String(year),
      actual,
      target: target * daysInMonth,
    };
  });
}

/* ── bar chart component ─────────────────────────────────────────────── */
const CHART_H = "h-40 sm:h-44 md:h-48";

function BarChart({ bars, period }: { bars: ReturnType<typeof buildBars>; period: Period }) {
  const [tooltip, setTooltip] = useState<number | null>(null);
  const maxVal = Math.max(1, ...bars.map(b => Math.max(b.actual, b.target)));

  const ticks = useMemo(() => {
    const step = Math.ceil(maxVal / 4 / 1000) * 1000 || 1;
    return [4, 3, 2, 1, 0].map(i => i * step);
  }, [maxVal]);

  const fmt = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k` : String(n);

  return (
    <div className="flex gap-2">
      {/* Y-axis labels — same height as bars only */}
      <div className={`flex flex-col justify-between text-[10px] text-slate-400 text-right w-7 flex-shrink-0 ${CHART_H}`}>
        {ticks.map(t => <span key={t}>{fmt(t)}</span>)}
      </div>

      {/* Bars + x-labels */}
      <div className="flex-1 min-w-0 flex flex-col gap-1">
        {/* Bar columns — fixed height container */}
        <div className={`flex items-end gap-1 sm:gap-2 ${CHART_H}`}>
          {bars.map((b, i) => {
            const targetH = Math.round((b.target / maxVal) * 100);
            const actualH = Math.round((Math.min(b.actual, maxVal) / maxVal) * 100);
            const attain = b.target > 0 ? Math.round((b.actual / b.target) * 100) : 0;
            const isOver = b.actual >= b.target && b.target > 0;
            return (
              <div
                key={i}
                className="flex-1 relative cursor-pointer group"
                style={{ height: "100%" }}
                onMouseEnter={() => setTooltip(i)}
                onMouseLeave={() => setTooltip(null)}
                onTouchStart={() => setTooltip(tooltip === i ? null : i)}
              >
                {/* Tooltip */}
                {tooltip === i && (
                  <div className="absolute bottom-[calc(100%+6px)] left-1/2 -translate-x-1/2 z-20 bg-slate-800 text-white text-[11px] rounded-lg px-3 py-2 whitespace-nowrap shadow-lg pointer-events-none">
                    <div className="font-semibold mb-0.5">{b.label}{period !== "weekly" ? ` ${b.sublabel}` : ""}</div>
                    <div className="flex gap-3">
                      <span>Actual: <strong>{b.actual.toLocaleString()}</strong></span>
                      <span>Target: <strong>{b.target.toLocaleString()}</strong></span>
                    </div>
                    <div className={`mt-0.5 font-semibold ${isOver ? "text-green-400" : attain >= 75 ? "text-amber-400" : "text-red-400"}`}>
                      {attain}% attainment
                    </div>
                    <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-800" />
                  </div>
                )}
                {/* Target ghost */}
                <div className="absolute bottom-0 left-0 right-0 rounded-t border-2 border-dashed border-slate-300 bg-slate-100" style={{ height: `${targetH}%` }} />
                {/* Actual bar */}
                <div
                  className={`absolute bottom-0 left-[15%] right-[15%] rounded-t transition-all duration-300 group-hover:opacity-80 ${
                    isOver ? "bg-green-500" : attain >= 75 ? "bg-amber-500" : "bg-red-400"
                  }`}
                  style={{ height: `${actualH}%`, minHeight: b.actual > 0 ? "3px" : "0" }}
                />
              </div>
            );
          })}
        </div>

        {/* X-axis line */}
        <div className="border-t border-slate-200" />

        {/* X-axis labels — outside the fixed-height bar area */}
        <div className="flex gap-1 sm:gap-2">
          {bars.map((b, i) => (
            <div key={i} className="flex-1 flex flex-col items-center">
              <span className="text-[10px] sm:text-[11px] text-slate-500 font-medium leading-tight">{b.label}</span>
              {period !== "weekly" && <span className="text-[9px] text-slate-400 leading-tight hidden sm:block">{b.sublabel}</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ── dashboard ───────────────────────────────────────────────────────── */
export default function Dashboard() {
  const { db: _db } = useDB();
  if ((_db.session?.role || "").toLowerCase().includes("maintenance")) {
    return <MaintenanceDashboard canEdit={true} />;
  }
  if ((_db.session?.role || "").toLowerCase().includes("inventory")) {
    return <InventoryDashboard />;
  }
  const { db } = useDB();
  const [period, setPeriod] = useState<Period>("weekly");
  const role = db.session?.role || "";
  const cfg = pick(role);
  const today = todayISO();
  const summary = dailySummary(db.batches, db.downtimeEvents, today, db.settings.dailyTarget);
  const lines = computeLineOEE(db.batches, db.downtimeEvents, today, db.settings.shiftMinutes);
  const oee = plantOEE(lines);
  const activeDowntime = db.downtimeEvents.filter(d => !d.end);
  const target = db.settings.dailyTarget || 18000;

  const bars = useMemo(
    () => buildBars(db.batches, db.downtimeEvents, today, target, db.settings.shiftMinutes, period),
    [db.batches, db.downtimeEvents, today, target, db.settings.shiftMinutes, period]
  );

  const periodTotal = bars.reduce((s, b) => s + b.actual, 0);
  const periodTarget = bars.reduce((s, b) => s + b.target, 0);
  const periodAttain = periodTarget > 0 ? Math.round((periodTotal / periodTarget) * 100) : 0;

  const branchTotals = db.orders.reduce<Record<string, number>>((acc, o) => {
    acc[o.branch] = (acc[o.branch] || 0) + o.total; return acc;
  }, {});
  const branchPerformance = Object.entries(branchTotals).map(([branch, sales]) => ({ branch, sales })).sort((a, b) => b.sales - a.sales);
  const maxBranch = Math.max(1, ...branchPerformance.map(b => b.sales));

  const allKpis: any = {
    production:  { label: "Production Today",  value: summary.actual.toLocaleString(), change: `${Math.round(summary.attainment*100)}% of ${target.toLocaleString()} baseline`, tone: summary.attainment>=0.9?"good":summary.attainment>=0.75?"warn":"bad" },
    oee:         { label: "Plant OEE",         value: `${Math.round(oee*100)}%`, change: `${activeDowntime.length} active stops · ${fmtDuration(summary.downtimeMin)} downtime`, tone: oee>=0.85?"good":oee>=0.7?"warn":"bad" },
    batches:     { label: "Active Batches",    value: String(db.batches.filter(b=>b.status==="Running"||b.status==="Planned").length), change: `${db.batches.filter(b=>b.status==="Held").length} held · ${db.workOrders.filter(w=>w.status!=="Done").length} open WOs`, tone: db.batches.some(b=>b.status==="Held")?"warn":"good" },
    orders:      { label: "Open Orders",       value: String(db.orders.filter(o=>o.status!=="Delivered").length), change: `${db.orders.filter(o=>o.status==="Overdue").length} overdue`, tone: db.orders.some(o=>o.status==="Overdue")?"warn":"good" },
    stock:       { label: "Low Stock Items",   value: String(db.stock.filter(s=>s.status!=="OK").length), change: "Across branches/SKUs", tone: db.stock.some(s=>s.status==="Low")?"bad":"warn" },
    payouts:     { label: "Pending Payouts",   value: String(db.payouts.filter(p=>p.status==="Pending Approval"||p.status==="Failed").length), change: "Need approval/retry", tone: db.payouts.some(p=>p.status==="Failed")?"bad":"warn" },
    sync:        { label: "Pending Sync",      value: String(db.syncQueue.filter(s=>s.status==="Pending Sync").length), change: "Offline queue items", tone: db.syncQueue.some(s=>s.status==="Pending Sync")?"warn":"good" },
    receivables: { label: "Receivables",       value: `UGX ${db.orders.filter(o=>["Dispatched","Overdue","Approved"].includes(o.status)).reduce((s,o)=>s+o.total,0).toLocaleString()}`, change: "Outstanding orders", tone: "warn" },
  };
  const kpis = cfg.cards.map(c => allKpis[c]).filter(Boolean);

  const PERIODS: { key: Period; label: string }[] = [
    { key: "weekly",  label: "Weekly"  },
    { key: "monthly", label: "Monthly" },
    { key: "yearly",  label: "Yearly"  },
  ];

  return (
    <AppShell title={cfg.title} action={
      <div className="flex gap-2">
        <span className="hidden md:inline text-xs text-slate-500 self-center">{cfg.subtitle}</span>
        <a className="btn-primary" href="/reports">Reports</a>
      </div>
    }>
      <p className="md:hidden text-xs text-slate-500 -mt-2 mb-4">{cfg.subtitle}</p>

      {/* KPI cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 md:gap-4 mb-5">
        {kpis.map((k: any) => <StatCard key={k.label} {...k} />)}
      </div>

      {/* Production chart + Active Batches */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
        <div className="card p-4 md:p-5 lg:col-span-2">
          {/* Chart header row */}
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 mb-3">
            <div>
              <h3 className="font-semibold text-slate-800">Production vs Target</h3>
              <p className="text-xs text-slate-500 mt-0.5">Lira Plant · cartons produced</p>
            </div>
            {/* Period toggle */}
            <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1 self-start flex-shrink-0">
              {PERIODS.map(p => (
                <button
                  key={p.key}
                  onClick={() => setPeriod(p.key)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                    period === p.key ? "bg-white text-amber-700 shadow-sm" : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Summary + legend row */}
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 mb-3">
            <div className="flex flex-wrap gap-3 text-xs">
              <span className="text-slate-500">Total: <strong className="text-slate-800">{periodTotal.toLocaleString()}</strong></span>
              <span className="text-slate-500">Target: <strong className="text-slate-800">{periodTarget.toLocaleString()}</strong></span>
              <span className={`font-semibold ${periodAttain >= 90 ? "text-green-700" : periodAttain >= 75 ? "text-amber-700" : "text-red-600"}`}>
                {periodAttain}% attainment
              </span>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-500">
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-amber-500 inline-block"></span>Actual</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded border-2 border-dashed border-slate-300 bg-slate-100 inline-block"></span>Target</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-green-500 inline-block"></span>Above</span>
            </div>
          </div>

          <BarChart bars={bars} period={period} />
        </div>

        {/* Active Batches & OEE */}
        <div className="card p-4 md:p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold text-slate-800">Active Batches & OEE</h3>
            <a href="/production" className="text-xs font-semibold text-amber-700">View all</a>
          </div>
          <div className="space-y-2 flex-1">
            {db.batches.filter(b => b.status === "Running" || b.status === "Held").slice(0, 5).map(b => (
              <div key={b.id} className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 last:border-0">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-800 truncate">{b.id} · {b.product}</p>
                  <p className="text-xs text-slate-500">{b.line} · {b.actual.toLocaleString()}/{b.planned.toLocaleString()} · {Math.round(batchQuality(b))}% Q</p>
                </div>
                <StatusBadge status={b.status} />
              </div>
            ))}
            {!db.batches.some(b => b.status === "Running" || b.status === "Held") && (
              <p className="text-sm text-slate-500">No running batches.</p>
            )}
          </div>
          <div className="pt-3 mt-2 border-t border-slate-100 grid grid-cols-3 gap-2 text-center">
            {[
              { label: "Avail", val: Math.round((lines.reduce((s,l)=>s+l.availability,0)/Math.max(1,lines.length))*100) },
              { label: "Perf",  val: Math.round((lines.reduce((s,l)=>s+l.performance,0)/Math.max(1,lines.length))*100) },
              { label: "Qual",  val: Math.round((lines.reduce((s,l)=>s+l.quality,0)/Math.max(1,lines.length))*100) },
            ].map(m => (
              <div key={m.label}>
                <p className={`text-base font-bold ${m.val>=90?"text-green-700":m.val>=75?"text-amber-700":"text-red-600"}`}>{m.val}%</p>
                <p className="text-[10px] text-slate-400">{m.label}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Sales by Branch + Recent Orders */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
        <div className="card p-4 md:p-5">
          <h3 className="font-semibold text-slate-800 mb-4">Sales by Branch (UGX)</h3>
          <div className="space-y-3">
            {branchPerformance.map(b => (
              <div key={b.branch} className="flex items-center gap-3">
                <div className="w-16 sm:w-20 text-xs sm:text-sm text-slate-600 truncate">{b.branch}</div>
                <div className="flex-1 bg-slate-100 rounded-full h-2.5">
                  <div className="bg-emerald-600 h-2.5 rounded-full transition-all" style={{ width: `${(b.sales/maxBranch)*100}%` }} />
                </div>
                <div className="w-20 sm:w-24 text-xs sm:text-sm font-medium text-slate-700 text-right">{b.sales.toLocaleString()}</div>
              </div>
            ))}
            {!branchPerformance.length && <p className="text-sm text-slate-500">No sales orders recorded yet.</p>}
          </div>
        </div>

        <div className="card lg:col-span-2">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-semibold text-slate-800">Recent Orders</h3>
            <a href="/sales" className="text-xs font-semibold text-amber-700">View all</a>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th className="hidden sm:table-cell">Branch</th>
                  <th className="hidden md:table-cell">Items</th>
                  <th>Total (UGX)</th>
                  <th>Status</th>
                  <th className="hidden sm:table-cell">Date</th>
                </tr>
              </thead>
              <tbody>
                {db.orders.slice(0, 6).map(o => (
                  <tr key={o.id}>
                    <td className="font-medium text-slate-800">{o.id}</td>
                    <td className="max-w-[100px] truncate">{o.customer}</td>
                    <td className="hidden sm:table-cell">{o.branch}</td>
                    <td className="hidden md:table-cell">{o.items}</td>
                    <td>{o.total.toLocaleString()}</td>
                    <td><StatusBadge status={o.status} /></td>
                    <td className="hidden sm:table-cell">{o.date}</td>
                  </tr>
                ))}
                {!db.orders.length && <tr><td colSpan={7} className="text-center text-slate-500 py-6">No orders yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
