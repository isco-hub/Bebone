export type Role = 'GM' | 'GM / Executive' | 'Production Manager' | 'QA Officer' | 'Inventory Manager' | 'Sales/Branch Manager' | 'Field Officer' | 'Finance/Admin' | 'Maintenance Tech' | 'Admin';

export interface User {
  name: string;
  role: Role;
  branch: string;
}

export interface KPI { label: string; value: string; change: string; tone: 'good'|'warn'|'bad'|'neutral'; }
export interface Alert { id: string; type: 'stock'|'downtime'|'qa'|'payout'|'expiry'|'sync'; message: string; time: string; severity: 'high'|'medium'|'low'; readAt?: string; sourceModule?: string; }
export interface Delivery { id: string; farmer: string; crop: string; netKg: number; grade: string; amount: number; status: 'Pending QC'|'Accepted'|'Paid'|'Rejected'; date: string; lot: string;
  vehiclePlate?: string;
  storageLocation?: string;
  tempOnArrival?: number;
  physicalReceiptAt?: string;
  physicalReceivedBy?: string;
}
export interface InputUsage { lotId: string; product: string; qty: number; unit: string; }
export interface Batch {
  id: string;
  product: string;
  line: string;
  planned: number;
  actual: number;
  status: 'Running'|'Completed'|'Held'|'Planned';
  yieldPct: number;
  date: string;
  endDate?: string;
  shift?: 'Day'|'Night';
  plannedMinutes?: number;
  rejects?: number;
  startTime?: string;
  endTime?: string;
  supervisor?: string;
  branch?: string;
  inputLotIds?: string[];
  inputsUsed?: InputUsage[];
  lotId?: string;
  notes?: string;
  counterReadings?: { time: string; count: number; rejects: number; note?: string }[];
}
export interface Lot {
  id: string;
  product: string;
  type: 'Input'|'Finished';
  qty: number;
  unit: string;
  expiry: string;
  qc: 'Released'|'Hold'|'Pending';
  source: string;
  batchId?: string;
  sourceLotIds?: string[];
  sku?: string;
  branch?: string;
  stockPosted?: boolean;
  holdReason?: string;
  holdBy?: string;
  holdAt?: string;
  recallInitiated?: boolean;
}

export interface QCTestResult {
  id: string;
  lotId: string;
  product: string;
  testedBy: string;
  testedAt: string;
  ph?: number;
  brix?: number;
  alcoholPct?: number;
  microbial?: 'Pass'|'Fail'|'Pending';
  fillVolume?: number;
  labelCompliance?: 'Pass'|'Fail'|'NA';
  appearance?: 'Pass'|'Fail';
  taste?: 'Pass'|'Fail';
  overallResult: 'Pass'|'Fail'|'Pending';
  notes?: string;
}

export interface QCHoldRecord {
  id: string;
  lotId: string;
  product: string;
  reason: string;
  category: 'Microbial'|'Physical'|'Chemical'|'Labelling'|'Fill Volume'|'Taste/Odour'|'Expiry'|'Other';
  correctiveAction?: string;
  resolvedAt?: string;
  resolvedBy?: string;
  heldBy: string;
  heldAt: string;
}
export interface StockItem { sku: string; product: string; branch: string; onHand: number; reserved: number; expiry: string; status: 'OK'|'Low'|'Near Expiry'; lotIds?: string[]; lowStockThreshold?: number; }
export interface StockTransfer { id: string; sku: string; product: string; from: string; to: string; qty: number; lotIds: string[]; transferredBy: string; transferredAt: string; note?: string; }
export interface StockAdjustmentLog { id: string; sku: string; product: string; branch: string; before: number; after: number; delta: number; reason: string; adjustedBy: string; adjustedAt: string; }
export interface OrderLine { sku: string; product: string; qty: number; unitPrice: number; }
export interface StorageLocation { id: string; name: string; type: 'Cold Room'|'Dry Store'|'Open Bay'|'Processing Area'; capacity: number; unit: string; active: boolean; }
export interface ChaseEntry { date: string; by: string; note: string; }
export interface Order {
  id: string;
  customer: string;
  customerPhone: string;
  branch: string;
  paymentType: 'Cash'|'Credit'|'Mobile Money';
  creditDays?: number;
  dueDate?: string;
  lines: OrderLine[];
  items: number;
  total: number;
  status: 'Pending'|'Approved'|'Dispatched'|'Delivered'|'Overdue'|'Cancelled';
  date: string;
  notes?: string;
  createdBy?: string;
  chaseLog?: ChaseEntry[];
  trusted?: boolean;
}
export type WorkOrderType = 'PM'|'Breakdown'|'Corrective'|'Inspection';
export type WorkOrderStatus = 'Open'|'Scheduled'|'In Progress'|'Done'|'Overdue';
export interface SpareUsage { sku: string; name: string; qty: number; unitCost: number; }
export interface WorkOrder {
  id: string;
  asset: string;
  line?: string;
  type: WorkOrderType;
  priority: 'High'|'Medium'|'Low';
  status: WorkOrderStatus;
  due: string;
  technician: string;
  description?: string;
  openedAt?: string;
  startedAt?: string;
  completedAt?: string;
  downtimeMin?: number;
  notes?: string;
  spares?: SpareUsage[];
  source?: string;
}
export interface DowntimeEvent {
  id: string;
  batchId?: string;
  line: string;
  category: 'Breakdown'|'Changeover'|'CIP/Sanitation'|'Material Shortage'|'Quality Hold'|'Utility'|'No Demand'|'Other';
  reason: string;
  date: string;
  start: string;
  end?: string;
  endDate?: string;
  shift?: 'Day'|'Night';
  durationMin: number;
  loggedBy: string;
  workOrderId?: string;
  impact: 'High'|'Medium'|'Low';
}
export interface SparePart {
  sku: string;
  name: string;
  asset: string;
  onHand: number;
  reorderPoint: number;
  unit: string;
  location: string;
  unitCost: number;
}
export interface SpareMovement {
  id: string;
  sku: string;
  name: string;
  type: 'Issue'|'Receive'|'Adjust';
  qty: number;
  before: number;
  after: number;
  reason: string;
  woId?: string;
  by: string;
  at: string;
}
export interface PMSchedule {
  id: string;
  asset: string;
  line: string;
  task: string;
  frequency: 'Daily'|'Weekly'|'Monthly'|'Quarterly';
  lastDone: string;
  nextDue: string;
  assignedTo: string;
}
export interface RawMaterial {
  id: string;
  name: string;
  sku: string;
  category: string;
  unit: string;
  onHand: number;
  reorderPoint: number;
  expiry?: string;
  supplier?: string;
  location: string;
  status: 'OK'|'Low'|'Out'|'Near Expiry';
  lastReceived?: string;
  unitCost: number;
}
export interface RawMaterialMovement {
  id: string;
  rawMaterialId: string;
  name: string;
  sku: string;
  type: 'Receive'|'Issue'|'Adjust';
  qty: number;
  before: number;
  after: number;
  reason: string;
  reference?: string;
  by: string;
  at: string;
}
