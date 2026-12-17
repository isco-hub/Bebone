import type { DB } from './schema';

const COMMON = ['alerts', 'syncQueue', 'audit'];

export function isAdminRole(role: string) {
  const r = role.toLowerCase();
  return r.includes('gm') || r.includes('executive') || r.includes('admin') || r.includes('finance');
}

export function allowedStateKeys(role: string): Set<string> | null {
  const r = role.toLowerCase();
  if (isAdminRole(r)) return null;
  if (r.includes('production')) return new Set(['batches', 'downtimeEvents', 'workOrders', 'lots', 'stock', 'settings', 'deliveries', 'farmers', ...COMMON]);
  if (r.includes('qa')) return new Set(['lots', 'deliveries', 'stock', ...COMMON]);
  if (r.includes('maintenance')) return new Set(['workOrders', 'downtimeEvents', 'spareParts', 'pmSchedule', ...COMMON]);
  if (r.includes('inventory')) return new Set(['stock', 'lots', 'orders', 'dispatches', 'deliveries', 'rawMaterials', 'rawMaterialMovements', 'stockTransfers', 'stockAdjustments', ...COMMON]);
  if (r.includes('sales') || r.includes('branch manager')) return new Set(['orders', 'dispatches', 'stock', ...COMMON]);
  if (r.includes('field')) return new Set(['farmers', 'deliveries', 'payouts', 'lots', ...COMMON]);
  return new Set();
}

function isApprover(role: string) { return isAdminRole(role); }

function payoutsOnlyPendingAdditions(current: DB['payouts'], incoming: DB['payouts']) {
  if (!current.length) return incoming.every((p: { status: string }) => p.status === 'Pending Approval');
  if (incoming.length <= current.length) return false;
  const added = incoming.slice(0, incoming.length - current.length);
  const retained = incoming.slice(incoming.length - current.length);
  return JSON.stringify(retained) === JSON.stringify(current) && added.every((p: { status: string }) => p.status === 'Pending Approval');
}

function auditRemainsAppendOnly(current: DB['audit'], incoming: DB['audit']) {
  if (incoming.length < current.length) return false;
  if (!current.length) return true;
  return JSON.stringify(incoming.slice(incoming.length - current.length)) === JSON.stringify(current);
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
    if (JSON.stringify(before) !== JSON.stringify(after)) forbidden.push(key);
  }
  return forbidden.length ? { ok: false, forbidden } : { ok: true };
}
