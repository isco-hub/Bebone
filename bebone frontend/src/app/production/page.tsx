"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import AppShell from "@/components/AppShell";
import { StatusBadge, ProgressBar, Modal } from "@/components/Ui";
import { useDB, addAudit, notify, newId } from "@/lib/store";
import {
  getLines, todayISO, nowHHMM, addMinutesWithDate, currentShift,
  eventMinutes, fmtDuration, batchAttainment, batchQuality,
  computeLineOEE, plantOEE, dailySummary, inputRequirementKg,
  consumeBatchInputs, createFinishedLot, computeTrend, addDaysISO,
} from "@/lib/production";
import type { Batch, DowntimeEvent } from "@/lib/types";
import type { ProductionLine } from "@/lib/schema";

type Tab = "overview" | "batches" | "downtime" | "yield" | "settings";
type ShiftFilter = "All" | "Day" | "Night";
type BatchForm = {
  product: string; line: string; planned: string; shift: "Day" | "Night";
  plannedMinutes: string; supervisor: string; inputLotIds: string[];
  endDate: string;
};
type EditForm = BatchForm & { id: string; notes: string };

const PAGE = 15;
const DT_CATEGORIES: DowntimeEvent["category"][] = [
  "Breakdown","Changeover","CIP/Sanitation","Material Shortage","Quality Hold","Utility","No Demand","Other",
];

function Pager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 text-xs text-slate-500">
      <span>{total} records · page {page} of {pages}</span>
      <div className="flex gap-1">
        <button disabled={page === 1} onClick={() => onPage(page - 1)} className="px-2 py-1 rounded border border-slate-200 disabled:opacity-40">‹</button>
        <button disabled={page === pages} onClick={() => onPage(page + 1)} className="px-2 py-1 rounded border border-slate-200 disabled:opacity-40">›</button>
      </div>
    </div>
  );
}

export default function ProductionPage() {
  const { db, update } = useDB();
  const today = todayISO();
  const role = db.session?.role || "";
  const r = role.toLowerCase();
  const isProductionManager = r.includes("production");
  const isGM = r.includes("gm") || r.includes("executive");
  const canOperate = isProductionManager;           // GM cannot operate — view only
  const canOverrideHold = isProductionManager || isGM;
  const viewOnly = !isProductionManager && !isGM;
  const target = db.settings?.dailyTarget || 18000;
  const stretch = db.settings?.stretchTarget || 40000;

  const dbLines: ProductionLine[] = db.productionLines ?? [];
  const activeLineNames = getLines(dbLines);

  const catalogueProducts = (db.productCatalogue ?? [])
    .filter(p => p.active)
    .map(p => p.product);
  const productList: string[] = catalogueProducts.length ? catalogueProducts : [
    "Beb Big Men 330ml Can", "Beb Mixed Fruit 500ml", "Beb Mixed Fruit 1L",
    "Beb Kombucha 330ml", "Beb Box Wine 5L",
  ];

  const emptyBatchForm = useCallback((): BatchForm => ({
    product: productList[0] ?? "Beb Mixed Fruit 500ml",
    line: activeLineNames[0] ?? "PET Line 1",
    planned: "5000", shift: currentShift(),
    plannedMinutes: String(db.settings?.shiftMinutes || 480),
    supervisor: "", inputLotIds: [], endDate: "",
  }), [productList, activeLineNames, db.settings?.shiftMinutes]);

  const [tab, setTab] = useState<Tab>("overview");
  const [batchOpen, setBatchOpen] = useState(false);
  const [outputOpen, setOutputOpen] = useState(false);
  const [counterOpen, setCounterOpen] = useState<string | null>(null);
  const [downtimeOpen, setDowntimeOpen] = useState(false);
  const [editForm, setEditForm] = useState<EditForm | null>(null);
  const [viewBatch, setViewBatch] = useState<Batch | null>(null);

  const [form, setForm] = useState<BatchForm>(emptyBatchForm);
  const [outputForm, setOutputForm] = useState({ batchId: "", actual: "", rejects: "" });
  const [counterForm, setCounterForm] = useState({ count: "", rejects: "", note: "" });
  const [downtimeForm, setDowntimeForm] = useState<{
    batchId: string; line: string; category: DowntimeEvent["category"];
    reason: string; duration: string; impact: DowntimeEvent["impact"];
    active: boolean; shift: "Day" | "Night";
  }>({
    batchId: "", line: activeLineNames[0] ?? "PET Line 1",
    category: "Breakdown",
    reason: "", duration: "15", impact: "Medium",
    active: false, shift: currentShift(),
  });
  const [targetForm, setTargetForm] = useState({
    dailyTarget: String(db.settings?.dailyTarget || 18000),
    stretchTarget: String(db.settings?.stretchTarget || 40000),
    shiftMinutes: String(db.settings?.shiftMinutes || 480),
  });
  const [newLineName, setNewLineName] = useState("");

  const [shiftFilter, setShiftFilter] = useState<ShiftFilter>("All");
  const [batchSearch, setBatchSearch] = useState("");
  const [batchDateFilter, setBatchDateFilter] = useState(today);
  const [dtFromDate, setDtFromDate] = useState(today);
  const [dtToDate, setDtToDate] = useState(today);
  const [dtSearch, setDtSearch] = useState("");
  const [trendFrom, setTrendFrom] = useState(addDaysISO(today, -6));
  const [trendTo, setTrendTo] = useState(today);
  const [batchPage, setBatchPage] = useState(1);
  const [dtPage, setDtPage] = useState(1);

  // Sync targetForm when remote settings change (e.g. after a background sync)
  useEffect(() => {
    setTargetForm({
      dailyTarget: String(db.settings?.dailyTarget || 18000),
      stretchTarget: String(db.settings?.stretchTarget || 40000),
      shiftMinutes: String(db.settings?.shiftMinutes || 480),
    });
  }, [db.settings?.dailyTarget, db.settings?.stretchTarget, db.settings?.shiftMinutes]);

  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick(x => x + 1), 30_000);
    return () => clearInterval(t);
  }, []);

  // safe aliases – guard against undefined during initial server-state load
  const batches = db.batches ?? [];
  const downtimeEvents = db.downtimeEvents ?? [];
  const lots = db.lots ?? [];
  const shiftMin = db.settings?.shiftMinutes || 480;

  // ── derived data ──────────────────────────────────────────────────────────
  const summary = useMemo(() => dailySummary(batches, downtimeEvents, today, target), [batches, downtimeEvents, today, target]);
  const lineOEEs = useMemo(() => computeLineOEE(batches, downtimeEvents, today, shiftMin, shiftFilter, activeLineNames), [batches, downtimeEvents, today, shiftMin, shiftFilter, activeLineNames]);
  const oee = useMemo(() => Math.round(plantOEE(lineOEEs) * 100), [lineOEEs]);
  const activeDowntime = useMemo(() => downtimeEvents.filter(e => !e.end && e.date === today), [downtimeEvents, today]);

  const filteredBatches = useMemo(() => {
    const q = batchSearch.toLowerCase();
    return batches.filter(b => {
      const dateMatch = b.date === batchDateFilter || b.endDate === batchDateFilter;
      const searchMatch = !q || b.product.toLowerCase().includes(q) || b.line.toLowerCase().includes(q) || b.id.toLowerCase().includes(q) || (b.supervisor || "").toLowerCase().includes(q) || (b.notes || "").toLowerCase().includes(q);
      const shiftMatch = shiftFilter === "All" || b.shift === shiftFilter;
      return dateMatch && searchMatch && shiftMatch;
    });
  }, [batches, batchSearch, batchDateFilter, shiftFilter]);

  const pagedBatches = useMemo(() => filteredBatches.slice((batchPage - 1) * PAGE, batchPage * PAGE), [filteredBatches, batchPage]);

  const filteredDowntime = useMemo(() => {
    const q = dtSearch.toLowerCase();
    return downtimeEvents.filter(e => {
      const dateMatch = e.date >= dtFromDate && e.date <= dtToDate;
      const searchMatch = !q || e.line.toLowerCase().includes(q) || e.category.toLowerCase().includes(q) || e.reason.toLowerCase().includes(q);
      const shiftMatch = shiftFilter === "All" || e.shift === shiftFilter;
      return dateMatch && searchMatch && shiftMatch;
    });
  }, [downtimeEvents, dtFromDate, dtToDate, dtSearch, shiftFilter]);

  const pagedDowntime = useMemo(() => filteredDowntime.slice((dtPage - 1) * PAGE, dtPage * PAGE), [filteredDowntime, dtPage]);

  const downtimePareto = useMemo(() => {
    const map: Record<string, { count: number; min: number }> = {};
    filteredDowntime.forEach(e => {
      if (!map[e.category]) map[e.category] = { count: 0, min: 0 };
      map[e.category].count++;
      map[e.category].min += eventMinutes(e);
    });
    return Object.entries(map).sort((a, b) => b[1].min - a[1].min);
  }, [filteredDowntime]);

  const trendData = useMemo(() => computeTrend(batches, downtimeEvents, trendFrom, trendTo, shiftMin, activeLineNames), [batches, downtimeEvents, trendFrom, trendTo, shiftMin, activeLineNames]);

  const releasedLots = useMemo(() => lots.filter(l => l.type === "Input" && l.qc === "Released" && l.qty > 0), [lots]);

  const runningBatchesToday = useMemo(() => batches.filter(b => b.date === today && b.status === "Running"), [batches, today]);

  // ── line conflict check ───────────────────────────────────────────────────
  const hasLineConflict = useCallback((line: string, shift: string, excludeId?: string): boolean => {
    return batches.some(b =>
      b.id !== excludeId &&
      b.line === line &&
      b.shift === shift &&
      b.date === today &&
      b.status !== "Completed"
    );
  }, [batches, today]);

  // ── handlers ──────────────────────────────────────────────────────────────
  function createBatch() {
    const planned = parseInt(form.planned) || 0;
    if (!form.product || !form.line || planned <= 0) return alert("Fill all required fields.");
    if (hasLineConflict(form.line, form.shift)) {
      if (!confirm(`${form.line} already has an active ${form.shift} shift batch. Add anyway?`)) return;
    }
    const id = newId("B", batches.map(b => b.id));
    update(d => {
      d.batches.unshift({
        id, product: form.product, line: form.line, planned,
        actual: 0, status: "Planned", yieldPct: 0,
        date: today, endDate: form.endDate || undefined,
        shift: form.shift,
        plannedMinutes: parseInt(form.plannedMinutes) || 480,
        rejects: 0, startTime: nowHHMM(),
        supervisor: form.supervisor, branch: d.session?.branch || "Lira Plant",
        inputLotIds: form.inputLotIds, notes: "",
      });
      addAudit(d, "Create", "Batch", `${id} – ${form.product} on ${form.line}`);
      notify(d, "downtime", `Batch ${id} planned on ${form.line}`, "low", "production");
    });
    setBatchOpen(false);
    setForm(emptyBatchForm());
  }

  function startBatch(id: string) {
    update(d => {
      const b = d.batches.find(x => x.id === id);
      if (!b || b.status !== "Planned") return;
      b.status = "Running"; b.startTime = nowHHMM();
      addAudit(d, "Start", "Batch", `${id} started`);
    });
  }

  function holdBatch(id: string) {
    update(d => {
      const b = d.batches.find(x => x.id === id);
      if (!b || b.status !== "Running") return;
      b.status = "Held";
      addAudit(d, "Hold", "Batch", `${id} placed on hold`);
      notify(d, "qa", `Batch ${id} on hold`, "high", "production");
    });
  }

  function resumeBatch(id: string) {
    update(d => {
      const b = d.batches.find(x => x.id === id);
      if (!b || b.status !== "Held") return;
      b.status = "Running";
      addAudit(d, "Resume", "Batch", `${id} resumed`);
    });
  }

  function completeBatch() {
    const { batchId, actual, rejects } = outputForm;
    const actualN = parseInt(actual) || 0;
    const rejectsN = parseInt(rejects) || 0;
    if (!batchId || actualN < 0) return alert("Enter valid output.");
    const preBatch = db.batches.find(x => x.id === batchId);
    if (!preBatch) return;
    let preUsed: { lotId: string; product: string; qty: number; unit: string }[] | undefined;
    if (inputRequirementKg(preBatch.product, actualN) > 0 && preBatch.inputLotIds?.length) {
      const result = consumeBatchInputs(db.lots.map(l => ({ ...l })), { ...preBatch, actual: actualN, rejects: rejectsN });
      if (!result.ok) return alert(`Insufficient input lots. Shortfall: ${result.shortfall.toFixed(2)} kg`);
      preUsed = result.used;
    }
    update(d => {
      const b = d.batches.find(x => x.id === batchId);
      if (!b) return;
      if (preUsed) b.inputsUsed = preUsed;
      b.actual = actualN; b.rejects = rejectsN;
      b.yieldPct = actualN > 0 ? Math.round(((actualN - rejectsN) / actualN) * 100) : 0;
      b.status = "Completed"; b.endTime = nowHHMM();
      b.endDate = b.endDate || today;
      const lot = createFinishedLot(b, d.lots);
      if (!d.lots.find(l => l.id === lot.id)) d.lots.push(lot);
      b.lotId = lot.id;
      addAudit(d, "Complete", "Batch", `${batchId} – actual ${actualN}, rejects ${rejectsN}`);
      notify(d, "downtime", `Batch ${batchId} completed. Lot ${lot.id} pending QA.`, "low", "production");
    });
    setOutputOpen(false);
    setOutputForm({ batchId: "", actual: "", rejects: "" });
  }

  function saveCounter(batchId: string) {
    const count = parseInt(counterForm.count) || 0;
    if (count <= 0) return alert("Enter a valid count.");
    update(d => {
      const b = d.batches.find(x => x.id === batchId);
      if (!b) return;
      if (!b.counterReadings) b.counterReadings = [];
      b.counterReadings.push({ time: nowHHMM(), count, rejects: parseInt(counterForm.rejects) || 0, note: counterForm.note });
      // update running totals
      b.actual = b.counterReadings.reduce((s, c) => s + c.count, 0);
      b.rejects = b.counterReadings.reduce((s, c) => s + c.rejects, 0);
      addAudit(d, "Counter", "Batch", `${batchId} +${count} units at ${nowHHMM()}`);
    });
    setCounterOpen(null);
    setCounterForm({ count: "", rejects: "", note: "" });
  }

  function logDowntime() {
    const dur = parseInt(downtimeForm.duration) || 0;
    if (!downtimeForm.line || !downtimeForm.reason) return alert("Fill line and reason.");
    const id = newId("DT", downtimeEvents.map(e => e.id));
    update(d => {
      const evt: DowntimeEvent = {
        id, batchId: downtimeForm.batchId || undefined,
        line: downtimeForm.line, category: downtimeForm.category,
        reason: downtimeForm.reason, date: today, start: nowHHMM(),
        end: downtimeForm.active ? undefined : nowHHMM(),
        shift: downtimeForm.shift as "Day" | "Night",
        durationMin: downtimeForm.active ? 0 : dur,
        loggedBy: d.session?.name || "System",
        impact: downtimeForm.impact,
      };
      d.downtimeEvents.unshift(evt);
      if (downtimeForm.category === "Breakdown") {
        const woId = newId("WO", d.workOrders.map(w => w.id));
        d.workOrders.unshift({
          id: woId, asset: downtimeForm.line, line: downtimeForm.line,
          type: "Breakdown", priority: "High", status: "Open",
          due: today, technician: "", description: downtimeForm.reason,
          openedAt: new Date().toISOString(), source: id,
        });
        evt.workOrderId = woId;
      }
      addAudit(d, "Log", "Downtime", `${id} – ${downtimeForm.category} on ${downtimeForm.line}`);
      notify(d, "downtime", `Downtime: ${downtimeForm.category} on ${downtimeForm.line}`, downtimeForm.impact === "High" ? "high" : "medium", "production");
    });
    setDowntimeOpen(false);
    setDowntimeForm({ batchId: "", line: activeLineNames[0] ?? "PET Line 1", category: "Breakdown" as DowntimeEvent["category"], reason: "", duration: "15", impact: "Medium" as DowntimeEvent["impact"], active: false, shift: currentShift() });
  }

  function endDowntime(id: string) {
    update(d => {
      const e = d.downtimeEvents.find(x => x.id === id);
      if (!e || e.end) return;
      e.end = nowHHMM();
      e.durationMin = eventMinutes(e);
      if (e.workOrderId) {
        const wo = d.workOrders.find(w => w.id === e.workOrderId);
        if (wo) wo.downtimeMin = e.durationMin;
      }
      addAudit(d, "End", "Downtime", `${id} ended – ${e.durationMin}min`);
    });
  }

  function saveEdit() {
    if (!editForm) return;
    const planned = parseInt(editForm.planned) || 0;
    if (planned <= 0) return alert("Planned must be > 0.");
    update(d => {
      const b = d.batches.find(x => x.id === editForm.id);
      if (!b || b.status === "Completed") return;
      b.product = editForm.product; b.line = editForm.line;
      b.planned = planned; b.shift = editForm.shift;
      b.plannedMinutes = parseInt(editForm.plannedMinutes) || 480;
      b.supervisor = editForm.supervisor;
      b.inputLotIds = editForm.inputLotIds;
      b.notes = editForm.notes;
      b.endDate = editForm.endDate || undefined;
      addAudit(d, "Edit", "Batch", `${editForm.id} updated`);
    });
    setEditForm(null);
  }

  function saveSettings() {
    update(d => {
      d.settings.dailyTarget = parseInt(targetForm.dailyTarget) || 18000;
      d.settings.stretchTarget = parseInt(targetForm.stretchTarget) || 40000;
      d.settings.shiftMinutes = parseInt(targetForm.shiftMinutes) || 480;
      addAudit(d, "Update", "Settings", "Production targets updated");
    });
  }

  function addLine() {
    const name = newLineName.trim();
    if (!name) return;
    if (db.productionLines.some(l => l.name.toLowerCase() === name.toLowerCase())) return alert("Line already exists.");
    update(d => {
      d.productionLines.push({ id: newId("L", d.productionLines.map(l => l.id)), name, active: true });
      addAudit(d, "Add", "ProductionLine", name);
    });
    setNewLineName("");
  }

  function toggleLine(id: string) {
    update(d => {
      const l = d.productionLines.find(x => x.id === id);
      if (l) { l.active = !l.active; addAudit(d, "Toggle", "ProductionLine", `${l.name} → ${l.active ? "active" : "inactive"}`); }
    });
  }

  const trendKPIs = useMemo(() => {
    const totalActual = trendData.reduce((s, d) => s + d.actual, 0);
    const totalPlanned = trendData.reduce((s, d) => s + d.planned, 0);
    const totalRejects = trendData.reduce((s, d) => s + d.rejects, 0);
    const avgOEE = trendData.length ? Math.round(trendData.reduce((s, d) => s + d.oee, 0) / trendData.length) : 0;
    const avgQuality = totalActual > 0 ? Math.round(((totalActual - totalRejects) / totalActual) * 100) : 0;
    const totalDt = trendData.reduce((s, d) => s + d.downtimeMin, 0);
    return [
      { label: "Total Output", value: totalActual.toLocaleString(), sub: `of ${totalPlanned.toLocaleString()} planned` },
      { label: "Avg OEE", value: `${avgOEE}%`, sub: `over ${trendData.length} days` },
      { label: "Avg Quality", value: `${avgQuality}%`, sub: `${totalRejects.toLocaleString()} total rejects` },
      { label: "Total Downtime", value: fmtDuration(totalDt), sub: `across ${trendData.filter(d => d.downtimeMin > 0).length} days` },
    ];
  }, [trendData]);

  const maxDtMin = Math.max(1, ...downtimePareto.map(([, v]) => v.min));

  // ── render ────────────────────────────────────────────────────────────────
  return (
    <AppShell
      title="Production"
      action={
        canOperate ? (
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={() => setDowntimeOpen(true)}>Log Downtime</button>
            <button className="btn-primary" onClick={() => { setForm(emptyBatchForm()); setBatchOpen(true); }}>+ New Batch</button>
          </div>
        ) : null
      }
    >
      {viewOnly && <div className="mb-4 rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-sm text-slate-600">View-only access. Contact Production Manager to make changes.</div>}
      {isGM && <div className="mb-4 rounded-xl bg-blue-50 border border-blue-200 px-4 py-3 text-sm text-blue-700">GM view — read access across all lines + override hold. Operational changes require Production Manager.</div>}

      {/* Tab bar */}
      <div className="flex gap-1 mb-5 border-b border-slate-200 overflow-x-auto">
        {(["overview","batches","downtime","yield","settings"] as Tab[]).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium capitalize whitespace-nowrap border-b-2 -mb-px transition-colors ${tab === t ? "border-amber-600 text-amber-700" : "border-transparent text-slate-500 hover:text-slate-700"}`}>
            {t}
          </button>
        ))}
      </div>

      {/* ── OVERVIEW ── */}
      {tab === "overview" && (
        <div className="space-y-5">
          {/* KPI strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="card p-4">
              <p className="text-xs text-slate-500 font-medium">Today Output</p>
              <p className="text-2xl font-bold text-slate-800 mt-1">{summary.actual.toLocaleString()}</p>
              <p className="text-xs text-amber-700 mt-1">Target {target.toLocaleString()}</p>
              <ProgressBar value={summary.actual} max={stretch} color={summary.actual >= target ? "bg-green-500" : "bg-amber-500"} />
            </div>
            <div className="card p-4">
              <p className="text-xs text-slate-500 font-medium">Plant OEE</p>
              <p className={`text-2xl font-bold mt-1 ${oee >= 75 ? "text-green-700" : oee >= 50 ? "text-amber-700" : "text-red-700"}`}>{oee}%</p>
              <p className="text-xs text-slate-500 mt-1">{lineOEEs.length} line{lineOEEs.length !== 1 ? "s" : ""} active</p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-slate-500 font-medium">Downtime Today</p>
              <p className="text-2xl font-bold text-slate-800 mt-1">{fmtDuration(summary.downtimeMin)}</p>
              <p className={`text-xs mt-1 ${activeDowntime.length ? "text-red-600 font-semibold" : "text-slate-500"}`}>
                {activeDowntime.length ? `${activeDowntime.length} active event${activeDowntime.length > 1 ? "s" : ""}` : "No active events"}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-slate-500 font-medium">Rejects Today</p>
              <p className="text-2xl font-bold text-slate-800 mt-1">{summary.rejects.toLocaleString()}</p>
              <p className="text-xs text-slate-500 mt-1">
                {summary.actual > 0 ? `${((summary.rejects / summary.actual) * 100).toFixed(1)}% reject rate` : "No output yet"}
              </p>
            </div>
          </div>

          {/* Shift filter */}
          <div className="flex gap-2 items-center">
            <span className="text-xs text-slate-500 font-medium">Shift:</span>
            {(["All","Day","Night"] as ShiftFilter[]).map(s => (
              <button key={s} onClick={() => setShiftFilter(s)}
                className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${shiftFilter === s ? "bg-amber-600 text-white border-amber-600" : "border-slate-200 text-slate-600 hover:border-amber-400"}`}>
                {s}
              </button>
            ))}
          </div>

          {/* Active downtime alert */}
          {activeDowntime.length > 0 && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 space-y-2">
              <p className="text-red-700 font-semibold text-sm">🔴 Active Downtime Events</p>
              {activeDowntime.map(e => (
                <div key={e.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-red-800">{e.line} — {e.category}: {e.reason}</span>
                  <span className="text-xs text-red-600">{fmtDuration(eventMinutes(e))}</span>
                  {canOperate && <button onClick={() => endDowntime(e.id)} className="text-xs btn-secondary">End</button>}
                </div>
              ))}
            </div>
          )}

          {/* Line OEE table */}
          <div className="card">
            <div className="p-4 border-b border-slate-200">
              <h3 className="font-semibold text-slate-800">Line OEE — {today}</h3>
              <p className="text-xs text-slate-500">Availability × Performance × Quality</p>
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th>Line</th><th>Planned</th><th>Actual</th><th>Rejects</th><th>Downtime</th><th>Avail</th><th>Perf</th><th>Quality</th><th>OEE</th></tr>
                </thead>
                <tbody>
                  {lineOEEs.map(l => (
                    <tr key={l.line}>
                      <td className="font-medium">{l.line}</td>
                      <td>{l.planned.toLocaleString()}</td>
                      <td>{l.actual.toLocaleString()}</td>
                      <td>{l.rejects.toLocaleString()}</td>
                      <td>{fmtDuration(l.downtimeMin)}</td>
                      <td>{Math.round(l.availability * 100)}%</td>
                      <td>{Math.round(l.performance * 100)}%</td>
                      <td>{Math.round(l.quality * 100)}%</td>
                      <td className={`font-bold ${l.oee * 100 >= 75 ? "text-green-700" : l.oee * 100 >= 50 ? "text-amber-700" : "text-red-700"}`}>{Math.round(l.oee * 100)}%</td>
                    </tr>
                  ))}
                  {!lineOEEs.length && <tr><td colSpan={9} className="text-center text-slate-500 py-6">No production data for today.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          {/* Running batches */}
          <div className="card">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-semibold text-slate-800">Running Batches</h3>
              <button className="text-xs font-semibold text-amber-700" onClick={() => setTab("batches")}>View all</button>
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th>ID</th><th>Product</th><th>Line</th><th>Shift</th><th>Planned</th><th>Actual</th><th>Quality</th><th>Status</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {runningBatchesToday.map(b => (
                    <tr key={b.id}>
                      <td className="font-mono text-xs">{b.id}</td>
                      <td>{b.product}</td>
                      <td>{b.line}</td>
                      <td>{b.shift}</td>
                      <td>{b.planned.toLocaleString()}</td>
                      <td>{b.actual.toLocaleString()}</td>
                      <td>{Math.round(batchQuality(b))}%</td>
                      <td><StatusBadge status={b.status} /></td>
                      <td>
                        {canOperate && (
                          <div className="flex gap-1">
                            <button className="text-xs btn-secondary" onClick={() => { setCounterOpen(b.id); setCounterForm({ count: "", rejects: "", note: "" }); }}>Counter</button>
                            <button className="text-xs btn-secondary" onClick={() => { setOutputForm({ batchId: b.id, actual: String(b.actual), rejects: String(b.rejects || 0) }); setOutputOpen(true); }}>Complete</button>
                            <button className="text-xs btn-secondary" onClick={() => holdBatch(b.id)}>Hold</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!runningBatchesToday.length && (
                    <tr><td colSpan={9} className="text-center text-slate-500 py-6">No running batches.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── BATCHES ── */}
      {tab === "batches" && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="flex flex-wrap gap-2 items-center">
            <input type="date" value={batchDateFilter} onChange={e => { setBatchDateFilter(e.target.value); setBatchPage(1); }}
              className="input text-sm" />
            <input type="search" placeholder="Search product, line, ID, notes…" value={batchSearch}
              onChange={e => { setBatchSearch(e.target.value); setBatchPage(1); }}
              className="input text-sm flex-1 min-w-[180px]" />
            {(["All","Day","Night"] as ShiftFilter[]).map(s => (
              <button key={s} onClick={() => { setShiftFilter(s); setBatchPage(1); }}
                className={`px-3 py-1 rounded-full text-xs font-medium border ${shiftFilter === s ? "bg-amber-600 text-white border-amber-600" : "border-slate-200 text-slate-600"}`}>
                {s}
              </button>
            ))}
          </div>

          <div className="card">
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th>ID</th><th>Product</th><th>Line</th><th>Shift</th><th>Date</th><th>Planned</th><th>Actual</th><th>Rejects</th><th>Quality</th><th>Status</th><th>Notes</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {pagedBatches.map(b => (
                    <tr key={b.id}>
                      <td className="font-mono text-xs">{b.id}</td>
                      <td>{b.product}</td>
                      <td>{b.line}</td>
                      <td>{b.shift}</td>
                      <td>{b.date}{b.endDate && b.endDate !== b.date ? ` → ${b.endDate}` : ""}</td>
                      <td>{b.planned.toLocaleString()}</td>
                      <td>{b.actual.toLocaleString()}</td>
                      <td>{(b.rejects || 0).toLocaleString()}</td>
                      <td>{b.actual > 0 ? `${Math.round(batchQuality(b))}%` : "—"}</td>
                      <td><StatusBadge status={b.status} /></td>
                      <td className="max-w-[120px] truncate text-xs text-slate-500" title={b.notes}>{b.notes || "—"}</td>
                      <td>
                        <div className="flex gap-1 flex-wrap">
                          <button className="text-xs text-amber-700 font-medium" onClick={() => setViewBatch(b)}>View</button>
                          {canOperate && b.status === "Planned" && (
                            <>
                              <button className="text-xs btn-secondary" onClick={() => startBatch(b.id)}>Start</button>
                              <button className="text-xs btn-secondary" onClick={() => setEditForm({ id: b.id, product: b.product, line: b.line, planned: String(b.planned), shift: b.shift || currentShift(), plannedMinutes: String(b.plannedMinutes || 480), supervisor: b.supervisor || "", inputLotIds: b.inputLotIds || [], endDate: b.endDate || "", notes: b.notes || "" })}>Edit</button>
                            </>
                          )}
                          {canOperate && b.status === "Running" && (
                            <>
                              <button className="text-xs btn-secondary" onClick={() => { setCounterOpen(b.id); setCounterForm({ count: "", rejects: "", note: "" }); }}>Counter</button>
                              <button className="text-xs btn-secondary" onClick={() => { setOutputForm({ batchId: b.id, actual: String(b.actual), rejects: String(b.rejects || 0) }); setOutputOpen(true); }}>Complete</button>
                              <button className="text-xs btn-secondary" onClick={() => holdBatch(b.id)}>Hold</button>
                            </>
                          )}
                          {canOverrideHold && b.status === "Held" && (
                            <button className="text-xs btn-secondary" onClick={() => resumeBatch(b.id)}>Resume</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!pagedBatches.length && <tr><td colSpan={12} className="text-center text-slate-500 py-6">No batches found.</td></tr>}
                </tbody>
              </table>
            </div>
            <Pager page={batchPage} total={filteredBatches.length} onPage={setBatchPage} />
          </div>
        </div>
      )}

      {/* ── DOWNTIME ── */}
      {tab === "downtime" && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="flex flex-wrap gap-2 items-center">
            <input type="date" value={dtFromDate} onChange={e => { setDtFromDate(e.target.value); setDtPage(1); }} className="input text-sm" />
            <span className="text-xs text-slate-500">to</span>
            <input type="date" value={dtToDate} onChange={e => { setDtToDate(e.target.value); setDtPage(1); }} className="input text-sm" />
            <input type="search" placeholder="Search line, category, reason…" value={dtSearch}
              onChange={e => { setDtSearch(e.target.value); setDtPage(1); }}
              className="input text-sm flex-1 min-w-[180px]" />
            {(["All","Day","Night"] as ShiftFilter[]).map(s => (
              <button key={s} onClick={() => { setShiftFilter(s); setDtPage(1); }}
                className={`px-3 py-1 rounded-full text-xs font-medium border ${shiftFilter === s ? "bg-amber-600 text-white border-amber-600" : "border-slate-200 text-slate-600"}`}>
                {s}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Pareto */}
            <div className="card p-4">
              <h3 className="font-semibold text-slate-800 mb-1">Downtime Pareto</h3>
              <p className="text-xs text-slate-500 mb-3">{dtFromDate} → {dtToDate}</p>
              <div className="space-y-3">
                {downtimePareto.map(([cat, v]) => (
                  <div key={cat}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-700 font-medium">{cat}</span>
                      <span className="text-slate-500">{v.count}× · {fmtDuration(v.min)}</span>
                    </div>
                    <div className="w-full bg-slate-100 rounded-full h-2">
                      <div className="bg-red-500 h-2 rounded-full" style={{ width: `${(v.min / maxDtMin) * 100}%` }} />
                    </div>
                  </div>
                ))}
                {!downtimePareto.length && <p className="text-sm text-slate-500">No downtime in range.</p>}
              </div>
            </div>

            {/* Events table */}
            <div className="card lg:col-span-2">
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr><th>ID</th><th>Date</th><th>Line</th><th>Category</th><th>Reason</th><th>Shift</th><th>Duration</th><th>Impact</th><th>Status</th><th>Actions</th></tr>
                  </thead>
                  <tbody>
                    {pagedDowntime.map(e => (
                      <tr key={e.id}>
                        <td className="font-mono text-xs">{e.id}</td>
                        <td>{e.date}</td>
                        <td>{e.line}</td>
                        <td><StatusBadge status={e.category} /></td>
                        <td className="max-w-[140px] truncate" title={e.reason}>{e.reason}</td>
                        <td>{e.shift}</td>
                        <td>{fmtDuration(eventMinutes(e))}</td>
                        <td><StatusBadge status={e.impact} /></td>
                        <td><StatusBadge status={e.end ? "Completed" : "Running"} /></td>
                        <td>
                          {canOperate && !e.end && (
                            <button className="text-xs btn-secondary" onClick={() => endDowntime(e.id)}>End</button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!pagedDowntime.length && <tr><td colSpan={10} className="text-center text-slate-500 py-6">No downtime events in range.</td></tr>}
                  </tbody>
                </table>
              </div>
              <Pager page={dtPage} total={filteredDowntime.length} onPage={setDtPage} />
            </div>
          </div>
        </div>
      )}

      {/* ── YIELD TREND ── */}
      {tab === "yield" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 items-center">
            <input type="date" value={trendFrom} onChange={e => setTrendFrom(e.target.value)} className="input text-sm" />
            <span className="text-xs text-slate-500">to</span>
            <input type="date" value={trendTo} onChange={e => setTrendTo(e.target.value)} className="input text-sm" />
          </div>

          {/* Summary KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {trendKPIs.map(k => (
              <div key={k.label} className="card p-4">
                <p className="text-xs text-slate-500 font-medium">{k.label}</p>
                <p className="text-2xl font-bold text-slate-800 mt-1">{k.value}</p>
                <p className="text-xs text-slate-500 mt-1">{k.sub}</p>
              </div>
            ))}
          </div>

          {/* Trend table */}
          <div className="card">
            <div className="p-4 border-b border-slate-200">
              <h3 className="font-semibold text-slate-800">Daily Yield Trend</h3>
            </div>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th>Date</th><th>Planned</th><th>Actual</th><th>Rejects</th><th>Quality %</th><th>OEE %</th><th>Downtime</th><th>Attainment</th></tr>
                </thead>
                <tbody>
                  {trendData.map(d => (
                    <tr key={d.date}>
                      <td>{d.date}</td>
                      <td>{d.planned.toLocaleString()}</td>
                      <td>{d.actual.toLocaleString()}</td>
                      <td>{d.rejects.toLocaleString()}</td>
                      <td className={d.quality >= 95 ? "text-green-700 font-semibold" : d.quality >= 85 ? "text-amber-700" : "text-red-700"}>{d.quality}%</td>
                      <td className={d.oee >= 75 ? "text-green-700 font-semibold" : d.oee >= 50 ? "text-amber-700" : "text-red-700"}>{d.oee}%</td>
                      <td>{fmtDuration(d.downtimeMin)}</td>
                      <td>
                        <div className="flex items-center gap-2">
                          <ProgressBar value={d.actual} max={target} color={d.actual >= target ? "bg-green-500" : "bg-amber-500"} />
                          <span className="text-xs w-10 text-right">{target > 0 ? Math.round((d.actual / target) * 100) : 0}%</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!trendData.length && <tr><td colSpan={8} className="text-center text-slate-500 py-6">No data in range.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── SETTINGS ── */}
      {tab === "settings" && isProductionManager && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Targets */}
          <div className="card p-5 space-y-4">
            <h3 className="font-semibold text-slate-800">Production Targets</h3>
            <div>
              <label className="label">Daily Target (cartons)</label>
              <input className="input" type="number" value={targetForm.dailyTarget} onChange={e => setTargetForm(f => ({ ...f, dailyTarget: e.target.value }))} />
            </div>
            <div>
              <label className="label">Stretch Target (cartons)</label>
              <input className="input" type="number" value={targetForm.stretchTarget} onChange={e => setTargetForm(f => ({ ...f, stretchTarget: e.target.value }))} />
            </div>
            <div>
              <label className="label">Shift Minutes</label>
              <input className="input" type="number" value={targetForm.shiftMinutes} onChange={e => setTargetForm(f => ({ ...f, shiftMinutes: e.target.value }))} />
            </div>
            <button className="btn-primary w-full" onClick={saveSettings}>Save Targets</button>
          </div>

          {/* Line management */}
          <div className="card p-5 space-y-4">
            <h3 className="font-semibold text-slate-800">Production Lines</h3>
            <div className="space-y-2">
              {db.productionLines.map(l => (
                <div key={l.id} className="flex items-center justify-between gap-2 py-2 border-b border-slate-100">
                  <span className={`text-sm font-medium ${l.active ? "text-slate-800" : "text-slate-400 line-through"}`}>{l.name}</span>
                  <button onClick={() => toggleLine(l.id)}
                    className={`text-xs px-3 py-1 rounded-full border font-medium ${l.active ? "border-red-200 text-red-600 hover:bg-red-50" : "border-green-200 text-green-600 hover:bg-green-50"}`}>
                    {l.active ? "Deactivate" : "Activate"}
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input className="input flex-1" placeholder="New line name…" value={newLineName} onChange={e => setNewLineName(e.target.value)}
                onKeyDown={e => e.key === "Enter" && addLine()} />
              <button className="btn-primary" onClick={addLine}>Add</button>
            </div>
          </div>
        </div>
      )}
      {tab === "settings" && !isProductionManager && (
        <div className="card p-6 text-center text-slate-500">Settings are restricted to Production Manager.</div>
      )}

      {/* ── MODALS ── */}

      {/* New Batch */}
      <Modal open={batchOpen} onClose={() => setBatchOpen(false)} title="New Batch">
        <div className="space-y-3">
          <div>
            <label className="label">Product</label>
            <select className="input" value={form.product} onChange={e => setForm(f => ({ ...f, product: e.target.value }))}>
              {productList.map(p => <option key={p}>{p}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Line</label>
            <select className="input" value={form.line} onChange={e => setForm(f => ({ ...f, line: e.target.value }))}>
              {activeLineNames.map(l => <option key={l}>{l}</option>)}
            </select>
            {hasLineConflict(form.line, form.shift) && (
              <p className="text-xs text-amber-600 mt-1">⚠ This line already has an active {form.shift} batch today.</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Planned (cartons)</label>
              <input className="input" type="number" value={form.planned} onChange={e => setForm(f => ({ ...f, planned: e.target.value }))} />
            </div>
            <div>
              <label className="label">Shift</label>
              <select className="input" value={form.shift} onChange={e => setForm(f => ({ ...f, shift: e.target.value as "Day"|"Night" }))}>
                <option>Day</option><option>Night</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Planned Minutes</label>
              <input className="input" type="number" value={form.plannedMinutes} onChange={e => setForm(f => ({ ...f, plannedMinutes: e.target.value }))} />
            </div>
            <div>
              <label className="label">End Date (if overnight)</label>
              <input className="input" type="date" value={form.endDate} onChange={e => setForm(f => ({ ...f, endDate: e.target.value }))} />
            </div>
          </div>
          <div>
            <label className="label">Supervisor</label>
            <input className="input" value={form.supervisor} onChange={e => setForm(f => ({ ...f, supervisor: e.target.value }))} />
          </div>
          <div>
            <label className="label">Input Lots (Released)</label>
            <div className="max-h-32 overflow-y-auto space-y-1 border border-slate-200 rounded-lg p-2">
              {releasedLots.length === 0 && <p className="text-xs text-slate-500">No released input lots.</p>}
              {releasedLots.map(l => (
                <label key={l.id} className="flex items-center gap-2 text-xs cursor-pointer">
                  <input type="checkbox" checked={form.inputLotIds.includes(l.id)}
                    onChange={e => setForm(f => ({ ...f, inputLotIds: e.target.checked ? [...f.inputLotIds, l.id] : f.inputLotIds.filter(x => x !== l.id) }))} />
                  <span>{l.id} — {l.product} · {l.qty} {l.unit} · exp {l.expiry}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex gap-2 pt-2">
            <button className="btn-primary flex-1" onClick={createBatch}>Create Batch</button>
            <button className="btn-secondary flex-1" onClick={() => setBatchOpen(false)}>Cancel</button>
          </div>
        </div>
      </Modal>

      {/* Edit Batch */}
      <Modal open={!!editForm} onClose={() => setEditForm(null)} title="Edit Batch">
        {editForm && (
          <div className="space-y-3">
            <div>
              <label className="label">Product</label>
              <select className="input" value={editForm.product} onChange={e => setEditForm(f => f && ({ ...f, product: e.target.value }))}>
                {productList.map(p => <option key={p}>{p}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Line</label>
              <select className="input" value={editForm.line} onChange={e => setEditForm(f => f && ({ ...f, line: e.target.value }))}>
                {activeLineNames.map(l => <option key={l}>{l}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Planned</label>
                <input className="input" type="number" value={editForm.planned} onChange={e => setEditForm(f => f && ({ ...f, planned: e.target.value }))} />
              </div>
              <div>
                <label className="label">Shift</label>
                <select className="input" value={editForm.shift} onChange={e => setEditForm(f => f && ({ ...f, shift: e.target.value as "Day"|"Night" }))}>
                  <option>Day</option><option>Night</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Planned Minutes</label>
                <input className="input" type="number" value={editForm.plannedMinutes} onChange={e => setEditForm(f => f && ({ ...f, plannedMinutes: e.target.value }))} />
              </div>
              <div>
                <label className="label">End Date (overnight)</label>
                <input className="input" type="date" value={editForm.endDate} onChange={e => setEditForm(f => f && ({ ...f, endDate: e.target.value }))} />
              </div>
            </div>
            <div>
              <label className="label">Supervisor</label>
              <input className="input" value={editForm.supervisor} onChange={e => setEditForm(f => f && ({ ...f, supervisor: e.target.value }))} />
            </div>
            <div>
              <label className="label">Notes</label>
              <textarea className="input" rows={2} value={editForm.notes} onChange={e => setEditForm(f => f && ({ ...f, notes: e.target.value }))} />
            </div>
            <div className="flex gap-2 pt-2">
              <button className="btn-primary flex-1" onClick={saveEdit}>Save</button>
              <button className="btn-secondary flex-1" onClick={() => setEditForm(null)}>Cancel</button>
            </div>
          </div>
        )}
      </Modal>

      {/* Complete Batch (final output) */}
      <Modal open={outputOpen} onClose={() => setOutputOpen(false)} title="Complete Batch">
        <div className="space-y-3">
          <p className="text-sm text-slate-600">Batch: <span className="font-semibold">{outputForm.batchId}</span></p>
          <div>
            <label className="label">Actual Output (cartons)</label>
            <input className="input" type="number" value={outputForm.actual} onChange={e => setOutputForm(f => ({ ...f, actual: e.target.value }))} />
          </div>
          <div>
            <label className="label">Rejects</label>
            <input className="input" type="number" value={outputForm.rejects} onChange={e => setOutputForm(f => ({ ...f, rejects: e.target.value }))} />
          </div>
          {outputForm.batchId && (() => {
            const b = batches.find(x => x.id === outputForm.batchId);
            if (!b) return null;
            const reqKg = inputRequirementKg(b.product, parseInt(outputForm.actual) || 0);
            return reqKg > 0 ? <p className="text-xs text-slate-500">Input required: {reqKg.toFixed(2)} kg</p> : null;
          })()}
          <div className="flex gap-2 pt-2">
            <button className="btn-primary flex-1" onClick={completeBatch}>Complete & Create Lot</button>
            <button className="btn-secondary flex-1" onClick={() => setOutputOpen(false)}>Cancel</button>
          </div>
        </div>
      </Modal>

      {/* Incremental Counter Reading */}
      <Modal open={!!counterOpen} onClose={() => setCounterOpen(null)} title="Add Counter Reading">
        {counterOpen && (
          <div className="space-y-3">
            {(() => {
              const b = batches.find(x => x.id === counterOpen);
              const readings = b?.counterReadings || [];
              return (
                <>
                  <p className="text-sm text-slate-600">Batch <span className="font-semibold">{counterOpen}</span> · Running total: <span className="font-semibold">{b?.actual.toLocaleString()}</span></p>
                  {readings.length > 0 && (
                    <div className="text-xs text-slate-500 space-y-1 max-h-24 overflow-y-auto border border-slate-100 rounded p-2">
                      {readings.map((r, i) => <div key={i}>{r.time} — {r.count.toLocaleString()} units, {r.rejects} rejects{r.note ? ` · ${r.note}` : ""}</div>)}
                    </div>
                  )}
                  <div>
                    <label className="label">Count this reading</label>
                    <input className="input" type="number" value={counterForm.count} onChange={e => setCounterForm(f => ({ ...f, count: e.target.value }))} autoFocus />
                  </div>
                  <div>
                    <label className="label">Rejects this reading</label>
                    <input className="input" type="number" value={counterForm.rejects} onChange={e => setCounterForm(f => ({ ...f, rejects: e.target.value }))} />
                  </div>
                  <div>
                    <label className="label">Note (optional)</label>
                    <input className="input" value={counterForm.note} onChange={e => setCounterForm(f => ({ ...f, note: e.target.value }))} />
                  </div>
                  <div className="flex gap-2 pt-2">
                    <button className="btn-primary flex-1" onClick={() => saveCounter(counterOpen)}>Save Reading</button>
                    <button className="btn-secondary flex-1" onClick={() => setCounterOpen(null)}>Cancel</button>
                  </div>
                </>
              );
            })()}
          </div>
        )}
      </Modal>

      {/* Log Downtime */}
      <Modal open={downtimeOpen} onClose={() => setDowntimeOpen(false)} title="Log Downtime Event">
        <div className="space-y-3">
          <div>
            <label className="label">Line</label>
            <select className="input" value={downtimeForm.line} onChange={e => setDowntimeForm(f => ({ ...f, line: e.target.value }))}>
              {activeLineNames.map(l => <option key={l}>{l}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Category</label>
              <select className="input" value={downtimeForm.category} onChange={e => setDowntimeForm(f => ({ ...f, category: e.target.value as DowntimeEvent["category"] }))}>
                {DT_CATEGORIES.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Impact</label>
              <select className="input" value={downtimeForm.impact} onChange={e => setDowntimeForm(f => ({ ...f, impact: e.target.value as DowntimeEvent["impact"] }))}>
                <option>High</option><option>Medium</option><option>Low</option>
              </select>
            </div>
          </div>
          <div>
            <label className="label">Reason</label>
            <input className="input" value={downtimeForm.reason} onChange={e => setDowntimeForm(f => ({ ...f, reason: e.target.value }))} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Shift</label>
              <select className="input" value={downtimeForm.shift} onChange={e => setDowntimeForm(f => ({ ...f, shift: e.target.value as "Day"|"Night" }))}>
                <option>Day</option><option>Night</option>
              </select>
            </div>
            <div>
              <label className="label">Duration (min)</label>
              <input className="input" type="number" value={downtimeForm.duration} onChange={e => setDowntimeForm(f => ({ ...f, duration: e.target.value }))} disabled={downtimeForm.active} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={downtimeForm.active} onChange={e => setDowntimeForm(f => ({ ...f, active: e.target.checked }))} />
            Event is still ongoing (end it manually later)
          </label>
          <div>
            <label className="label">Linked Batch (optional)</label>
            <select className="input" value={downtimeForm.batchId} onChange={e => setDowntimeForm(f => ({ ...f, batchId: e.target.value }))}>
              <option value="">— None —</option>
              {batches.filter(b => b.status === "Running" || b.status === "Held").map(b => (
                <option key={b.id} value={b.id}>{b.id} – {b.product}</option>
              ))}
            </select>
          </div>
          <div className="flex gap-2 pt-2">
            <button className="btn-primary flex-1" onClick={logDowntime}>Log Event</button>
            <button className="btn-secondary flex-1" onClick={() => setDowntimeOpen(false)}>Cancel</button>
          </div>
        </div>
      </Modal>

      {/* View Batch Detail */}
      <Modal open={!!viewBatch} onClose={() => setViewBatch(null)} title={`Batch ${viewBatch?.id}`}>
        {viewBatch && (
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-2">
              {[
                ["Product", viewBatch.product], ["Line", viewBatch.line],
                ["Shift", viewBatch.shift], ["Date", viewBatch.date + (viewBatch.endDate && viewBatch.endDate !== viewBatch.date ? ` → ${viewBatch.endDate}` : "")],
                ["Planned", viewBatch.planned.toLocaleString()], ["Actual", viewBatch.actual.toLocaleString()],
                ["Rejects", (viewBatch.rejects || 0).toLocaleString()], ["Quality", `${Math.round(batchQuality(viewBatch))}%`],
                ["Supervisor", viewBatch.supervisor || "—"], ["Status", viewBatch.status],
                ["Lot ID", viewBatch.lotId || "—"], ["Branch", viewBatch.branch || "—"],
              ].map(([k, v]) => (
                <div key={k}><p className="text-xs text-slate-500">{k}</p><p className="font-medium text-slate-800">{v}</p></div>
              ))}
            </div>
            {viewBatch.notes && <div><p className="text-xs text-slate-500">Notes</p><p className="text-slate-700">{viewBatch.notes}</p></div>}
            {viewBatch.counterReadings && viewBatch.counterReadings.length > 0 && (
              <div>
                <p className="text-xs text-slate-500 mb-1">Counter Readings ({viewBatch.counterReadings.length})</p>
                <div className="space-y-1 max-h-32 overflow-y-auto border border-slate-100 rounded p-2">
                  {viewBatch.counterReadings.map((r, i) => (
                    <div key={i} className="text-xs text-slate-600">{r.time} — {r.count.toLocaleString()} units, {r.rejects} rejects{r.note ? ` · ${r.note}` : ""}</div>
                  ))}
                </div>
              </div>
            )}
            {viewBatch.inputsUsed && viewBatch.inputsUsed.length > 0 && (
              <div>
                <p className="text-xs text-slate-500 mb-1">Inputs Consumed</p>
                {viewBatch.inputsUsed.map(u => (
                  <div key={u.lotId} className="text-xs text-slate-600">{u.lotId} — {u.product} · {u.qty} {u.unit}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>
    </AppShell>
  );
}
