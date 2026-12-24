import type { Batch, DowntimeEvent, Lot, StockItem } from "./types";

export const LINES = ["PET Line 1", "PET Line 2", "Glass Line 1", "Can Line 1", "Blending"];
export function getLines(productionLines?: { name: string; active: boolean }[]): string[] {
  if (productionLines && productionLines.length) return productionLines.filter(l => l.active).map(l => l.name);
  return LINES;
}
export type Shift = "Day" | "Night";
export type ProductSpec = { sku: string; shelfLifeDays: number; kgPerCarton: number; unit: string };

export const PRODUCT_SPECS: Record<string, ProductSpec> = {
  "Beb Big Men 330ml Can": { sku: "BBM-330-CAN", shelfLifeDays: 365, kgPerCarton: 0.4, unit: "cartons" },
  "Beb Mixed Fruit 500ml": { sku: "BBMF-500-PET", shelfLifeDays: 180, kgPerCarton: 0.55, unit: "cartons" },
  "Beb Mixed Fruit 1L": { sku: "BBMF-1L-PET", shelfLifeDays: 180, kgPerCarton: 1.1, unit: "cartons" },
  "Beb Kombucha 330ml": { sku: "BBK-330-CAN", shelfLifeDays: 120, kgPerCarton: 0.4, unit: "cartons" },
  "Beb Box Wine 5L": { sku: "BBBW-5L-BOX", shelfLifeDays: 365, kgPerCarton: 5.2, unit: "cartons" },
};

export function productSpec(product: string): ProductSpec {
  return PRODUCT_SPECS[product] || { sku: product.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24), shelfLifeDays: 180, kgPerCarton: 0.5, unit: "cartons" };
}

export function localDateISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
export const todayISO = () => localDateISO();
export const nowHHMM = () => new Date().toTimeString().slice(0, 5);

export function currentShift(date = new Date()): Shift {
  const h = date.getHours();
  return h >= 6 && h < 18 ? "Day" : "Night";
}

export function addDaysISO(date: string, days: number) {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  return localDateISO(d);
}

export function timeToMinutes(t: string) {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function addMinutes(t: string, mins: number) {
  const total = (timeToMinutes(t) + Math.max(0, mins)) % (24 * 60);
  const h = Math.floor(total / 60).toString().padStart(2, "0");
  const m = (total % 60).toString().padStart(2, "0");
  return `${h}:${m}`;
}

export function addMinutesWithDate(date: string, time: string, mins: number) {
  const total = timeToMinutes(time) + Math.max(0, mins);
  const dayOffset = Math.floor(total / (24 * 60));
  const end = addMinutes(time, mins);
  return { date: addDaysISO(date, dayOffset), time: end };
}

export function eventMinutes(e: DowntimeEvent, now = new Date()) {
  if (e.end) return Math.max(0, e.durationMin);
  if (e.durationMin > 0) return e.durationMin;
  const start = new Date(`${e.date}T${e.start}:00`);
  const diff = Math.round((now.getTime() - start.getTime()) / 60000);
  return Math.max(0, diff);
}

export function fmtDuration(min: number) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

export function batchQuality(b: Batch) {
  const rejects = b.rejects || 0;
  return b.actual > 0 ? Math.max(0, Math.min(100, ((b.actual - rejects) / b.actual) * 100)) : 0;
}

export function batchAttainment(b: Batch) {
  return b.planned > 0 ? (b.actual / b.planned) * 100 : 0;
}

export function batchYield(b: Batch) {
  if (b.yieldPct > 0) return b.yieldPct;
  return batchQuality(b);
}

export type LineOEE = {
  line: string;
  planned: number;
  actual: number;
  rejects: number;
  plannedMinutes: number;
  downtimeMin: number;
  availability: number;
  performance: number;
  quality: number;
  oee: number;
};

export function computeLineOEE(batches: Batch[], downtime: DowntimeEvent[], date = todayISO(), shiftMinutes = 480, shift: Shift | "All" = "All", lineNames?: string[]): LineOEE[] {
  const lines = lineNames ?? LINES;
  return lines.map(line => {
    const lineBatches = batches.filter(b => b.line === line && (b.date === date || b.endDate === date) && b.status !== "Planned" && (shift === "All" || b.shift === shift));
    const events = downtime.filter(d => d.line === line && d.date === date && (shift === "All" || d.shift === shift));
    if (!lineBatches.length && !events.length) return null;
    const planned = lineBatches.reduce((s, b) => s + b.planned, 0);
    const actual = lineBatches.reduce((s, b) => s + b.actual, 0);
    const rejects = lineBatches.reduce((s, b) => s + (b.rejects || 0), 0);
    const plannedMinutes = lineBatches.reduce((s, b) => s + (b.plannedMinutes || shiftMinutes), 0) || shiftMinutes;
    const downtimeMin = events.reduce((s, e) => s + eventMinutes(e), 0);
    const available = Math.max(0, plannedMinutes - downtimeMin);
    const availability = plannedMinutes > 0 ? available / plannedMinutes : 0;
    const expected = planned * availability;
    const performance = expected > 0 ? Math.min(1, actual / expected) : 0;
    const quality = actual > 0 ? Math.max(0, Math.min(1, (actual - rejects) / actual)) : 0;
    return { line, planned, actual, rejects, plannedMinutes, downtimeMin, availability, performance, quality, oee: availability * performance * quality };
  }).filter(Boolean) as LineOEE[];
}

export type TrendPoint = { date: string; actual: number; planned: number; rejects: number; quality: number; oee: number; downtimeMin: number };
export function computeTrend(batches: Batch[], downtime: DowntimeEvent[], fromDate: string, toDate: string, shiftMinutes = 480, lineNames?: string[]): TrendPoint[] {
  // Pre-group by date to avoid O(days × batches) repeated filtering inside the loop
  const batchesByDate = new Map<string, Batch[]>();
  for (const b of batches) {
    const key = b.date;
    if (!batchesByDate.has(key)) batchesByDate.set(key, []);
    batchesByDate.get(key)!.push(b);
    if (b.endDate && b.endDate !== key) {
      if (!batchesByDate.has(b.endDate)) batchesByDate.set(b.endDate, []);
      batchesByDate.get(b.endDate)!.push(b);
    }
  }
  const downtimeByDate = new Map<string, DowntimeEvent[]>();
  for (const e of downtime) {
    if (!downtimeByDate.has(e.date)) downtimeByDate.set(e.date, []);
    downtimeByDate.get(e.date)!.push(e);
  }

  const days: TrendPoint[] = [];
  const d = new Date(`${fromDate}T00:00:00`);
  const end = new Date(`${toDate}T00:00:00`);
  while (d <= end) {
    const date = localDateISO(d);
    const db = batchesByDate.get(date) ?? [];
    const actual = db.reduce((s, b) => s + b.actual, 0);
    const planned = db.reduce((s, b) => s + b.planned, 0);
    const rejects = db.reduce((s, b) => s + (b.rejects || 0), 0);
    const dayDowntime = downtimeByDate.get(date) ?? [];
    const downtimeMin = dayDowntime.reduce((s, e) => s + eventMinutes(e), 0);
    const quality = actual > 0 ? Math.round(((actual - rejects) / actual) * 100) : 0;
    const lines = computeLineOEE(batches, downtime, date, shiftMinutes, "All", lineNames);
    const oee = Math.round(plantOEE(lines) * 100);
    days.push({ date, actual, planned, rejects, quality, oee, downtimeMin });
    d.setDate(d.getDate() + 1);
  }
  return days;
}

export function plantOEE(lines: LineOEE[]) {
  if (!lines.length) return 0;
  const plannedMinutes = lines.reduce((s, l) => s + l.plannedMinutes, 0);
  if (!plannedMinutes) return 0;
  return lines.reduce((s, l) => s + l.oee * l.plannedMinutes, 0) / plannedMinutes;
}

export function dailySummary(batches: Batch[], downtime: DowntimeEvent[], date: string, target: number) {
  const dayBatches = batches.filter(b => b.date === date);
  const actual = dayBatches.reduce((s, b) => s + b.actual, 0);
  const planned = dayBatches.reduce((s, b) => s + b.planned, 0);
  const rejects = dayBatches.reduce((s, b) => s + (b.rejects || 0), 0);
  const downtimeMin = downtime.filter(d => d.date === date).reduce((s, e) => s + eventMinutes(e), 0);
  return { actual, planned, rejects, downtimeMin, target, attainment: target ? actual / target : 0 };
}

export function inputRequirementKg(product: string, cartons: number) {
  return Math.max(0, cartons) * productSpec(product).kgPerCarton;
}

export function finishedLotId(batch: Batch) {
  const suffix = batch.id.replace(/^B-/, "").replace(/[^A-Za-z0-9-]/g, "");
  return `FL-${suffix || batch.id}`;
}

export function consumeBatchInputs(lots: Lot[], batch: Batch) {
  const required = inputRequirementKg(batch.product, batch.actual);
  const selected = new Set(batch.inputLotIds || []);
  const candidates = lots
    .filter(l => selected.has(l.id) && l.type === "Input" && l.qc === "Released" && l.qty > 0)
    .sort((a, b) => a.expiry.localeCompare(b.expiry));
  const available = candidates.reduce((s, l) => s + l.qty, 0);
  if (required > 0 && available + 0.0001 < required) {
    return { ok: false as const, shortfall: Math.max(0, required - available), used: [] };
  }
  let remaining = required;
  const used: { lotId: string; product: string; qty: number; unit: string }[] = [];
  for (const lot of candidates) {
    if (remaining <= 0.0001) break;
    const take = Math.min(lot.qty, remaining);
    if (take <= 0) continue;
    lot.qty = Math.round((lot.qty - take) * 1000) / 1000;
    used.push({ lotId: lot.id, product: lot.product, qty: Math.round(take * 1000) / 1000, unit: lot.unit });
    remaining = Math.round((remaining - take) * 1000) / 1000;
  }
  return { ok: true as const, shortfall: 0, used };
}

export function createFinishedLot(batch: Batch, existingLots: Lot[]): Lot {
  const spec = productSpec(batch.product);
  const id = batch.lotId || finishedLotId(batch);
  const current = existingLots.find(l => l.id === id);
  if (current) return current;
  return {
    id,
    product: batch.product,
    type: "Finished",
    qty: Math.max(0, batch.actual - (batch.rejects || 0)),
    unit: spec.unit,
    expiry: addDaysISO(batch.date, spec.shelfLifeDays),
    qc: "Pending",
    source: `Batch ${batch.id}`,
    batchId: batch.id,
    sourceLotIds: batch.inputsUsed?.map(u => u.lotId) || batch.inputLotIds || [],
    sku: spec.sku,
    branch: batch.branch || "Lira Plant",
    stockPosted: false,
  };
}

export function stockStatus(onHand: number, expiry: string): StockItem["status"] {
  if (onHand < 200) return "Low";
  const days = Math.round((new Date(`${expiry}T00:00:00`).getTime() - Date.now()) / 86400000);
  return days <= 30 ? "Near Expiry" : "OK";
}

export function postLotToStock(stock: StockItem[], lot: Lot) {
  if (lot.stockPosted || lot.type !== "Finished" || lot.qty <= 0) return false;
  const sku = lot.sku || productSpec(lot.product).sku;
  const branch = lot.branch || "Lira Plant";
  let item = stock.find(s => s.sku === sku && s.branch === branch);
  if (!item) {
    item = { sku, product: lot.product, branch, onHand: 0, reserved: 0, expiry: lot.expiry, status: "OK", lotIds: [] };
    stock.push(item);
  }
  item.onHand += lot.qty;
  item.expiry = !item.expiry || lot.expiry < item.expiry ? lot.expiry : item.expiry;
  item.lotIds = Array.from(new Set([...(item.lotIds || []), lot.id]));
  item.status = stockStatus(item.onHand, item.expiry);
  lot.stockPosted = true;
  return true;
}

export function removeLotFromStock(stock: StockItem[], lot: Lot) {
  if (!lot.stockPosted || lot.type !== "Finished") return false;
  const sku = lot.sku || productSpec(lot.product).sku;
  const branch = lot.branch || "Lira Plant";
  const item = stock.find(s => s.sku === sku && s.branch === branch);
  if (!item) return false;
  item.onHand = Math.max(0, item.onHand - lot.qty);
  item.lotIds = (item.lotIds || []).filter(id => id !== lot.id);
  item.status = stockStatus(item.onHand, item.expiry);
  lot.stockPosted = false;
  return true;
}

export function nextPMDate(date: string, frequency: string) {
  const d = new Date(`${date}T00:00:00`);
  if (frequency === "Daily") d.setDate(d.getDate() + 1);
  else if (frequency === "Weekly") d.setDate(d.getDate() + 7);
  else if (frequency === "Quarterly") d.setMonth(d.getMonth() + 3);
  else d.setMonth(d.getMonth() + 1);
  return localDateISO(d);
}
