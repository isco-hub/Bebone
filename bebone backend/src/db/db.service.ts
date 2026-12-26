import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { emptyDB, DEFAULT_SETTINGS, type DB, type UserRecord } from '../schema.js';
import { AppStateEntity, UserEntity, SessionEntity } from './entities.js';

// Cached defaults — avoids allocating large arrays on every getState() call
const EMPTY_DB_DEFAULTS = emptyDB();
const EMPTY_SETTINGS = { ...DEFAULT_SETTINGS };

function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(password, salt, 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function toUser(row: UserEntity): UserRecord {
  return { id: row.id, name: row.name, email: row.email, role: row.role, branch: row.branch, status: row.status, createdAt: row.created_at.toISOString() };
}

@Injectable()
export class DbService implements OnModuleInit {
  constructor(
    @InjectRepository(AppStateEntity) private stateRepo: Repository<AppStateEntity>,
    @InjectRepository(UserEntity) private userRepo: Repository<UserEntity>,
    @InjectRepository(SessionEntity) private sessionRepo: Repository<SessionEntity>,
    @InjectDataSource() private dataSource: DataSource,
  ) {}

  async onModuleInit() {
    const exists = await this.stateRepo.findOne({ where: { id: 1 } });
    if (!exists) {
      await this.stateRepo.save({ id: 1, data: JSON.stringify(emptyDB()), version: 0, updated_at: new Date() });
    }
  }

  async getState(): Promise<{ data: DB; version: number }> {
    const row = await this.stateRepo.findOneOrFail({ where: { id: 1 } });
    const parsed = JSON.parse(row.data) as DB;
    return { data: { ...EMPTY_DB_DEFAULTS, ...parsed, settings: { ...EMPTY_SETTINGS, ...parsed.settings } }, version: row.version };
  }

  async saveState(data: DB, version: number): Promise<{ version: number; conflict: boolean }> {
    const clean = { ...data, session: null };
    const schema = process.env.DB_SCHEMA && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(process.env.DB_SCHEMA)
      ? `"${process.env.DB_SCHEMA}".` : '';
    const result = await this.dataSource.query(
      `UPDATE ${schema}app_state SET data = $1, version = version + 1, updated_at = NOW() WHERE id = 1 AND version = $2 RETURNING version`,
      [JSON.stringify(clean), version],
    );
    if (!result.length || !result[0]) return { version: (await this.getState()).version, conflict: true };
    return { version: result[0].version as number, conflict: false };
  }

  async resetOperationalState(actor = 'System') {
    const current = await this.getState();
    const reset = emptyDB();
    reset.audit.unshift({
      time: new Date().toISOString(), user: actor, action: 'RESET_OPERATIONAL_STATE',
      entity: 'app_state', detail: 'Operational state reset to defaults',
    });
    return this.saveState(reset, current.version);
  }

  async userCount() {
    return this.userRepo.count();
  }

  async createUser(input: { name: string; email: string; password: string; role: string; branch: string; status?: string }) {
    const email = input.email.trim().toLowerCase();
    if (!input.name.trim() || !email || !input.password) throw new Error('Name, email, and password are required');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Invalid email');
    if (input.password.length < 8) throw new Error('Password must be at least 8 characters');
    const existing = await this.userRepo.findOne({ where: { email } });
    if (existing) throw new Error('A user with this email already exists');
    const user = this.userRepo.create({
      id: randomUUID(), name: input.name.trim(), email,
      password_hash: hashPassword(input.password), role: input.role,
      branch: input.branch, status: input.status || 'Active',
    });
    await this.userRepo.save(user);
    return toUser(user);
  }

  async getUserById(id: string) {
    const row = await this.userRepo.findOne({ where: { id } });
    return row ? toUser(row) : null;
  }

  async findUserByEmail(email: string) {
    return this.userRepo.findOne({ where: { email: email.trim().toLowerCase() } });
  }

  async verifyCredentials(email: string, password: string) {
    const row = await this.findUserByEmail(email);
    if (!row || row.status !== 'Active' || !checkPassword(password, row.password_hash)) return null;
    return toUser(row);
  }

  async createSession(userId: string) {
    const token = randomBytes(32).toString('hex');
    const refreshToken = randomBytes(32).toString('hex');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 15 * 60 * 1000); // 15 min access token
    const refreshExpiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000); // 7 day refresh
    // Invalidate any existing sessions for this user before issuing a new one.
    // The user_id column is indexed so this is a fast lookup.
    await this.sessionRepo.delete({ user_id: userId });
    const session = this.sessionRepo.create({
      token, user_id: userId, created_at: now, expires_at: expiresAt,
      refresh_token: refreshToken, refresh_expires_at: refreshExpiresAt,
    });
    await this.sessionRepo.save(session);
    return { token, refreshToken, createdAt: now.toISOString(), expiresAt: expiresAt.toISOString(), refreshExpiresAt: refreshExpiresAt.toISOString() };
  }

  async rotateSession(refreshToken: string) {
    const row = await this.sessionRepo.findOne({ where: { refresh_token: refreshToken } });
    if (!row || !row.refresh_expires_at || row.refresh_expires_at < new Date()) {
      if (row) await this.sessionRepo.delete({ token: row.token });
      return null;
    }
    const user = await this.getUserById(row.user_id);
    if (!user || user.status !== 'Active') return null;
    // issue new tokens
    const newToken = randomBytes(32).toString('hex');
    const newRefresh = randomBytes(32).toString('hex');
    const now = new Date();
    row.token = newToken;
    row.refresh_token = newRefresh;
    row.created_at = now;
    row.expires_at = new Date(now.getTime() + 15 * 60 * 1000);
    row.refresh_expires_at = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    await this.sessionRepo.save(row);
    return { token: newToken, refreshToken: newRefresh, expiresAt: row.expires_at.toISOString(), refreshExpiresAt: row.refresh_expires_at.toISOString(), user };
  }

  async getSessionUser(token: string) {
    const row = await this.sessionRepo.findOne({ where: { token } });
    if (!row) return null;
    if (row.expires_at < new Date()) return null;
    const user = await this.getUserById(row.user_id);
    if (!user || user.status !== 'Active') return null;
    return { user, signedInAt: row.created_at.toISOString() };
  }

  async deleteSession(token: string) {
    await this.sessionRepo.delete({ token });
  }

  async deleteSessionByRefresh(refreshToken: string) {
    await this.sessionRepo.delete({ refresh_token: refreshToken });
  }

  async listUsers() {
    const rows = await this.userRepo.find({ order: { created_at: 'DESC' } });
    return rows.map(toUser);
  }

  async setUserStatus(id: string, status: 'Active' | 'Inactive') {
    const user = await this.userRepo.findOne({ where: { id } });
    if (!user) throw new Error('User not found');
    user.status = status;
    await this.userRepo.save(user);
    // invalidate all sessions for this user when deactivating
    if (status === 'Inactive') await this.sessionRepo.delete({ user_id: id });
    return toUser(user);
  }

  async health() {
    const state = await this.getState();
    return {
      ok: true, database: 'postgresql', version: state.version, users: await this.userCount(),
      counts: {
        batches: state.data.batches.length, workOrders: state.data.workOrders.length,
        downtimeEvents: state.data.downtimeEvents.length, orders: state.data.orders.length,
        deliveries: state.data.deliveries.length, stock: state.data.stock.length,
      },
    };
  }
}
