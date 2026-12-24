import type { Delivery, Order, StockItem, StockTransfer, StockAdjustmentLog, Lot, Alert, WorkOrder, Batch, DowntimeEvent, SparePart, SpareMovement, PMSchedule, RawMaterial, RawMaterialMovement, QCTestResult, QCHoldRecord, StorageLocation } from "./types";

export type Session = { name: string; role: string; branch: string; email: string; mfa: boolean; signedInAt: string; };
export type Farmer = { id: string; name: string; phone: string; district: string; village: string; crop: string; contract: string; status: "Active"|"Inactive"; nationalId?: string; gps?: string; provider?: "MTN MoMo"|"Airtel Money"; };
export type Payout = { id: string; deliveryId: string; farmer: string; amount: number; phone: string; provider: "MTN MoMo"|"Airtel Money"; status: "Pending Approval"|"Approved"|"Sent"|"Failed"; approvedBy?: string; ref?: string; createdAt: string; };
export type Dispatch = {
  id: string;
  orderId: string;
  customer: string;
  customerPhone: string;
  branch: string;
  lines: import('./types').OrderLine[];
  deliveredLines?: import('./types').OrderLine[]; // partial delivery
  total: number;
  status: 'Draft'|'Dispatched'|'Delivered'|'Partial'|'Returned';
  vehicle?: string;
  driver?: string;
  driverPhone?: string;
  route?: string;
  dispatchedAt?: string;
  estimatedArrival?: string;
  podName?: string;
  podPhone?: string;
  podNote?: string;
  podTime?: string;
  gps?: string;
  signature?: string;
  returnReason?: string;
  stockReserved?: boolean;
};
export type Customer = { id: string; name: string; phone: string; branch: string; creditLimit: number; createdAt: string; };
export type ProductCatalogue = { sku: string; product: string; unitPrice: number; active: boolean; };
export type VehicleRecord = { id: string; label: string; active: boolean; };
export type ProductionLine = { id: string; name: string; active: boolean; };
export type SyncItem = { id: string; type: string; summary: string; status: "Pending Sync"|"Synced"|"Conflict"; createdAt: string; payload: unknown; };
export type Audit = { time: string; user: string; action: string; entity: string; detail: string; };
export type UserRecord = { id: string; name: string; email: string; role: string; branch: string; status: string; createdAt: string; };

export type DB = {
  session: Session | null;
  farmers: Farmer[];
  deliveries: Delivery[];
  payouts: Payout[];
  orders: Order[];
  dispatches: Dispatch[];
  customers: Customer[];
  productCatalogue: ProductCatalogue[];
  vehicles: VehicleRecord[];
  productionLines: ProductionLine[];
  stockTransfers: StockTransfer[];
  stockAdjustments: StockAdjustmentLog[];
  stock: StockItem[];
  lots: Lot[];
  workOrders: WorkOrder[];
  batches: Batch[];
  downtimeEvents: DowntimeEvent[];
  spareParts: SparePart[];
  spareMovements: SpareMovement[];
  pmSchedule: PMSchedule[];
  qcTestResults: QCTestResult[];
  qcHoldRecords: QCHoldRecord[];
  rawMaterials: RawMaterial[];
  rawMaterialMovements: RawMaterialMovement[];
  storageLocations: StorageLocation[];
  settings: { dailyTarget: number; stretchTarget: number; shiftMinutes: number };
  alerts: Alert[];
  syncQueue: SyncItem[];
  audit: Audit[];
};

export const DEFAULT_SETTINGS = { dailyTarget: 18000, stretchTarget: 40000, shiftMinutes: 480 };

export const DEFAULT_PRODUCTS: ProductCatalogue[] = [
  { sku: "BBM-330-CAN",  product: "Beb Big Men 330ml Can",   unitPrice: 3500,  active: true },
  { sku: "BBMF-500-PET", product: "Beb Mixed Fruit 500ml",   unitPrice: 2800,  active: true },
  { sku: "BBMF-1L-PET",  product: "Beb Mixed Fruit 1L",      unitPrice: 5200,  active: true },
  { sku: "BBK-330-CAN",  product: "Beb Kombucha 330ml",      unitPrice: 4500,  active: true },
  { sku: "BBBW-5L-BOX",  product: "Beb Box Wine 5L",         unitPrice: 28000, active: true },
];
export const DEFAULT_LINES: ProductionLine[] = [
  { id: "l1", name: "PET Line 1",  active: true },
  { id: "l2", name: "PET Line 2",  active: true },
  { id: "l3", name: "Glass Line 1",active: true },
  { id: "l4", name: "Can Line 1",  active: true },
  { id: "l5", name: "Blending",    active: true },
];
export const DEFAULT_VEHICLES: VehicleRecord[] = [
  { id: "v1", label: "UG 001A - Isuzu NPR",  active: true },
  { id: "v2", label: "UG 002B - Tata 407",   active: true },
  { id: "v3", label: "UG 003C - Pickup",     active: true },
  { id: "v4", label: "UG 004D - Motorcycle", active: true },
];

export const DEFAULT_STORAGE_LOCATIONS: StorageLocation[] = [
  { id: "sl1", name: "Cold Room A",       type: "Cold Room",        capacity: 5000,  unit: "kg", active: true },
  { id: "sl2", name: "Cold Room B",       type: "Cold Room",        capacity: 5000,  unit: "kg", active: true },
  { id: "sl3", name: "Dry Store 1",       type: "Dry Store",        capacity: 10000, unit: "kg", active: true },
  { id: "sl4", name: "Open Bay 1",        type: "Open Bay",         capacity: 8000,  unit: "kg", active: true },
  { id: "sl5", name: "Processing Area",   type: "Processing Area",  capacity: 2000,  unit: "kg", active: true },
];

export function emptyDB(): DB {
  return {
    session: null,
    farmers: [],
    deliveries: [],
    payouts: [],
    orders: [],
    dispatches: [],
    customers: [],
    productCatalogue: [...DEFAULT_PRODUCTS],
    vehicles: [...DEFAULT_VEHICLES],
    productionLines: [...DEFAULT_LINES],
    stockTransfers: [],
    stockAdjustments: [],
    stock: [],
    lots: [],
    workOrders: [],
    batches: [],
    downtimeEvents: [],
    spareParts: [],
    spareMovements: [],
    pmSchedule: [],
    qcTestResults: [],
    qcHoldRecords: [],
    rawMaterials: [],
    rawMaterialMovements: [],
    storageLocations: [...DEFAULT_STORAGE_LOCATIONS],
    settings: { ...DEFAULT_SETTINGS },
    alerts: [],
    syncQueue: [],
    audit: [],
  };
}
