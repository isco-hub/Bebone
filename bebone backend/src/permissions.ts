import type { DB } from './schema';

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
  return new Set([...COMMON]);
}

function isApprover(role: string) { return isAdminRole(role); }

function payoutsOnlyPendingAdditions(current: DB['payouts'], incoming: DB['payouts']) {
  // New payouts are unshifted (prepended), so check the front for additions
  if (incoming.length < current.length) return false;
  if (!current.length) return incoming.every((p: { status: string }) => p.status === 'Pending Approval');
  const added = incoming.slice(0, incoming.length - current.length);
  const retained = incoming.slice(incoming.length - current.length);
  const currentIds = new Set(current.map((p: { id: string }) => p.id));
  return (
    added.every((p: { status: string }) => p.status === 'Pending Approval') &&
    retained.every((p: { id: string; status: string }) => {
      const orig = current.find((c: { id: string }) => c.id === p.id);
      return orig !== undefined && orig.status === p.status;
    }) &&
    retained.length === current.length &&
    retained.every((p: { id: string }) => currentIds.has(p.id))
  );
}

function auditRemainsAppendOnly(current: DB['audit'], incoming: DB['audit']) {
  // Audit entries are unshifted (prepended), so existing entries are at the tail
  if (incoming.length < current.length) return false;
  if (!current.length) return true;
  const tail = incoming.slice(incoming.length - current.length);
  return tail.every((entry: { time: string; user: string; action: string }, i: number) =>
    entry.time === current[i].time &&
    entry.user === current[i].user &&
    entry.action === current[i].action
  );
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
    // Fast path: same array/object reference means no mutation (optimistic update rollback)
    const before = (current as unknown as Record<string, unknown>)[key];
    const after = (incoming as unknown as Record<string, unknown>)[key];
    if (before !== after && JSON.stringify(before) !== JSON.stringify(after)) forbidden.push(key);
  }
  return forbidden.length ? { ok: false, forbidden } : { ok: true };
}
