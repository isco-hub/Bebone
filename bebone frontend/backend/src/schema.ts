import type { Delivery, Order, StockItem, Lot, Alert, WorkOrder, Batch, DowntimeEvent, SparePart, PMSchedule, RawMaterial, RawMaterialMovement } from './types';

export type Session = { name: string; role: string; branch: string; email: string; mfa: boolean; signedInAt: string; };
export type Farmer = { id: string; name: string; phone: string; district: string; village: string; crop: string; contract: string; status: 'Active'|'Inactive'; };
export type Payout = { id: string; deliveryId: string; farmer: string; amount: number; phone: string; provider: 'MTN MoMo'|'Airtel Money'; status: 'Pending Approval'|'Approved'|'Sent'|'Failed'; approvedBy?: string; ref?: string; createdAt: string; };
export type Dispatch = { id: string; orderId: string; customer: string; branch: string; status: 'Draft'|'Dispatched'|'Delivered'; podName?: string; podNote?: string; podTime?: string; gps?: string; };
export type SyncItem = { id: string; type: string; summary: string; status: 'Pending Sync'|'Synced'|'Conflict'; createdAt: string; payload: unknown; };
export type Audit = { time: string; user: string; action: string; entity: string; detail: string; };
export type UserRecord = { id: string; name: string; email: string; role: string; branch: string; status: string; createdAt: string; };

export type DB = {
  session: Session | null;
  farmers: Farmer[];
  deliveries: Delivery[];
  payouts: Payout[];
  orders: Order[];
  dispatches: Dispatch[];
  stock: StockItem[];
  lots: Lot[];
  workOrders: WorkOrder[];
  batches: Batch[];
  downtimeEvents: DowntimeEvent[];
  spareParts: SparePart[];
  pmSchedule: PMSchedule[];
  rawMaterials: RawMaterial[];
  rawMaterialMovements: RawMaterialMovement[];
  stockTransfers: { id: string; sku: string; product: string; from: string; to: string; qty: number; lotIds: string[]; transferredBy: string; transferredAt: string; note?: string; }[];
  stockAdjustments: { id: string; sku: string; product: string; branch: string; before: number; after: number; delta: number; reason: string; adjustedBy: string; adjustedAt: string; }[];
  settings: { dailyTarget: number; stretchTarget: number; shiftMinutes: number };
  alerts: Alert[];
  syncQueue: SyncItem[];
  audit: Audit[];
};

export const DEFAULT_SETTINGS = { dailyTarget: 18000, stretchTarget: 40000, shiftMinutes: 480 };

export function emptyDB(): DB {
  return {
    session: null, farmers: [], deliveries: [], payouts: [], orders: [], dispatches: [],
    stock: [], lots: [], workOrders: [], batches: [], downtimeEvents: [], spareParts: [],
    pmSchedule: [], rawMaterials: [], rawMaterialMovements: [], stockTransfers: [], stockAdjustments: [],
    settings: { ...DEFAULT_SETTINGS }, alerts: [], syncQueue: [], audit: [],
  };
}
