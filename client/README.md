# DosaClick Client

React + Vite dashboard integrated with the DosaClick Express + MongoDB backend (`../server`).

## Setup

```bash
cd client
npm install
Copy-Item .env.example .env   # PowerShell (or: cp .env.example .env)
```

### Run against the backend (default)

1. Start the backend server from `../server` (see [`../server/README.md`](../server/README.md)).
2. Configure `client/.env`:

```env
VITE_USE_MOCK=false
VITE_API_URL=http://127.0.0.1:4000/api
```

3. Start the Vite dev server:

```bash
npm run dev
```

Open `http://127.0.0.1:3001`. Unauthenticated visitors are redirected to `/login`.

- Access tokens are kept **in memory only** (`src/api/tokenStore.js`).
- Refresh tokens rotate via `POST /api/auth/refresh` on page reload or `401`.
- Logout calls `POST /api/auth/logout` to revoke the refresh token server-side.
- All wallet balances, debits, refunds, and service history come strictly from the server.
- Service submissions call `POST /api/services/:serviceId` with a fresh `Idempotency-Key` per submit and surface clear errors for `402` (insufficient balance), `403` (NIMC licence or role), `422` (validation), and `502` (provider failure with automatic refund).
- The Wallet page displays server balance and ledger entries; Fund Wallet stays a placeholder until a payment provider is selected.
- The History page reads `GET /api/services/history` and renders masked inputs only.

### Pure-frontend demo mode (dev only)

For local UI demos without a running backend, set `VITE_USE_MOCK=true` in `client/.env`:

```env
VITE_USE_MOCK=true
```

> **Production safeguard:** `npm run build` (`vite build` in production mode) intentionally fails if `VITE_USE_MOCK=true` is set in `.env` or the shell environment. Set `VITE_USE_MOCK=false` and configure `VITE_API_URL` for production builds.

### Service catalogue and NIMC availability

The sidebar, dashboard quick actions, route table, and service search are generated from `src/config/services.js`.

- Per-service availability comes from the backend (`GET /api/services`, controlled by `ENABLED_NIMC_SERVICES` on the server).
- NIMC services that the server does not list stay locked with a "Requires NIMC licence" badge; routes redirect to a notice page and no API requests are sent for them.
- NIN Personalization, NIN Validation, and IPE Clearance all open the reusable bulk-job page with service-specific inputs, result columns, and masked CSV export. Each stays locked with "Requires NIMC licence" unless its exact service id is in the server's `ENABLED_NIMC_SERVICES` list.
  - NIN Personalization accepts 6–30 character tracking IDs.
  - NIN Validation accepts 11-digit NINs and exports success, failed, or all jobs.
  - IPE Clearance accepts 15-character letters/numbers and provides an audited "Copy successful" action for the owner's completed rows.
- Verify NIN with Phone Number (`nimc-nin-phone-verification`) is a regular manual service page under Verification → NIN Verification. It collects an 11-digit NIN and a Nigerian phone number, costs NGN 500, and still stays locked with "Requires NIMC licence" unless its exact id is listed in the server's `ENABLED_NIMC_SERVICES`.
- Server roles are `user`, `staff`, and `admin`.

## Scripts

```bash
npm run dev      # start Vite dev server on port 3001
npm test         # run Vitest unit/component tests
npm run lint     # run ESLint
npm run build    # production build (fails if VITE_USE_MOCK=true)
npm run preview  # preview production build
```

## Notes

- `.env` files are ignored by git; only `.env.example` is committed.
- End-to-end integration smoke script lives in `../server/scripts/smoke.mjs` (`npm run smoke` from `server/`).
- Removed modules and follow-up notes are in [`TODO.md`](./TODO.md).
