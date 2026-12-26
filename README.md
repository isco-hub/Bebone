# BebOne

Full-stack operations platform for **Beb Wine Company Limited**, built from `BebOne_System_Design_Document.docx`. It covers farmer intake, production, QA/traceability, inventory, sales and distribution, maintenance/OEE, notifications, reporting, and administration.

## Architecture

- **`bebone backend/`** — NestJS 12 REST API (`bebone-api`), PostgreSQL via TypeORM, cookie-based sessions.
- **`bebone frontend/`** — Next.js 14 App Router web app (`bebone-web`), TypeScript + Tailwind CSS, TanStack Query.

Operational data lives in a single JSON document in the `app_state` table, guarded by an optimistic `version` column. Each `PUT /api/v1/state` is validated against the caller's role allow-list (`checkStateMutation`) and applied conditionally (`WHERE id = 1 AND version = $2`), returning `409` when another device has written first. The frontend merges optimistic updates onto the last known server base, rolls back on failure, and retries conflicts.

Users, password hashes (`scrypt`), and sessions (`bebone_session` / `bebone_refresh` httpOnly cookies) are stored in separate PostgreSQL tables. Access tokens expire after 15 minutes and refresh tokens after 7 days (rotated on refresh).

## Modules

| Area | Capabilities |
| --- | --- |
| Setup & Auth | First-admin `/setup`, login, refresh, logout, `/me`, role-guarded navigation |
| Farmer Intake | Deliveries, grading, lots, mobile-money payouts with approval workflow |
| Production | Batches, lines, shifts, yields, downtime events, OEE |
| QA & Traceability | QC tests, hold/release records, forward/backward lot trace |
| Inventory | Stock by SKU/branch, FEFO/expiry, raw materials, transfers, adjustments |
| Sales & Distribution | Customers, product catalogue, orders, dispatches, POD, vehicles, returns |
| Maintenance | Work orders, spare parts and movements, preventive maintenance schedule |
| Notifications & Reports | Alerts, audit trail, sync queue, 9 operational/compliance reports with CSV/print |

Roles defined in `bebone backend/src/types.ts`: `GM`, `Admin`, `Finance/Admin`, `Production Manager`, `QA Officer`, `Inventory Manager`, `Sales/Branch Manager`, `Field Officer`, `Maintenance Tech`. Admin roles have full state, user management, and reset access; other roles are restricted by `allowedStateKeys()` in `bebone backend/src/permissions.ts`, with an append-only audit log and payout approval rules enforced server-side.

## Prerequisites

- Node.js 20+ and npm
- PostgreSQL (database `bebone` by default)

## Getting started

### 1. Database

Create a PostgreSQL role and database matching your configuration, for example:

```sql
CREATE USER bebone WITH PASSWORD 'bebone';
CREATE DATABASE bebone OWNER bebone;
```

Tables are created automatically by TypeORM when `NODE_ENV !== 'production'` (`synchronize: true`). On startup the API seeds `app_state` with default products, production lines, vehicles, and settings.

### 2. Backend

```bash
cd "bebone backend"
npm install
```

Create `.env`:

```env
DB_HOST=localhost
DB_PORT=5432
DB_USER=bebone
DB_PASS=bebone
DB_NAME=bebone
DB_SSL=false
PORT=4002
NODE_ENV=development
CORS_ORIGIN=http://localhost:3000
```

```bash
npm run start:dev
```

API runs at `http://localhost:4002`. Visit `http://localhost:3000/setup` to create the first `GM / Executive` account (available only while no users exist).

### 3. Frontend

```bash
cd "bebone frontend"
npm install
```

Create `.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:4002
```

```bash
npm run dev
```

Open `http://localhost:3000`.

## API endpoints

All endpoints are prefixed with `/api/v1`:

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/auth/setup` | Create first admin (409 if users already exist) |
| `POST` | `/auth/login`, `/auth/refresh`, `/auth/logout` | Session management |
| `GET` | `/auth/me` | Current session user |
| `GET`, `PUT` | `/state` | Read/mutate operational state (version-checked, role-checked) |
| `GET`, `POST` | `/users` | List/create users (admin only) |
| `PATCH` | `/users/:id/status` | Activate/deactivate user (admin only) |
| `POST` | `/admin/reset` | Reset operational state to defaults, keeping users (admin only) |
| `GET` | `/health` | API and database health |

## Quality checks

```bash
# backend
cd "bebone backend"
npm test
npm run test:e2e
npm run lint
npm run build

# frontend
cd "bebone frontend"
npm run lint
npx tsc --noEmit
npm run build
```

## Notes

- `BebOne_System_Design_Document.docx` at the repository root is the source system design document.
- `bebone frontend/backend/` is a stale copy of an older backend revision; `bebone-api/` holds stale compiled output. The authoritative backend is `bebone backend/`.
- SQLite files under `*/data/` are leftovers from an earlier design and are not used by the current PostgreSQL implementation.
