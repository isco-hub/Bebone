import type { DB } from './schema.js';

const COMMON = ['alerts', 'syncQueue', 'audit'];

export function isAdminRole(role: string) {
  const r = role.toLowerCase();
  return r.includes('gm') || r.includes('executive') || r.includes('admin') || r.includes('finance');
}

export function allowedStateKeys(role: string): Set<string> | null {
  const r = role.toLowerCase();
  if (isAdminRole(r)) return null;
  if (r.includes('production')) return new Set([
    'batches', 'downtimeEvents', 'workOrders', 'lots', 'stock', 'settings',
    'deliveries', 'farmers', 'spareParts', 'spareMovements', 'pmSchedule',
    'qcTestResults', 'qcHoldRecords', 'rawMaterials', 'rawMaterialMovements',
    'stockAdjustments', 'stockTransfers', 'productionLines', ...COMMON,
  ]);
  if (r.includes('qa')) return new Set([
    'lots', 'deliveries', 'stock', 'qcTestResults', 'qcHoldRecords', ...COMMON,
  ]);
  if (r.includes('maintenance')) return new Set([
    'workOrders', 'downtimeEvents', 'spareParts', 'spareMovements', 'pmSchedule', ...COMMON,
  ]);
  if (r.includes('inventory')) return new Set([
    'stock', 'lots', 'orders', 'dispatches', 'deliveries',
    'rawMaterials', 'rawMaterialMovements', 'stockTransfers', 'stockAdjustments', ...COMMON,
  ]);
  if (r.includes('sales') || r.includes('branch manager')) return new Set([
    'orders', 'dispatches', 'stock', 'customers', ...COMMON,
  ]);
  if (r.includes('field')) return new Set([
    'farmers', 'deliveries', 'payouts', 'lots', ...COMMON,
  ]);
  return new Set(COMMON);
}

function isApprover(role: string) {
  return isAdminRole(role);
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => deepEqual(item, b[i]));
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key, i) => key === rightKeys[i] && deepEqual(left[key], right[key]));
}

function payoutsOnlyPendingAdditions(current: DB['payouts'], incoming: DB['payouts']) {
  if (incoming.length < current.length) return false;
  const added = incoming.slice(0, incoming.length - current.length);
  const retained = incoming.slice(incoming.length - current.length);
  const currentIds = new Set(current.map(p => p.id));
  const addedIds = new Set(added.map(p => p.id));
  return (
    added.every(p => p.status === 'Pending Approval' && !currentIds.has(p.id)) &&
    addedIds.size === added.length &&
    retained.every((p, i) => deepEqual(p, current[i]))
  );
}

function auditRemainsAppendOnly(current: DB['audit'], incoming: DB['audit']) {
  if (incoming.length < current.length) return false;
  const tail = incoming.slice(incoming.length - current.length);
  return tail.every((entry, i) => deepEqual(entry, current[i]));
}

export function checkStateMutation(role: string, current: DB, incoming: DB): { ok: true } | { ok: false; forbidden: string[] } {
  const allowed = allowedStateKeys(role);
  if (!allowed) return { ok: true };
  const known = new Set(Object.keys(current));
  const forbidden: string[] = [];
  for (const key of Object.keys(incoming)) {
    if (key === 'session') continue;
    if (!known.has(key)) { forbidden.push(key); continue; }
    if (allowed.has(key)) {
      if (key === 'audit' && !auditRemainsAppendOnly(current.audit, incoming.audit)) forbidden.push(key);
      if (key === 'payouts' && !isApprover(role) && !payoutsOnlyPendingAdditions(current.payouts, incoming.payouts)) forbidden.push(key);
      continue;
    }
    const before = (current as unknown as Record<string, unknown>)[key];
    const after = (incoming as unknown as Record<string, unknown>)[key];
    if (before !== after && !deepEqual(before, after)) forbidden.push(key);
  }
  return forbidden.length ? { ok: false, forbidden } : { ok: true };
}
