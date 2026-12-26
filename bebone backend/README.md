# BebOne API (Backend)

NestJS 12 REST API for the Beb Wine Company Limited operations platform. See the [root README](../../README.md) for the full system overview.

## Stack

- NestJS 12 + TypeScript + Express (cookie parser, CORS with credentials)
- PostgreSQL via `@nestjs/typeorm` (`typeorm`, `pg`)
- Vitest 4 + oxlint

## Configuration

Create `.env` in this directory (git-ignored):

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

`PORT` defaults to `4002`. `CORS_ORIGIN` accepts a comma-separated list of origins, or defaults to any `http://localhost:<port>`. TypeORM `synchronize` is enabled when `NODE_ENV !== 'production'`.

## Run

```bash
npm install
npm run start        # development
npm run start:dev    # watch mode
npm run start:prod   # production (requires compiled dist/)
```

Create the first administrator via `POST /api/v1/auth/setup` (or `/setup` on the frontend); this endpoint returns 409 once any user exists.

## Data model

`src/db/entities.ts` defines three tables:

- `app_state` — single row (`id = 1`) holding the operational state as a JSON text blob plus optimistic `version` and `updated_at`.
- `users` — UUID, name, unique email, `password_hash`, role, branch, status, `created_at`.
- `sessions` — access `token`, `user_id`, `created_at`, `expires_at`, `refresh_token`, `refresh_expires_at`.

`src/schema.ts` defines the state shape (`DB`) and `emptyDB()` defaults (products, production lines, vehicles, settings). `src/types.ts` defines domain interfaces and roles; `src/permissions.ts` enforces per-role writable state keys (`allowedStateKeys`, `checkStateMutation`), append-only audit entries, and payout approval rules.

## Endpoints (`/api/v1`)

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/auth/setup` | First admin only (409 if users exist) |
| `POST` | `/auth/login`, `/auth/refresh`, `/auth/logout` | Cookie sessions (`bebone_session`, `bebone_refresh`) |
| `GET` | `/auth/me` | Authenticated user |
| `GET`, `PUT` | `/state` | Read/version-checked role-validated state mutation |
| `GET`, `POST` | `/users` | List/create users (admin roles) |
| `PATCH` | `/users/:id/status` | Activate/deactivate user (admin roles) |
| `POST` | `/admin/reset` | Reset state to defaults, keep users (admin roles) |
| `GET` | `/health` | `{ ok, database, version }` |

Passwords are hashed with `scryptSync` (`salt:hash`) and compared with `timingSafeEqual`. Access cookies expire after 15 minutes; refresh cookies after 7 days and are rotated on refresh.

## Quality checks

```bash
npm test             # unit tests (Vitest)
npm run test:e2e     # e2e tests (requires PostgreSQL)
npm run lint         # oxlint --type-aware
npm run format       # prettier
npm run build        # nest build
```
