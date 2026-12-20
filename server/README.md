# DosaClick Server

Node.js + Express + MongoDB backend for DosaClick.

- Hashed passwords (bcrypt), JWT access + refresh tokens with rotation/revocation, roles `user`, `staff`, `admin`
- Rate limiting, Helmet security headers, Zod request validation, small CORS allowlist
- Append-only wallet ledger with MongoDB transactions and idempotency keys
- Server-authoritative service catalogue; NIMC services gated by `ENABLE_NIMC_SERVICES`
- Provider adapter interface with mock and unconfigured adapters (no real provider keys/URLs)
- Data protection: masked NIN/BVN/phone, salted HMAC-SHA256 hashes for duplicate detection, redacted logs, audit trail
- Signed, idempotent wallet-funding webhook (placeholder provider)

## Requirements

- Node.js 20+
- MongoDB running as a replica set (transactions require a replica set; a single-node replica set is fine for local development)

## Setup

```bash
cd server
npm install
cp .env.example .env
# replace the placeholder secrets in .env with long random values
npm run dev
```

The server listens on `127.0.0.1:4000` by default. `GET /health` returns `{ "status": "ok" }`.

## Environment variables

All configuration comes from environment variables. `.env` is gitignored; only placeholder values belong in `.env.example`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development`, `test`, or `production` |
| `HOST` / `PORT` | `127.0.0.1` / `4000` | Listen address |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/dosaclick` | Mongo connection string (replica set) |
| `MONGODB_DB_NAME` | from URI | Optional database name override |
| `JWT_ACCESS_SECRET` | required (32+ chars) | Access token signing secret |
| `JWT_REFRESH_SECRET` | required (32+ chars) | Refresh token signing secret |
| `ACCESS_TOKEN_TTL` / `REFRESH_TOKEN_TTL` | `15m` / `7d` | Token lifetimes |
| `IDENTIFIER_HASH_SECRET` | required (32+ chars) | Salt/pepper for NIN/BVN/phone duplicate-detection hashes |
| `WALLET_FUNDING_WEBHOOK_SECRET` | required (32+ chars) | HMAC secret for webhook signature verification |
| `ENABLE_NIMC_SERVICES` | `false` | NIMC requests return 403 unless `true` |
| `PROVIDER_MODE` | `mock` | `mock` adapter or `unconfigured` adapter (fails clearly) |
| `BCRYPT_ROUNDS` | `12` | Password hashing cost |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_MAX` | `900000`, `300`, `20` | Rate limits |
| `CORS_ORIGINS` | empty | Comma-separated allowed origins |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error`, `silent` |

Provider placeholders (`*_PROVIDER_BASE_URL`, `*_PROVIDER_API_KEY`) exist only in `.env.example` and are read from `process.env`; no real adapters or credentials are included yet.

## API

All JSON responses include `success`. Errors use:

```json
{ "success": false, "error": { "code": "ERROR_CODE", "message": "Human readable message" } }
```

Validation errors add `error.details.fields`.

### Auth

| Method | Path | Auth | Body |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | public | `{ email, password, name }` — always creates role `user`; extra fields such as `role` are rejected |
| `POST` | `/api/auth/login` | public | `{ email, password }` |
| `POST` | `/api/auth/refresh` | public | `{ refreshToken }` — rotates the refresh token; old token is revoked |
| `POST` | `/api/auth/logout` | Bearer | `{ refreshToken }` |
| `GET` | `/api/auth/me` | Bearer | — |
| `POST` | `/api/auth/users` | Bearer + admin | `{ email, password, name, role }` (`user`, `staff`, `admin`) |

Register/login/refresh return `{ user, tokenType, accessToken, refreshToken, expiresIn }`. Passwords are stored as bcrypt hashes; refresh tokens are stored hashed with a `jti` and revoked on rotation/logout.

### Wallet

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/wallet` | Bearer | Balance (`{ balance, currency, updatedAt }`) |
| `GET` | `/api/wallet/transactions?limit=50` | Bearer | Append-only ledger entries for the current user |
| `GET` | `/api/audit-logs?limit=50&action=...` | Bearer + admin | Audit log listing |

### Services

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/services` | Bearer | Sanitized server catalogue (no provider details) |
| `GET` | `/api/services/history?limit=50` | Bearer | Current user's service request history (masked inputs only) |
| `POST` | `/api/services/:serviceId` | Bearer | Run a service request |

`POST /api/services/:serviceId` requires:

- Header `Idempotency-Key`: 1–128 chars (`A-Z a-z 0-9 . _ : -`), required on every service request/debit
- Body `{ "inputs": { ... } }`

The server reads price, `enabled`, role requirements, and input schema only from `src/config/catalogue.js`; any `price`/`amount` fields in the request body are ignored. For `nimc-*` services, the endpoint returns `403 NIMC_LICENCE_REQUIRED` unless `ENABLE_NIMC_SERVICES=true` (no debit or provider call happens).

Success response (`200`):

```json
{
  "success": true,
  "requestId": "...",
  "serviceId": "nin-verification",
  "serviceName": "NIN Verification",
  "status": "completed",
  "amount": 1000,
  "currency": "NGN",
  "balance": 4000,
  "reference": "MOCK-NIN-0001",
  "maskedInputs": { "nin": "12*******01" },
  "result": { "mock": true, "title": "Mock NIN verification result", "details": [] }
}
```

Replaying the same `Idempotency-Key` returns the stored result with `idempotentReplay: true`, without a second debit or provider call. A concurrent in-progress duplicate returns `409 REQUEST_IN_PROGRESS`.

#### Ledger, transactions and refunds

- `wallets` holds the atomically updated balance; `transactions` is append-only with `type: "credit" | "debit"`, `reason`, `balanceBefore`, `balanceAfter`, and a unique `{ userId, idempotencyKey }` index.
- Service reservation runs in a MongoDB transaction: it inserts the `service_requests` document, conditionally debits the wallet (`balance >= amount`), appends the debit ledger entry, and writes an audit log together.
- If the provider fails, a second transaction marks the request `refunded`, appends a `credit` ledger entry with `reason: "refund"` and idempotency key `refund:<requestId>`, restores the balance, and writes a `service.refunded` audit log. The API returns `502` with `refunded: true` and `refundReference`; replaying the same key returns the same refunded state without another debit/refund.
- Errors: `402 INSUFFICIENT_BALANCE`, `403 FORBIDDEN` / `SERVICE_DISABLED` / `NIMC_LICENCE_REQUIRED`, `422 VALIDATION_ERROR`, `404 SERVICE_NOT_FOUND`, `502 PROVIDER_FAILED` (with automatic refund).

### Wallet funding webhook (placeholder provider)

`POST /api/webhooks/wallet-funding`

- Header `x-webhook-signature: sha256=<hex>` = HMAC-SHA256 of the raw request body using `WALLET_FUNDING_WEBHOOK_SECRET`
- Body:

```json
{
  "eventId": "evt_123",
  "type": "wallet.funding.succeeded",
  "data": {
    "userId": "<24-hex user id>",
    "amount": 5000,
    "currency": "NGN",
    "reference": "FUND-123"
  }
}
```

The event is stored in `webhook_events` with a unique `eventId` and credited in the same MongoDB transaction with ledger idempotency key `webhook:<eventId>`. Replays return `200` with `duplicate: true` and are not credited again. Invalid signatures return `401 INVALID_SIGNATURE`; invalid payloads `400`; unknown users `404`.

## Data protection

- Nothing in the persistence layer stores raw NIN, BVN, or phone numbers. Service requests store:
  - `inputs` in masked form in `maskedInputs` (e.g. `12*******01`)
  - `sensitiveHashes` — deterministic HMAC-SHA256 using `IDENTIFIER_HASH_SECRET`, used for duplicate detection
  - `providerReference` — provider transaction/reference id, plus the sanitized mock result
- Provider results are defensively sanitized before storage/response; raw identifiers are replaced with masked values.
- Logs use a JSON logger that redacts sensitive keys (`password`, `token`, `authorization`, `signature`, `nin`, `bvn`, `phone`, etc.) and masks 11-digit identifiers/Nigerian phone numbers inside strings. Request logs contain only method, path, status, duration, and user id.
- `audit_logs` is append-only and records actor, role, action, resource, amount/status, and redacted metadata for registrations, logins, user creation, service requests, refunds, completions, and wallet credits.

## Provider adapters

`src/providers/` mirrors the client provider interface (`verifyNin`, `verifyBvn`, `verifyPhone`, `checkResult`, `verifyCertificate`, `verifyToken`, `checkAdmissionStatus`, `getAdmissionLetter`, `uploadResult`, `purchaseData`, `ninPersonalization`, `ninValidation`, `modValidation`, `ipeClearance`, `placeholder`).

- `PROVIDER_MODE=mock` uses the mock adapter, which returns clearly fake results (`mock: true`, "Mock result only...") with masked identifiers.
- `PROVIDER_MODE=unconfigured` uses the unconfigured adapter, which throws a clear `PROVIDER_NOT_CONFIGURED` error (leading to an automatic refund).
- Real adapters should read credentials only from environment variables and implement the same interface via `createProviderAdapter`.

## Tests & Smoke Script

```bash
npm test    # run Vitest integration/security tests
npm run smoke   # end-to-end smoke test: server (test mode) + client API layer
```

`npm run smoke` starts the Express server in test mode with an in-memory MongoDB replica set, loads `../client/src/api/client.js`, and verifies:

1. Register (`POST /api/auth/register`)
2. Login (`POST /api/auth/login`) with access token stored in memory
3. Fund wallet via signed test webhook (`POST /api/webhooks/wallet-funding`)
4. Run a mock NIN verification (`POST /api/services/nin-verification`) with `Idempotency-Key`
5. Confirm balance dropped once and history has exactly one entry (masked NIN only)
6. Replay the same `Idempotency-Key` and confirm no second debit
7. Rotate refresh token and revoke it via `POST /api/auth/logout`

Tests spin up an in-memory MongoDB replica set (`mongodb-memory-server`) so MongoDB transactions are exercised for real. Coverage includes:

- `test/auth.test.js` — registration/login, hashing, JWT access/refresh rotation, admin-only user creation, role guards, helmet headers, rate limiting
- `test/services.test.js` — server-side pricing, masking/hashes/raw-data absence, audit logs, validation, insufficient balance, sequential and concurrent double-debit prevention, automatic refunds and replay safety, NIMC flag gating, catalogue role guards
- `test/webhooks.test.js` — signature verification, idempotent crediting/replay, invalid payload/user handling
- `test/security.test.js` — masking, salted hashes, log redaction, adapter interface, env validation, `.env.example` placeholder safety
