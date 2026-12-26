# BebOne Web (Frontend)

Responsive Next.js 14 frontend for the Beb Wine Company Limited operations platform. See the [root README](../../README.md) for the full system overview.

## Stack

- Next.js 14 (App Router) + React 18 + TypeScript
- Tailwind CSS
- TanStack Query (server state, optimistic updates, conflict retry)
- PWA manifest (installable shell)

## Routes

Public: `/` (landing), `/login`, `/setup` (first admin).

Authenticated (role-guarded via `RouteGuard`): `/dashboard`, `/intake`, `/production`, `/qa`, `/inventory`, `/sales`, `/maintenance`, `/reports`, `/notifications`, `/admin`.

## Data & authentication

All operational data comes from the NestJS API (`NEXT_PUBLIC_API_URL`, default `http://localhost:4002` in `.env.local`), not local demo files. `src/lib/store.ts` provides `useDB()` with optimistic `PUT /api/v1/state` updates, 409 conflict retries, 401 refresh handling, and client-side RBAC helpers (`can`, `canAccess`, `roleHome`, `allowedNav`). Domain types and defaults live in `src/lib/schema.ts` and `src/lib/types.ts`; reporting and production calculations live in `src/lib/reports.ts` and `src/lib/production.ts`.

## Run

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Quality checks

```bash
npm run lint
npx tsc --noEmit
npm run build
```
