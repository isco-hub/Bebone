"use client";
import { useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient, QueryClient } from "@tanstack/react-query";
import { emptyDB, type DB, type Session } from "./schema";
import type { Alert } from "./types";

export type { Session, Farmer, Payout, Dispatch, SyncItem, Audit, UserRecord } from "./schema";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchInterval: 30_000,
      retry: 2,
      refetchOnWindowFocus: false,
    },
  },
});

const API = process.env.NEXT_PUBLIC_API_URL || "";
const STATE_KEY = ["state"] as const;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const now = () => new Date().toLocaleString();

export function newId(prefix: string, existing: string[] = []) {
  const base = `${prefix}-${Date.now().toString(36).toUpperCase().slice(-5)}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  let id = base, n = 1;
  while (existing.includes(id)) id = `${base}-${n++}`;
  return id;
}

const uid = (p: string) => newId(p);

// ── session atom (not part of server state) ──────────────────────────────────
let _session: Session | null = null;
const sessionListeners = new Set<(s: Session | null) => void>();
export function getSession(): Session | null { return _session; }
export function setSession(s: Session | null) {
  _session = s;
  sessionListeners.forEach(l => l(s));
}

export class ApiError extends Error {
  constructor(public readonly status: number, message: string, public readonly payload?: any) {
    super(message);
    this.name = "ApiError";
  }
}

async function parseError(res: Response): Promise<ApiError> {
  const body = await res.json().catch(() => ({}));
  const msg = typeof body?.message === "string" ? body.message : body?.error || res.statusText;
  return new ApiError(res.status, msg, body);
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, { credentials: "include", ...init });
  if (res.status === 401) {
    const refreshed = await fetch(`${API}/api/v1/auth/refresh`, { method: "POST", credentials: "include" });
    if (refreshed.ok) {
      const res2 = await fetch(`${API}${path}`, { credentials: "include", ...init });
      if (!res2.ok) throw await parseError(res2);
      return res2.json() as Promise<T>;
    }
    setSession(null);
    throw new ApiError(401, "Unauthorized");
  }
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

async function fetchStateFromServer(): Promise<{ data: DB; version: number }> {
  return apiFetch<{ data: DB; version: number }>("/api/v1/state", { cache: "no-store" });
}

async function pushStateToServer(data: DB, version: number, serverBase?: DB): Promise<{ version: number }> {
  // Merge mutated data onto the known server base so non-allowed keys are
  // always identical to what the server has — prevents ForbiddenException.
  const base = serverBase ?? data;
  const merged: DB = { ...base, ...data, session: null, settings: { ...base.settings, ...data.settings } };
  return apiFetch<{ version: number }>("/api/v1/state", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: merged, version }),
  });
}

// ── useDB — main hook replacing the old custom store ─────────────────────────
export function useDB() {
  const qc = useQueryClient();
  const prevRef = useRef<{ data: DB; version: number } | undefined>(undefined);

  const { data: serverState } = useQuery({
    queryKey: STATE_KEY,
    queryFn: fetchStateFromServer,
    placeholderData: { data: emptyDB(), version: 0 },
  });

  const db: DB = serverState
    ? { ...serverState.data, session: _session }
    : { ...emptyDB(), session: _session };

  const mutation = useMutation({
    mutationFn: async (fn: (d: DB) => void) => {
      const base = { ...(prevRef.current ?? qc.getQueryData<{ data: DB; version: number }>(STATE_KEY) ?? { data: emptyDB(), version: 0 }) };
      for (let attempt = 0; attempt < 3; attempt++) {
        const next = clone(base.data);
        next.session = _session;
        fn(next);
        try {
          const result = await pushStateToServer(next, base.version, base.data);
          qc.setQueryData(STATE_KEY, { data: next, version: result.version });
          return result;
        } catch (err) {
          if (!(err instanceof ApiError) || err.status !== 409 || attempt === 2) throw err;
          const fresh = await fetchStateFromServer();
          qc.setQueryData(STATE_KEY, fresh);
          base.data = fresh.data;
          base.version = fresh.version;
        }
      }
      throw new ApiError(409, "State changed on another device");
    },
    onMutate: async (fn: (d: DB) => void) => {
      await qc.cancelQueries({ queryKey: STATE_KEY });
      const prev = qc.getQueryData<{ data: DB; version: number }>(STATE_KEY);
      prevRef.current = prev;
      qc.setQueryData(STATE_KEY, (old: { data: DB; version: number } | undefined) => {
        if (!old) return old;
        const next = clone(old.data);
        next.session = _session;
        fn(next);
        return { data: next, version: old.version };
      });
      return { prev };
    },
    onError: (_err, _fn, ctx) => {
      if (ctx?.prev) qc.setQueryData(STATE_KEY, ctx.prev);
      prevRef.current = undefined;
    },
    onSuccess: (result) => {
      qc.setQueryData(STATE_KEY, (old: { data: DB; version: number } | undefined) =>
        old ? { ...old, version: result.version } : old,
      );
    },
    onSettled: () => {
      prevRef.current = undefined;
      qc.invalidateQueries({ queryKey: STATE_KEY });
    },
    retry: false,
  });

  const update = (fn: (d: DB) => void) => mutation.mutate(fn);
  const refresh = () => qc.invalidateQueries({ queryKey: STATE_KEY });

  return { db, update, refresh };
}

// ── loadDB — for non-hook contexts ───────────────────────────────────────────
export function loadDB(): DB {
  const cached = queryClient.getQueryData<{ data: DB; version: number }>(STATE_KEY);
  return cached ? { ...cached.data, session: _session } : { ...emptyDB(), session: _session };
}

// ── auth ──────────────────────────────────────────────────────────────────────
function sessionFromUser(user: { name: string; role: string; branch: string; email: string }, signedInAt = new Date().toISOString()): Session {
  return { name: user.name, role: user.role, branch: user.branch, email: user.email, mfa: false, signedInAt };
}

export async function login(email: string, password: string) {
  const json = await apiFetch<{ user: any }>("/api/v1/auth/login", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }),
  });
  const session = sessionFromUser(json.user);
  setSession(session);
  await queryClient.invalidateQueries({ queryKey: STATE_KEY });
  return session;
}

export async function setup(name: string, email: string, password: string, role: string, branch: string) {
  const json = await apiFetch<{ user: any }>("/api/v1/auth/setup", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, email, password, role, branch }),
  });
  const session = sessionFromUser(json.user);
  setSession(session);
  await queryClient.invalidateQueries({ queryKey: STATE_KEY });
  return session;
}

export async function logout() {
  await fetch(`${API}/api/v1/auth/logout`, { method: "POST", credentials: "include" }).catch(() => null);
  setSession(null);
  queryClient.clear();
}

export async function fetchMe(): Promise<Session | null> {
  try {
    const json = await apiFetch<{ user: any; signedInAt: string }>("/api/v1/auth/me");
    const session = sessionFromUser(json.user, json.signedInAt);
    setSession(session);
    return session;
  } catch { setSession(null); return null; }
}

export async function fetchState() {
  return queryClient.invalidateQueries({ queryKey: STATE_KEY });
}

export async function fetchUsers() {
  return apiFetch<{ users: any[] }>("/api/v1/users").then(r => r.users);
}

export async function createUser(input: { name: string; email: string; password: string; role: string; branch: string }) {
  return apiFetch<{ user: any }>("/api/v1/users", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
  }).then(r => r.user);
}

export async function setUserStatus(id: string, status: "Active" | "Inactive") {
  return apiFetch<{ user: any }>(`/api/v1/users/${id}/status`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }),
  }).then(r => r.user);
}

export async function resetDB() {
  await apiFetch("/api/v1/admin/reset", { method: "POST" });
  await queryClient.invalidateQueries({ queryKey: STATE_KEY });
}

export async function fetchHealth() {
  return apiFetch<{ ok: boolean; database: string; version: number }>("/api/v1/health");
}

// ── permissions ───────────────────────────────────────────────────────────────
// GM/Executive: approve + export + override escalations only — NOT day-to-day operate
export function can(role: string, perm: "approve"|"admin"|"qa"|"sales"|"intake"|"production"|"maintenance"|"inventory"|"reports"|"export"|"override") {
  const r = role.toLowerCase();
  const isGM = r.includes('gm') || r.includes('executive');
  const isFinanceAdmin = r.includes('finance') || (r.includes('admin') && !isGM);

  // approve: Finance, GM, Executive, Admin — used for order approval, credit, escalations
  if (perm === 'approve') return isGM || isFinanceAdmin || r.includes('admin');
  // admin: Finance/Admin only — user management, settings, catalogue
  if (perm === 'admin') return isFinanceAdmin || r.includes('admin');
  // export: Finance, GM, Executive — CSV/PDF exports and restricted reports
  if (perm === 'export') return isGM || isFinanceAdmin;
  // override: GM/Executive only — QA hold override, escalation bypass
  if (perm === 'override') return isGM;
  // reports: everyone can view reports tab
  if (perm === 'reports') return true;

  // Operational permissions — GM/Executive are VIEW ONLY, not operators
  if (perm === 'qa') return r.includes('qa') || r.includes('production');
  if (perm === 'sales') return r.includes('sales');
  if (perm === 'intake') return r.includes('field') || r.includes('production') || r.includes('finance') || r.includes('admin');
  if (perm === 'production') return r.includes('production');
  if (perm === 'maintenance') return r.includes('maintenance') || r.includes('production');
  if (perm === 'inventory') return r.includes('inventory') || r.includes('production') || r.includes('sales');
  return false;
}

export function roleHome(role: string) {
  const r = role.toLowerCase();
  if (r.includes('field')) return '/intake';
  if (r.includes('qa')) return '/qa';
  if (r.includes('maintenance')) return '/maintenance';
  if (r.includes('inventory')) return '/inventory';
  if (r.includes('sales') || r.includes('branch manager')) return '/sales';
  if (r.includes('finance')) return '/sales';
  if (r.includes('production')) return '/dashboard';
  return '/dashboard';
}

export function canAccess(role: string, path: string) {
  const r = role.toLowerCase();
  if (r.includes('gm') || r.includes('executive')) return true;
  const rules: [string, string[]][] = [
    ['/dashboard', ['production','finance','admin']],
    ['/intake', ['field','finance','production','admin','gm','executive']],
    ['/production', ['production','qa','maintenance']],
    ['/qa', ['qa','production']],
    ['/inventory', ['inventory','production','sales']],
    ['/sales', ['sales','finance','inventory','admin']],
    ['/maintenance', ['maintenance','production']],
    ['/reports', ['production','qa','finance','sales','admin']],
    ['/notifications', ['field','production','qa','finance','sales','inventory','maintenance','admin']],
    ['/admin', ['finance','admin']],
  ];
  const rule = rules.find(([p]) => path === p || path.startsWith(p + '/'));
  if (!rule) return true;
  return rule[1].some(k => r.includes(k));
}

export function allowedNav(role: string) {
  const items = [
    { href: "/dashboard", label: "Dashboard", icon: "◫" },
    { href: "/intake", label: "Farmer Supply", icon: "⬒" },
    { href: "/production", label: "Production", icon: "⚙" },
    { href: "/qa", label: "QA & Traceability", icon: "✓" },
    { href: "/inventory", label: "Inventory", icon: "▤" },
    { href: "/sales", label: "Sales & Dispatch", icon: "➤" },
    { href: "/maintenance", label: "Maintenance", icon: "🔧" },
    { href: "/reports", label: "Reports & Docs", icon: "▥" },
    { href: "/notifications", label: "Notifications", icon: "🔔" },
    { href: "/admin", label: "Admin", icon: "◉" },
  ];
  return items.filter(i => canAccess(role, i.href));
}

// ── audit / notify / queueSync helpers ──────────────────────────────────────
export function addAudit(db: DB, action: string, entity: string, detail: string) {
  db.audit.unshift({ time: now(), user: db.session?.name || 'System', action, entity, detail });
}

export function notify(db: DB, type: Alert["type"], message: string, severity: Alert["severity"], sourceModule?: string) {
  db.alerts.unshift({ id: uid('A'), type, message, time: new Date().toISOString(), severity, sourceModule });
}

export function markAlertRead(db: DB, id: string) {
  const a = db.alerts.find(x => x.id === id);
  if (a && !a.readAt) a.readAt = new Date().toISOString();
}

export function archiveAlert(db: DB, id: string) {
  db.alerts = db.alerts.filter(x => x.id !== id);
}

export function queueSync(db: DB, type: string, summary: string, payload: unknown) {
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  db.syncQueue.unshift({ id: uid('SYNC'), type, summary, status: online ? 'Synced' : 'Pending Sync', createdAt: now(), payload });
}

export function fmtUGX(n: number) { return `UGX ${n.toLocaleString()}`; }
