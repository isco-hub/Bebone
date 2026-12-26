"use client";
import { useState, useMemo, useEffect } from "react";
import AppShell from "@/components/AppShell";
import { StatusBadge, Modal } from "@/components/Ui";
import { useDB, addAudit, notify, can, queueSync, newId } from "@/lib/store";
import { todayISO } from "@/lib/production";
import type { StockItem, RawMaterial, RawMaterialMovement } from "@/lib/types";

// ── constants ────────────────────────────────────────────────────────────────
const DEFAULT_THRESHOLD = 200;
const PAGE = 15;
const RM_CATEGORIES = ["Fruit Pulp","Sugar","Water","Bottles","Cans","Caps","Labels","CO₂","Packaging","Chemicals","Other"];
const ADJ_REASONS = ["Cycle count correction","Breakage","Damage","Return","Expiry write-off","Production receipt","Supplier short-delivery","Other"];

// ── helpers ──────────────────────────────────────────────────────────────────
function stockStatus(onHand: number, threshold: number, expiry: string): StockItem["status"] {
  const days = expiry ? Math.ceil((new Date(expiry).getTime() - Date.now()) / 86400000) : 999;
  if (days <= 30) return "Near Expiry";
  if (onHand < threshold) return "Low";
  return "OK";
}
function rmStatus(m: RawMaterial): RawMaterial["status"] {
  const days = m.expiry ? Math.ceil((new Date(m.expiry).getTime() - Date.now()) / 86400000) : 999;
  if (days <= 30) return "Near Expiry";
  if (m.onHand === 0) return "Out";
  if (m.onHand <= m.reorderPoint) return "Low";
  return "OK";
}
function fmtUGX(n: number) { return `UGX ${n.toLocaleString()}`; }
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

type Tab = "stock" | "rawmaterials" | "cyclecount" | "transfers" | "adjustments" | "receive" | "arrived";

// Cycle count types
type CountSheet = { sku: string; branch: string; product: string; systemQty: number; countedQty: string; note: string }[];

export default function InventoryPage() {
  const { db, update } = useDB();
  const role = db.session?.role || "";
  const user = db.session?.name || "System";
  const canInv = can(role, "inventory") || can(role, "admin");  // operators only
  const canApprove = can(role, "approve");  // Finance/GM — large adjustments + transfers only
  const isGM = role.toLowerCase().includes("gm") || role.toLowerCase().includes("executive");

  // safe aliases
  const stock = db.stock ?? [];
  const lots = db.lots ?? [];
  const rawMaterials = db.rawMaterials ?? [];
  const rawMaterialMovements = db.rawMaterialMovements ?? [];
  const stockAdjustments = db.stockAdjustments ?? [];
  const stockTransfers = db.stockTransfers ?? [];

  // live 30s tick for real-time status recompute
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick(x => x + 1), 30_000);
    return () => clearInterval(t);
  }, []);

  // ── tab & filter state ────────────────────────────────────────────────────
  const [tab, setTab] = useState<Tab>("stock");
  const [q, setQ] = useState("");
  const [branchFilter, setBranchFilter] = useState("All");
  const [scan, setScan] = useState("");
  const [stockPage, setStockPage] = useState(1);
  const [adjPage, setAdjPage] = useState(1);
  const [trfPage, setTrfPage] = useState(1);
  const [rmPage, setRmPage] = useState(1);

  // ── adjustment modal state ────────────────────────────────────────────────
  const [adjust, setAdjust] = useState<{
    sku: string; branch: string; product: string;
    delta: string; reason: string; reasonNote: string; threshold: string;
  } | null>(null);

  // ── transfer state ────────────────────────────────────────────────────────
  const [transfer, setTransfer] = useState({ sku: "", product: "", from: "", to: "", qty: "", note: "" });
  const [pendingTransfer, setPendingTransfer] = useState<typeof transfer | null>(null);

  // ── goods receipt state ───────────────────────────────────────────────────
  const [receiveForm, setReceiveForm] = useState<{ lotId: string; qty: string; branch: string } | null>(null);
  const [rmReceiptForm, setRmReceiptForm] = useState<{ lotId: string; qty: string; branch: string } | null>(null);
  const [physicalReceiptForm, setPhysicalReceiptForm] = useState<{ deliveryId: string; notes: string } | null>(null);

  // ── raw material state ────────────────────────────────────────────────────
  const [rmOpen, setRmOpen] = useState(false);
  const [rmMoveOpen, setRmMoveOpen] = useState<RawMaterial | null>(null);
  const [rmForm, setRmForm] = useState<Omit<RawMaterial, "status" | "lastReceived">>({
    id: "", name: "", sku: "", category: "Fruit Pulp", unit: "kg",
    onHand: 0, reorderPoint: 100, expiry: "", supplier: "", location: "", unitCost: 0,
  });
  const [rmMoveForm, setRmMoveForm] = useState({ type: "Receive" as RawMaterialMovement["type"], qty: "", reason: "", reference: "" });

  // ── cycle count state ─────────────────────────────────────────────────────
  const [countSheet, setCountSheet] = useState<CountSheet>([]);
  const [countBranch, setCountBranch] = useState("All");
  const [countSubmitted, setCountSubmitted] = useState(false);
  const [pendingCount, setPendingCount] = useState<CountSheet | null>(null);

  // ── derived data ──────────────────────────────────────────────────────────
  const allBranches = useMemo(() => Array.from(new Set(stock.map(s => s.branch))).sort(), [stock]);

  const filteredStock = useMemo(() => {
    const lq = q.toLowerCase();
    return stock.filter(s =>
      (branchFilter === "All" || s.branch === branchFilter) &&
      (!lq || s.product.toLowerCase().includes(lq) || s.sku.toLowerCase().includes(lq) || s.branch.toLowerCase().includes(lq))
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stock, q, branchFilter, tick]);

  const pagedStock = useMemo(() => filteredStock.slice((stockPage - 1) * PAGE, stockPage * PAGE), [filteredStock, stockPage]);

  const filteredAdj = useMemo(() => stockAdjustments.filter(a =>
    !q || a.product.toLowerCase().includes(q.toLowerCase()) || a.sku.toLowerCase().includes(q.toLowerCase())
  ), [stockAdjustments, q]);
  const pagedAdj = useMemo(() => filteredAdj.slice((adjPage - 1) * PAGE, adjPage * PAGE), [filteredAdj, adjPage]);

  const pagedTrf = useMemo(() => stockTransfers.slice((trfPage - 1) * PAGE, trfPage * PAGE), [stockTransfers, trfPage]);

  const filteredRM = useMemo(() => rawMaterials.filter(m =>
    !q || m.name.toLowerCase().includes(q.toLowerCase()) || m.sku.toLowerCase().includes(q.toLowerCase()) || m.category.toLowerCase().includes(q.toLowerCase())
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [rawMaterials, q, tick]);
  const pagedRM = useMemo(() => filteredRM.slice((rmPage - 1) * PAGE, rmPage * PAGE), [filteredRM, rmPage]);

  const unpostedLots = useMemo(() => lots.filter(l => l.type === "Finished" && l.qc === "Released" && !l.stockPosted), [lots]);
  const pendingInputLots = useMemo(() => lots.filter(l => l.type === "Input" && l.qc === "Released" && l.stockPosted === false), [lots]);
  // deliveries physically on-site but not yet confirmed by Inventory Manager
  const arrivedDeliveries = useMemo(() => (db.deliveries ?? []).filter(d => !d.physicalReceiptAt), [db.deliveries]);

  // scan lookup across lots and stock
  const scanResult = useMemo(() => scan
    ? lots.find(l => l.id.toLowerCase() === scan.toLowerCase()) ||
      stock.find(s => s.sku.toLowerCase() === scan.toLowerCase())
    : null, [scan, lots, stock]);

  // KPIs
  const totalOnHand = filteredStock.reduce((s, x) => s + x.onHand, 0);
  const totalValue = filteredStock.reduce((s, x) => {
    const cat = db.productCatalogue?.find(p => p.sku === x.sku);
    return s + x.onHand * (cat?.unitPrice ?? 0);
  }, 0);
  const lowCount = stock.filter(s => s.status === "Low").length;
  const nearExpiryCount = stock.filter(s => s.status === "Near Expiry").length;
  const rmLowCount = rawMaterials.filter(m => m.status === "Low" || m.status === "Out").length;

  // ── handlers ──────────────────────────────────────────────────────────────

  // W10 fix: goods receipt with explicit branch selection + partial qty
  const receiveGoodsLot = () => {
    if (!receiveForm) return;
    const qty = Number(receiveForm.qty);
    if (!receiveForm.branch || qty <= 0) { alert("Select a branch and enter a valid quantity."); return; }
    update(d => {
      const lot = d.lots.find(l => l.id === receiveForm.lotId);
      if (!lot || lot.stockPosted) return;
      const sku = lot.sku || lot.id;
      const branch = receiveForm.branch;
      const threshold = DEFAULT_THRESHOLD;
      let item = d.stock.find(s => s.sku === sku && s.branch === branch);
      if (!item) {
        item = { sku, product: lot.product, branch, onHand: 0, reserved: 0, expiry: lot.expiry, status: "OK", lotIds: [], lowStockThreshold: threshold };
        d.stock.push(item);
      }
      item.onHand += qty;
      // W6 fix: keep nearest expiry but only update if this lot is earlier
      if (!item.expiry || lot.expiry < item.expiry) item.expiry = lot.expiry;
      item.lotIds = Array.from(new Set([...(item.lotIds || []), lot.id]));
      item.status = stockStatus(item.onHand, item.lowStockThreshold ?? threshold, item.expiry);
      // partial receipt: only mark posted if full qty received
      if (qty >= lot.qty) lot.stockPosted = true;
      else lot.qty = Math.round((lot.qty - qty) * 1000) / 1000;
      addAudit(d, "GOODS_RECEIPT", sku, `Lot ${lot.id}: +${qty} ${lot.unit} → ${branch}`);
      notify(d, "stock", `Goods received: ${lot.product} (${qty} ${lot.unit}) posted to ${branch}.`, "low");
      queueSync(d, "GoodsReceipt", `${sku} +${qty} from lot ${lot.id}`, { lotId: lot.id });
    });
    setReceiveForm(null);
  };

  // Raw material receipt from QA-released Input lot
  const postRawMaterialFromLot = (lotId: string, qty: number, branch: string) => {
    if (!qty || qty <= 0) { alert("Enter a valid quantity."); return; }
    if (!branch.trim()) { alert("Select a destination branch."); return; }
    update(d => {
      const lot = d.lots.find(l => l.id === lotId);
      if (!lot || lot.type !== "Input" || lot.qc !== "Released") return;
      // derive a clean material name from the lot product (strip " (Raw)" suffix if present)
      const matName = lot.product.replace(/\s*\(Raw\)\s*$/i, "").trim();
      const matSku = `RM-${matName.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 20)}`;
      if (!d.rawMaterials) d.rawMaterials = [];
      if (!d.rawMaterialMovements) d.rawMaterialMovements = [];
      // find or create the raw material master record
      let mat = d.rawMaterials.find(m => m.sku === matSku);
      if (!mat) {
        mat = {
          id: newId("RM", d.rawMaterials.map(m => m.id)),
          name: matName, sku: matSku,
          category: "Fruit Pulp", unit: lot.unit,
          onHand: 0, reorderPoint: 100,
          expiry: lot.expiry, supplier: lot.source,
          location: branch, unitCost: 0, status: "OK",
        };
        d.rawMaterials.push(mat);
      }
      const before = mat.onHand;
      mat.onHand += qty;
      mat.lastReceived = todayISO();
      mat.status = mat.onHand === 0 ? "Out" : mat.onHand <= mat.reorderPoint ? "Low" : "OK";
      // movement record
      const mvId = newId("RMM", d.rawMaterialMovements.map(m => m.id));
      d.rawMaterialMovements.unshift({
        id: mvId, rawMaterialId: mat.id, name: mat.name, sku: mat.sku,
        type: "Receive", qty, before, after: mat.onHand,
        reason: `QA-released lot ${lot.id} — approved by ${user}`,
        reference: lot.id, by: user, at: new Date().toLocaleString(),
      });
      if (qty >= lot.qty) lot.stockPosted = true;
      else lot.qty = Math.round((lot.qty - qty) * 1000) / 1000;
      addAudit(d, "RM_RECEIPT", mat.sku, `+${qty} ${mat.unit} from lot ${lot.id} → ${branch} approved by ${user}`);
      notify(d, "stock", `Raw material receipt approved: ${qty} ${mat.unit} of ${mat.name} from lot ${lot.id} posted to ${branch}.`, "low");
      queueSync(d, "RMReceipt", `${mat.sku} +${qty} from lot ${lot.id}`, { lotId: lot.id });
    });
    setRmReceiptForm(null);
  };

  // Confirm physical receipt of a delivery (Inventory Manager stamps arrival before QA)
  const confirmPhysicalReceipt = () => {
    if (!physicalReceiptForm) return;
    update(d => {
      const del = d.deliveries.find(x => x.id === physicalReceiptForm.deliveryId);
      if (!del) return;
      del.physicalReceiptAt = new Date().toLocaleString();
      del.physicalReceivedBy = user;
      addAudit(d, "PHYSICAL_RECEIPT", del.id,
        `${del.netKg}kg ${del.crop} from ${del.farmer} physically received at ${del.storageLocation || "—"}${physicalReceiptForm.notes ? ` · ${physicalReceiptForm.notes}` : ""}`);
      notify(d, "stock",
        `Physical receipt confirmed: ${del.netKg}kg ${del.crop} (${del.id}) stored at ${del.storageLocation || "—"}. Pending QA inspection.`,
        "low");
      queueSync(d, "PhysicalReceipt", `${del.id} ${del.crop} ${del.netKg}kg`, { id: del.id });
    });
    setPhysicalReceiptForm(null);
  };

  // W2 fix: adjustment requires reason note + approval for large deltas
  const saveAdjust = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canInv) { alert("Inventory/Admin role required."); return; }
    if (!adjust) return;
    const delta = Number(adjust.delta);
    if (isNaN(delta) || delta === 0) { alert("Enter a non-zero delta."); return; }
    if (!adjust.reason) { alert("Select a reason."); return; }
    const fullReason = adjust.reason === "Other" && adjust.reasonNote
      ? `Other: ${adjust.reasonNote}`
      : adjust.reason === "Other" ? "Other (no detail)" : adjust.reason;
    // W2: large negative adjustments (>500) require Finance/GM approval
    if (delta < -500 && !canApprove) {
      alert(`Adjustments greater than -500 units require Finance/GM approval.\nDelta: ${delta}\nContact Finance to process this adjustment.`);
      return;
    }
    update(d => {
      const item = d.stock.find(s => s.sku === adjust.sku && s.branch === adjust.branch);
      if (!item) return;
      const before = item.onHand;
      const threshold = Number(adjust.threshold) || item.lowStockThreshold || DEFAULT_THRESHOLD;
      item.onHand = Math.max(0, item.onHand + delta);
      item.lowStockThreshold = threshold;
      item.status = stockStatus(item.onHand, threshold, item.expiry);
      const logId = newId("ADJ", (d.stockAdjustments ?? []).map(a => a.id));
      if (!d.stockAdjustments) d.stockAdjustments = [];
      d.stockAdjustments.unshift({ id: logId, sku: item.sku, product: item.product, branch: item.branch, before, after: item.onHand, delta, reason: fullReason, adjustedBy: user, adjustedAt: new Date().toLocaleString() });
      addAudit(d, "STOCK_ADJUST", `${item.sku} ${item.branch}`, `${before} → ${item.onHand} (${fullReason})`);
      notify(d, "stock", `Stock adjusted: ${item.product} @ ${item.branch} (${delta > 0 ? "+" : ""}${delta}). Reason: ${fullReason}`, "medium");
      queueSync(d, "StockAdjust", `${item.sku} ${item.branch} delta ${delta}`, { sku: item.sku });
    });
    setAdjust(null);
  };

  // W5 fix: transfer requires second-level confirmation for large quantities
  const initiateTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(transfer.qty || 0);
    if (!transfer.sku || !transfer.from || !transfer.to || qty <= 0) { alert("Select SKU, source, destination, and quantity."); return; }
    if (transfer.from === transfer.to) { alert("Source and destination must differ."); return; }
    const src = stock.find(s => s.sku === transfer.sku && s.branch === transfer.from);
    if (!src || (src.onHand - src.reserved) < qty) { alert(`Insufficient available stock at ${transfer.from}. Available: ${src ? src.onHand - src.reserved : 0}`); return; }
    if (qty > 1000 && !canApprove) {
      setPendingTransfer({ ...transfer });
      return;
    }
    executeTransfer({ ...transfer });
  };

  const executeTransfer = (t: typeof transfer) => {
    const qty = Number(t.qty);
    update(d => {
      const src = d.stock.find(s => s.sku === t.sku && s.branch === t.from);
      if (!src || (src.onHand - src.reserved) < qty) return;
      const fefoLots = (src.lotIds || [])
        .map(id => d.lots.find(l => l.id === id))
        .filter(Boolean)
        .sort((a, b) => new Date(a!.expiry).getTime() - new Date(b!.expiry).getTime())
        .map(l => l!.id);
      let dst = d.stock.find(s => s.sku === t.sku && s.branch === t.to);
      if (!dst) {
        dst = { ...src, branch: t.to, onHand: 0, reserved: 0, lotIds: [] };
        d.stock.push(dst);
      }
      src.onHand -= qty;
      dst.onHand += qty;
      dst.lotIds = Array.from(new Set([...(dst.lotIds || []), ...fefoLots]));
      const thr = src.lowStockThreshold ?? DEFAULT_THRESHOLD;
      src.status = stockStatus(src.onHand, thr, src.expiry);
      dst.status = stockStatus(dst.onHand, dst.lowStockThreshold ?? thr, dst.expiry);
      const txId = newId("TRF", (d.stockTransfers ?? []).map(x => x.id));
      if (!d.stockTransfers) d.stockTransfers = [];
      d.stockTransfers.unshift({ id: txId, sku: t.sku, product: t.product, from: t.from, to: t.to, qty, lotIds: fefoLots.slice(0, 3), transferredBy: user, transferredAt: new Date().toLocaleString(), note: t.note });
      addAudit(d, "TRANSFER", t.sku, `${qty} units ${t.from} → ${t.to} (FEFO)`);
      queueSync(d, "Transfer", `${t.sku} ${qty} ${t.from}→${t.to}`, t);
      notify(d, "stock", `Transfer: ${qty} × ${t.product} from ${t.from} to ${t.to}.`, "low");
      // W4: check if source is now low and notify
      if (src.status === "Low") notify(d, "stock", `⚠ ${src.product} @ ${src.branch} is now Low after transfer.`, "medium");
    });
    setTransfer({ sku: "", product: "", from: "", to: "", qty: "", note: "" });
    setPendingTransfer(null);
  };

  // W1: raw material handlers
  const saveRM = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rmForm.name.trim() || !rmForm.sku.trim()) { alert("Name and SKU required."); return; }
    update(d => {
      if (!d.rawMaterials) d.rawMaterials = [];
      const existing = d.rawMaterials.find(m => m.id === rmForm.id);
      if (existing) {
        Object.assign(existing, rmForm);
        existing.status = rmStatus(existing);
        addAudit(d, "UPDATE", `RawMaterial ${rmForm.sku}`, `Updated by ${user}`);
      } else {
        const id = newId("RM", d.rawMaterials.map(m => m.id));
        const mat: RawMaterial = { ...rmForm, id, status: "OK", lastReceived: undefined };
        mat.status = rmStatus(mat);
        d.rawMaterials.push(mat);
        addAudit(d, "CREATE", `RawMaterial ${rmForm.sku}`, `Added by ${user}`);
      }
    });
    setRmOpen(false);
    setRmForm({ id: "", name: "", sku: "", category: "Fruit Pulp", unit: "kg", onHand: 0, reorderPoint: 100, expiry: "", supplier: "", location: "", unitCost: 0 });
  };

  const saveRMMove = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rmMoveOpen) return;
    const qty = Number(rmMoveForm.qty);
    if (qty <= 0) { alert("Enter a valid quantity."); return; }
    update(d => {
      if (!d.rawMaterials) d.rawMaterials = [];
      if (!d.rawMaterialMovements) d.rawMaterialMovements = [];
      const mat = d.rawMaterials.find(m => m.id === rmMoveOpen.id);
      if (!mat) return;
      const before = mat.onHand;
      if (rmMoveForm.type === "Receive") mat.onHand += qty;
      else if (rmMoveForm.type === "Issue") mat.onHand = Math.max(0, mat.onHand - qty);
      else mat.onHand = Math.max(0, mat.onHand + qty);
      mat.status = rmStatus(mat);
      if (rmMoveForm.type === "Receive") mat.lastReceived = todayISO();
      const mvId = newId("RMM", d.rawMaterialMovements.map(m => m.id));
      d.rawMaterialMovements.unshift({ id: mvId, rawMaterialId: mat.id, name: mat.name, sku: mat.sku, type: rmMoveForm.type, qty, before, after: mat.onHand, reason: rmMoveForm.reason, reference: rmMoveForm.reference, by: user, at: new Date().toLocaleString() });
      addAudit(d, rmMoveForm.type.toUpperCase(), `RM ${mat.sku}`, `${before} → ${mat.onHand} (${rmMoveForm.reason})`);
      if (mat.status === "Low" || mat.status === "Out") notify(d, "stock", `⚠ Raw material ${mat.name} is ${mat.status}. Reorder point: ${mat.reorderPoint} ${mat.unit}.`, "high");
    });
    setRmMoveOpen(null);
    setRmMoveForm({ type: "Receive", qty: "", reason: "", reference: "" });
  };

  // W3: cycle count handlers
  const generateCountSheet = () => {
    const rows = stock
      .filter(s => countBranch === "All" || s.branch === countBranch)
      .map(s => ({ sku: s.sku, branch: s.branch, product: s.product, systemQty: s.onHand, countedQty: "", note: "" }));
    setCountSheet(rows);
    setCountSubmitted(false);
  };

  const submitCycleCount = () => {
    const filled = countSheet.filter(r => r.countedQty !== "");
    if (!filled.length) { alert("Enter at least one counted quantity."); return; }
    const variances = filled.filter(r => Number(r.countedQty) !== r.systemQty);
    if (variances.length > 0) {
      const msg = variances.map(r => `${r.product} @ ${r.branch}: system ${r.systemQty}, counted ${r.countedQty}`).join("\n");
      if (!confirm(`${variances.length} variance(s) found:\n\n${msg}\n\nApply adjustments?`)) return;
    }
    setPendingCount(filled);
  };

  const applyCountAdjustments = () => {
    if (!pendingCount) return;
    update(d => {
      pendingCount.forEach(row => {
        const counted = Number(row.countedQty);
        const item = d.stock.find(s => s.sku === row.sku && s.branch === row.branch);
        if (!item) return;
        const delta = counted - item.onHand;
        if (delta === 0) return;
        const before = item.onHand;
        item.onHand = Math.max(0, counted);
        item.status = stockStatus(item.onHand, item.lowStockThreshold ?? DEFAULT_THRESHOLD, item.expiry);
        const logId = newId("ADJ", (d.stockAdjustments ?? []).map(a => a.id));
        if (!d.stockAdjustments) d.stockAdjustments = [];
        const reason = `Cycle count${row.note ? `: ${row.note}` : ""}`;
        d.stockAdjustments.unshift({ id: logId, sku: item.sku, product: item.product, branch: item.branch, before, after: item.onHand, delta, reason, adjustedBy: user, adjustedAt: new Date().toLocaleString() });
        addAudit(d, "CYCLE_COUNT", `${item.sku} ${item.branch}`, `${before} → ${item.onHand} (${reason})`);
      });
      notify(d, "stock", `Cycle count applied: ${pendingCount.length} item(s) updated by ${user}.`, "medium");
    });
    setPendingCount(null);
    setCountSubmitted(true);
    setCountSheet([]);
  };

  // ── render ────────────────────────────────────────────────────────────────
  return (
    <AppShell title="Inventory & Warehouse"
      action={
        <div className="flex gap-2">
          {tab === "rawmaterials" && canInv && (
            <button className="btn-primary" onClick={() => { setRmForm({ id: "", name: "", sku: "", category: "Fruit Pulp", unit: "kg", onHand: 0, reorderPoint: 100, expiry: "", supplier: "", location: "", unitCost: 0 }); setRmOpen(true); }}>+ Raw Material</button>
          )}
        </div>
      }
    >
      {isGM && (
        <div className="mb-4 rounded-xl bg-blue-50 border border-blue-200 px-4 py-3 text-sm text-blue-700">
          GM view — read access across all stock + approve large adjustments/transfers. Inventory operations require Inventory Manager.
        </div>
      )}
      {/* KPI strip — W7: includes stock value */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
        {[
          { label: "On-hand Units", value: totalOnHand.toLocaleString(), tone: "neutral" },
          { label: "Stock Value", value: fmtUGX(totalValue), tone: "neutral" },
          { label: "SKUs Tracked", value: String(new Set(filteredStock.map(s => s.sku)).size), tone: "neutral" },
          { label: "Low / Near Expiry", value: `${lowCount} / ${nearExpiryCount}`, tone: lowCount + nearExpiryCount > 0 ? "bad" : "good" },
          { label: "RM Alerts", value: String(rmLowCount), tone: rmLowCount > 0 ? "bad" : "good" },
        ].map(k => (
          <div key={k.label} className="card p-4">
            <p className="text-xs text-slate-500 font-medium">{k.label}</p>
            <p className={`text-xl font-bold mt-1 ${k.tone === "bad" ? "text-red-700" : k.tone === "good" ? "text-green-700" : "text-slate-800"}`}>{k.value}</p>
          </div>
        ))}
      </div>

      {/* Reorder alerts banner — W4 */}
      {(lowCount > 0 || nearExpiryCount > 0 || rmLowCount > 0) && (
        <div className="mb-4 rounded-xl bg-red-50 border border-red-200 px-4 py-3 space-y-1">
          {stock.filter(s => s.status === "Low").slice(0, 4).map(s => (
            <p key={s.sku + s.branch} className="text-xs text-red-700">🔴 Low stock: <span className="font-semibold">{s.product}</span> @ {s.branch} — {s.onHand.toLocaleString()} units (threshold {s.lowStockThreshold ?? DEFAULT_THRESHOLD})</p>
          ))}
          {stock.filter(s => s.status === "Near Expiry").slice(0, 3).map(s => (
            <p key={s.sku + s.branch} className="text-xs text-amber-700">⚠ Near expiry: <span className="font-semibold">{s.product}</span> @ {s.branch} — expires {s.expiry}</p>
          ))}
          {rawMaterials.filter(m => m.status === "Low" || m.status === "Out").slice(0, 3).map(m => (
            <p key={m.id} className="text-xs text-orange-700">📦 RM {m.status}: <span className="font-semibold">{m.name}</span> — {m.onHand} {m.unit} (reorder at {m.reorderPoint}){m.supplier ? ` · Supplier: ${m.supplier}` : ""}</p>
          ))}
        </div>
      )}

      {/* Toolbar */}
      <div className="card mb-0">
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
          <div className="flex gap-1 flex-wrap overflow-x-auto">
            {([
              ["stock", "Finished Goods"],
              ["rawmaterials", `Raw Materials${rmLowCount ? ` (${rmLowCount}⚠)` : ""}`],
              ["cyclecount", "Cycle Count"],
              ["transfers", "Transfers"],
              ["adjustments", "Adjustments"],
              ["arrived", `Arrived${arrivedDeliveries.length ? ` (${arrivedDeliveries.length})` : ""}`],
              ["receive", `Goods Receipt${(unpostedLots.length + pendingInputLots.length) ? ` (${unpostedLots.length + pendingInputLots.length})` : ""}`],
            ] as [Tab, string][]).map(([t, label]) => (
              <button key={t} onClick={() => setTab(t)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap ${tab === t ? "bg-amber-700 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="flex gap-2 flex-wrap">
            <input className="input !w-40" placeholder="Scan lot/SKU…" value={scan} onChange={e => setScan(e.target.value)} />
            <input className="input !w-40" placeholder="Search…" value={q} onChange={e => { setQ(e.target.value); setStockPage(1); setAdjPage(1); setRmPage(1); }} />
            {tab === "stock" && (
              <select className="input !w-auto" value={branchFilter} onChange={e => { setBranchFilter(e.target.value); setStockPage(1); }}>
                <option value="All">All Branches</option>
                {allBranches.map(b => <option key={b}>{b}</option>)}
              </select>
            )}
          </div>
        </div>

        {/* Scan result */}
        {scanResult && (
          <div className="p-3 mx-4 mt-3 bg-amber-50 border border-amber-200 rounded-lg text-sm">
            <span className="font-semibold">{(scanResult as any).id || (scanResult as any).sku}</span>
            {" — "}{(scanResult as any).product}
            {(scanResult as any).branch ? ` @ ${(scanResult as any).branch}` : ""}
            {(scanResult as any).expiry ? ` · Expiry: ${(scanResult as any).expiry}` : ""}
            {(scanResult as any).qc ? ` · QC: ${(scanResult as any).qc}` : ""}
            {(scanResult as any).onHand !== undefined ? ` · On hand: ${(scanResult as any).onHand}` : ""}
          </div>
        )}

        {/* ── FINISHED GOODS STOCK TAB ── */}
        {tab === "stock" && (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th>SKU</th><th>Product</th><th>Branch</th><th>On Hand</th><th>Reserved</th><th>Available</th><th>Threshold</th><th>Expiry</th><th>Value (UGX)</th><th>Status</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {pagedStock.map((s, i) => {
                    const cat = db.productCatalogue?.find(p => p.sku === s.sku);
                    const value = s.onHand * (cat?.unitPrice ?? 0);
                    return (
                      <tr key={i}>
                        <td className="font-mono text-xs font-medium">{s.sku}</td>
                        <td>{s.product}</td>
                        <td>{s.branch}</td>
                        <td>{s.onHand.toLocaleString()}</td>
                        <td>{s.reserved.toLocaleString()}</td>
                        <td className="font-semibold">{(s.onHand - s.reserved).toLocaleString()}</td>
                        <td className="text-xs text-slate-500">{(s.lowStockThreshold ?? DEFAULT_THRESHOLD).toLocaleString()}</td>
                        <td className={s.status === "Near Expiry" ? "text-orange-700 font-semibold" : ""}>{s.expiry}</td>
                        <td className="text-xs">{value > 0 ? fmtUGX(value) : "—"}</td>
                        <td><StatusBadge status={s.status} /></td>
                        <td>
                          {canInv && (
                            <button className="text-xs text-amber-700 font-semibold"
                              onClick={() => setAdjust({ sku: s.sku, branch: s.branch, product: s.product, delta: "", reason: "Cycle count correction", reasonNote: "", threshold: String(s.lowStockThreshold ?? DEFAULT_THRESHOLD) })}>
                              Adjust
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!pagedStock.length && <tr><td colSpan={11} className="text-center text-slate-400 py-8">No stock records found.</td></tr>}
                </tbody>
              </table>
            </div>
            <Pager page={stockPage} total={filteredStock.length} onPage={setStockPage} />
          </>
        )}

        {/* ── RAW MATERIALS TAB — W1 ── */}
        {tab === "rawmaterials" && (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th>SKU</th><th>Name</th><th>Category</th><th>On Hand</th><th>Unit</th><th>Reorder Pt</th><th>Expiry</th><th>Supplier</th><th>Location</th><th>Unit Cost</th><th>Status</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {pagedRM.map(m => (
                    <tr key={m.id}>
                      <td className="font-mono text-xs">{m.sku}</td>
                      <td className="font-medium">{m.name}</td>
                      <td>{m.category}</td>
                      <td className={m.status === "Out" ? "text-red-700 font-bold" : m.status === "Low" ? "text-amber-700 font-semibold" : ""}>{m.onHand.toLocaleString()}</td>
                      <td>{m.unit}</td>
                      <td>{m.reorderPoint.toLocaleString()}</td>
                      <td className={m.status === "Near Expiry" ? "text-orange-700 font-semibold" : ""}>{m.expiry || "—"}</td>
                      <td>{m.supplier || "—"}</td>
                      <td>{m.location}</td>
                      <td className="text-xs">{m.unitCost > 0 ? fmtUGX(m.unitCost) : "—"}</td>
                      <td><StatusBadge status={m.status} /></td>
                      <td>
                        <div className="flex gap-2">
                          <button className="text-xs text-green-700 font-semibold" onClick={() => { setRmMoveOpen(m); setRmMoveForm({ type: "Receive", qty: "", reason: "", reference: "" }); }}>Receive</button>
                          <button className="text-xs text-amber-700 font-semibold" onClick={() => { setRmMoveOpen(m); setRmMoveForm({ type: "Issue", qty: "", reason: "", reference: "" }); }}>Issue</button>
              {canInv && <button className="text-xs text-slate-500 font-semibold" onClick={() => { setRmForm({ id: m.id, name: m.name, sku: m.sku, category: m.category, unit: m.unit, onHand: m.onHand, reorderPoint: m.reorderPoint, expiry: m.expiry || "", supplier: m.supplier || "", location: m.location, unitCost: m.unitCost }); setRmOpen(true); }}>Edit</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                   {!pagedRM.length && <tr><td colSpan={12} className="text-center text-slate-400 py-8">No raw materials. Click &quot;+ Raw Material&quot; to add.</td></tr>}
                </tbody>
              </table>
            </div>
            <Pager page={rmPage} total={filteredRM.length} onPage={setRmPage} />
            {/* RM movement history */}
            {rawMaterialMovements.length > 0 && (
              <div className="p-4 border-t border-slate-200">
                <p className="text-sm font-semibold text-slate-700 mb-2">Recent Movements</p>
                <div className="table-wrap">
                  <table className="data">
                    <thead><tr><th>ID</th><th>SKU</th><th>Name</th><th>Type</th><th>Qty</th><th>Before</th><th>After</th><th>Reason</th><th>Ref</th><th>By</th><th>Date</th></tr></thead>
                    <tbody>
                      {rawMaterialMovements.slice(0, 20).map(m => (
                        <tr key={m.id}>
                          <td className="font-mono text-xs">{m.id}</td>
                          <td className="font-mono text-xs">{m.sku}</td>
                          <td>{m.name}</td>
                          <td><StatusBadge status={m.type} /></td>
                          <td className={m.type === "Issue" ? "text-red-600 font-semibold" : "text-green-700 font-semibold"}>{m.type === "Issue" ? "-" : "+"}{m.qty}</td>
                          <td>{m.before}</td>
                          <td>{m.after}</td>
                          <td className="text-xs">{m.reason}</td>
                          <td className="text-xs text-slate-500">{m.reference || "—"}</td>
                          <td>{m.by}</td>
                          <td className="text-xs text-slate-500">{m.at}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {/* ── CYCLE COUNT TAB — W2, W3 ── */}
        {tab === "cyclecount" && (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap gap-3 items-end">
              <div>
                <label className="label">Branch</label>
                <select className="input" value={countBranch} onChange={e => setCountBranch(e.target.value)}>
                  <option value="All">All Branches</option>
                  {allBranches.map(b => <option key={b}>{b}</option>)}
                </select>
              </div>
              <button className="btn-primary" onClick={generateCountSheet}>Generate Count Sheet</button>
              {countSubmitted && <span className="text-xs text-green-700 font-semibold">✓ Last count applied successfully</span>}
            </div>

            {countSheet.length > 0 && (
              <>
                <p className="text-xs text-slate-500">Enter physical counts below. Leave blank to skip an item. Variances will be shown before applying.</p>
                <div className="table-wrap">
                  <table className="data">
                    <thead><tr><th>SKU</th><th>Product</th><th>Branch</th><th>System Qty</th><th>Counted Qty</th><th>Variance</th><th>Note</th></tr></thead>
                    <tbody>
                      {countSheet.map((row, i) => {
                        const counted = row.countedQty !== "" ? Number(row.countedQty) : null;
                        const variance = counted !== null ? counted - row.systemQty : null;
                        return (
                          <tr key={i} className={variance !== null && variance !== 0 ? "bg-amber-50" : ""}>
                            <td className="font-mono text-xs">{row.sku}</td>
                            <td>{row.product}</td>
                            <td>{row.branch}</td>
                            <td>{row.systemQty.toLocaleString()}</td>
                            <td>
                              <input type="number" min="0" className="input !w-24 text-sm"
                                value={row.countedQty}
                                onChange={e => setCountSheet(cs => cs.map((r, j) => j === i ? { ...r, countedQty: e.target.value } : r))}
                                placeholder="Count…" />
                            </td>
                            <td className={variance === null ? "text-slate-400" : variance === 0 ? "text-green-700" : "text-red-700 font-semibold"}>
                              {variance === null ? "—" : variance > 0 ? `+${variance}` : variance}
                            </td>
                            <td>
                              <input className="input !w-32 text-xs" placeholder="Note…" value={row.note}
                                onChange={e => setCountSheet(cs => cs.map((r, j) => j === i ? { ...r, note: e.target.value } : r))} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="flex gap-2">
                  <button className="btn-primary" onClick={submitCycleCount}>Review & Apply Variances</button>
                  <button className="btn-secondary" onClick={() => setCountSheet([])}>Clear</button>
                </div>
              </>
            )}
            {!countSheet.length && !countSubmitted && (
              <p className="text-sm text-slate-500">Generate a count sheet to begin a physical inventory count.</p>
            )}
          </div>
        )}

        {/* ── TRANSFERS TAB — W5 ── */}
        {tab === "transfers" && (
          <div className="p-5 space-y-5">
            <form onSubmit={initiateTransfer} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end max-w-5xl">
              <div>
                <label className="label">SKU</label>
                <select className="input" required value={transfer.sku} onChange={e => {
                  const s = stock.find(x => x.sku === e.target.value);
                  setTransfer({ ...transfer, sku: e.target.value, product: s?.product || "" });
                }}>
                  <option value="" disabled>Select SKU</option>
                  {Array.from(new Set(stock.map(s => s.sku))).map(s => <option key={s}>{s}</option>)}
                </select>
              </div>
              <div>
                <label className="label">From</label>
                <select className="input" required value={transfer.from} onChange={e => setTransfer({ ...transfer, from: e.target.value })}>
                  <option value="" disabled>Source</option>
                  {allBranches.map(b => <option key={b}>{b}</option>)}
                </select>
              </div>
              <div>
                <label className="label">To</label>
                <select className="input" required value={transfer.to} onChange={e => setTransfer({ ...transfer, to: e.target.value })}>
                  <option value="" disabled>Destination</option>
                  {allBranches.map(b => <option key={b}>{b}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Qty</label>
                <input className="input" type="number" min="1" required value={transfer.qty} onChange={e => setTransfer({ ...transfer, qty: e.target.value })} />
              </div>
              <div>
                <label className="label">Note</label>
                <input className="input" value={transfer.note} onChange={e => setTransfer({ ...transfer, note: e.target.value })} placeholder="e.g. Weekly replenishment" />
              </div>
              <button className="btn-primary" type="submit">Transfer</button>
            </form>
            {transfer.sku && transfer.from && (
              <p className="text-xs text-slate-500">
                Available at {transfer.from}: {(() => { const s = stock.find(x => x.sku === transfer.sku && x.branch === transfer.from); return s ? (s.onHand - s.reserved).toLocaleString() : "0"; })()} units
                {Number(transfer.qty) > 1000 && !canApprove && <span className="ml-2 text-amber-700 font-semibold">⚠ Transfers &gt;1,000 units require Finance/GM confirmation.</span>}
              </p>
            )}
            <p className="text-xs text-slate-500">FEFO enforced — nearest-expiry lots move first. Only unreserved stock can be transferred.</p>
            {stockTransfers.length > 0 && (
              <div>
                <p className="text-sm font-semibold text-slate-700 mb-2">Transfer History</p>
                <div className="table-wrap">
                  <table className="data">
                    <thead><tr><th>ID</th><th>SKU</th><th>Product</th><th>From</th><th>To</th><th>Qty</th><th>Lots (FEFO)</th><th>By</th><th>Date</th><th>Note</th></tr></thead>
                    <tbody>
                      {pagedTrf.map(t => (
                        <tr key={t.id}>
                          <td className="font-mono text-xs">{t.id}</td>
                          <td className="font-mono text-xs">{t.sku}</td>
                          <td>{t.product}</td>
                          <td>{t.from}</td>
                          <td>{t.to}</td>
                          <td>{t.qty.toLocaleString()}</td>
                          <td className="text-xs text-slate-500">{t.lotIds.join(", ") || "—"}</td>
                          <td>{t.transferredBy}</td>
                          <td className="text-xs text-slate-500">{t.transferredAt}</td>
                          <td className="text-xs text-slate-500">{t.note || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pager page={trfPage} total={stockTransfers.length} onPage={setTrfPage} />
              </div>
            )}
          </div>
        )}

        {/* ── ADJUSTMENTS TAB — W8, W9 ── */}
        {tab === "adjustments" && (
          <div className="p-5">
            {!pagedAdj.length
              ? <p className="text-sm text-slate-500">No adjustments recorded yet.</p>
              : (
                <>
                  <div className="table-wrap">
                    <table className="data">
                      <thead><tr><th>ID</th><th>SKU</th><th>Product</th><th>Branch</th><th>Before</th><th>Delta</th><th>After</th><th>Reason</th><th>By</th><th>Date</th></tr></thead>
                      <tbody>
                        {pagedAdj.map(a => (
                          <tr key={a.id}>
                            <td className="font-mono text-xs">{a.id}</td>
                            <td className="font-mono text-xs">{a.sku}</td>
                            <td>{a.product}</td>
                            <td>{a.branch}</td>
                            <td>{a.before.toLocaleString()}</td>
                            <td className={`font-semibold ${a.delta > 0 ? "text-emerald-600" : "text-red-600"}`}>{a.delta > 0 ? "+" : ""}{a.delta}</td>
                            <td>{a.after.toLocaleString()}</td>
                            <td className="text-xs max-w-[180px]">{a.reason}</td>
                            <td>{a.adjustedBy}</td>
                            <td className="text-xs text-slate-500">{a.adjustedAt}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Pager page={adjPage} total={filteredAdj.length} onPage={setAdjPage} />
                </>
              )}
          </div>
        )}

        {/* ── ARRIVED TAB — deliveries physically on-site, pending IM confirmation ── */}
        {tab === "arrived" && (
          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-slate-800">Physically Arrived Deliveries</h3>
                <p className="text-xs text-slate-500">Deliveries recorded by Field Officers that are on-site but not yet confirmed by Inventory. Confirm receipt to notify QA for inspection.</p>
              </div>
              {arrivedDeliveries.length > 0 && (
                <span className="text-xs font-semibold px-2 py-1 rounded-full bg-blue-100 text-blue-800">{arrivedDeliveries.length} awaiting confirmation</span>
              )}
            </div>
            {!arrivedDeliveries.length
              ? <p className="text-sm text-slate-500 py-3">No unconfirmed deliveries. All arrivals have been physically received.</p>
              : (
                <div className="table-wrap">
                  <table className="data">
                    <thead><tr><th>Delivery ID</th><th>Farmer</th><th>Crop</th><th>Net (kg)</th><th>Grade</th><th>Storage Location</th><th>Vehicle</th><th>Temp (°C)</th><th>Date</th><th>Action</th></tr></thead>
                    <tbody>
                      {arrivedDeliveries.map(del => (
                        <tr key={del.id}>
                          <td className="font-mono text-xs font-medium">{del.id}</td>
                          <td>{del.farmer}</td>
                          <td>{del.crop}</td>
                          <td className="font-semibold">{del.netKg.toLocaleString()}</td>
                          <td>{del.grade}</td>
                          <td>{del.storageLocation || <span className="text-slate-400">—</span>}</td>
                          <td className="text-xs">{del.vehiclePlate || <span className="text-slate-400">—</span>}</td>
                          <td className="text-xs">{del.tempOnArrival != null ? `${del.tempOnArrival}°C` : <span className="text-slate-400">—</span>}</td>
                          <td className="text-xs">{del.date}</td>
                          <td>
                            {canInv
                              ? <button className="text-xs text-blue-700 font-semibold"
                                  onClick={() => setPhysicalReceiptForm({ deliveryId: del.id, notes: "" })}>
                                  Confirm Receipt
                                </button>
                              : <span className="text-xs text-slate-400">No permission</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
          </div>
        )}

        {/* ── GOODS RECEIPT TAB — finished goods + raw material input lots ── */}
        {tab === "receive" && (
          <div className="p-5 space-y-6">

            {/* ── Raw Material Input Lots (from Field Officer → QA → here) ── */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="font-semibold text-slate-800">Raw Material Receipts</h3>
                  <p className="text-xs text-slate-500">Input lots released by QA — approve to post into Raw Materials inventory.</p>
                </div>
                {pendingInputLots.length > 0 && (
                  <span className="text-xs font-semibold px-2 py-1 rounded-full bg-amber-100 text-amber-800">{pendingInputLots.length} pending</span>
                )}
              </div>
              {!pendingInputLots.length
                ? <p className="text-sm text-slate-500 py-3">No input lots pending receipt. They appear here once QA releases a farmer delivery lot.</p>
                : (
                  <div className="table-wrap">
                    <table className="data">
                      <thead><tr><th>Lot ID</th><th>Material</th><th>Source</th><th>QC Released Qty</th><th>Unit</th><th>Expiry</th><th>Action</th></tr></thead>
                      <tbody>
                        {pendingInputLots.map(l => (
                          <tr key={l.id}>
                            <td className="font-mono text-xs font-medium">{l.id}</td>
                            <td>{l.product.replace(/\s*\(Raw\)\s*$/i, "")}</td>
                            <td className="text-xs text-slate-500">{l.source}</td>
                            <td className="font-semibold">{l.qty.toLocaleString()}</td>
                            <td>{l.unit}</td>
                            <td className="text-xs">{l.expiry}</td>
                            <td>
                              {canInv && <button className="text-xs text-emerald-700 font-semibold"
                                onClick={() => setRmReceiptForm({ lotId: l.id, qty: String(l.qty), branch: db.session?.branch || "Lira Plant" })}>
                                Approve Receipt
                              </button>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
            </div>

            {/* ── Finished Goods Lots ── */}
            <div>
              <div className="mb-3">
                <h3 className="font-semibold text-slate-800">Finished Goods Receipts</h3>
                <p className="text-xs text-slate-500">Released finished lots pending warehouse stock posting.</p>
              </div>
              {!unpostedLots.length
                ? <p className="text-sm text-slate-500 py-3">No released finished-goods lots pending receipt.</p>
                : (
                  <div className="table-wrap">
                    <table className="data">
                      <thead><tr><th>Lot ID</th><th>Product</th><th>SKU</th><th>Available Qty</th><th>Unit</th><th>Expiry</th><th>Lot Branch</th><th>Batch</th><th>Action</th></tr></thead>
                      <tbody>
                        {unpostedLots.map(l => (
                          <tr key={l.id}>
                            <td className="font-mono text-xs font-medium">{l.id}</td>
                            <td>{l.product}</td>
                            <td className="font-mono text-xs">{l.sku || "—"}</td>
                            <td>{l.qty.toLocaleString()}</td>
                            <td>{l.unit}</td>
                            <td>{l.expiry}</td>
                            <td>{l.branch || "—"}</td>
                            <td className="text-xs text-slate-500">{l.batchId || "—"}</td>
                            <td>
                              <button className="text-xs text-emerald-700 font-semibold"
                                onClick={() => setReceiveForm({ lotId: l.id, qty: String(l.qty), branch: l.branch || db.session?.branch || "" })}>
                                Post to Stock
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
            </div>
          </div>
        )}
      </div>

      {/* ── MODALS ── */}

      {/* Adjustment Modal — W2, W8 */}
      <Modal open={!!adjust} onClose={() => setAdjust(null)} title="Stock Adjustment (Audited)">
        {adjust && (
          <form onSubmit={saveAdjust} className="space-y-3">
            <p className="text-sm text-slate-600">{adjust.product} · <span className="font-mono">{adjust.sku}</span> · {adjust.branch}</p>
            <div>
              <label className="label">Quantity delta (+/−)</label>
              <input className="input" type="number" required value={adjust.delta} onChange={e => setAdjust({ ...adjust, delta: e.target.value })} placeholder="e.g. −20 or +50" />
              {Number(adjust.delta) < -500 && !canApprove && (
                <p className="text-xs text-red-600 mt-1">⚠ Adjustments &gt; −500 require Finance/GM approval.</p>
              )}
            </div>
            <div>
              <label className="label">Reason</label>
              <select className="input" value={adjust.reason} onChange={e => setAdjust({ ...adjust, reason: e.target.value })}>
                {ADJ_REASONS.map(r => <option key={r}>{r}</option>)}
              </select>
            </div>
            {adjust.reason === "Other" && (
              <div>
                <label className="label">Detail (required for Other)</label>
                <input className="input" required value={adjust.reasonNote} onChange={e => setAdjust({ ...adjust, reasonNote: e.target.value })} placeholder="Describe the reason…" />
              </div>
            )}
            <div>
              <label className="label">Low stock threshold</label>
              <input className="input" type="number" min="0" value={adjust.threshold} onChange={e => setAdjust({ ...adjust, threshold: e.target.value })} />
              <p className="text-xs text-slate-400 mt-1">Units below this trigger a Low status alert.</p>
            </div>
            <div className="flex gap-2 justify-end pt-1">
              <button type="button" className="btn-secondary" onClick={() => setAdjust(null)}>Cancel</button>
              <button className="btn-primary" type="submit">Apply Adjustment</button>
            </div>
          </form>
        )}
      </Modal>

      {/* Goods Receipt Modal — W10 partial receipt + explicit branch */}
      <Modal open={!!receiveForm} onClose={() => setReceiveForm(null)} title="Post Goods to Stock">
        {receiveForm && (() => {
          const lot = lots.find(l => l.id === receiveForm.lotId);
          if (!lot) return null;
          return (
            <div className="space-y-3">
              <div className="p-3 bg-slate-50 rounded-lg text-sm space-y-1">
                <p className="font-medium">{lot.product}</p>
                <p className="text-slate-500">Lot: {lot.id} · Available: {lot.qty.toLocaleString()} {lot.unit} · Expiry: {lot.expiry}</p>
              </div>
              <div>
                <label className="label">Destination Branch</label>
                <select className="input" value={receiveForm.branch} onChange={e => setReceiveForm({ ...receiveForm, branch: e.target.value })}>
                  <option value="">— Select branch —</option>
                  {["Lira Plant", "Lira HQ", "Kampala", "Gulu", "Arua", "Mbale", "Soroti"].map(b => <option key={b}>{b}</option>)}
                  {allBranches.filter(b => !["Lira Plant","Lira HQ","Kampala","Gulu","Arua","Mbale","Soroti"].includes(b)).map(b => <option key={b}>{b}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Quantity to receive (max {lot.qty.toLocaleString()})</label>
                <input className="input" type="number" min="1" max={lot.qty} value={receiveForm.qty}
                  onChange={e => setReceiveForm({ ...receiveForm, qty: e.target.value })} />
                {Number(receiveForm.qty) < lot.qty && (
                  <p className="text-xs text-amber-600 mt-1">Partial receipt — remaining {(lot.qty - Number(receiveForm.qty)).toLocaleString()} {lot.unit} will stay in the lot for future receipt.</p>
                )}
              </div>
              <div className="flex gap-2 justify-end pt-1">
                <button className="btn-secondary" onClick={() => setReceiveForm(null)}>Cancel</button>
                <button className="btn-primary" onClick={receiveGoodsLot}>Post to Stock</button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Raw Material Receipt Modal */}
      <Modal open={!!rmReceiptForm} onClose={() => setRmReceiptForm(null)} title="Approve Raw Material Receipt">
        {rmReceiptForm && (() => {
          const lot = lots.find(l => l.id === rmReceiptForm.lotId);
          if (!lot) return null;
          const matName = lot.product.replace(/\s*\(Raw\)\s*$/i, "").trim();
          return (
            <div className="space-y-4">
              <div className="p-3 bg-slate-50 rounded-lg text-sm space-y-1">
                <p className="font-semibold text-slate-800">{matName}</p>
                <p className="text-slate-500">Lot: <span className="font-mono">{lot.id}</span> · Source: {lot.source}</p>
                <p className="text-slate-500">QC released qty: <span className="font-semibold">{lot.qty.toLocaleString()} {lot.unit}</span> · Expiry: {lot.expiry}</p>
              </div>
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                Approving this receipt will add the quantity to the Raw Materials ledger and create a movement record. This action is audited.
              </div>
              <div>
                <label className="label">Destination / Storage Location</label>
                <select className="input" value={rmReceiptForm.branch} onChange={e => setRmReceiptForm({ ...rmReceiptForm, branch: e.target.value })}>
                  {["Lira Plant", "Lira HQ", "Kampala", "Gulu", "Arua", "Mbale", "Soroti"].map(b => <option key={b}>{b}</option>)}
                  {allBranches.filter(b => !["Lira Plant","Lira HQ","Kampala","Gulu","Arua","Mbale","Soroti"].includes(b)).map(b => <option key={b}>{b}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Quantity to receive (max {lot.qty.toLocaleString()} {lot.unit})</label>
                <input className="input" type="number" min="1" max={lot.qty} value={rmReceiptForm.qty}
                  onChange={e => setRmReceiptForm({ ...rmReceiptForm, qty: e.target.value })} />
                {Number(rmReceiptForm.qty) < lot.qty && (
                  <p className="text-xs text-amber-600 mt-1">Partial receipt — remaining {(lot.qty - Number(rmReceiptForm.qty)).toLocaleString()} {lot.unit} will stay in the lot queue.</p>
                )}
              </div>
              <div className="flex gap-2 justify-end pt-1">
                <button className="btn-secondary" onClick={() => setRmReceiptForm(null)}>Cancel</button>
                <button className="btn-primary" onClick={() => postRawMaterialFromLot(rmReceiptForm.lotId, Number(rmReceiptForm.qty), rmReceiptForm.branch)}>Approve Receipt</button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Physical Receipt Confirmation Modal */}
      <Modal open={!!physicalReceiptForm} onClose={() => setPhysicalReceiptForm(null)} title="Confirm Physical Receipt">
        {physicalReceiptForm && (() => {
          const del = (db.deliveries ?? []).find(x => x.id === physicalReceiptForm.deliveryId);
          if (!del) return null;
          return (
            <div className="space-y-4">
              <div className="p-3 bg-slate-50 rounded-lg text-sm space-y-1">
                <p className="font-semibold text-slate-800">{del.netKg.toLocaleString()} kg {del.crop} · Grade {del.grade}</p>
                <p className="text-slate-500">Farmer: {del.farmer} · Delivery: <span className="font-mono">{del.id}</span></p>
                {del.storageLocation && <p className="text-slate-500">Storage: <span className="font-semibold">{del.storageLocation}</span></p>}
                {del.vehiclePlate && <p className="text-slate-500">Vehicle: {del.vehiclePlate}</p>}
                {del.tempOnArrival != null && <p className="text-slate-500">Temp on arrival: {del.tempOnArrival}°C</p>}
              </div>
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-800">
                Confirming physical receipt stamps the arrival time and notifies QA to begin inspection. The lot will remain in QA queue until released.
              </div>
              <div>
                <label className="label">Notes (optional)</label>
                <input className="input" value={physicalReceiptForm.notes}
                  onChange={e => setPhysicalReceiptForm({ ...physicalReceiptForm, notes: e.target.value })}
                  placeholder="Condition on arrival, discrepancies, etc." />
              </div>
              <div className="flex gap-2 justify-end pt-1">
                <button className="btn-secondary" onClick={() => setPhysicalReceiptForm(null)}>Cancel</button>
                <button className="btn-primary" onClick={confirmPhysicalReceipt}>Confirm Receipt</button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Transfer Confirmation Modal — W5 large transfer */}
      <Modal open={!!pendingTransfer} onClose={() => setPendingTransfer(null)} title="Large Transfer — Confirmation Required">
        {pendingTransfer && (
          <div className="space-y-4">
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
              This transfer exceeds 1,000 units and requires Finance/GM confirmation.
            </div>
            <div className="text-sm space-y-1">
              <p><span className="text-slate-500">SKU:</span> <span className="font-medium">{pendingTransfer.sku}</span></p>
              <p><span className="text-slate-500">From:</span> <span className="font-medium">{pendingTransfer.from}</span></p>
              <p><span className="text-slate-500">To:</span> <span className="font-medium">{pendingTransfer.to}</span></p>
              <p><span className="text-slate-500">Quantity:</span> <span className="font-bold text-amber-700">{Number(pendingTransfer.qty).toLocaleString()} units</span></p>
            </div>
            {canApprove ? (
              <div className="flex gap-2 justify-end">
                <button className="btn-secondary" onClick={() => setPendingTransfer(null)}>Cancel</button>
                <button className="btn-primary" onClick={() => executeTransfer(pendingTransfer)}>Approve & Execute</button>
              </div>
            ) : (
              <p className="text-sm text-slate-600">You do not have Finance/GM role. Ask Finance to approve this transfer or reduce the quantity below 1,000.</p>
            )}
          </div>
        )}
      </Modal>

      {/* Cycle Count Variance Confirmation — W3 */}
      <Modal open={!!pendingCount} onClose={() => setPendingCount(null)} title="Apply Cycle Count Variances">
        {pendingCount && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">{pendingCount.filter(r => Number(r.countedQty) !== r.systemQty).length} variance(s) will be applied as audited adjustments.</p>
            <div className="max-h-48 overflow-y-auto space-y-1">
              {pendingCount.map((r, i) => {
                const delta = Number(r.countedQty) - r.systemQty;
                return (
                  <div key={i} className={`text-xs px-3 py-1.5 rounded ${delta !== 0 ? "bg-amber-50 text-amber-800" : "bg-green-50 text-green-800"}`}>
                    {r.product} @ {r.branch}: {r.systemQty} → {r.countedQty} ({delta > 0 ? "+" : ""}{delta})
                    {r.note && <span className="ml-2 text-slate-500">· {r.note}</span>}
                  </div>
                );
              })}
            </div>
            <div className="flex gap-2 justify-end">
              <button className="btn-secondary" onClick={() => setPendingCount(null)}>Cancel</button>
              <button className="btn-primary" onClick={applyCountAdjustments}>Apply All</button>
            </div>
          </div>
        )}
      </Modal>

      {/* Raw Material Add/Edit Modal — W1 */}
      <Modal open={rmOpen} onClose={() => setRmOpen(false)} title={rmForm.id ? "Edit Raw Material" : "Add Raw Material"}>
        <form onSubmit={saveRM} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Name</label><input className="input" required value={rmForm.name} onChange={e => setRmForm(f => ({ ...f, name: e.target.value }))} /></div>
            <div><label className="label">SKU</label><input className="input" required value={rmForm.sku} onChange={e => setRmForm(f => ({ ...f, sku: e.target.value }))} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Category</label>
              <select className="input" value={rmForm.category} onChange={e => setRmForm(f => ({ ...f, category: e.target.value }))}>
                {RM_CATEGORIES.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div><label className="label">Unit</label><input className="input" value={rmForm.unit} onChange={e => setRmForm(f => ({ ...f, unit: e.target.value }))} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">On Hand</label><input className="input" type="number" min="0" value={rmForm.onHand} onChange={e => setRmForm(f => ({ ...f, onHand: Number(e.target.value) }))} /></div>
            <div><label className="label">Reorder Point</label><input className="input" type="number" min="0" value={rmForm.reorderPoint} onChange={e => setRmForm(f => ({ ...f, reorderPoint: Number(e.target.value) }))} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Expiry (optional)</label><input className="input" type="date" value={rmForm.expiry} onChange={e => setRmForm(f => ({ ...f, expiry: e.target.value }))} /></div>
            <div><label className="label">Unit Cost (UGX)</label><input className="input" type="number" min="0" value={rmForm.unitCost} onChange={e => setRmForm(f => ({ ...f, unitCost: Number(e.target.value) }))} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Supplier</label><input className="input" value={rmForm.supplier} onChange={e => setRmForm(f => ({ ...f, supplier: e.target.value }))} /></div>
            <div><label className="label">Location</label><input className="input" value={rmForm.location} onChange={e => setRmForm(f => ({ ...f, location: e.target.value }))} /></div>
          </div>
          <div className="flex gap-2 justify-end pt-1">
            <button type="button" className="btn-secondary" onClick={() => setRmOpen(false)}>Cancel</button>
            <button className="btn-primary" type="submit">{rmForm.id ? "Save Changes" : "Add Material"}</button>
          </div>
        </form>
      </Modal>

      {/* Raw Material Movement Modal — W1 */}
      <Modal open={!!rmMoveOpen} onClose={() => setRmMoveOpen(null)} title={`${rmMoveForm.type} — ${rmMoveOpen?.name || ""}`}>
        {rmMoveOpen && (
          <form onSubmit={saveRMMove} className="space-y-3">
            <div className="p-3 bg-slate-50 rounded-lg text-sm space-y-1">
              <p className="font-medium">{rmMoveOpen.name} <span className="font-mono text-xs text-slate-500">({rmMoveOpen.sku})</span></p>
              <p className="text-slate-500">On hand: {rmMoveOpen.onHand.toLocaleString()} {rmMoveOpen.unit} · Reorder: {rmMoveOpen.reorderPoint}</p>
            </div>
            <div>
              <label className="label">Movement Type</label>
              <select className="input" value={rmMoveForm.type} onChange={e => setRmMoveForm(f => ({ ...f, type: e.target.value as RawMaterialMovement["type"] }))}>
                <option value="Receive">Receive (inbound)</option>
                <option value="Issue">Issue (to production)</option>
                <option value="Adjust">Adjust (correction)</option>
              </select>
            </div>
            <div>
              <label className="label">Quantity ({rmMoveOpen.unit})</label>
              <input className="input" type="number" min={rmMoveForm.type === "Adjust" ? undefined : "0.001"} step="0.001" required value={rmMoveForm.qty} onChange={e => setRmMoveForm(f => ({ ...f, qty: e.target.value }))} />
            </div>
            <div>
              <label className="label">Reason</label>
              <input className="input" required value={rmMoveForm.reason} onChange={e => setRmMoveForm(f => ({ ...f, reason: e.target.value }))} placeholder="e.g. Supplier delivery, Issued to Batch B-001…" />
            </div>
            <div>
              <label className="label">Reference (PO / Batch / GRN)</label>
              <input className="input" value={rmMoveForm.reference} onChange={e => setRmMoveForm(f => ({ ...f, reference: e.target.value }))} placeholder="e.g. PO-2024-001" />
            </div>
            <div className="flex gap-2 justify-end pt-1">
              <button type="button" className="btn-secondary" onClick={() => setRmMoveOpen(null)}>Cancel</button>
              <button className="btn-primary" type="submit">Save Movement</button>
            </div>
          </form>
        )}
      </Modal>
    </AppShell>
  );
}
