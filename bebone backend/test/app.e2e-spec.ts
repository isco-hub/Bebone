import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { emptyDB } from '../src/schema.js';

describe('bebone API (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    await app.init();
    dataSource = app.get(DataSource);
    await dataSource.query('TRUNCATE "bebone_test".sessions, "bebone_test".users, "bebone_test".app_state CASCADE');
    await dataSource.query(
      'INSERT INTO "bebone_test".app_state (id, data, version, updated_at) VALUES (1, $1, 0, NOW())',
      [JSON.stringify(emptyDB())],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('sets up admin, enforces auth and origin, and persists optimistic state updates', async () => {
    const admin = request.agent(app.getHttpServer());

    await request(app.getHttpServer())
      .get('/api/v1/state')
      .expect(401);

    await admin.post('/api/v1/auth/setup')
      .set('Origin', 'https://evil.example')
      .send({ name: 'Boss', email: 'boss@bebone.ug', password: 'password123' })
      .expect(403);

    const setup = await admin.post('/api/v1/auth/setup')
      .send({ name: 'Boss', email: 'boss@bebone.ug', password: 'password123' })
      .expect(201);
    expect(setup.body.user.role).toBe('GM / Executive');
    await admin.post('/api/v1/auth/setup')
      .send({ name: 'Other', email: 'other@bebone.ug', password: 'password123' })
      .expect(409);

    const me = await admin.get('/api/v1/auth/me').expect(200);
    expect(me.body.user.email).toBe('boss@bebone.ug');

    const state = await admin.get('/api/v1/state').expect(200);
    expect(state.body.version).toBe(0);
    expect(state.body.data.session.role).toBe('GM / Executive');

    await admin.put('/api/v1/state')
      .send({ data: { ...state.body.data, settings: { ...state.body.data.settings, dailyTarget: 25000 } }, version: 99 })
      .expect(409);

    const updated = await admin.put('/api/v1/state')
      .send({ data: { ...state.body.data, settings: { ...state.body.data.settings, dailyTarget: 25000 } }, version: 0 })
      .expect(200);
    expect(updated.body.version).toBe(1);
    const reread = await admin.get('/api/v1/state').expect(200);
    expect(reread.body.version).toBe(1);
    expect(reread.body.data.settings.dailyTarget).toBe(25000);

    await admin.put('/api/v1/state')
      .send({ data: { ...reread.body.data, unknownKey: [] }, version: 1 })
      .expect(400);

    const adminId = me.body.user.id;
    await admin.patch(`/api/v1/users/${adminId}/status`)
      .send({ status: 'Inactive' })
      .expect(400);
  });

  it('enforces RBAC on state mutations, payouts, and admin reset', async () => {
    const admin = request.agent(app.getHttpServer());
    await admin.post('/api/v1/auth/login')
      .send({ email: 'boss@bebone.ug', password: 'password123' })
      .expect(200);

    const created = await admin.post('/api/v1/users')
      .send({ name: 'Field', email: 'field@bebone.ug', password: 'password123', role: 'Field Officer' })
      .expect(201);

    const field = request.agent(app.getHttpServer());
    await field.post('/api/v1/auth/login')
      .send({ email: 'field@bebone.ug', password: 'password123' })
      .expect(200);

    let state = (await field.get('/api/v1/state').expect(200)).body;
    await field.put('/api/v1/state')
      .send({ data: { ...state.data, settings: { ...state.data.settings, dailyTarget: 9999 } }, version: state.version })
      .expect(403);

    const withPendingPayout = { ...state.data };
    withPendingPayout.payouts = [{
      id: 'pay-1', deliveryId: 'del-1', farmer: 'Ann', amount: 100,
      phone: '0770000000', provider: 'MTN MoMo', status: 'Pending Approval', createdAt: new Date().toISOString(),
    }];
    state = (await field.put('/api/v1/state')
      .send({ data: withPendingPayout, version: state.version })
      .expect(200)).body;

    const tampered = (await field.get('/api/v1/state').expect(200)).body;
    await field.put('/api/v1/state')
      .send({
        data: {
          ...tampered.data,
          payouts: [{ ...tampered.data.payouts[0], status: 'Sent' }],
        },
        version: tampered.version,
      })
      .expect(403);

    await field.post('/api/v1/admin/reset').expect(403);
    const reset = await admin.post('/api/v1/admin/reset').expect(201);
    expect(reset.body.ok).toBe(true);
    const after = (await admin.get('/api/v1/state').expect(200)).body;
    expect(after.data.audit[0]).toMatchObject({ user: 'Boss', action: 'RESET_OPERATIONAL_STATE' });

    await admin.patch(`/api/v1/users/${created.body.user.id}/status`)
      .send({ status: 'Inactive' })
      .expect(200);
    await request(app.getHttpServer()).post('/api/v1/auth/login')
      .send({ email: 'field@bebone.ug', password: 'password123' })
      .expect(401);
  });

  it('rotates refresh tokens and clears cookies on logout', async () => {
    const client = request.agent(app.getHttpServer());
    const login = await client.post('/api/v1/auth/login')
      .send({ email: 'boss@bebone.ug', password: 'password123' })
      .expect(200);
    const cookies = login.headers['set-cookie'] as unknown as string[];
    const oldRefresh = cookies.find(c => c.startsWith('bebone_refresh='))!.split(';')[0];

    await client.post('/api/v1/auth/refresh').expect(200);
    await request(app.getHttpServer()).post('/api/v1/auth/refresh')
      .set('Cookie', oldRefresh)
      .expect(401);

    await client.post('/api/v1/auth/logout').expect(200);
    await client.get('/api/v1/auth/me').expect(401);
  });
});
