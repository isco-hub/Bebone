import { describe, expect, it, vi } from 'vitest';
import { DbService } from './db.service.js';
import { emptyDB } from '../schema.js';

function makeService(seeded = true) {
  const rows: any[] = seeded ? [{ id: 1, data: JSON.stringify(emptyDB()), version: 0, updated_at: new Date() }] : [];
  const stateRepo = {
    findOne: vi.fn(async () => rows[0]),
    findOneOrFail: vi.fn(async () => rows[0]),
    save: vi.fn(async (row: any) => { rows[0] = row; return row; }),
  };
  const userRepo = {
    count: vi.fn(async () => 0),
    findOne: vi.fn(async () => undefined),
    create: vi.fn((v: any) => ({ ...v, created_at: new Date() })),
    save: vi.fn(async (v: any) => v),
    find: vi.fn(async () => []),
  };
  const sessionRepo = {
    delete: vi.fn(async () => ({ affected: 1 })),
    create: vi.fn((v: any) => v),
    save: vi.fn(async (v: any) => v),
    findOne: vi.fn(async () => undefined),
  };
  const dataSource = { query: vi.fn() };
  const service = new DbService(stateRepo as any, userRepo as any, sessionRepo as any, dataSource as any);
  return { service, stateRepo, userRepo, sessionRepo, dataSource };
}

describe('DbService', () => {
  it('seeds the singleton app_state row on init', async () => {
    const { service, stateRepo } = makeService(false);
    await service.onModuleInit();
    expect(stateRepo.save).toHaveBeenCalledOnce();
    expect(JSON.parse(stateRepo.save.mock.calls[0][0].data)).toEqual(emptyDB());
  });

  it('uses optimistic concurrency and reports conflicts', async () => {
    const { service, dataSource } = makeService();
    dataSource.query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ version: 4 }]);
    const data = emptyDB();
    expect(await service.saveState(data, 3)).toEqual({ conflict: true, version: 0 });
    expect(dataSource.query.mock.calls[0][1][0]).not.toContain('"session":{"');
    expect(await service.saveState(data, 4)).toEqual({ conflict: false, version: 4 });
  });

  it('hashes passwords and verifies credentials', async () => {
    const { service, userRepo } = makeService();
    userRepo.findOne.mockResolvedValueOnce(undefined);
    const created = await service.createUser({
      name: 'Ann', email: ' ANN@bebone.ug ', password: 'password123', role: 'Admin', branch: 'HQ',
    });
    expect(created.email).toBe('ann@bebone.ug');
    const stored = userRepo.save.mock.calls[0][0] as any;
    expect(stored.password_hash).toMatch(/^[a-f0-9]{32}:[a-f0-9]{128}$/);
    expect(stored.password_hash).not.toContain('password123');
    userRepo.findOne.mockResolvedValue({ ...stored, created_at: new Date() });
    expect(await service.verifyCredentials('ann@bebone.ug', 'password123')).toMatchObject({ email: 'ann@bebone.ug' });
    expect(await service.verifyCredentials('ann@bebone.ug', 'wrong')).toBeNull();
  });

  it('records an audit entry when resetting operational state', async () => {
    const { service, dataSource } = makeService();
    dataSource.query.mockResolvedValueOnce([{ version: 1 }]);
    await service.resetOperationalState('Admin Ann');
    const saved = JSON.parse(dataSource.query.mock.calls[0][1][0]);
    expect(saved.audit[0]).toMatchObject({ user: 'Admin Ann', action: 'RESET_OPERATIONAL_STATE' });
  });

  it('rejects expired sessions and invalid emails', async () => {
    const { service, sessionRepo, userRepo } = makeService();
    sessionRepo.findOne.mockResolvedValueOnce({ token: 't', user_id: 'u', expires_at: new Date(Date.now() - 1000) });
    expect(await service.getSessionUser('t')).toBeNull();
    await expect(service.createUser({ name: 'A', email: 'bad', password: 'password123', role: 'Admin', branch: 'HQ' }))
      .rejects.toThrow('Invalid email');
    expect(userRepo.save).not.toHaveBeenCalled();
  });
});
