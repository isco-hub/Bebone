# BebOne Web (Frontend)

Responsive Next.js frontend for the Beb Wine Company Limited operations platform (based on `BebOne_System_Design_Document.docx`).

## Stack
- Next.js 14 (App Router) + TypeScript
- Tailwind CSS
- PWA manifest (installable shell)
- Role-based demo navigation and workflows

## Implemented Modules (MVP UI)
- Login / role-based demo access
- Operations Dashboard (KPIs, alerts, production trend, branch performance, active batches, orders)
- CFSM Farmer Intake (delivery capture form, lot/payment status)
- Production & Batches (batch creation, progress/yield/status)
- QA & Traceability (lot trace forward/backward, hold/release actions)
- Inventory & Warehouse (stock by SKU/branch, FEFO/expiry status)
- Sales & Distribution (order capture, status tracking)
- Maintenance & OEE (work orders, line OEE snapshot)
- Reports (operational/compliance report catalog)
- Admin/Security (users/roles, system health, audit log)

## Run
```bash
npm install
npm run dev
```
Open http://localhost:3000

## Quality checks
```bash
npm run lint
npx tsc --noEmit
```

## Notes
- This is a frontend MVP with demo data in `src/lib/data.ts`.
- API integration points are designed to map to the SDD `/api/v1/*` endpoints (auth, intake, production, QA/trace, inventory, sales, maintenance, reports).
- For production: connect Django/DRF backend, enable real auth/MFA, offline sync queue, and MoMo/SMS integrations.
