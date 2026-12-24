"use client";
import { useState, useMemo, useEffect } from "react";
import AppShell from "@/components/AppShell";
import { StatusBadge, Modal } from "@/components/Ui";
import { useDB, addAudit, notify, can, newId, queueSync } from "@/lib/store";
import { postLotToStock, removeLotFromStock, todayISO } from "@/lib/production";
import type { QCTestResult, QCHoldRecord } from "@/lib/types";

const PAGE = 20;
const HOLD_CATEGORIES: QCHoldRecord["category"][] = ["Microbial","Physical","Chemical","Labelling","Fill Volume","Taste/Odour","Expiry","Other"];

function Pager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between px-4 py-2 border-t border-slate-200 text-xs text-slate-500">
      <span>{total} lots · page {page} of {pages}</span>
      <div className="flex gap-1">
        <button disabled={page === 1} onClick={() => onPage(page - 1)} className="px-2 py-1 rounded border border-slate-200 disabled:opacity-40">‹</button>
        <button disabled={page === pages} onClick={() => onPage(page + 1)} className="px-2 py-1 rounded border border-slate-200 disabled:opacity-40">›</button>
      </div>
    </div>
  );
}

export default function QAPage() {
  const { db, update, refresh } = useDB();
  const role = db.session?.role || "";
  const user = db.session?.name || "System";
  const canQa = can(role, "qa") || can(role, "approve"); // QA Officer + Production; GM via approve for override
  const isGM = role.toLowerCase().includes("gm") || role.toLowerCase().includes("executive");
  const canOverride = can(role, "override"); // GM only — override hold without QA role
  const canExport = can(role, "export");

  // safe aliases
  const lots = db.lots ?? [];
  const qcTestResults = db.qcTestResults ?? [];

  // live 30s tick
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => { refresh(); setTick(x => x + 1); }, 30_000);
    return () => clearInterval(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── filter / search state ─────────────────────────────────────────────────
  const [query, setQuery] = useState("");
  const [qcFilter, setQcFilter] = useState<"All"|"Pending"|"Hold"|"Released">("All");
  const [typeFilter, setTypeFilter] = useState<"All"|"Finished"|"Input">("All");
  const [lotPage, setLotPage] = useState(1);

  // ── trace state ───────────────────────────────────────────────────────────
  const [traceQuery, setTraceQuery] = useState("");
  const [traceLotId, setTraceLotId] = useState<string | null>(null);

  // ── modal state ───────────────────────────────────────────────────────────
  const [holdModal, setHoldModal] = useState<{ lotId: string; product: string } | null>(null);
  const [holdForm, setHoldForm] = useState<{ reason: string; category: QCHoldRecord["category"]; correctiveAction: string }>({ reason: "", category: "Other", correctiveAction: "" });

  const [releaseModal, setReleaseModal] = useState<{ lotId: string; product: string; type: string; expiry: string } | null>(null);

  const [testModal, setTestModal] = useState<{ lotId: string; product: string } | null>(null);
  const [testForm, setTestForm] = useState<Omit<QCTestResult, "id"|"lotId"|"product"|"testedBy"|"testedAt">>({
    ph: undefined, brix: undefined, alcoholPct: undefined,
    microbial: "Pending", fillVolume: undefined,
    labelCompliance: "NA", appearance: "Pass", taste: "Pass",
    overallResult: "Pending", notes: "",
  });

  const [recallModal, setRecallModal] = useState<{ lotId: string; product: string } | null>(null);
  const [recallNote, setRecallNote] = useState("");

  // ── derived data ──────────────────────────────────────────────────────────
  const filteredLots = useMemo(() => {
    const lq = query.toLowerCase();
    return lots.filter(l =>
      (qcFilter === "All" || l.qc === qcFilter) &&
      (typeFilter === "All" || l.type === typeFilter) &&
      (!lq || l.id.toLowerCase().includes(lq) || l.product.toLowerCase().includes(lq) || l.source.toLowerCase().includes(lq))
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lots, query, qcFilter, typeFilter, tick]);

  const pagedLots = useMemo(() => filteredLots.slice((lotPage - 1) * PAGE, lotPage * PAGE), [filteredLots, lotPage]);

  // trace resolution — search by lot ID, batch ID, product name, or farmer name
  const tracedLot = useMemo(() => {
    if (!traceLotId) return null;
    const lq = traceLotId.toLowerCase();
    // direct lot ID match
    let found = lots.find(l => l.id.toLowerCase() === lq);
    // batch ID match
    if (!found) found = lots.find(l => l.batchId?.toLowerCase() === lq);
    // product name match (first result)
    if (!found) found = lots.find(l => l.product.toLowerCase().includes(lq));
    // source string match
    if (!found) found = lots.find(l => l.source.toLowerCase().includes(lq));
    return found ?? null;
  }, [lots, traceLotId]);

  const linkedBatches = useMemo(() => tracedLot
    ? db.batches.filter(b => b.id === tracedLot.batchId || tracedLot.source.includes(b.id))
    : [], [db.batches, tracedLot]);

  const inputLots = useMemo(() => tracedLot
    ? lots.filter(l => tracedLot.sourceLotIds?.includes(l.id))
    : [], [lots, tracedLot]);

  const linkedDeliveries = useMemo(() => tracedLot
    ? db.deliveries.filter(d =>
        tracedLot.source.includes(d.lot) ||
        tracedLot.source.includes(d.id) ||
        d.lot === tracedLot.id ||
        inputLots.some(l => l.id === d.lot || l.source.includes(d.id))
      )
    : [], [db.deliveries, tracedLot, inputLots]);

  const linkedDispatches = useMemo(() => tracedLot
    ? db.dispatches.filter(d => {
        const order = db.orders.find(o => o.id === d.orderId);
        return order && (tracedLot.source.includes(d.orderId) || (db.stock.some(s => (s.lotIds || []).includes(tracedLot.id) && s.branch === d.branch)));
      })
    : [], [db.dispatches, db.orders, db.stock, tracedLot]);

  const linkedStock = useMemo(() => tracedLot
    ? db.stock.filter(s => (s.lotIds || []).includes(tracedLot.id))
    : [], [db.stock, tracedLot]);

  const lotTestResults = useMemo(() => tracedLot
    ? qcTestResults.filter(r => r.lotId === tracedLot.id)
    : [], [qcTestResults, tracedLot]);

  // expiry warning for release
  const expiryDaysLeft = (expiry: string) => {
    if (!expiry) return 999;
    return Math.ceil((new Date(expiry).getTime() - Date.now()) / 86400000);
  };

  // ── handlers ──────────────────────────────────────────────────────────────

  const openHold = (lotId: string, product: string) => {
    if (!canQa) { alert("QA/Production/GM role required."); return; }
    setHoldForm({ reason: "", category: "Other", correctiveAction: "" });
    setHoldModal({ lotId, product });
  };

  const confirmHold = () => {
    if (!holdModal) return;
    if (!holdForm.reason.trim()) { alert("Hold reason is required."); return; }
    update(d => {
      const l = d.lots.find(x => x.id === holdModal.lotId);
      if (!l) return;
      if (l.qc === "Released") removeLotFromStock(d.stock, l);
      l.qc = "Hold";
      l.holdReason = holdForm.reason;
      l.holdBy = user;
      l.holdAt = new Date().toLocaleString();
      if (!d.qcHoldRecords) d.qcHoldRecords = [];
      const hId = newId("HLD", d.qcHoldRecords.map(r => r.id));
      d.qcHoldRecords.unshift({ id: hId, lotId: l.id, product: l.product, reason: holdForm.reason, category: holdForm.category, correctiveAction: holdForm.correctiveAction || undefined, heldBy: user, heldAt: new Date().toLocaleString() });
      addAudit(d, "HOLD", `Lot ${l.id}`, `${holdForm.category}: ${holdForm.reason} — held by ${user}`);
      notify(d, "qa", `Lot ${l.id} (${l.product}) put on HOLD. Reason: ${holdForm.reason}`, "high");
      queueSync(d, "QCHold", `Lot ${l.id} held`, { lotId: l.id });
    });
    setHoldModal(null);
  };

  const openRelease = (lotId: string, product: string, type: string, expiry: string) => {
    if (!canQa) { alert("QA/Production/GM role required."); return; }
    setReleaseModal({ lotId, product, type, expiry });
  };

  const confirmRelease = () => {
    if (!releaseModal) return;
    const days = expiryDaysLeft(releaseModal.expiry);
    if (days <= 0) {
      if (!confirm(`⚠ This lot expired ${Math.abs(days)} day(s) ago (${releaseModal.expiry}). Release anyway?`)) return;
    }
    update(d => {
      const l = d.lots.find(x => x.id === releaseModal.lotId);
      if (!l) return;
      if (l.type === "Finished") postLotToStock(d.stock, l);
      // Input lots: mark stockPosted=false so Inventory Manager sees them in the receipt queue
      if (l.type === "Input") l.stockPosted = false;
      l.qc = "Released";
      const hold = (d.qcHoldRecords ?? []).find(r => r.lotId === l.id && !r.resolvedAt);
      if (hold) { hold.resolvedAt = new Date().toLocaleString(); hold.resolvedBy = user; }
      addAudit(d, "RELEASE", `Lot ${l.id}`, `Released by ${user} (maker-checker)${days <= 30 ? ` — expiry in ${days}d` : ""}`);
      notify(d, "stock",
        l.type === "Input"
          ? `Input lot ${l.id} (${l.product}) released by QA — pending Inventory receipt approval.`
          : `Lot ${l.id} (${l.product}) released and posted to stock.`,
        "low");
      queueSync(d, "QCRelease", `Lot ${l.id} released`, { lotId: l.id });
    });
    setReleaseModal(null);
  };

  const saveTestResult = (e: React.FormEvent) => {
    e.preventDefault();
    if (!testModal) return;
    update(d => {
      if (!d.qcTestResults) d.qcTestResults = [];
      const id = newId("QCT", d.qcTestResults.map(r => r.id));
      d.qcTestResults.unshift({ id, lotId: testModal.lotId, product: testModal.product, testedBy: user, testedAt: new Date().toLocaleString(), ...testForm });
      // auto-hold if overall result is Fail
      if (testForm.overallResult === "Fail") {
        const l = d.lots.find(x => x.id === testModal.lotId);
        if (l && l.qc !== "Hold") {
          if (l.qc === "Released") removeLotFromStock(d.stock, l);
          l.qc = "Hold";
          l.holdReason = "Failed QC test";
          l.holdBy = user;
          l.holdAt = new Date().toLocaleString();
          if (!d.qcHoldRecords) d.qcHoldRecords = [];
          const hId = newId("HLD", d.qcHoldRecords.map(r => r.id));
          d.qcHoldRecords.unshift({ id: hId, lotId: l.id, product: l.product, reason: "Failed QC test — auto-held", category: "Other", heldBy: user, heldAt: new Date().toLocaleString() });
          notify(d, "qa", `Lot ${l.id} auto-held: QC test failed (${testModal.product}).`, "high");
        }
      }
      addAudit(d, "QC_TEST", `Lot ${testModal.lotId}`, `${testForm.overallResult} — pH:${testForm.ph ?? "—"} Brix:${testForm.brix ?? "—"} Alc:${testForm.alcoholPct ?? "—"}% Microbial:${testForm.microbial}`);
    });
    setTestModal(null);
  };

  const initiateRecall = () => {
    if (!recallModal) return;
    if (!recallNote.trim()) { alert("Recall reason/note is required."); return; }
    update(d => {
      const l = d.lots.find(x => x.id === recallModal.lotId);
      if (!l) return;
      l.recallInitiated = true;
      if (l.qc !== "Hold") {
        if (l.qc === "Released") removeLotFromStock(d.stock, l);
        l.qc = "Hold";
        l.holdReason = `RECALL: ${recallNote}`;
        l.holdBy = user;
        l.holdAt = new Date().toLocaleString();
      }
      addAudit(d, "RECALL", `Lot ${l.id}`, `Recall initiated by ${user}: ${recallNote}`);
      notify(d, "qa", `🚨 RECALL initiated for Lot ${l.id} (${l.product}). ${recallNote}`, "high");
      // notify all branches via alerts
      const affected = db.dispatches.filter(disp => db.stock.some(s => (s.lotIds || []).includes(l.id) && s.branch === disp.branch));
      const branches = Array.from(new Set(affected.map(disp => disp.branch)));
      if (branches.length) notify(d, "qa", `Recall affects branches: ${branches.join(", ")}. Quarantine stock immediately.`, "high");
      queueSync(d, "Recall", `Lot ${l.id} recall`, { lotId: l.id, note: recallNote });
    });
    setRecallModal(null);
    setRecallNote("");
  };

  // ── render ────────────────────────────────────────────────────────────────
  const today = todayISO();
  const pendingCount = lots.filter(l => l.qc === "Pending").length;
  const holdCount = lots.filter(l => l.qc === "Hold").length;
  const releasedCount = lots.filter(l => l.qc === "Released").length;
  const recallCount = lots.filter(l => l.recallInitiated).length;
  const expiringSoon = lots.filter(l => l.qc === "Released" && expiryDaysLeft(l.expiry) <= 30 && expiryDaysLeft(l.expiry) > 0).length;

  return (
    <AppShell title="QA & Traceability">

      {isGM && (
        <div className="mb-4 rounded-xl bg-blue-50 border border-blue-200 px-4 py-3 text-sm text-blue-700">
          GM view — read access + override hold escalation. QA decisions require QA Officer or Production Manager.
        </div>
      )}

      {/* KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
        {[
          { label: "Pending QC", value: pendingCount, tone: pendingCount > 0 ? "warn" : "good" },
          { label: "On Hold", value: holdCount, tone: holdCount > 0 ? "bad" : "good" },
          { label: "Released", value: releasedCount, tone: "good" },
          { label: "Expiring ≤30d", value: expiringSoon, tone: expiringSoon > 0 ? "warn" : "good" },
          { label: "Active Recalls", value: recallCount, tone: recallCount > 0 ? "bad" : "good" },
        ].map(k => (
          <div key={k.label} className="card p-4">
            <p className="text-xs text-slate-500">{k.label}</p>
            <p className={`text-2xl font-bold mt-1 ${k.tone === "bad" ? "text-red-700" : k.tone === "warn" ? "text-amber-700" : "text-green-700"}`}>{k.value}</p>
          </div>
        ))}
      </div>

      {/* Recall alert banner */}
      {recallCount > 0 && (
        <div className="mb-4 rounded-xl bg-red-50 border border-red-300 px-4 py-3">
          <p className="text-sm font-bold text-red-800">🚨 {recallCount} active recall(s) in progress</p>
          {lots.filter(l => l.recallInitiated).map(l => (
            <p key={l.id} className="text-xs text-red-700 mt-1">Lot {l.id} — {l.product} · {l.holdReason}</p>
          ))}
        </div>
      )}

      {/* Expiry warning banner */}
      {expiringSoon > 0 && (
        <div className="mb-4 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3">
          <p className="text-sm font-semibold text-amber-800">⚠ {expiringSoon} released lot(s) expiring within 30 days</p>
          {lots.filter(l => l.qc === "Released" && expiryDaysLeft(l.expiry) <= 30 && expiryDaysLeft(l.expiry) > 0).slice(0, 4).map(l => (
            <p key={l.id} className="text-xs text-amber-700 mt-0.5">Lot {l.id} — {l.product} · expires {l.expiry} ({expiryDaysLeft(l.expiry)}d)</p>
          ))}
        </div>
      )}

      {/* Trace panel */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mb-5">
        <div className="card p-5">
          <h3 className="font-semibold text-slate-800 mb-1">Lot Trace / Recall</h3>
          <p className="text-xs text-slate-500 mb-3">Search by lot ID, batch ID, product name, or source reference.</p>
          <div className="flex gap-2">
            <input className="input flex-1" value={traceQuery} onChange={e => setTraceQuery(e.target.value)}
              onKeyDown={e => e.key === "Enter" && setTraceLotId(traceQuery)}
              placeholder="e.g. FL-001, B-001, Beb Kombucha…" />
            <button className="btn-primary" onClick={() => setTraceLotId(traceQuery)}>Trace</button>
          </div>
          {traceLotId && !tracedLot && (
            <p className="text-xs text-red-600 mt-2">No lot found for "{traceLotId}". Try a different ID or product name.</p>
          )}
        </div>

        <div className="card p-5 xl:col-span-2">
          {tracedLot ? (
            <>
              <div className="flex flex-wrap justify-between gap-2 mb-4">
                <div>
                  <h3 className="font-semibold text-slate-800">Trace: {tracedLot.id} — {tracedLot.product}</h3>
                  <p className="text-xs text-slate-500">{tracedLot.qty.toLocaleString()} {tracedLot.unit} · Expiry: {tracedLot.expiry}
                    {expiryDaysLeft(tracedLot.expiry) <= 0 && <span className="ml-1 text-red-600 font-semibold">EXPIRED</span>}
                    {expiryDaysLeft(tracedLot.expiry) > 0 && expiryDaysLeft(tracedLot.expiry) <= 30 && <span className="ml-1 text-amber-600 font-semibold">({expiryDaysLeft(tracedLot.expiry)}d left)</span>}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={tracedLot.qc} />
                  {tracedLot.recallInitiated && <span className="text-xs bg-red-100 text-red-700 font-bold px-2 py-0.5 rounded-full">RECALL</span>}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Backward trace */}
                <div>
                  <p className="text-sm font-semibold text-slate-700 mb-2">← Backward Trace</p>
                  <div className="space-y-2">
                    <div className="text-sm p-2 bg-slate-50 rounded-lg">
                      <p className="font-medium">Lot <span className="font-mono text-xs">{tracedLot.id}</span></p>
                      <p className="text-xs text-slate-500">{tracedLot.qty} {tracedLot.unit} · {tracedLot.source}</p>
                    </div>
                    {linkedBatches.map(b => (
                      <div key={b.id} className="text-sm border-l-2 border-amber-300 pl-3">
                        <p className="font-medium">Batch <span className="font-mono text-xs">{b.id}</span></p>
                        <p className="text-xs text-slate-500">{b.product} · {b.line} · yield {b.yieldPct || "—"}% · {b.inputsUsed?.length || 0} input lot(s)</p>
                      </div>
                    ))}
                    {inputLots.map(l => (
                      <div key={l.id} className="text-sm border-l-2 border-amber-300 pl-3">
                        <p className="font-medium">Input Lot <span className="font-mono text-xs">{l.id}</span></p>
                        <p className="text-xs text-slate-500">{l.product} · {l.qty.toLocaleString()} {l.unit} remaining · {l.qc}</p>
                      </div>
                    ))}
                    {linkedDeliveries.map(d => (
                      <div key={d.id} className="text-sm border-l-2 border-amber-300 pl-3">
                        <p className="font-medium">Farmer Delivery <span className="font-mono text-xs">{d.id}</span></p>
                        <p className="text-xs text-slate-500">{d.farmer} · {d.crop} · {d.netKg}kg · Grade {d.grade}</p>
                      </div>
                    ))}
                    {!linkedBatches.length && !linkedDeliveries.length && (
                      <p className="text-xs text-slate-400">Source: {tracedLot.source}</p>
                    )}
                  </div>
                </div>

                {/* Forward trace */}
                <div>
                  <p className="text-sm font-semibold text-slate-700 mb-2">→ Forward Trace</p>
                  <div className="space-y-2">
                    {linkedStock.map(s => (
                      <div key={`${s.sku}-${s.branch}`} className="text-sm border-l-2 border-emerald-300 pl-3">
                        <p className="font-medium">Stock <span className="font-mono text-xs">{s.sku}</span> @ {s.branch}</p>
                        <p className="text-xs text-slate-500">{s.onHand.toLocaleString()} on hand · expiry {s.expiry}</p>
                      </div>
                    ))}
                    {linkedDispatches.map(d => (
                      <div key={d.id} className="text-sm border-l-2 border-emerald-300 pl-3">
                        <p className="font-medium">Dispatch <span className="font-mono text-xs">{d.id}</span></p>
                        <p className="text-xs text-slate-500">{d.customer} · {d.branch} · {d.status}</p>
                      </div>
                    ))}
                    {!linkedStock.length && !linkedDispatches.length && (
                      <div className="text-sm border-l-2 border-emerald-300 pl-3">
                        <p className="font-medium text-slate-500">Not in finished stock</p>
                        <p className="text-xs text-slate-400">{tracedLot.type === "Finished" ? "Release this lot to post it to warehouse stock." : "Input lots are consumed by production batches."}</p>
                      </div>
                    )}
                  </div>

                  {/* QC test results summary */}
                  {lotTestResults.length > 0 && (
                    <div className="mt-3 p-3 bg-slate-50 rounded-lg">
                      <p className="text-xs font-semibold text-slate-700 mb-1">Latest QC Test</p>
                      {(() => { const r = lotTestResults[0]; return (
                        <div className="text-xs text-slate-600 space-y-0.5">
                          <p>Result: <span className={`font-bold ${r.overallResult === "Pass" ? "text-green-700" : r.overallResult === "Fail" ? "text-red-700" : "text-amber-700"}`}>{r.overallResult}</span> · By {r.testedBy}</p>
                          {r.ph !== undefined && <p>pH: {r.ph}</p>}
                          {r.brix !== undefined && <p>Brix: {r.brix}°</p>}
                          {r.alcoholPct !== undefined && <p>Alcohol: {r.alcoholPct}%</p>}
                          {r.microbial && <p>Microbial: {r.microbial}</p>}
                        </div>
                      ); })()}
                    </div>
                  )}

                  {/* Hold record */}
                  {tracedLot.qc === "Hold" && tracedLot.holdReason && (
                    <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                      <p className="font-semibold">Hold reason: {tracedLot.holdReason}</p>
                      <p className="text-red-600 mt-0.5">By {tracedLot.holdBy} · {tracedLot.holdAt}</p>
                    </div>
                  )}

                  {/* Recall action button */}
                  {canQa && !tracedLot.recallInitiated && tracedLot.qc === "Released" && linkedDispatches.length > 0 && (
                    <button className="mt-3 w-full btn-ghost text-red-700 border-red-200 text-xs"
                      onClick={() => setRecallModal({ lotId: tracedLot.id, product: tracedLot.product })}>
                      🚨 Initiate Recall
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-center h-32">
              <p className="text-sm text-slate-400">Enter a lot ID, batch ID, or product name above and click Trace.</p>
            </div>
          )}
        </div>
      </div>

      {/* Lots table */}
      <div className="card">
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h3 className="font-semibold text-slate-800">Lots & QC Decisions</h3>
            <p className="text-xs text-slate-500">Maker-checker release control · {filteredLots.length} lot(s)</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input className="input !w-44" placeholder="Search lots…" value={query}
              onChange={e => { setQuery(e.target.value); setLotPage(1); }} />
            <select className="input !w-auto" value={qcFilter} onChange={e => { setQcFilter(e.target.value as typeof qcFilter); setLotPage(1); }}>
              <option value="All">All QC</option>
              <option value="Pending">Pending</option>
              <option value="Hold">Hold</option>
              <option value="Released">Released</option>
            </select>
            <select className="input !w-auto" value={typeFilter} onChange={e => { setTypeFilter(e.target.value as typeof typeFilter); setLotPage(1); }}>
              <option value="All">All Types</option>
              <option value="Finished">Finished</option>
              <option value="Input">Input</option>
            </select>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Lot</th><th>Type</th><th>Product</th><th>Qty</th>
                <th>Expiry</th><th>Days Left</th><th>Posted</th><th>QC</th><th>Hold Reason</th>
                {canQa && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {pagedLots.map(l => {
                const days = expiryDaysLeft(l.expiry);
                return (
                  <tr key={l.id} className={l.recallInitiated ? "bg-red-50" : l.qc === "Hold" ? "bg-amber-50" : ""}>
                    <td className="font-mono text-xs font-medium">
                      <button className="text-amber-700 hover:underline" onClick={() => { setTraceQuery(l.id); setTraceLotId(l.id); }}>{l.id}</button>
                      {l.recallInitiated && <span className="ml-1 text-xs text-red-600 font-bold">RECALL</span>}
                    </td>
                    <td>{l.type}</td>
                    <td>{l.product}</td>
                    <td>{l.qty.toLocaleString()} {l.unit}</td>
                    <td className={days <= 0 ? "text-red-700 font-semibold" : days <= 30 ? "text-amber-700 font-semibold" : ""}>{l.expiry}</td>
                    <td className={`text-xs ${days <= 0 ? "text-red-700 font-bold" : days <= 30 ? "text-amber-700" : "text-slate-500"}`}>
                      {days <= 0 ? "EXPIRED" : `${days}d`}
                    </td>
                    <td className="text-xs">{l.stockPosted ? <span className="text-green-700">✓ Yes</span> : <span className="text-slate-400">No</span>}</td>
                    <td><StatusBadge status={l.qc} /></td>
                    <td className="text-xs text-slate-500 max-w-[160px] truncate">{l.holdReason || "—"}</td>
                    {canQa && (
                      <td>
                        <div className="flex gap-2 flex-wrap">
                          <button className="text-xs text-blue-700 font-semibold"
                            onClick={() => { setTestForm({ ph: undefined, brix: undefined, alcoholPct: undefined, microbial: "Pending", fillVolume: undefined, labelCompliance: "NA", appearance: "Pass", taste: "Pass", overallResult: "Pending", notes: "" }); setTestModal({ lotId: l.id, product: l.product }); }}>
                            Test
                          </button>
                          {l.qc !== "Hold" && (
                            <button className="text-xs text-red-700 font-semibold" onClick={() => openHold(l.id, l.product)}>Hold</button>
                          )}
                          {l.qc !== "Released" && (
                            <button className="text-xs text-green-700 font-semibold" onClick={() => openRelease(l.id, l.product, l.type, l.expiry)}>Release</button>
                          )}
                          {!l.recallInitiated && l.qc === "Released" && (
                            <button className="text-xs text-red-600 font-semibold" onClick={() => setRecallModal({ lotId: l.id, product: l.product })}>Recall</button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
              {!pagedLots.length && (
                <tr><td colSpan={canQa ? 10 : 9} className="text-center text-slate-400 py-8">No lots match the current filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <Pager page={lotPage} total={filteredLots.length} onPage={setLotPage} />
      </div>

      {/* ── MODALS ── */}

      {/* Hold modal — with reason + category */}
      <Modal open={!!holdModal} onClose={() => setHoldModal(null)} title="Put Lot on Hold">
        {holdModal && (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">Lot <span className="font-semibold font-mono">{holdModal.lotId}</span> — {holdModal.product}</p>
            <p className="text-xs text-amber-700 bg-amber-50 rounded p-2">Holding a released lot will immediately reverse its stock posting.</p>
            <div>
              <label className="label">Defect Category</label>
              <select className="input" value={holdForm.category} onChange={e => setHoldForm(f => ({ ...f, category: e.target.value as QCHoldRecord["category"] }))}>
                {HOLD_CATEGORIES.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Hold Reason (required)</label>
              <textarea className="input min-h-[72px]" required value={holdForm.reason}
                onChange={e => setHoldForm(f => ({ ...f, reason: e.target.value }))}
                placeholder="Describe the defect or non-conformance…" />
            </div>
            <div>
              <label className="label">Corrective Action (optional)</label>
              <input className="input" value={holdForm.correctiveAction}
                onChange={e => setHoldForm(f => ({ ...f, correctiveAction: e.target.value }))}
                placeholder="e.g. Re-test after 48h, rework labelling…" />
            </div>
            <div className="flex gap-2 justify-end pt-1">
              <button className="btn-secondary" onClick={() => setHoldModal(null)}>Cancel</button>
              <button className="btn-primary bg-red-700 hover:bg-red-800" onClick={confirmHold}>Confirm Hold</button>
            </div>
          </div>
        )}
      </Modal>

      {/* Release modal — with expiry warning */}
      <Modal open={!!releaseModal} onClose={() => setReleaseModal(null)} title="Release Lot (Maker-Checker)">
        {releaseModal && (() => {
          const days = expiryDaysLeft(releaseModal.expiry);
          return (
            <div className="space-y-3 text-sm">
              <p>Release <span className="font-semibold">{releaseModal.lotId}</span> ({releaseModal.product})?</p>
              {days <= 0 && <p className="text-red-700 bg-red-50 rounded p-2 font-semibold">⚠ This lot EXPIRED {Math.abs(days)} day(s) ago ({releaseModal.expiry}). Releasing expired product is not recommended.</p>}
              {days > 0 && days <= 30 && <p className="text-amber-700 bg-amber-50 rounded p-2">⚠ Expiry in {days} day(s) ({releaseModal.expiry}). Ensure sufficient time to reach end customer.</p>}
              {days > 30 && <p className="text-green-700 bg-green-50 rounded p-2">✓ Expiry in {days} day(s) ({releaseModal.expiry}).</p>}
              <p className="text-slate-500 text-xs">This action is audited. Releasing a finished lot posts it to warehouse stock.</p>
              <div className="flex gap-2 justify-end pt-1">
                <button className="btn-secondary" onClick={() => setReleaseModal(null)}>Cancel</button>
                <button className="btn-primary" onClick={confirmRelease}>Confirm Release</button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* QC Test Result modal */}
      <Modal open={!!testModal} onClose={() => setTestModal(null)} title={`QC Test — ${testModal?.product || ""}`}>
        {testModal && (
          <form onSubmit={saveTestResult} className="space-y-3">
            <p className="text-xs text-slate-500">Lot <span className="font-mono">{testModal.lotId}</span> · Results stored for UNBS compliance and CoA generation.</p>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label">pH</label><input className="input" type="number" step="0.01" min="0" max="14" value={testForm.ph ?? ""} onChange={e => setTestForm(f => ({ ...f, ph: e.target.value ? Number(e.target.value) : undefined }))} placeholder="e.g. 3.5" /></div>
              <div><label className="label">Brix (°)</label><input className="input" type="number" step="0.1" min="0" value={testForm.brix ?? ""} onChange={e => setTestForm(f => ({ ...f, brix: e.target.value ? Number(e.target.value) : undefined }))} placeholder="e.g. 12.5" /></div>
              <div><label className="label">Alcohol (%)</label><input className="input" type="number" step="0.1" min="0" max="100" value={testForm.alcoholPct ?? ""} onChange={e => setTestForm(f => ({ ...f, alcoholPct: e.target.value ? Number(e.target.value) : undefined }))} placeholder="e.g. 11.5" /></div>
              <div><label className="label">Fill Volume (ml)</label><input className="input" type="number" min="0" value={testForm.fillVolume ?? ""} onChange={e => setTestForm(f => ({ ...f, fillVolume: e.target.value ? Number(e.target.value) : undefined }))} placeholder="e.g. 330" /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label">Microbial</label>
                <select className="input" value={testForm.microbial} onChange={e => setTestForm(f => ({ ...f, microbial: e.target.value as QCTestResult["microbial"] }))}>
                  <option value="Pending">Pending</option><option value="Pass">Pass</option><option value="Fail">Fail</option>
                </select>
              </div>
              <div><label className="label">Label Compliance</label>
                <select className="input" value={testForm.labelCompliance} onChange={e => setTestForm(f => ({ ...f, labelCompliance: e.target.value as QCTestResult["labelCompliance"] }))}>
                  <option value="NA">N/A</option><option value="Pass">Pass</option><option value="Fail">Fail</option>
                </select>
              </div>
              <div><label className="label">Appearance</label>
                <select className="input" value={testForm.appearance} onChange={e => setTestForm(f => ({ ...f, appearance: e.target.value as QCTestResult["appearance"] }))}>
                  <option value="Pass">Pass</option><option value="Fail">Fail</option>
                </select>
              </div>
              <div><label className="label">Taste / Odour</label>
                <select className="input" value={testForm.taste} onChange={e => setTestForm(f => ({ ...f, taste: e.target.value as QCTestResult["taste"] }))}>
                  <option value="Pass">Pass</option><option value="Fail">Fail</option>
                </select>
              </div>
            </div>
            <div><label className="label">Overall Result</label>
              <select className="input" value={testForm.overallResult} onChange={e => setTestForm(f => ({ ...f, overallResult: e.target.value as QCTestResult["overallResult"] }))}>
                <option value="Pending">Pending</option><option value="Pass">Pass</option><option value="Fail">Fail</option>
              </select>
              {testForm.overallResult === "Fail" && <p className="text-xs text-red-600 mt-1">Lot will be auto-held on save.</p>}
            </div>
            <div><label className="label">Notes</label>
              <textarea className="input min-h-[60px]" value={testForm.notes} onChange={e => setTestForm(f => ({ ...f, notes: e.target.value }))} placeholder="Additional observations…" />
            </div>
            <div className="flex gap-2 justify-end pt-1">
              <button type="button" className="btn-secondary" onClick={() => setTestModal(null)}>Cancel</button>
              <button className="btn-primary" type="submit">Save Test Result</button>
            </div>
          </form>
        )}
      </Modal>

      {/* Recall modal */}
      <Modal open={!!recallModal} onClose={() => setRecallModal(null)} title="🚨 Initiate Product Recall">
        {recallModal && (
          <div className="space-y-3">
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
              <p className="font-bold">Lot {recallModal.lotId} — {recallModal.product}</p>
              <p className="text-xs mt-1">This will: hold the lot, reverse stock posting, send high-priority alerts to all affected branches, and write an audited recall record.</p>
            </div>
            <div>
              <label className="label">Recall Reason / Safety Note (required)</label>
              <textarea className="input min-h-[80px]" value={recallNote} onChange={e => setRecallNote(e.target.value)}
                placeholder="e.g. Microbial contamination detected in batch B-042. All units of Beb Kombucha 330ml from this lot must be quarantined immediately." />
            </div>
            <div className="flex gap-2 justify-end pt-1">
              <button className="btn-secondary" onClick={() => { setRecallModal(null); setRecallNote(""); }}>Cancel</button>
              <button className="bg-red-700 hover:bg-red-800 text-white px-4 py-2 rounded-lg text-sm font-semibold" onClick={initiateRecall}>Confirm Recall</button>
            </div>
          </div>
        )}
      </Modal>

    </AppShell>
  );
}
