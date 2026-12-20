# DosaClick Client

Standalone React + Vite dashboard shell for DosaClick.

## Setup

```bash
cd client
npm install
```

### Preview the dashboard (login temporarily disabled)

No login is required right now. Mock mode is enabled by default, so you can start the dev server directly:

```bash
npm run dev
```

Open the printed local URL, for example `http://localhost:3001`. The dashboard opens immediately using a demo superadmin preview user and obviously fake sample data; `/login` and `/forgot-password` redirect to the dashboard. The login page files are kept for when the auth backend is added later. (DosaClick uses port 3001 so it does not collide with other local dev servers on port 3000.)

To use a `.env` file, copy `.env.example` to `.env` (for example `Copy-Item .env.example .env` in PowerShell). Keep `VITE_USE_MOCK=true` for preview data.

### Run against a real backend (later)

In `client/.env`, set:

```env
VITE_USE_MOCK=false
VITE_API_URL=https://your-api.example.com/api
VITE_SOCKET_URL=https://your-api.example.com
```

When `VITE_API_URL` is unset and mock mode is off, API calls fail with a clear configuration message. There is no built-in third-party fallback URL.

### Service catalogue and NIMC flag

The sidebar, dashboard quick actions, route table, and service search are all generated from `src/config/services.js`.

- `VITE_ENABLE_NIMC_SERVICES=false` (default): NIMC Services appear disabled with a "Requires NIMC licence" badge, their routes redirect to a notice page, and no API requests are made for them.
- Provider settings are placeholders in `client/.env.example`; the mock adapter is used when `VITE_USE_MOCK=true`, and no real provider keys or URLs are included in the code.

## Scripts

```bash
npm run dev      # start Vite dev server
npm test         # run Vitest (52 tests)
npm run build    # production build
npm run preview  # preview production build
```

## Notes

- `.env` files are ignored by git; only `.env.example` is committed.
- Removed modules and follow-up notes are in [`TODO.md`](./TODO.md).
