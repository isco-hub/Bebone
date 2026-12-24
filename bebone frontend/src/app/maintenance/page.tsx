"use client";
import { useEffect, useState, useMemo } from "react";
import AppShell from "@/components/AppShell";
import { StatusBadge, Modal, ProgressBar } from "@/components/Ui";
import { useDB, addAudit, notify, can, newId, queueSync } from "@/lib/store";
import { LINES, todayISO, nowHHMM, currentShift, eventMinutes, fmtDuration, computeLineOEE, plantOEE, nextPMDate } from "@/lib/production";
import type { WorkOrder, WorkOrderType, SpareUsage, SparePart, PMSchedule, SpareMovement, DowntimeEvent } from "@/lib/types";

type Tab = "workorders" | "pm" | "breakdowns" | "spares";

const ROOT_CAUSES = ["Mechanical", "Electrical", "Operator Error", "Material", "Wear & Tear", "External", "Unknown"];

const PAGE = 25;
function Pager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between px-4 py-2 border-t border-slate-200 text-xs text-slate-500">
      <span>{total} records · page {page} of {pages}</span>
      <div className="flex gap-1">
        <button disabled={page === 1} onClick={() => onPage(page - 1)} className="px-2 py-1 rounded border border-slate-200 disabled:opacity-40">‹</button>
        <button disabled={page === pages} onClick={() => onPage(page + 1)} className="px-2 py-1 rounded border border-slate-200 disabled:opacity-40">›</button>
      </div>
    </div>
  );
}

// W6 fix — correct PM compliance: count schedules whose lastDone is within the expected interval
function pmScheduleCompliance(schedule: PMSchedule[], today: string): number {
  if (!schedule.length) return 1;
  const freqDays: Record<string, number> = { Daily: 1, Weekly: 7, Monthly: 31, Quarterly: 92 };
  const onTime = schedule.filter(p => {
    if (!p.lastDone) return false;
    const maxGap = freqDays[p.frequency] ?? 31;
    const daysSince = Math.ceil((new Date(today).getTime() - new Date(p.lastDone).getTime()) / 86400000);
    return daysSince <= maxGap * 1.1;
  });
  return onTime.length / schedule.length;
}

// W5 — MTTR and MTBF helpers
function computeMTTR(workOrders: WorkOrder[]): number {
  const done = workOrders.filter(w => w.type === "Breakdown" && w.status === "Done" && w.downtimeMin);
  if (!done.length) return 0;
  return Math.round(done.reduce((s, w) => s + (w.downtimeMin || 0), 0) / done.length);
}
function computeMTBF(workOrders: WorkOrder[], downtimeEvents: DowntimeEvent[]): number {
  const breakdowns = workOrders.filter(w => w.type === "Breakdown" && w.status === "Done");
  if (breakdowns.length < 2) return 0;
  const totalDowntime = downtimeEvents.filter(e => e.category === "Breakdown").reduce((s, e) => s + e.durationMin, 0);
  const dates = breakdowns.map(w => new Date(w.openedAt || w.due).getTime()).sort((a, b) => a - b);
  const spanMin = (dates[dates.length - 1] - dates[0]) / 60000;
  const uptime = Math.max(0, spanMin - totalDowntime);
  return Math.round(uptime / breakdowns.length);
}

export default function MaintenancePage() {
  const { db, update, refresh } = useDB();
  const today = todayISO();
  const role = db.session?.role || "";
  const user = db.session?.name || "System";
  const canOperate = can(role, "maintenance"); // GM cannot operate — view only
  const isGM = role.toLowerCase().includes("gm") || role.toLowerCase().includes("executive");
  const canOverride = isGM; // GM can approve large transfers / escalations but not create WOs

  const workOrders = db.workOrders ?? [];
  const downtimeEvents = db.downtimeEvents ?? [];
  const spareParts = db.spareParts ?? [];
  const spareMovements = db.spareMovements ?? [];
  const pmSchedule = db.pmSchedule ?? [];

  // W1 + W9 fix — tick drives elapsed time re-render; refresh() fetches server data every 10s
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => { refresh(); setTick(x => x + 1); }, 10_000);
    return () => clearInterval(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [tab, setTab] = useState<Tab>("workorders");

  // W4 — WO search + filter state
  const [woQuery, setWoQuery] = useState("");
  const [woStatusFilter, setWoStatusFilter] = useState<"All"|"Open"|"In Progress"|"Done"|"Overdue">("All");
  const [woTypeFilter, setWoTypeFilter] = useState<"All"|"PM"|"Breakdown"|"Corrective"|"Inspection">("All");
  const [woPage, setWoPage] = useState(1);

  // W7 — spares search
  const [spareQuery, setSpareQuery] = useState("");
  const [sparePage, setSparePage] = useState(1);
  const [spareMovPage, setSpareMovPage] = useState(1);

  // breakdown filter
  const [bdQuery, setBdQuery] = useState("");
  const [bdPage, setBdPage] = useState(1);

  // modals
  const [woOpen, setWoOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [spareOpen, setSpareOpen] = useState(false);

  const [form, setForm] = useState({
    asset: "", line: "PET Line 1", type: "PM" as WorkOrderType,
    priority: "Medium" as "High"|"Medium"|"Low", due: today,
    technician: "", description: "",
    rootCause: "", // W8 — structured root cause
  });

  // W3 fix — multiple spares per WO completion
  const [completeForm, setCompleteForm] = useState({
    woId: "", downtimeMin: "0", notes: "",
    spares: [] as { sku: string; qty: string }[],
  });

  const [spareForm, setSpareForm] = useState({
    sku: "", mode: "issue" as "issue"|"receive", qty: "1", reason: "", woId: "",
  });

  // W4 — filtered + paged work orders
  const filteredWOs = useMemo(() => {
    const lq = woQuery.toLowerCase();
    return workOrders.filter(w =>
      (woStatusFilter === "All" || w.status === woStatusFilter) &&
      (woTypeFilter === "All" || w.type === woTypeFilter) &&
      (!lq || w.id.toLowerCase().includes(lq) || w.asset.toLowerCase().includes(lq) || w.technician.toLowerCase().includes(lq))
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workOrders, woQuery, woStatusFilter, woTypeFilter, tick]);

  const pagedWOs = useMemo(() => filteredWOs.slice((woPage - 1) * PAGE, woPage * PAGE), [filteredWOs, woPage]);

  // breakdown tab — filtered breakdowns
  const filteredBreakdowns = useMemo(() => {
    const lq = bdQuery.toLowerCase();
    return workOrders.filter(w =>
      w.type === "Breakdown" &&
      (!lq || w.asset.toLowerCase().includes(lq) || w.id.toLowerCase().includes(lq) || (w.notes || "").toLowerCase().includes(lq))
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workOrders, bdQuery, tick]);
  const pagedBreakdowns = useMemo(() => filteredBreakdowns.slice((bdPage - 1) * PAGE, bdPage * PAGE), [filteredBreakdowns, bdPage]);

  // W7 — filtered + paged spares
  const filteredSpares = useMemo(() => {
    const lq = spareQuery.toLowerCase();
    return spareParts.filter(s => !lq || s.name.toLowerCase().includes(lq) || s.sku.toLowerCase().includes(lq) || s.asset.toLowerCase().includes(lq));
  }, [spareParts, spareQuery]);
  const pagedSpares = useMemo(() => filteredSpares.slice((sparePage - 1) * PAGE, sparePage * PAGE), [filteredSpares, sparePage]);
  const pagedMovements = useMemo(() => spareMovements.slice((spareMovPage - 1) * PAGE, spareMovPage * PAGE), [spareMovements, spareMovPage]);

  // KPI derivations — depend on tick so elapsed times refresh (W1)
  const openWOs = useMemo(() => workOrders.filter(w => w.status !== "Done"), [workOrders, tick]);
  const overdue = useMemo(() => workOrders.filter(w => w.status !== "Done" && w.due < today), [workOrders, today, tick]);
  const activeBreakdowns = useMemo(() => workOrders.filter(w => w.type === "Breakdown" && w.status !== "Done"), [workOrders, tick]);
  const activeDowntime = useMemo(() => downtimeEvents.filter(d => !d.end), [downtimeEvents, tick]);
  const lowSpares = useMemo(() => spareParts.filter(s => s.onHand <= s.reorderPoint), [spareParts]);
  const lines = useMemo(() => computeLineOEE(db.batches ?? [], downtimeEvents, today, db.settings.shiftMinutes), [db.batches, downtimeEvents, today, tick]);
  const oee = useMemo(() => plantOEE(lines), [lines]);
  const pmCompliance = useMemo(() => pmScheduleCompliance(pmSchedule, today), [pmSchedule, today]);
  const mttr = useMemo(() => computeMTTR(workOrders), [workOrders]);
  const mtbf = useMemo(() => computeMTBF(workOrders, downtimeEvents), [workOrders, downtimeEvents]);

  // downtime Pareto by root cause (W8)
  const rootCausePareto = useMemo(() => {
    const map: Record<string, number> = {};
    workOrders.filter(w => w.type === "Breakdown" && w.downtimeMin).forEach(w => {
      const rc = (w.notes?.match(/Root cause: ([^·\n]+)/)?.[1]?.trim()) || "Unknown";
      map[rc] = (map[rc] || 0) + (w.downtimeMin || 0);
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [workOrders]);
  const maxPareto = Math.max(1, ...rootCausePareto.map(r => r[1]));

  // ── handlers ────────────────────────────────────────────────────────────────

  const submitWO = (e: React.FormEvent) => {
    e.preventDefault();
    const id = newId("WO", workOrders.map(w => w.id));
    const downtimeId = newId("DT", downtimeEvents.map(x => x.id));
    const openedAt = new Date().toLocaleString();
    const startedAt = form.type === "Breakdown" ? openedAt : undefined;
    update(d => {
      const wo: WorkOrder = {
        id, asset: form.asset || `${form.line} - Equipment`, line: form.line,
        type: form.type, priority: form.priority,
        status: form.type === "Breakdown" ? "In Progress" : "Open",
        due: form.due, technician: form.technician || "Unassigned",
        description: form.description, openedAt, startedAt,
        source: form.type === "Breakdown" ? "Maintenance breakdown log" : "Manual work order",
        // W8 — store structured root cause
        notes: form.rootCause ? `Root cause: ${form.rootCause}` : undefined,
      };
      d.workOrders.unshift(wo);
      if (form.type === "Breakdown") {
        d.downtimeEvents.unshift({
          id: downtimeId, line: form.line, category: "Breakdown",
          reason: form.description || form.asset || "Breakdown reported",
          date: today, start: nowHHMM(), durationMin: 0, shift: currentShift(),
          loggedBy: user, workOrderId: id,
          impact: form.priority === "High" ? "High" : "Medium",
        });
        notify(d, "downtime", `Breakdown on ${form.line}. WO ${id} in progress.`, "high", "maintenance");
      }
      addAudit(d, "CREATE", `Work order ${id}`, `${wo.type} · ${wo.asset} · ${wo.priority}${form.rootCause ? ` · RC: ${form.rootCause}` : ""}`);
    });
    setWoOpen(false);
    setForm({ asset: "", line: "PET Line 1", type: "PM", priority: "Medium", due: today, technician: "", description: "", rootCause: "" });
  };

  const startWO = (id: string) => {
    update(d => {
      const w = d.workOrders.find(x => x.id === id);
      if (!w) return;
      w.status = "In Progress";
      w.startedAt = new Date().toLocaleString();
      addAudit(d, "START", `Work order ${id}`, `${w.asset} started by ${w.technician}`);
      notify(d, "downtime", `WO ${id} started for ${w.asset}.`, "low", "maintenance");
    });
  };

  const openComplete = (w: WorkOrder) => {
    setCompleteForm({ woId: w.id, downtimeMin: String(w.downtimeMin || 0), notes: "", spares: [{ sku: "", qty: "1" }] });
    setCompleteOpen(true);
  };

  // W3 — add/remove spare rows in complete form
  const addSpareRow = () => setCompleteForm(f => ({ ...f, spares: [...f.spares, { sku: "", qty: "1" }] }));
  const removeSpareRow = (i: number) => setCompleteForm(f => ({ ...f, spares: f.spares.filter((_, idx) => idx !== i) }));
  const updateSpareRow = (i: number, field: "sku"|"qty", val: string) =>
    setCompleteForm(f => ({ ...f, spares: f.spares.map((r, idx) => idx === i ? { ...r, [field]: val } : r) }));

  const completeWO = (e: React.FormEvent) => {
    e.preventDefault();
    const completedAt = new Date().toLocaleString();
    const endedAt = nowHHMM();
    update(d => {
      const w = d.workOrders.find(x => x.id === completeForm.woId);
      if (!w) return;
      const mins = Math.max(0, Number(completeForm.downtimeMin) || 0);
      w.status = "Done"; w.completedAt = completedAt; w.downtimeMin = mins;
      w.notes = completeForm.notes || w.notes;
      w.spares = w.spares || [];
      // W3 — process all spare rows
      for (const row of completeForm.spares) {
        const qty = Math.max(0, Number(row.qty) || 0);
        if (!row.sku || qty <= 0) continue;
        const part = d.spareParts.find(s => s.sku === row.sku);
        if (!part) continue;
        const before = part.onHand;
        part.onHand = Math.max(0, part.onHand - qty);
        w.spares.push({ sku: part.sku, name: part.name, qty, unitCost: part.unitCost });
        // W10 — write movement record
        if (!d.spareMovements) d.spareMovements = [];
        d.spareMovements.unshift({ id: newId("SM", d.spareMovements.map(m => m.id)), sku: part.sku, name: part.name, type: "Issue", qty, before, after: part.onHand, reason: `WO ${w.id} completion`, woId: w.id, by: user, at: completedAt });
        addAudit(d, "SPARES ISSUE", `WO ${w.id}`, `${qty} × ${part.name}`);
        if (part.onHand <= part.reorderPoint) notify(d, "stock", `${part.name} at/below reorder point (${part.onHand} ${part.unit} left).`, "high", "maintenance");
      }
      const active = d.downtimeEvents.find(x => x.workOrderId === w.id && !x.end);
      if (active) {
        const elapsed = eventMinutes(active);
        active.end = endedAt;
        if (today !== active.date) active.endDate = today;
        active.durationMin = Math.max(elapsed, mins);
      }
      addAudit(d, "COMPLETE", `WO ${w.id}`, `${w.asset} · downtime ${fmtDuration(mins)}`);
      notify(d, "downtime", `WO ${w.id} completed for ${w.asset}. Downtime ${fmtDuration(mins)}.`, "low", "maintenance");
      queueSync(d, "WOComplete", `WO ${w.id} done`, { woId: w.id });
    });
    setCompleteOpen(false);
  };

  const generatePM = (p: PMSchedule) => {
    const existingOpen = workOrders.find(w => w.source === `PMS ${p.id}` && w.status !== "Done");
    if (existingOpen) { alert(`PM ${p.id} already has open WO ${existingOpen.id}.`); return; }
    const id = newId("WO", workOrders.map(w => w.id));
    update(d => {
      const wo: WorkOrder = {
        id, asset: p.asset, line: p.line, type: "PM", priority: "Medium", status: "Open",
        due: p.nextDue, technician: p.assignedTo || "Unassigned", description: p.task,
        openedAt: new Date().toLocaleString(), source: `PMS ${p.id}`,
      };
      d.workOrders.unshift(wo);
      addAudit(d, "CREATE", `WO ${id}`, `PM from ${p.id}: ${p.task}`);
      notify(d, "downtime", `PM WO ${id} created for ${p.asset} (due ${p.nextDue}).`, "medium", "maintenance");
    });
  };

  const markPMDone = (p: PMSchedule) => update(d => {
    const row = d.pmSchedule.find(x => x.id === p.id);
    if (!row) return;
    row.lastDone = today;
    row.nextDue = nextPMDate(today, row.frequency);
    addAudit(d, "PM DONE", `PM ${p.id}`, `${row.task} · next due ${row.nextDue}`);
    notify(d, "downtime", `PM ${p.id} done. Next due ${row.nextDue}.`, "low", "maintenance");
  });

  // W2 fix — spare modal receives the actual part clicked
  const openSpare = (part: SparePart, mode: "issue"|"receive") => {
    setSpareForm({ sku: part.sku, mode, qty: "1", reason: "", woId: "" });
    setSpareOpen(true);
  };

  const submitSpare = (e: React.FormEvent) => {
    e.preventDefault();
    const at = new Date().toLocaleString();
    update(d => {
      const part = d.spareParts.find(s => s.sku === spareForm.sku);
      if (!part) return;
      const qty = Math.max(1, Number(spareForm.qty) || 1);
      const before = part.onHand;
      if (spareForm.mode === "issue") part.onHand = Math.max(0, part.onHand - qty);
      else part.onHand += qty;
      // W10 — movement record
      if (!d.spareMovements) d.spareMovements = [];
      d.spareMovements.unshift({ id: newId("SM", d.spareMovements.map(m => m.id)), sku: part.sku, name: part.name, type: spareForm.mode === "issue" ? "Issue" : "Receive", qty, before, after: part.onHand, reason: spareForm.reason || "Store adjustment", woId: spareForm.woId || undefined, by: user, at });
      if (spareForm.woId && spareForm.mode === "issue") {
        const wo = d.workOrders.find(w => w.id === spareForm.woId);
        if (wo) { wo.spares = wo.spares || []; wo.spares.push({ sku: part.sku, name: part.name, qty, unitCost: part.unitCost }); }
      }
      addAudit(d, spareForm.mode === "issue" ? "SPARES ISSUE" : "SPARES RECEIVE", part.sku, `${qty} × ${part.name} · ${spareForm.reason || "store adjustment"}`);
      if (part.onHand <= part.reorderPoint) notify(d, "stock", `${part.name} at/below reorder point (${part.onHand} ${part.unit} left).`, "high", "maintenance");
    });
    setSpareOpen(false);
  };

  // ── render ────────────────────────────────────────────────────────────────
  return (
    <AppShell title="Maintenance, PM & Spares"
      action={<div className="flex gap-2">
        {canOperate && <button className="btn-ghost" onClick={() => { setForm(f => ({ ...f, type: "Breakdown", priority: "High" })); setWoOpen(true); }}>Log Breakdown</button>}
        {canOperate && <button className="btn-primary" onClick={() => { setForm(f => ({ ...f, type: "PM" })); setWoOpen(true); }}>+ Work Order</button>}
      </div>}>

      {/* KPI strip — W1: all memos include tick so they refresh every 10s */}
      <div className="grid grid-cols-2 lg:grid-cols-8 gap-3 mb-6">
        {([
          ["Open WOs",      openWOs.length,                   openWOs.length ? "warn" : "good"],
          ["Overdue",       overdue.length,                   overdue.length ? "bad" : "good"],
          ["Breakdowns",    activeBreakdowns.length,          activeBreakdowns.length ? "bad" : "good"],
          ["Plant OEE",     `${Math.round(oee * 100)}%`,      oee >= 0.85 ? "good" : oee >= 0.7 ? "warn" : "bad"],
          ["PM Compliance", `${Math.round(pmCompliance * 100)}%`, pmCompliance >= 0.9 ? "good" : pmCompliance >= 0.7 ? "warn" : "bad"],
          ["Low Spares",    lowSpares.length,                 lowSpares.length ? "warn" : "good"],
          ["MTTR",          mttr ? fmtDuration(mttr) : "—",  mttr && mttr > 120 ? "bad" : mttr ? "warn" : "good"],
          ["MTBF",          mtbf ? fmtDuration(mtbf) : "—",  mtbf && mtbf > 480 ? "good" : mtbf ? "warn" : "good"],
        ] as [string, string|number, string][]).map(([l, v, tone]) => (
          <div key={l} className="card p-4">
            <p className="text-xs text-slate-500">{l}</p>
            <p className={`text-xl font-bold mt-1 ${tone === "bad" ? "text-red-700" : tone === "warn" ? "text-amber-700" : "text-green-700"}`}>{String(v)}</p>
          </div>
        ))}
      </div>

      {/* tabs */}
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 mb-5">
        {([["workorders","Work Orders"],["pm","PM Schedule"],["breakdowns","Breakdowns"],["spares","Spare Parts"]] as [Tab,string][]).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-3 py-2 text-sm font-semibold border-b-2 -mb-px whitespace-nowrap ${tab === k ? "border-amber-700 text-amber-800" : "border-transparent text-slate-500 hover:text-slate-700"}`}>{l}</button>
        ))}
      </div>

      {/* ── WORK ORDERS TAB ── */}
      {tab === "workorders" && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="card xl:col-span-2">
            <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <h3 className="font-semibold text-slate-800">Work Orders</h3>
                <p className="text-xs text-slate-500">{filteredWOs.length} work order(s)</p>
              </div>
              {/* W4 — search + filters */}
              <div className="flex flex-wrap gap-2">
                <input className="input !w-40" placeholder="Search WOs…" value={woQuery}
                  onChange={e => { setWoQuery(e.target.value); setWoPage(1); }} />
                <select className="input !w-auto" value={woStatusFilter} onChange={e => { setWoStatusFilter(e.target.value as typeof woStatusFilter); setWoPage(1); }}>
                  <option value="All">All Status</option>
                  <option value="Open">Open</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Overdue">Overdue</option>
                  <option value="Done">Done</option>
                </select>
                <select className="input !w-auto" value={woTypeFilter} onChange={e => { setWoTypeFilter(e.target.value as typeof woTypeFilter); setWoPage(1); }}>
                  <option value="All">All Types</option>
                  <option value="PM">PM</option>
                  <option value="Breakdown">Breakdown</option>
                  <option value="Corrective">Corrective</option>
                  <option value="Inspection">Inspection</option>
                </select>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>WO</th><th>Asset / Line</th><th>Type</th><th>Priority</th><th>Due</th><th>Technician</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {pagedWOs.map(w => (
                    <tr key={w.id}>
                      <td className="font-medium text-slate-800">{w.id}<div className="text-[11px] text-slate-500">{w.source || "Manual"}</div></td>
                      <td>{w.asset}<div className="text-[11px] text-slate-500">{w.line || "—"}</div></td>
                      <td><StatusBadge status={w.type} /></td>
                      <td><StatusBadge status={w.priority} /></td>
                      <td className={w.status !== "Done" && w.due < today ? "text-red-700 font-semibold" : ""}>{w.due}</td>
                      <td>{w.technician}</td>
                      <td><StatusBadge status={w.status} /></td>
                      <td>
                        <div className="flex flex-wrap gap-x-2 gap-y-1">
                          {canOperate && (w.status === "Open" || w.status === "Scheduled" || w.status === "Overdue") && (
                            <button className="text-xs text-blue-700 font-semibold" onClick={() => startWO(w.id)}>Start</button>
                          )}
                          {canOperate && w.status !== "Done" && (
                            <button className="text-xs text-green-700 font-semibold" onClick={() => openComplete(w)}>Complete</button>
                          )}
                          {w.status === "Done" && <span className="text-[11px] text-slate-500">{w.completedAt || "Done"}</span>}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!pagedWOs.length && <tr><td colSpan={8} className="text-center text-slate-400 py-8">No work orders match filters.</td></tr>}
                </tbody>
              </table>
            </div>
            <Pager page={woPage} total={filteredWOs.length} onPage={setWoPage} />
          </div>

          <div className="space-y-4">
            {/* Line OEE — W1: lines memo includes tick */}
            <div className="card p-5">
              <h3 className="font-semibold text-slate-800 mb-4">Line OEE Snapshot</h3>
              <div className="space-y-4">
                {lines.map(l => (
                  <div key={l.line}>
                    <div className="flex justify-between text-sm mb-1">
                      <span className="font-medium text-slate-700">{l.line}</span>
                      <span className={`font-semibold ${l.oee < 0.7 ? "text-red-700" : l.oee < 0.85 ? "text-amber-700" : "text-green-700"}`}>{Math.round(l.oee * 100)}%</span>
                    </div>
                    <ProgressBar value={l.oee * 100} max={100} color={l.oee < 0.7 ? "bg-red-500" : l.oee < 0.85 ? "bg-amber-500" : "bg-green-500"} />
                    <p className="text-[11px] text-slate-500 mt-1">A {Math.round(l.availability * 100)}% · P {Math.round(l.performance * 100)}% · Q {Math.round(l.quality * 100)}% · {fmtDuration(l.downtimeMin)} downtime</p>
                  </div>
                ))}
                {!lines.length && <p className="text-sm text-slate-500">No line data today.</p>}
              </div>
            </div>
            {/* Active stops — W1: activeDowntime memo includes tick */}
            <div className="card p-5">
              <h3 className="font-semibold text-slate-800 mb-3">Active Stops</h3>
              <div className="space-y-2">
                {activeDowntime.map(e => (
                  <div key={e.id} className="text-sm border-b border-slate-100 last:border-0 pb-2 last:pb-0">
                    <p className="font-medium text-slate-800">{e.line}</p>
                    <p className="text-xs text-slate-500">{e.reason} · {fmtDuration(eventMinutes(e))}</p>
                  </div>
                ))}
                {!activeDowntime.length && <p className="text-sm text-slate-500">No active stops.</p>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── PM SCHEDULE TAB ── */}
      {tab === "pm" && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="card xl:col-span-2">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-slate-800">PM Schedule</h3>
                <p className="text-xs text-slate-500">{pmSchedule.length} schedule(s) · compliance {Math.round(pmCompliance * 100)}%</p>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>ID</th><th>Asset / Line</th><th>Task</th><th>Frequency</th><th>Last Done</th><th>Next Due</th><th>Assigned To</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {pmSchedule.map(p => {
                    const freqDays: Record<string, number> = { Daily: 1, Weekly: 7, Monthly: 31, Quarterly: 92 };
                    const maxGap = freqDays[p.frequency] ?? 31;
                    const daysSince = p.lastDone ? Math.ceil((new Date(today).getTime() - new Date(p.lastDone).getTime()) / 86400000) : 999;
                    const isOverdue = p.nextDue < today;
                    const isDue = !isOverdue && p.nextDue <= today;
                    const isCompliant = daysSince <= maxGap * 1.1;
                    return (
                      <tr key={p.id}>
                        <td className="font-medium text-slate-800">{p.id}</td>
                        <td>{p.asset}<div className="text-[11px] text-slate-500">{p.line}</div></td>
                        <td>{p.task}</td>
                        <td>{p.frequency}</td>
                        <td>{p.lastDone || "—"}</td>
                        <td className={isOverdue ? "text-red-700 font-semibold" : isDue ? "text-amber-700 font-semibold" : ""}>{p.nextDue}</td>
                        <td>{p.assignedTo || "—"}</td>
                        <td><span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${isCompliant ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>{isCompliant ? "On Time" : "Overdue"}</span></td>
                        <td>
                          <div className="flex gap-2">
                            {canOperate && <button className="text-xs text-amber-700 font-semibold" onClick={() => generatePM(p)}>Generate WO</button>}
                            {canOperate && <button className="text-xs text-green-700 font-semibold" onClick={() => markPMDone(p)}>Mark Done</button>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {!pmSchedule.length && <tr><td colSpan={9} className="text-center text-slate-400 py-8">No PM schedules configured.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
          <div className="card p-5">
            <h3 className="font-semibold text-slate-800 mb-4">PM Compliance</h3>
            <div className="mb-4">
              <div className="flex justify-between text-sm mb-1">
                <span className="text-slate-600">Overall</span>
                <span className={`font-semibold ${pmCompliance >= 0.9 ? "text-green-700" : pmCompliance >= 0.7 ? "text-amber-700" : "text-red-700"}`}>{Math.round(pmCompliance * 100)}%</span>
              </div>
              <ProgressBar value={pmCompliance * 100} max={100} color={pmCompliance >= 0.9 ? "bg-green-500" : pmCompliance >= 0.7 ? "bg-amber-500" : "bg-red-500"} />
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Total Schedules</span><span className="font-medium">{pmSchedule.length}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Overdue</span><span className="font-medium text-red-700">{pmSchedule.filter(p => p.nextDue < today).length}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Due Today</span><span className="font-medium text-amber-700">{pmSchedule.filter(p => p.nextDue === today).length}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Upcoming (7d)</span><span className="font-medium">{pmSchedule.filter(p => p.nextDue > today && p.nextDue <= new Date(Date.now() + 7*86400000).toISOString().slice(0,10)).length}</span></div>
            </div>
          </div>
        </div>
      )}

      {/* ── BREAKDOWNS TAB ── */}
      {tab === "breakdowns" && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="card xl:col-span-2">
            <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <h3 className="font-semibold text-slate-800">Breakdown Work Orders</h3>
                <p className="text-xs text-slate-500">{filteredBreakdowns.length} breakdown(s)</p>
              </div>
              <input className="input !w-48" placeholder="Search asset / WO…" value={bdQuery}
                onChange={e => { setBdQuery(e.target.value); setBdPage(1); }} />
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>WO</th><th>Asset / Line</th><th>Priority</th><th>Root Cause</th><th>Downtime</th><th>Opened</th><th>Completed</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {pagedBreakdowns.map(w => {
                    const rc = w.notes?.match(/Root cause: ([^·\n]+)/)?.[1]?.trim() || "—";
                    return (
                      <tr key={w.id}>
                        <td className="font-medium text-slate-800">{w.id}</td>
                        <td>{w.asset}<div className="text-[11px] text-slate-500">{w.line || "—"}</div></td>
                        <td><StatusBadge status={w.priority} /></td>
                        <td className="text-xs">{rc}</td>
                        <td>{w.downtimeMin ? fmtDuration(w.downtimeMin) : "—"}</td>
                        <td className="text-xs text-slate-500">{w.openedAt || "—"}</td>
                        <td className="text-xs text-slate-500">{w.completedAt || "—"}</td>
                        <td><StatusBadge status={w.status} /></td>
                        <td>
                          <div className="flex gap-2">
                            {canOperate && (w.status === "Open" || w.status === "Scheduled" || w.status === "Overdue") && (
                              <button className="text-xs text-blue-700 font-semibold" onClick={() => startWO(w.id)}>Start</button>
                            )}
                            {canOperate && w.status !== "Done" && (
                              <button className="text-xs text-green-700 font-semibold" onClick={() => openComplete(w)}>Complete</button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {!pagedBreakdowns.length && <tr><td colSpan={9} className="text-center text-slate-400 py-8">No breakdowns recorded.</td></tr>}
                </tbody>
              </table>
            </div>
            <Pager page={bdPage} total={filteredBreakdowns.length} onPage={setBdPage} />
          </div>

          {/* W5 + W8 — MTTR/MTBF + root cause Pareto */}
          <div className="space-y-4">
            <div className="card p-5">
              <h3 className="font-semibold text-slate-800 mb-4">Reliability KPIs</h3>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between"><span className="text-slate-500">MTTR (avg repair time)</span><span className={`font-semibold ${mttr > 120 ? "text-red-700" : "text-amber-700"}`}>{mttr ? fmtDuration(mttr) : "—"}</span></div>
                <div className="flex justify-between"><span className="text-slate-500">MTBF (avg time between)</span><span className={`font-semibold ${mtbf > 480 ? "text-green-700" : "text-amber-700"}`}>{mtbf ? fmtDuration(mtbf) : "—"}</span></div>
                <div className="flex justify-between"><span className="text-slate-500">Total Breakdowns</span><span className="font-medium">{workOrders.filter(w => w.type === "Breakdown").length}</span></div>
                <div className="flex justify-between"><span className="text-slate-500">Active Now</span><span className={`font-semibold ${activeBreakdowns.length ? "text-red-700" : "text-green-700"}`}>{activeBreakdowns.length}</span></div>
              </div>
            </div>
            {/* W8 — Downtime Pareto by root cause */}
            <div className="card p-5">
              <h3 className="font-semibold text-slate-800 mb-4">Downtime by Root Cause</h3>
              <div className="space-y-3">
                {rootCausePareto.map(([rc, mins]) => (
                  <div key={rc}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-600">{rc}</span>
                      <span className="font-medium text-slate-700">{fmtDuration(mins)}</span>
                    </div>
                    <div className="bg-slate-100 rounded-full h-2">
                      <div className="bg-red-500 h-2 rounded-full" style={{ width: `${(mins / maxPareto) * 100}%` }} />
                    </div>
                  </div>
                ))}
                {!rootCausePareto.length && <p className="text-sm text-slate-500">No breakdown data yet.</p>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── SPARE PARTS TAB ── */}
      {tab === "spares" && (
        <div className="space-y-4">
          {/* W7 — search */}
          <div className="card">
            <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <h3 className="font-semibold text-slate-800">Spare Parts Catalogue</h3>
                <p className="text-xs text-slate-500">{filteredSpares.length} part(s) · {lowSpares.length} at/below reorder</p>
              </div>
              <input className="input !w-56" placeholder="Search name / SKU / asset…" value={spareQuery}
                onChange={e => { setSpareQuery(e.target.value); setSparePage(1); }} />
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>SKU</th><th>Name</th><th>Asset</th><th>On Hand</th><th>Reorder Pt</th><th>Unit</th><th>Location</th><th>Unit Cost</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {pagedSpares.map(s => (
                    <tr key={s.sku}>
                      <td className="font-mono text-xs font-medium text-slate-800">{s.sku}</td>
                      <td>{s.name}</td>
                      <td>{s.asset}</td>
                      <td className={s.onHand <= s.reorderPoint ? "text-red-700 font-semibold" : ""}>{s.onHand.toLocaleString()}</td>
                      <td>{s.reorderPoint.toLocaleString()}</td>
                      <td>{s.unit}</td>
                      <td>{s.location}</td>
                      <td>UGX {s.unitCost.toLocaleString()}</td>
                      <td><span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${s.onHand <= s.reorderPoint ? "bg-red-100 text-red-800" : "bg-green-100 text-green-800"}`}>{s.onHand <= s.reorderPoint ? "Low" : "OK"}</span></td>
                      <td>
                        {canOperate && (
                          <div className="flex gap-2">
                            <button className="text-xs text-red-700 font-semibold" onClick={() => openSpare(s, "issue")}>Issue</button>
                            <button className="text-xs text-green-700 font-semibold" onClick={() => openSpare(s, "receive")}>Receive</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!pagedSpares.length && <tr><td colSpan={10} className="text-center text-slate-400 py-8">No spare parts found.</td></tr>}
                </tbody>
              </table>
            </div>
            <Pager page={sparePage} total={filteredSpares.length} onPage={setSparePage} />
          </div>

          {/* W10 — spare movements history */}
          <div className="card">
            <div className="p-4 border-b border-slate-200">
              <h3 className="font-semibold text-slate-800">Parts Movement History</h3>
              <p className="text-xs text-slate-500">All issue, receive, and adjustment transactions</p>
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>ID</th><th>SKU</th><th>Name</th><th>Type</th><th>Qty</th><th>Before</th><th>After</th><th>Reason</th><th>WO</th><th>By</th><th>At</th></tr></thead>
                <tbody>
                  {pagedMovements.map(m => (
                    <tr key={m.id}>
                      <td className="font-mono text-xs">{m.id}</td>
                      <td className="font-mono text-xs">{m.sku}</td>
                      <td>{m.name}</td>
                      <td><span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${m.type === "Issue" ? "bg-red-100 text-red-800" : m.type === "Receive" ? "bg-green-100 text-green-800" : "bg-slate-100 text-slate-700"}`}>{m.type}</span></td>
                      <td className="font-medium">{m.qty}</td>
                      <td className="text-slate-500">{m.before}</td>
                      <td className="font-medium">{m.after}</td>
                      <td className="text-xs text-slate-600">{m.reason}</td>
                      <td className="text-xs text-slate-500">{m.woId || "—"}</td>
                      <td className="text-xs">{m.by}</td>
                      <td className="text-xs text-slate-500">{m.at}</td>
                    </tr>
                  ))}
                  {!pagedMovements.length && <tr><td colSpan={11} className="text-center text-slate-400 py-8">No movements recorded yet.</td></tr>}
                </tbody>
              </table>
            </div>
            <Pager page={spareMovPage} total={spareMovements.length} onPage={setSpareMovPage} />
          </div>
        </div>
      )}

      {/* ── CREATE / LOG BREAKDOWN MODAL ── */}
      <Modal open={woOpen} onClose={() => setWoOpen(false)} title={form.type === "Breakdown" ? "Log Breakdown" : "New Work Order"}>
        <form onSubmit={submitWO} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Type</label>
              <select className="input" value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value as WorkOrderType }))}>
                <option value="PM">PM</option>
                <option value="Breakdown">Breakdown</option>
                <option value="Corrective">Corrective</option>
                <option value="Inspection">Inspection</option>
              </select>
            </div>
            <div>
              <label className="label">Priority</label>
              <select className="input" value={form.priority} onChange={e => setForm(f => ({ ...f, priority: e.target.value as typeof form.priority }))}>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
          </div>
          <div>
            <label className="label">Asset / Equipment</label>
            <input className="input" required value={form.asset} onChange={e => setForm(f => ({ ...f, asset: e.target.value }))} placeholder="e.g. Filler Machine #2" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Line</label>
              <select className="input" value={form.line} onChange={e => setForm(f => ({ ...f, line: e.target.value }))}>
                {LINES.map(l => <option key={l}>{l}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Due Date</label>
              <input className="input" type="date" value={form.due} onChange={e => setForm(f => ({ ...f, due: e.target.value }))} />
            </div>
          </div>
          <div>
            <label className="label">Technician</label>
            <input className="input" value={form.technician} onChange={e => setForm(f => ({ ...f, technician: e.target.value }))} placeholder="Assigned technician" />
          </div>
          <div>
            <label className="label">Description</label>
            <textarea className="input" rows={2} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder="Describe the issue or task…" />
          </div>
          {/* W8 — structured root cause for breakdowns */}
          {form.type === "Breakdown" && (
            <div>
              <label className="label">Root Cause Category</label>
              <select className="input" value={form.rootCause} onChange={e => setForm(f => ({ ...f, rootCause: e.target.value }))}>
                <option value="">— Select root cause —</option>
                {ROOT_CAUSES.map(rc => <option key={rc}>{rc}</option>)}
              </select>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-ghost" onClick={() => setWoOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary">{form.type === "Breakdown" ? "Log Breakdown" : "Create WO"}</button>
          </div>
        </form>
      </Modal>

      {/* ── COMPLETE WO MODAL ── */}
      <Modal open={completeOpen} onClose={() => setCompleteOpen(false)} title={`Complete WO ${completeForm.woId}`}>
        <form onSubmit={completeWO} className="space-y-3">
          <div>
            <label className="label">Downtime (minutes)</label>
            <input className="input" type="number" min="0" value={completeForm.downtimeMin}
              onChange={e => setCompleteForm(f => ({ ...f, downtimeMin: e.target.value }))} />
          </div>
          <div>
            <label className="label">Completion Notes</label>
            <textarea className="input" rows={2} value={completeForm.notes}
              onChange={e => setCompleteForm(f => ({ ...f, notes: e.target.value }))} placeholder="What was done?" />
          </div>
          {/* W3 — multiple spare parts */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="label mb-0">Spare Parts Used</label>
              <button type="button" className="text-xs text-amber-700 font-semibold" onClick={addSpareRow}>+ Add Part</button>
            </div>
            <div className="space-y-2">
              {completeForm.spares.map((row, i) => (
                <div key={i} className="flex gap-2 items-center">
                  <select className="input flex-1" value={row.sku} onChange={e => updateSpareRow(i, "sku", e.target.value)}>
                    <option value="">— Select part —</option>
                    {spareParts.map(s => <option key={s.sku} value={s.sku}>{s.name} ({s.onHand} {s.unit})</option>)}
                  </select>
                  <input className="input !w-20" type="number" min="1" placeholder="Qty" value={row.qty}
                    onChange={e => updateSpareRow(i, "qty", e.target.value)} />
                  {completeForm.spares.length > 1 && (
                    <button type="button" className="text-red-500 text-lg leading-none" onClick={() => removeSpareRow(i)}>×</button>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-ghost" onClick={() => setCompleteOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary">Complete WO</button>
          </div>
        </form>
      </Modal>

      {/* ── SPARE ISSUE / RECEIVE MODAL ── */}
      <Modal open={spareOpen} onClose={() => setSpareOpen(false)} title={spareForm.mode === "issue" ? "Issue Spare Part" : "Receive Spare Part"}>
        <form onSubmit={submitSpare} className="space-y-3">
          <div>
            <label className="label">Part</label>
            {/* W2 fix — part is pre-selected from the row clicked; user can change if needed */}
            <select className="input" value={spareForm.sku} onChange={e => setSpareForm(f => ({ ...f, sku: e.target.value }))}>
              <option value="">— Select part —</option>
              {spareParts.map(s => <option key={s.sku} value={s.sku}>{s.name} — {s.sku} ({s.onHand} {s.unit})</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Quantity</label>
              <input className="input" type="number" min="1" value={spareForm.qty}
                onChange={e => setSpareForm(f => ({ ...f, qty: e.target.value }))} />
            </div>
            <div>
              <label className="label">Mode</label>
              <select className="input" value={spareForm.mode} onChange={e => setSpareForm(f => ({ ...f, mode: e.target.value as "issue"|"receive" }))}>
                <option value="issue">Issue (out)</option>
                <option value="receive">Receive (in)</option>
              </select>
            </div>
          </div>
          <div>
            <label className="label">Reason / Reference</label>
            <input className="input" value={spareForm.reason} onChange={e => setSpareForm(f => ({ ...f, reason: e.target.value }))} placeholder="e.g. Scheduled maintenance, PO-1234" />
          </div>
          {spareForm.mode === "issue" && (
            <div>
              <label className="label">Link to Work Order (optional)</label>
              <select className="input" value={spareForm.woId} onChange={e => setSpareForm(f => ({ ...f, woId: e.target.value }))}>
                <option value="">— None —</option>
                {workOrders.filter(w => w.status !== "Done").map(w => <option key={w.id} value={w.id}>{w.id} · {w.asset}</option>)}
              </select>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-ghost" onClick={() => setSpareOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary">{spareForm.mode === "issue" ? "Issue" : "Receive"}</button>
          </div>
        </form>
      </Modal>

    </AppShell>
  );
}
