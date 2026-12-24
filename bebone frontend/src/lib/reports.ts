import type { DB } from "./schema";
import type { Batch } from "./types";
import { batchAttainment, batchQuality, batchYield, computeLineOEE, eventMinutes, fmtDuration, localDateISO, plantOEE } from "./production";

export type ReportPeriod = "today" | "week" | "month" | "custom" | "all";
export type ReportId = "production" | "stock" | "sales" | "receivables" | "farmers" | "trace" | "downtime" | "oee" | "compliance";
export type ReportRow = Record<string, string | number>;
export type ReportMode = "period" | "snapshot";

export type ReportScope = { from: string; to: string; label: string; all: boolean };

export type ReportDefinition = {
  id: ReportId;
  name: string;
  description: string;
  cadence: string;
  formats: string;
  mode: ReportMode;
};

export type OperationalDocument = {
  id: string;
  kind: string;
  recordId: string;
  party: string;
  branch: string;
  date: string;
  status: string;
  details: { label: string; value: string }[];
  note?: string;
};

export const REPORT_DEFINITIONS: ReportDefinition[] = [
  { id: "production", name: "Daily Production Report", description: "Batch output, quality, yield, input lot consumption, and status by line and shift.", cadence: "Daily", formats: "CSV/PDF", mode: "period" },
  { id: "stock", name: "Stock Position Report", description: "Live on-hand, reserved, available, lot count, near-expiry, and low-stock positions.", cadence: "Snapshot", formats: "CSV/PDF", mode: "snapshot" },
  { id: "sales", name: "Sales & Collection Report", description: "Orders, dispatch links, proof of delivery, collection status, and branch value.", cadence: "Daily / Weekly", formats: "CSV/PDF", mode: "period" },
  { id: "receivables", name: "Receivables Aging", description: "Outstanding approved, dispatched, and overdue balances with live aging buckets.", cadence: "Snapshot", formats: "CSV/PDF", mode: "snapshot" },
  { id: "farmers", name: "Farmer Deliveries & Payouts", description: "Farmer Supply intake, grades, payable amounts, payout approval, and MoMo reconciliation.", cadence: "Daily / Weekly", formats: "CSV/PDF", mode: "period" },
  { id: "trace", name: "Lot Traceability / Recall", description: "Live lot genealogy, source inputs, batch links, QC state, and stock locations.", cadence: "On-demand", formats: "CSV/PDF", mode: "snapshot" },
  { id: "downtime", name: "Downtime & OEE Report", description: "Stops by line, category, shift, duration, impact, work order, and operator.", cadence: "Daily / Weekly", formats: "CSV/PDF", mode: "period" },
  { id: "oee", name: "OEE & Maintenance Report", description: "Line availability, performance, quality, OEE, and work orders by due date.", cadence: "Weekly", formats: "CSV/PDF", mode: "period" },
  { id: "compliance", name: "UNBS / Export Compliance Pack", description: "Lot QC records, batch evidence, intake receipts, expiry, and stock posting evidence.", cadence: "On-demand", formats: "CSV/PDF", mode: "snapshot" },
];

const DASH = "—";

export function resolveScope(period: ReportPeriod, from: string, to: string, now = new Date()): ReportScope {
  const today = localDateISO(now);
  if (period === "all") return { from: "0000-01-01", to: "9999-12-31", label: "All recorded dates", all: true };
  if (period === "today") return { from: today, to: today, label: today, all: false };
  if (period === "week") {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const offset = d.getDay() === 0 ? 6 : d.getDay() - 1;
    d.setDate(d.getDate() - offset);
    const start = localDateISO(d);
    return { from: start, to: today, label: `${start} to ${today}`, all: false };
  }
  if (period === "month") {
    const start = localDateISO(new Date(now.getFullYear(), now.getMonth(), 1));
    return { from: start, to: today, label: `${start} to ${today}`, all: false };
  }
  const valid = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
  const a = valid(from) ? from : today;
  const b = valid(to) ? to : today;
  const start = a <= b ? a : b;
  const end = a <= b ? b : a;
  return { from: start, to: end, label: `${start} to ${end}`, all: false };
}

export function dateOf(value?: string) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) return localDateISO(parsed);
  const match = raw.match(/\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : "";
}

export function inScope(value: string | undefined, scope: ReportScope) {
  if (scope.all) return true;
  const date = dateOf(value);
  return !!date && date >= scope.from && date <= scope.to;
}

export function branchOf(value?: string, fallback = "Lira Plant") {
  return value?.trim() || fallback;
}

export function inBranch(filter: string, value?: string, fallback = "Lira Plant") {
  return filter === "All Branches" || branchOf(value, fallback) === filter;
}

export function branchOptions(db: DB) {
  const branches = new Set<string>();
  if (db.session?.branch) branches.add(db.session.branch);
  db.batches.forEach(b => branches.add(branchOf(b.branch)));
  db.stock.forEach(s => branches.add(branchOf(s.branch)));
  db.orders.forEach(o => branches.add(branchOf(o.branch)));
  db.dispatches.forEach(d => branches.add(branchOf(d.branch)));
  db.lots.forEach(l => branches.add(branchOf(l.branch)));
  return ["All Branches", ...Array.from(branches).filter(Boolean).sort((a, b) => a.localeCompare(b))];
}

export function buildReportRows(db: DB, id: ReportId, scope: ReportScope, branch: string): ReportRow[] {
  switch (id) {
    case "production": return productionRows(db, scope, branch);
    case "stock": return stockRows(db, branch, db.productCatalogue ?? []);
    case "sales": return salesRows(db, scope, branch);
    case "receivables": return receivablesRows(db, branch);
    case "farmers": return farmerRows(db, scope, branch);
    case "trace": return traceRows(db, branch);
    case "downtime": return downtimeRows(db, scope, branch);
    case "oee": return oeeRows(db, scope, branch);
    case "compliance": return complianceRows(db, branch);
  }
}

function productionRows(db: DB, scope: ReportScope, branch: string) {
  const rows: ReportRow[] = db.batches
    .filter(b => inScope(b.date, scope) && inBranch(branch, b.branch))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    .map(b => ({
      Batch: b.id,
      Date: b.date,
      Shift: b.shift || DASH,
      Product: b.product,
      Line: b.line,
      Planned: b.planned,
      Actual: b.actual,
      Rejects: b.rejects || 0,
      QualityPct: Math.round(batchQuality(b)),
      AttainmentPct: Math.round(batchAttainment(b)),
      YieldPct: Math.round(batchYield(b)),
      InputLots: inputLots(b),
      FinishedLot: b.lotId || DASH,
      Status: b.status,
      Start: b.startTime || DASH,
      End: b.endTime || DASH,
      Supervisor: b.supervisor || DASH,
    }));
  if (rows.length) {
    const tot: ReportRow = { Batch: "TOTAL", Date: "", Shift: "", Product: "", Line: "", Planned: rows.reduce((s, r) => s + (r.Planned as number), 0), Actual: rows.reduce((s, r) => s + (r.Actual as number), 0), Rejects: rows.reduce((s, r) => s + (r.Rejects as number), 0), QualityPct: "", AttainmentPct: "", YieldPct: "", InputLots: "", FinishedLot: "", Status: "", Start: "", End: "", Supervisor: "" };
    rows.push(tot);
  }
  return rows;
}

function inputLots(batch: Batch) {
  if (batch.inputsUsed?.length) return batch.inputsUsed.map(u => `${u.lotId} (${u.qty}${u.unit})`).join("; ");
  return batch.inputLotIds?.length ? batch.inputLotIds.join("; ") : DASH;
}

function stockRows(db: DB, branch: string, catalogue: DB["productCatalogue"]) {
  const rows: ReportRow[] = db.stock
    .filter(s => inBranch(branch, s.branch))
    .sort((a, b) => a.branch.localeCompare(b.branch) || a.sku.localeCompare(b.sku))
    .map(s => {
      const cat = catalogue.find(p => p.sku === s.sku);
      const value = s.onHand * (cat?.unitPrice ?? 0);
      return {
        SKU: s.sku,
        Product: s.product,
        Branch: s.branch,
        OnHand: s.onHand,
        Reserved: s.reserved,
        Available: s.onHand - s.reserved,
        LotCount: s.lotIds?.length || 0,
        Expiry: s.expiry || DASH,
        Status: s.status,
        Value_UGX: value > 0 ? value : 0,
      };
    });
  if (rows.length) {
    const totalValue = rows.reduce((s, r) => s + (typeof r.Value_UGX === "number" ? r.Value_UGX : 0), 0);
    const tot: ReportRow = { SKU: "TOTAL", Product: "", Branch: "", OnHand: rows.reduce((s, r) => s + (r.OnHand as number), 0), Reserved: rows.reduce((s, r) => s + (r.Reserved as number), 0), Available: rows.reduce((s, r) => s + (r.Available as number), 0), LotCount: "", Expiry: "", Status: "", Value_UGX: totalValue };
    rows.push(tot);
  }
  return rows;
}

function salesRows(db: DB, scope: ReportScope, branch: string) {
  const rows: ReportRow[] = db.orders
    .filter(o => inScope(o.date, scope) && inBranch(branch, o.branch))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    .map(o => {
      const dispatch = db.dispatches.find(d => d.orderId === o.id);
      const collected = o.status === "Delivered" || (o.paymentType !== "Credit" && o.status === "Dispatched");
      return {
        Order: o.id,
        Date: o.date,
        Customer: o.customer,
        Branch: o.branch,
        PaymentType: o.paymentType,
        Items: o.items,
        Total_UGX: o.total,
        Status: o.status,
        Collected: collected ? "Yes" : "No",
        CollectedAt: dispatch?.podTime || DASH,
        Dispatch: dispatch?.id || DASH,
        PoDReceiver: dispatch?.podName || DASH,
        PoDTime: dispatch?.podTime || DASH,
      };
    });
  if (rows.length) {
    const tot: ReportRow = { Order: "TOTAL", Date: "", Customer: "", Branch: "", PaymentType: "", Items: rows.reduce((s, r) => s + (r.Items as number), 0), Total_UGX: rows.reduce((s, r) => s + (r.Total_UGX as number), 0), Status: "", Collected: "", CollectedAt: "", Dispatch: "", PoDReceiver: "", PoDTime: "" };
    rows.push(tot);
  }
  return rows;
}

function receivablesRows(db: DB, branch: string) {
  const today = localDateISO();
  const rows: ReportRow[] = db.orders
    .filter(o => ["Approved", "Dispatched", "Overdue"].includes(o.status) && inBranch(branch, o.branch))
    .map(o => {
      const age = Math.max(0, daysBetween(dateOf(o.date), today));
      return {
        Order: o.id,
        Customer: o.customer,
        Branch: o.branch,
        PaymentType: o.paymentType,
        Amount_UGX: o.total,
        Status: o.status,
        AgeDays: age,
        Bucket: age > 60 ? "60+" : age > 30 ? "31-60" : "0-30",
        AsOf: today,
      };
    })
    .sort((a, b) => (b.AgeDays as number) - (a.AgeDays as number));
  if (rows.length) {
    const tot: ReportRow = { Order: "TOTAL", Customer: "", Branch: "", PaymentType: "", Amount_UGX: rows.reduce((s, r) => s + (r.Amount_UGX as number), 0), Status: "", AgeDays: "", Bucket: "", AsOf: "" };
    rows.push(tot);
  }
  return rows;
}

function farmerRows(db: DB, scope: ReportScope, branch: string) {
  return db.deliveries
    .filter(d => inScope(d.date, scope) && inBranch(branch, (d as any).branch))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    .map(d => {
      const payout = db.payouts.find(p => p.deliveryId === d.id);
      return {
        Delivery: d.id,
        Date: d.date,
        Farmer: d.farmer,
        Crop: d.crop,
        NetKg: d.netKg,
        Grade: d.grade,
        Amount_UGX: d.amount,
        DeliveryStatus: d.status,
        Lot: d.lot,
        Payout: payout?.id || DASH,
        PayoutStatus: payout?.status || DASH,
        Provider: payout?.provider || DASH,
        ApprovedBy: payout?.approvedBy || DASH,
        Ref: payout?.ref || DASH,
        RequestedAt: payout?.createdAt || DASH,
      };
    });
}

function resolveLotLinks(db: DB, l: { id: string; batchId?: string; source: string; sourceLotIds?: string[] }) {
  const batch = db.batches.find(b => b.id === l.batchId || b.lotId === l.id || l.source.includes(b.id));
  const delivery = db.deliveries.find(d => d.lot === l.id || l.source.includes(d.id));
  return { batch, delivery };
}

function traceRows(db: DB, branch: string) {
  const stockByLotId = new Map<string, typeof db.stock>();
  for (const s of db.stock) {
    for (const lid of s.lotIds ?? []) {
      if (!stockByLotId.has(lid)) stockByLotId.set(lid, []);
      stockByLotId.get(lid)!.push(s);
    }
  }
  return db.lots
    .filter(l => inBranch(branch, l.branch))
    .sort((a, b) => b.id.localeCompare(a.id))
    .map(l => {
      const { batch, delivery } = resolveLotLinks(db, l);
      const stock = stockByLotId.get(l.id) ?? [];
      const inputs = l.sourceLotIds?.length ? l.sourceLotIds : batch?.inputsUsed?.map(u => u.lotId) || [];
      return {
        Lot: l.id,
        Type: l.type,
        Product: l.product,
        Qty: l.qty,
        Unit: l.unit,
        QC: l.qc,
        Branch: branchOf(l.branch),
        Batch: batch?.id || l.batchId || DASH,
        InputLots: inputs.length ? inputs.join("; ") : DASH,
        Delivery: delivery?.id || DASH,
        StockPosted: l.stockPosted ? "Yes" : "No",
        StockLocations: stock.length ? stock.map(s => `${s.branch} (${s.onHand})`).join("; ") : DASH,
        Expiry: l.expiry || DASH,
      };
    });
}

function downtimeRows(db: DB, scope: ReportScope, branch: string) {
  return db.downtimeEvents
    .filter(e => inScope(e.date, scope) && inBranch(branch, e.line ? "Lira Plant" : undefined))
    .sort((a, b) => b.date.localeCompare(a.date) || b.start.localeCompare(a.start))
    .map(e => ({
      Date: e.date,
      Shift: e.shift || DASH,
      Line: e.line,
      Category: e.category,
      Reason: e.reason,
      Start: e.start,
      End: e.end ? `${e.endDate || e.date} ${e.end}` : "Ongoing",
      Duration: fmtDuration(eventMinutes(e)),
      Impact: e.impact,
      Batch: e.batchId || DASH,
      WorkOrder: e.workOrderId || DASH,
      LoggedBy: e.loggedBy,
    }));
}

function oeeRows(db: DB, scope: ReportScope, branch: string) {
  // W2: OEE is plant-level; show for All Branches or Lira Plant only, with a note row otherwise
  const plantBranch = "Lira Plant";
  if (branch !== "All Branches" && branch !== plantBranch) {
    return [{ Record: "Info", Date: DASH, Line: `OEE data is recorded at ${plantBranch}. Select "All Branches" or "Lira Plant" to view.`, Planned: DASH, Actual: DASH, Downtime: DASH, AvailabilityPct: DASH, PerformancePct: DASH, QualityPct: DASH, OEEPct: DASH, WorkOrder: DASH, Type: DASH, Status: DASH, Technician: DASH }];
  }
  const dates = Array.from(new Set([...db.batches.map(b => b.date), ...db.downtimeEvents.map(e => e.date)]))
    .filter(date => inScope(date, scope))
    .sort((a, b) => b.localeCompare(a));
  const rows: ReportRow[] = [];
  for (const date of dates) {
    const lines = computeLineOEE(db.batches, db.downtimeEvents, date, db.settings.shiftMinutes);
    for (const line of lines) {
      rows.push({
        Record: "Line OEE",
        Date: date,
        Line: line.line,
        Planned: line.planned,
        Actual: line.actual,
        Downtime: fmtDuration(line.downtimeMin),
        AvailabilityPct: Math.round(line.availability * 100),
        PerformancePct: Math.round(line.performance * 100),
        QualityPct: Math.round(line.quality * 100),
        OEEPct: Math.round(line.oee * 100),
        WorkOrder: DASH,
        Type: DASH,
        Status: DASH,
        Technician: DASH,
      });
    }
    if (lines.length) {
      rows.push({
        Record: "Plant OEE",
        Date: date,
        Line: "All lines",
        Planned: lines.reduce((s, l) => s + l.planned, 0),
        Actual: lines.reduce((s, l) => s + l.actual, 0),
        Downtime: fmtDuration(lines.reduce((s, l) => s + l.downtimeMin, 0)),
        AvailabilityPct: DASH,
        PerformancePct: DASH,
        QualityPct: DASH,
        OEEPct: Math.round(plantOEE(lines) * 100),
        WorkOrder: DASH,
        Type: DASH,
        Status: DASH,
        Technician: DASH,
      });
    }
  }
  const workOrders = db.workOrders
    .filter(w => inScope(w.due, scope))
    .sort((a, b) => b.due.localeCompare(a.due))
    .map(w => ({
      Record: "Work Order",
      Date: w.due,
      Line: w.line || DASH,
      Planned: DASH,
      Actual: DASH,
      Downtime: w.downtimeMin ? fmtDuration(w.downtimeMin) : DASH,
      AvailabilityPct: DASH,
      PerformancePct: DASH,
      QualityPct: DASH,
      OEEPct: DASH,
      WorkOrder: w.id,
      Type: w.type,
      Status: w.status,
      Technician: w.technician,
    }));
  return [...rows, ...workOrders];
}

function complianceRows(db: DB, branch: string) {
  const lotRows = db.lots
    .filter(l => inBranch(branch, l.branch))
    .sort((a, b) => b.id.localeCompare(a.id))
    .map(l => {
      const { batch, delivery } = resolveLotLinks(db, l);
      const stock = db.stock.filter(s => (s.lotIds || []).includes(l.id));
      const evidence = [
        delivery ? `GRN ${delivery.id}` : "",
        batch ? `Batch ${batch.id}` : "",
        stock.length ? "Stock posting" : "",
        l.qc === "Released" ? "QC release" : `QC ${l.qc}`,
      ].filter(Boolean).join(" / ");
      return {
        RecordType: "Lot",
        Lot: l.id,
        Product: l.product,
        Type: l.type,
        QC: l.qc,
        Batch: batch?.id || l.batchId || DASH,
        Delivery: delivery?.id || DASH,
        Expiry: l.expiry || DASH,
        StockPosted: l.stockPosted ? "Yes" : "No",
        Evidence: evidence || DASH,
      };
    });
  const rmRows = (db.rawMaterialMovements ?? [])
    .filter(m => m.type === "Receive")
    .sort((a, b) => b.id.localeCompare(a.id))
    .map(m => ({
      RecordType: "Raw Material Receipt",
      Lot: m.id,
      Product: m.name,
      Type: m.sku,
      QC: DASH,
      Batch: m.reference || DASH,
      Delivery: DASH,
      Expiry: DASH,
      StockPosted: "Yes",
      Evidence: `RM Receive: ${m.qty} ${(db.rawMaterials ?? []).find(r => r.id === m.rawMaterialId)?.unit || "units"} by ${m.by} on ${m.at}`,
    }));
  return [...lotRows, ...rmRows];
}

export function buildDocuments(db: DB, scope: ReportScope, branch: string): OperationalDocument[] {
  const docs: OperationalDocument[] = [];
  for (const d of db.deliveries.filter(x => inScope(x.date, scope) && inBranch(branch))) {
    docs.push({
      id: `GRN-${d.id}`,
      kind: "Goods Received Note",
      recordId: d.id,
      party: d.farmer,
      branch: "Lira Plant",
      date: d.date,
      status: d.status,
      details: [
        { label: "Delivery", value: d.id },
        { label: "Farmer", value: d.farmer },
        { label: "Crop", value: d.crop },
        { label: "Net weight", value: `${d.netKg.toLocaleString()} kg` },
        { label: "Grade", value: d.grade },
        { label: "Amount", value: ugx(d.amount) },
        { label: "Intake lot", value: d.lot },
        { label: "QC status", value: d.status },
      ],
    });
  }
  for (const b of db.batches.filter(x => x.status !== "Planned" && inScope(x.date, scope) && inBranch(branch, x.branch))) {
    docs.push({
      id: `BPR-${b.id}`,
      kind: "Batch Production Record",
      recordId: b.id,
      party: b.supervisor || "Production",
      branch: branchOf(b.branch),
      date: b.date,
      status: b.status,
      details: [
        { label: "Batch", value: b.id },
        { label: "Product", value: b.product },
        { label: "Line / shift", value: `${b.line} · ${b.shift || DASH}` },
        { label: "Planned output", value: `${b.planned.toLocaleString()} cartons` },
        { label: "Actual output", value: `${b.actual.toLocaleString()} cartons` },
        { label: "Rejects", value: `${(b.rejects || 0).toLocaleString()} cartons` },
        { label: "Quality / yield", value: `${Math.round(batchQuality(b))}% / ${Math.round(batchYield(b))}%` },
        { label: "Input lots", value: inputLots(b) },
        { label: "Finished lot", value: b.lotId || DASH },
        { label: "Start / end", value: `${b.startTime || DASH} / ${b.endTime || DASH}` },
      ],
      note: b.notes,
    });
  }
  const batchByLotId = new Map(db.batches.flatMap(b => [
    b.lotId ? [b.lotId, b] as const : null,
    [b.id, b] as const,
  ].filter(Boolean) as [string, typeof b][]));
  const deliveryByLotId = new Map(db.deliveries.map(d => [d.lot, d]));

  for (const l of db.lots.filter(x => {
    const batch = batchByLotId.get(x.id) ?? batchByLotId.get(x.batchId ?? '') ?? db.batches.find(b => x.source.includes(b.id));
    const delivery = deliveryByLotId.get(x.id) ?? db.deliveries.find(d => x.source.includes(d.id));
    const date = batch?.date || delivery?.date || "";
    return inBranch(branch, x.branch) && (scope.all || (!!date && inScope(date, scope)));
  })) {
    const batch = batchByLotId.get(l.id) ?? batchByLotId.get(l.batchId ?? '') ?? db.batches.find(b => l.source.includes(b.id));
    const delivery = deliveryByLotId.get(l.id) ?? db.deliveries.find(d => l.source.includes(d.id));
    docs.push({
      id: `COA-${l.id}`,
      kind: l.type === "Finished" && l.qc === "Released" ? "Certificate of Analysis" : "Lot QC Record",
      recordId: l.id,
      party: delivery?.farmer || "Quality Assurance",
      branch: branchOf(l.branch),
      date: batch?.date || delivery?.date || "",
      status: l.qc,
      details: [
        { label: "Lot", value: l.id },
        { label: "Product", value: l.product },
        { label: "Type", value: l.type },
        { label: "Quantity", value: `${l.qty.toLocaleString()} ${l.unit}` },
        { label: "Expiry", value: l.expiry },
        { label: "QC state", value: l.qc },
        { label: "Batch", value: batch?.id || l.batchId || DASH },
        { label: "Input lots", value: l.sourceLotIds?.join("; ") || DASH },
        { label: "Source", value: l.source },
        { label: "Stock posted", value: l.stockPosted ? "Yes" : "No" },
      ],
    });
  }
  for (const d of db.dispatches.filter(x => {
    const order = db.orders.find(o => o.id === x.orderId);
    return inBranch(branch, x.branch) && inScope(order?.date, scope);
  })) {
    const order = db.orders.find(o => o.id === d.orderId);
    docs.push({
      id: `DN-${d.id}`,
      kind: "Dispatch Note / PoD",
      recordId: d.id,
      party: d.customer,
      branch: d.branch,
      date: order?.date || "",
      status: d.status,
      details: [
        { label: "Dispatch", value: d.id },
        { label: "Order", value: d.orderId },
        { label: "Customer", value: d.customer },
        { label: "Branch", value: d.branch },
        { label: "Order value", value: order ? ugx(order.total) : DASH },
        { label: "Dispatch status", value: d.status },
        { label: "PoD receiver", value: d.podName || DASH },
        { label: "PoD time", value: d.podTime || DASH },
        { label: "GPS", value: d.gps || DASH },
      ],
      note: d.podNote,
    });
  }
  for (const p of db.payouts.filter(x => inScope(x.createdAt, scope) && inBranch(branch))) {
    docs.push({
      id: `PA-${p.id}`,
      kind: "Payout Advice",
      recordId: p.id,
      party: p.farmer,
      branch: "Lira Plant",
      date: dateOf(p.createdAt),
      status: p.status,
      details: [
        { label: "Payout", value: p.id },
        { label: "Delivery", value: p.deliveryId },
        { label: "Farmer", value: p.farmer },
        { label: "Amount", value: ugx(p.amount) },
        { label: "Provider", value: p.provider },
        { label: "Phone", value: p.phone || DASH },
        { label: "Status", value: p.status },
        { label: "Approved by", value: p.approvedBy || DASH },
        { label: "Provider ref", value: p.ref || DASH },
      ],
    });
  }
  for (const w of db.workOrders.filter(x => inScope(x.due, scope) && inBranch(branch, "Lira Plant"))) {
    docs.push({
      id: `WO-${w.id}`,
      kind: "Maintenance Work Order",
      recordId: w.id,
      party: w.technician,
      branch: "Lira Plant",
      date: w.due,
      status: w.status,
      details: [
        { label: "Work order", value: w.id },
        { label: "Asset", value: w.asset },
        { label: "Line", value: w.line || DASH },
        { label: "Type / priority", value: `${w.type} · ${w.priority}` },
        { label: "Status", value: w.status },
        { label: "Due", value: w.due },
        { label: "Technician", value: w.technician },
        { label: "Downtime", value: w.downtimeMin ? fmtDuration(w.downtimeMin) : DASH },
        { label: "Description", value: w.description || DASH },
      ],
      note: w.notes,
    });
  }
  return docs.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

function daysBetween(from: string, to: string) {
  if (!from || !to) return 0;
  return Math.round((new Date(`${to}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / 86400000);
}

function ugx(value: number) {
  return `UGX ${value.toLocaleString()}`;
}
