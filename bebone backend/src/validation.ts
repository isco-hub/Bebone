import { emptyDB, DEFAULT_SETTINGS, type DB } from './schema.js';

export const KNOWN_ROLES = new Set([
  'GM', 'GM / Executive', 'Admin', 'Finance/Admin', 'Production Manager',
  'QA Officer', 'Inventory Manager', 'Sales/Branch Manager', 'Field Officer',
  'Maintenance Tech',
]);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_STATE_BYTES = 5 * 1024 * 1024;
const STATE_TEMPLATE = emptyDB();
const ARRAY_KEYS = new Set(Object.entries(STATE_TEMPLATE)
  .filter(([, v]) => Array.isArray(v)).map(([k]) => k));
const SETTINGS_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof typeof DEFAULT_SETTINGS)[];

function fail(field: string): never {
  throw new Error(`Invalid ${field}`);
}

export function asRecord(body: unknown, field = 'payload'): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(field);
  return body as Record<string, unknown>;
}

function asString(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') fail(field);
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) fail(field);
  return trimmed;
}

export function validateCredentials(body: unknown): { email: string; password: string } {
  const input = asRecord(body);
  const email = asString(input.email, 'email', 254).toLowerCase();
  if (!EMAIL_RE.test(email)) fail('email');
  if (typeof input.password !== 'string' || !input.password || input.password.length > 128) fail('password');
  return { email, password: input.password };
}

export function validateUserInput(body: unknown, defaultRole = 'Field Officer'): {
  name: string; email: string; password: string; role: string; branch: string;
} {
  const input = asRecord(body);
  const name = asString(input.name, 'name', 120);
  const email = asString(input.email, 'email', 254).toLowerCase();
  if (!EMAIL_RE.test(email)) fail('email');
  if (typeof input.password !== 'string' || input.password.length < 8 || input.password.length > 128) {
    fail('password (minimum 8 characters)');
  }
  const role = asString(input.role || defaultRole, 'role', 60);
  if (!KNOWN_ROLES.has(role)) fail('role');
  const branch = asString(input.branch || 'Lira HQ', 'branch', 80);
  return { name, email, password: input.password, role, branch };
}

export function validateStatusInput(body: unknown): 'Active' | 'Inactive' {
  const status = asRecord(body).status;
  if (status !== 'Active' && status !== 'Inactive') fail('status');
  return status;
}

export function validateStatePayload(body: unknown): { data: DB; version: number } {
  const input = asRecord(body);
  if (!Number.isInteger(input.version) || (input.version as number) < 0) fail('version');
  const raw = asRecord(input.data, 'state data');
  const serialized = JSON.stringify(raw);
  if (serialized.length > MAX_STATE_BYTES) fail('state size');
  const known = new Set<string>(Object.keys(STATE_TEMPLATE));
  const data: Record<string, unknown> = { ...STATE_TEMPLATE, session: null };
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'session') continue;
    if (!known.has(key)) fail(`state key ${key}`);
    if (key === 'settings') {
      const settings = asRecord(value, 'settings');
      const merged = { ...DEFAULT_SETTINGS };
      for (const setting of SETTINGS_KEYS) {
        if (setting in settings) {
          const n = settings[setting];
          if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) fail(`settings.${setting}`);
          merged[setting] = n;
        }
      }
      data.settings = merged;
    } else if (ARRAY_KEYS.has(key)) {
      if (!Array.isArray(value)) fail(key);
      data[key] = value;
    } else {
      fail(`state key ${key}`);
    }
  }
  return { data: data as unknown as DB, version: input.version as number };
}
