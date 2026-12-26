import { describe, expect, it } from 'vitest';
import { checkStateMutation, deepEqual, isAdminRole, allowedStateKeys } from './permissions.js';
import { emptyDB, type DB } from './schema.js';

function clone(db: DB): DB {
  return JSON.parse(JSON.stringify(db)) as DB;
}

describe('permissions', () => {
  it('grants full access to admin roles', () => {
    expect(isAdminRole('GM / Executive')).toBe(true);
    expect(isAdminRole('Finance/Admin')).toBe(true);
    expect(allowedStateKeys('Admin')).toBeNull();
    const current = emptyDB();
    const incoming = clone(current);
    incoming.settings.dailyTarget = 999;
    expect(checkStateMutation('Admin', current, incoming)).toEqual({ ok: true });
  });

  it('blocks forbidden key mutations but allows reordered unchanged values', () => {
    const current = emptyDB();
    const incoming = clone(current);
    incoming.orders = [{ id: 'o1' }] as never;
    incoming.settings = { shiftMinutes: 480, stretchTarget: 40000, dailyTarget: 18000 };
    const result = checkStateMutation('Field Officer', current, incoming);
    expect(result).toEqual({ ok: false, forbidden: ['orders'] });
  });

  it('rejects unknown state keys', () => {
    const current = emptyDB();
    const incoming = { ...clone(current), unexpected: [] } as unknown as DB;
    expect(checkStateMutation('Field Officer', current, incoming)).toEqual({ ok: false, forbidden: ['unexpected'] });
  });

  it('enforces append-only audit including retained entry contents', () => {
    const current = emptyDB();
    current.audit = [{ time: 't1', user: 'u', action: 'A', entity: 'E', detail: 'd' }];
    const appended = clone(current);
    appended.audit.unshift({ time: 't2', user: 'u', action: 'B', entity: 'E', detail: 'd2' });
    expect(checkStateMutation('Field Officer', current, appended)).toEqual({ ok: true });

    const tampered = clone(current);
    tampered.audit.unshift({ time: 't2', user: 'u', action: 'B', entity: 'E', detail: 'd2' });
    tampered.audit[1].detail = 'changed';
    expect(checkStateMutation('Field Officer', current, tampered)).toEqual({ ok: false, forbidden: ['audit'] });

    const deleted = clone(current);
    deleted.audit = [];
    expect(checkStateMutation('Field Officer', current, deleted)).toEqual({ ok: false, forbidden: ['audit'] });
  });

  it('allows only pending payout additions for non-approvers', () => {
    const current = emptyDB();
    current.payouts = [{ id: 'p1', deliveryId: 'd1', farmer: 'F', amount: 100, phone: '07', provider: 'MTN MoMo', status: 'Approved', createdAt: 't1' }];
    const valid = clone(current);
    valid.payouts.unshift({ id: 'p2', deliveryId: 'd2', farmer: 'F', amount: 200, phone: '07', provider: 'MTN MoMo', status: 'Pending Approval', createdAt: 't2' });
    expect(checkStateMutation('Field Officer', current, valid)).toEqual({ ok: true });

    const badStatus = clone(current);
    badStatus.payouts.unshift({ ...valid.payouts[0], status: 'Sent' });
    expect(checkStateMutation('Field Officer', current, badStatus)).toEqual({ ok: false, forbidden: ['payouts'] });

    const duplicateId = clone(current);
    duplicateId.payouts.unshift({ ...valid.payouts[0], id: 'p1' });
    expect(checkStateMutation('Field Officer', current, duplicateId)).toEqual({ ok: false, forbidden: ['payouts'] });

    const changedStatus = clone(current);
    changedStatus.payouts[0].status = 'Sent';
    expect(checkStateMutation('Field Officer', current, changedStatus)).toEqual({ ok: false, forbidden: ['payouts'] });
  });

  it('deepEqual ignores object key order', () => {
    expect(deepEqual({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 })).toBe(true);
    expect(deepEqual([1, 2], [2, 1])).toBe(false);
  });
});
