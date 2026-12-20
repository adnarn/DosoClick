# DosaClick Client

Standalone React + Vite dashboard shell for DosaClick.

## Setup

```bash
cd client
npm install
```

### Run with mock data (no backend)

Copy the example environment file to `.env` (for example `Copy-Item .env.example .env` in PowerShell), then set:

```env
VITE_USE_MOCK=true
```

Start the dev server:

```bash
npm run dev
```

Open the printed local URL, for example `http://localhost:3000`. In mock mode you can log in with **any email and any password**; the app uses obviously fake demo data and does not contact a backend. For example, use `demo@dosaclick.local` / `demo1234`.

### Run against a real backend

In `client/.env`, set:

```env
VITE_USE_MOCK=false
VITE_API_URL=https://your-api.example.com/api
VITE_SOCKET_URL=https://your-api.example.com
```

When `VITE_API_URL` is unset and mock mode is off, API calls fail with a clear configuration message. There is no built-in third-party fallback URL.

## Scripts

```bash
npm run dev      # start Vite dev server
npm test         # run Vitest (19 tests)
npm run build    # production build
npm run preview  # preview production build
```

## Notes

- `.env` files are ignored by git; only `.env.example` is committed.
- Removed modules and follow-up notes are in [`TODO.md`](./TODO.md).
