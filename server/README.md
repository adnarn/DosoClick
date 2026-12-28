# DosaClick Server

Node.js + Express + MongoDB backend for DosaClick.

- Hashed passwords (bcrypt), JWT access + refresh tokens with rotation/revocation, roles `user`, `staff`, `admin`
- Email verification, forgot/reset password, change-password (single-use hashed expiring tokens; branded HTML/text emails via console or Resend)
- Refresh token as httpOnly Secure SameSite cookie; rotation + reuse detection revokes the whole family
- Account lockout after 5 failed attempts (15 minutes), suspended users cannot log in, generic error messages
- Rate limiting, Helmet security headers, Zod request validation, small CORS allowlist
- Append-only wallet ledger with MongoDB transactions and idempotency keys
- Server-authoritative service catalogue; per-service NIMC availability via `ENABLED_NIMC_SERVICES`
- Manual fulfilment: staff claim/complete/reject queue, admin reassign, wallet adjustments with reason
- Provider adapter interface with mock and unconfigured adapters (no real provider keys/URLs)
- Data protection: masked NIN/BVN/phone, salted HMAC-SHA256 hashes, redacted logs, audit trail
- Monnify reserved wallet accounts and signed, verified, idempotent wallet funding
- Admin API: create staff/admin, list/search users, suspend/reactivate, change role (last-admin protection), reset passwords, adjust wallet, refund service requests, set service prices/enabled flags — every action audited

## Requirements

- Node.js 20+
- MongoDB running as a replica set (transactions require a replica set; a single-node replica set is fine for local development)

## Setup

```bash
cd server
npm install
cp .env.example .env
# replace the placeholder secrets in .env with long random values (32+ chars)
npm run dev
```

The server listens on `127.0.0.1:4000` by default. `GET /health` returns `{ "status": "ok" }`.

`npm run dev` runs the server with Nodemon and restarts it automatically when files in `server/src` or `shared` change. Use `npm start` for a plain, non-watching Node process.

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
| `FIELD_ENCRYPTION_KEY` | required in production | Exactly 32 UTF-8 bytes; dedicated AES-256-GCM key for sensitive service fields (never reuse `IDENTIFIER_HASH_SECRET`) |
| `MONNIFY_API_KEY` / `MONNIFY_SECRET_KEY` / `MONNIFY_CONTRACT_CODE` | optional; configure together | Monnify API credentials and contract |
| `MONNIFY_BASE_URL` | `https://sandbox.monnify.com` | Monnify sandbox or live API host |
| `FUNDING_FEE_NAIRA` | `0` | Fixed fee deducted from each verified wallet funding transaction |
| `EMAIL_PROVIDER` | `console` | `console` or `resend`; production requires `resend` |
| `RESEND_API_KEY` | required for Resend | Resend API key (never print or commit real keys) |
| `EMAIL_FROM` | required for Resend | Verified sender, e.g. `DosaClick <no-reply@example.com>` |
| `APP_URL` | required for Resend | Public client URL used to build verification and reset links |
| `ENABLED_NIMC_SERVICES` | empty | Comma-separated NIMC service ids enabled on this server (empty = all NIMC services locked; unlisted NIMC services return 403 with no debit). Ids: `nimc-nin-personalization`, `nimc-nin-validation`, `nimc-mod-validation`, `nimc-nin-phone-verification`, `nimc-ipe-clearance`. Bulk-capable ids: `nimc-nin-personalization`, `nimc-nin-validation`, `nimc-ipe-clearance` |
| `PROVIDER_MODE` | `mock` | `mock` adapter or `unconfigured` adapter (fails clearly) |
| `BCRYPT_ROUNDS` | `12` | Password hashing cost |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_MAX` | `900000`, `300`, `20` | Rate limits |
| `CORS_ORIGINS` | empty | Comma-separated allowed origins |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error`, `silent` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | required for seed | Used by `scripts/seedAdmin.js` |

Provider placeholders (`*_PROVIDER_BASE_URL`, `*_PROVIDER_API_KEY`) exist only in `.env.example` and are read from `process.env`; no real adapters or credentials are included yet.

## Deploying to Fly.io

The repository root contains `fly.toml` and `server/Dockerfile` (Fly build context is the repository root so the server can import `shared/`).

1. Use a managed MongoDB replica set (MongoDB Atlas works; transactions/ledger operations require a replica set). In Atlas Network Access, allow your Fly app to connect, and use a database user with read/write access. Put the connection string in `MONGODB_URI` as a Fly secret.
2. Create the app and uploads volume (use the same region as `primary_region` in `fly.toml`, or change it):

   ```bash
   fly apps create dosaclick-api
   fly volumes create dosaclick_uploads --region fra --size 1
   ```

   If the app name is already taken, choose another name and update `app` in `fly.toml`.

3. Set required production secrets from the repository root. Generate your own values; never commit them:

   ```bash
   fly secrets set \
     MONGODB_URI="mongodb+srv://USER:PASSWORD@cluster.example.mongodb.net/dosaclick?retryWrites=true&w=majority" \
     JWT_ACCESS_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")" \
     JWT_REFRESH_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")" \
     IDENTIFIER_HASH_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")" \
     FIELD_ENCRYPTION_KEY="$(node -e "console.log(require('crypto').randomBytes(16).toString('hex'))")" \
     RESEND_API_KEY="re_your_resend_api_key" \
     EMAIL_FROM="DosaClick <no-reply@your-verified-domain>" \
     APP_URL="https://your-frontend-domain" \
     CORS_ORIGINS="https://your-frontend-domain"
   ```

   `FIELD_ENCRYPTION_KEY` must be exactly 32 bytes (`randomBytes(16).toString("hex")` produces 32 ASCII characters). Add `MONGODB_DB_NAME` only if your connection string does not include the database name. If enabling Monnify, set `MONNIFY_API_KEY`, `MONNIFY_SECRET_KEY`, and `MONNIFY_CONTRACT_CODE` together; keep `MONNIFY_BASE_URL` as the sandbox or live Monnify host.

   On PowerShell, generate secrets with:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"
   ```

4. Point the client at the Fly API by building it with `VITE_API_URL=https://<your-fly-app>.fly.dev/api`. `CORS_ORIGINS` must list the exact frontend origin(s), and `APP_URL` is used in email links. The API always runs `NODE_ENV=production` with Resend email, HTTPS-only `Secure; SameSite=None` refresh cookies, and `TRUST_PROXY=1` so rate limiting sees the real client IP behind Fly's proxy.

5. Deploy from the repository root and verify:

   ```bash
   fly deploy
   fly status
   fly logs
   curl https://<your-fly-app>.fly.dev/health
   ```

The app writes uploaded files under `/data/uploads` on the `dosaclick_uploads` volume, so uploads survive restarts and deploys. Keep the app at a single machine (`fly scale count 1`); local disk uploads are not shared across multiple machines.

## Seed script

```bash
ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD=AdminPassword123! node scripts/seedAdmin.js
```

Creates the first admin user from `ADMIN_EMAIL`/`ADMIN_PASSWORD`. Refuses to run if an admin already exists. The admin user is created with `emailVerified: true` and `status: "active"`.

To create or reset both a verified admin and a verified regular user (useful for testing a deployment), set these environment variables and run:

```bash
ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD=AdminPassword123! \
USER_EMAIL=user@example.com USER_PASSWORD=UserPassword123! \
node scripts/seedAccounts.js
```

Both accounts are created or updated with `emailVerified: true` and `status: "active"`. Passwords are hashed, and no credentials are printed. Never commit the values.

## API

All JSON responses include `success`. Errors use:

```json
{ "success": false, "error": { "code": "ERROR_CODE", "message": "Human readable message" } }
```

Validation errors add `error.details.fields`.

### Auth

| Method | Path | Auth | Body |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | public | `{ email, password, name, phone? }` — always creates role `user`; extra fields such as `role`/`status`/`balance` are ignored |
| `POST` | `/api/auth/login` | public | `{ email, password }` |
| `POST` | `/api/auth/refresh` | public | (cookie `refreshToken` or body) — rotates the refresh token; old token is revoked |
| `POST` | `/api/auth/logout` | Bearer | (cookie `refreshToken`) — revokes the refresh token |
| `GET` | `/api/auth/me` | Bearer | — |
| `POST` | `/api/auth/change-password` | Bearer | `{ currentPassword, newPassword }` |
| `POST` | `/api/auth/verify-email` | public | `{ token }` |
| `POST` | `/api/auth/resend-verification` | Bearer | — |
| `POST` | `/api/auth/forgot-password` | public | `{ email }` — always returns success to prevent enumeration |
| `POST` | `/api/auth/reset-password` | public | `{ token, password }` |
| `POST` | `/api/auth/users` | Bearer + admin | `{ email, password, name, phone?, role, status }` |

Register/login/refresh return `{ user, tokenType, accessToken, expiresIn }`. The refresh token is set as an httpOnly Secure SameSite cookie (not returned in the body). Passwords are stored as bcrypt hashes; refresh tokens are stored hashed with a `jti`, `familyId`, and revoked on rotation/logout. Reuse of a revoked refresh token revokes the whole token family.

Lockout: 5 failed attempts lock the account for 15 minutes. Generic `INVALID_CREDENTIALS` responses are returned for missing users, wrong passwords, locked accounts, and suspended accounts to prevent enumeration.

### Admin

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/admin/users` | Bearer + admin | Create a staff or admin account |
| `GET` | `/api/admin/users` | Bearer + admin | List/search users (`?search`, `?role`, `?status`, `?limit`) |
| `GET` | `/api/admin/users/:id` | Bearer + admin | Get a single user |
| `POST` | `/api/admin/users/:id/status` | Bearer + admin | Suspend or reactivate (`{ status: "active"\|"suspended" }`) |
| `POST` | `/api/admin/users/:id/role` | Bearer + admin | Change role (`{ role }`) — cannot demote/suspend the last admin |
| `POST` | `/api/admin/users/:id/password` | Bearer + admin | Reset a user's password (`{ password }`) |
| `POST` | `/api/admin/users/:id/wallet` | Bearer + admin | Credit or debit a wallet with a mandatory reason (`{ amount, type, reason }`) |
| `POST` | `/api/admin/service-requests/:id/refund` | Bearer + admin | Refund a service request (`{ reason }`) |
| `POST` | `/api/admin/services/:serviceId` | Bearer + admin | Set service price/enabled flag (`{ price, enabled? }`) |

Every admin action writes an audit log entry with actor, target, before, and after.

### Staff (manual fulfilment)

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/staff/queue` | Bearer + staff/admin | List pending/manual requests (`?mine=true`, `?status=...`) |
| `GET` | `/api/staff/queue/:id/inputs` | Bearer + assigned staff/admin | Decrypt sensitive inputs for a claimed request; each field decryption is audited |
| `POST` | `/api/staff/queue/:id/claim` | Bearer + staff/admin | Atomically claim a pending request (one staff only) |
| `POST` | `/api/staff/queue/:id/complete` | Bearer + staff/admin | Complete with result or file reference |
| `POST` | `/api/staff/queue/:id/reject` | Bearer + staff/admin | Reject with reason (auto-refunds the wallet) |
| `POST` | `/api/staff/queue/:id/reassign` | Bearer + admin | Reassign to another staff |

Staff see masked inputs only. Claims are atomic via MongoDB `findOneAndUpdate` on `{ status: "pending", claimedBy: null }`.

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

The server reads price, `enabled`, role requirements, and input schema only from `src/config/catalogue.js`; any `price`/`amount` fields in the request body are ignored. Services flagged `manual: true` skip provider execution and remain `pending` for staff fulfilment. For `nimc-*` services, the endpoint returns `403 NIMC_LICENCE_REQUIRED` unless that exact service id is listed in `ENABLED_NIMC_SERVICES` (no debit or provider call happens).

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
  "reference": "SRV-65F1A2C3D4E5F6A7B8C9D0E1",
  "providerReference": "MOCK-NIN-0001",
  "maskedInputs": { "nin": "12*******01" },
  "result": { "mock": true, "title": "Mock NIN verification result", "details": [] }
}
```

Replaying the same `Idempotency-Key` returns the stored result with `idempotentReplay: true`, without a second debit or provider call. A concurrent in-progress duplicate returns `409 REQUEST_IN_PROGRESS`.

Every new service request receives a unique `SRV-<requestId>` reference at creation, including manual services that remain `pending`. Provider-backed services keep their provider's identifier in `providerReference`. Existing requests without a stored reference are backfilled on server startup (and serializers derive `SRV-<requestId>` as a fallback).

### Bulk jobs

Bulk-capable services (`nimc-nin-personalization`, `nimc-nin-validation`, `nimc-ipe-clearance`) use per-item jobs instead of `POST /api/services/:serviceId`. Each service keeps its own input format from `../shared/bulkServices.mjs`:

- NIN Personalization: tracking IDs matching `^[A-Za-z0-9]{6,30}$`
- NIN Validation: 11-digit NINs matching `^\d{11}$`
- IPE Clearance: 15 letters/numbers matching `^[A-Za-z0-9]{15}$`

Each submission accepts up to 100 IDs pasted as text or an array (commas, spaces, tabs, or newlines; duplicates are removed). Every item gets its own job and debit; the wallet is checked and debited atomically for the full total (all-or-nothing) and a replayed `Idempotency-Key` never charges again. Inputs and sensitive results are AES-256-GCM encrypted; lists, status checks, and CSV exports only expose masked values. List search matches the stored salted hash (exact input only), never plaintext.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/bulk-jobs` | Bearer | Submit `{ serviceId, trackingIds \| inputs \| ids \| nins }` with `Idempotency-Key`; returns created jobs/balance |
| `GET` | `/api/bulk-jobs` | Bearer | List the caller's own jobs (`?serviceId=&status=&search=&page=&limit=&sort=&order=`) with masked inputs |
| `GET` | `/api/bulk-jobs/stats` | Bearer | Summary counts for the caller's jobs |
| `GET` | `/api/bulk-jobs/:id` | Bearer (owner) | One masked job |
| `POST` | `/api/bulk-jobs/check-status` | Bearer | Check one ID (`{ serviceId, trackingId \| input }`); returns the caller's own masked job |
| `GET` | `/api/bulk-jobs/check-status` | Bearer | GET variant with `?serviceId=&trackingId=` or `&input=` |
| `POST` | `/api/bulk-jobs/copy-successful` | Bearer | IPE Clearance only: return `{ count, text }` with tab-separated raw input/old tracking ID/NIN for the caller's completed jobs (audited, never persisted plaintext in logs) |
| `POST` | `/api/bulk-jobs/:id/slip-access` | Bearer (owner) | Charge the configured slip fee once (if any) and return a short-lived signed `downloadUrl` for the official slip |
| `POST` | `/api/bulk-jobs/:id/download-slip` | Bearer (owner) | Alias for `slip-access` |
| `GET` | `/api/bulk-jobs/:id/slip` | Bearer (owner) | Download the owner's completed-job official slip (charges the fee once) |
| `GET` | `/api/bulk-jobs/:id/slip-file?exp=&sig=` | signed URL | Download the uploaded staff slip using the short-lived signed URL (valid for 15 minutes) |

Staff complete a bulk job with an official PDF upload (optional `name`/`nin` for NIN Personalization, `dateOfBirth` for NIN Validation, `oldTrackingId`/`nin` for IPE Clearance) or reject it with a reason (refunded once). The app never generates or edits a slip; PDF signatures are validated on upload. Admin job listing, slip-fee configuration, audited input copy, and IPE result copy are available under `/api/admin/bulk-jobs` (`GET /api/admin/bulk-jobs?service=&status=&search=`, `POST /api/admin/bulk-jobs/slip-fee`, `POST /api/admin/bulk-jobs/:id/copy-tracking-id`, `POST /api/admin/bulk-jobs/:id/copy-result`).

All bulk routes enforce the same per-service NIMC gate: each of these services returns `403 NIMC_LICENCE_REQUIRED` (with no job created and no debit) unless its exact id is listed in `ENABLED_NIMC_SERVICES`. Enabling one service does not unlock another.

#### Ledger, transactions and refunds

- `wallets` holds the atomically updated balance; `transactions` is append-only with `type: "credit" | "debit"`, `reason`, `balanceBefore`, `balanceAfter`, and a unique `{ userId, idempotencyKey }` index.
- Service reservation runs in a MongoDB transaction: it inserts the `service_requests` document, conditionally debits the wallet (`balance >= amount`), appends the debit ledger entry, and writes an audit log together.
- If the provider fails, a second transaction marks the request `refunded`, appends a `credit` ledger entry with `reason: "refund"` and idempotency key `refund:<requestId>`, restores the balance, and writes a `service.refunded` audit log. The API returns `502` with `refunded: true` and `refundReference`; replaying the same key returns the same refunded state without another debit/refund.
- Errors: `402 INSUFFICIENT_BALANCE`, `403 FORBIDDEN` / `SERVICE_DISABLED` / `NIMC_LICENCE_REQUIRED`, `422 VALIDATION_ERROR`, `404 SERVICE_NOT_FOUND`, `502 PROVIDER_FAILED` (with automatic refund).

### Monnify wallet funding webhook

`POST /api/webhooks/monnify`

- Header `monnify-signature` contains the hexadecimal HMAC-SHA512 of the exact raw request body, keyed with `MONNIFY_SECRET_KEY`.
- Only `SUCCESSFUL_TRANSACTION` events for a `RESERVED_ACCOUNT` whose `eventData.product.reference` exactly matches a stored reserved-account reference are eligible. If a destination account number is present, it must belong to that same reserved account.
- The server verifies `eventData.transactionReference` through Monnify's transaction-query API and credits only when the verified transaction reference matches, its status is `PAID`, and its currency is `NGN`. The amount comes from the verification response, not the webhook.
- `FUNDING_FEE_NAIRA` is deducted before crediting and both gross amount and fee are recorded in the ledger. A unique transaction-reference index and MongoDB transaction ensure parallel and replayed notifications credit and notify only once.
- Signed but incomplete or mismatched events are not credited and are recorded as `wallet.funding.review_required` audit entries for admin review without customer or payment-source data. A Monnify verification failure returns an error so delivery can be retried.

## Data protection

- Nothing in the persistence layer stores raw NIN, BVN, or phone numbers. Service requests store:
  - sensitive `inputs` in `maskedInputs` as AES-256-GCM ciphertext with a random 12-byte IV and separately stored authentication tag; `FIELD_ENCRYPTION_KEY` must be exactly 32 UTF-8 bytes
  - non-sensitive `inputs` in masked form in `maskedInputs`
  - `sensitiveHashes` — deterministic HMAC-SHA256 using `IDENTIFIER_HASH_SECRET`, used for duplicate detection
  - `reference` - unique DosaClick service request reference created for every request (`SRV-...`)
  - `providerReference` - provider transaction/reference id for provider-backed services, plus the sanitized mock result
- Provider results are defensively sanitized before storage/response; raw identifiers are replaced with masked values.
- Logs use a JSON logger that redacts sensitive keys (`password`, `token`, `authorization`, `signature`, `nin`, `bvn`, `phone`, etc.) and masks 11-digit identifiers/Nigerian phone numbers inside strings. Request logs contain only method, path, status, duration, and user id.
- `audit_logs` is append-only and records actor, role, action, resource, amount/status, and redacted metadata for registrations, logins, user creation, service requests, refunds, completions, wallet credits, and admin actions.
- Tokens are never logged. Email verification and password reset tokens are stored hashed; only metadata (recipient, type) is logged.

## Provider adapters

`src/providers/` mirrors the client provider interface (`verifyNin`, `verifyBvn`, `verifyNinWithPhone`, `checkResult`, `verifyCertificate`, `verifyToken`, `checkAdmissionStatus`, `getAdmissionLetter`, `uploadResult`, `purchaseData`, `ninPersonalization`, `ninValidation`, `modValidation`, `ipeClearance`, `placeholder`).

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
3. Fund wallet via signed Monnify webhook with mocked transaction verification (`POST /api/webhooks/monnify`)
4. Run a mock NIN verification (`POST /api/services/nin-verification`) with `Idempotency-Key`
5. Confirm balance dropped once and history has exactly one entry (masked NIN only)
6. Replay the same `Idempotency-Key` and confirm no second debit
7. Rotate refresh token and revoke it via `POST /api/auth/logout`

Tests spin up an in-memory MongoDB replica set (`mongodb-memory-server`) so MongoDB transactions are exercised for real. Coverage includes:

- `test/auth.test.js` — registration/login, hashing, JWT access/refresh rotation, admin-only user creation, role guards, helmet headers, rate limiting
- `test/auth-extended.test.js` — role/status/balance ignore on register, weak password rejection, lockout after 5 failures, user enumeration prevention, suspended login block, refresh token in Set-Cookie, email verify/forgot/reset flow, change-password, last-admin protection, admin CRUD, wallet adjustments, audit logs, ownership checks
- `test/staff.test.js` — atomic claim, double-claim prevention, complete/reject with auto-refund, admin reassign, staff-only access
- `test/services.test.js` — server-side pricing, masking/hashes/raw-data absence, audit logs, validation, insufficient balance, sequential and concurrent double-debit prevention, automatic refunds and replay safety, per-service NIMC availability gating, catalogue role guards, bulk tracking-ID jobs
- `test/bulkJobs.test.js` / `test/bulkTaskB.test.js` — bulk submission limits, dedupe, all-or-nothing debits, idempotency, owner isolation, encryption/masking/hash search, official slip upload and one-time fee, staff completion/rejection, admin audited copy, NIN Validation DOB results, IPE old tracking ID/NIN results and copy-successful
- `test/webhooks.test.js` — signature verification, idempotent crediting/replay, invalid payload/user handling
- `test/security.test.js` — masking, salted hashes, log redaction, adapter interface, env validation, `.env.example` placeholder safety
