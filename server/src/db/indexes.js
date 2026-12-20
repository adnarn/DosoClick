export const ensureIndexes = async (db) => {
  await Promise.all([
    db.collection("users").createIndex(
      { emailNormalized: 1 },
      { unique: true, name: "unique_email_normalized" },
    ),
    db.collection("wallets").createIndex(
      { userId: 1 },
      { unique: true, name: "unique_wallet_user" },
    ),
    db.collection("transactions").createIndex(
      { userId: 1, idempotencyKey: 1 },
      { unique: true, name: "unique_transaction_idempotency" },
    ),
    db.collection("transactions").createIndex(
      { userId: 1, createdAt: -1 },
      { name: "transactions_user_created" },
    ),
    db.collection("transactions").createIndex(
      { serviceRequestId: 1 },
      { name: "transactions_service_request" },
    ),
    db.collection("service_requests").createIndex(
      { userId: 1, idempotencyKey: 1 },
      { unique: true, name: "unique_service_request_idempotency" },
    ),
    db.collection("service_requests").createIndex(
      { userId: 1, createdAt: -1 },
      { name: "service_requests_user_created" },
    ),
    db.collection("service_requests").createIndex(
      { status: 1, createdAt: 1 },
      { name: "service_requests_status_created" },
    ),
    db.collection("refresh_tokens").createIndex(
      { jti: 1 },
      { unique: true, name: "unique_refresh_jti" },
    ),
    db.collection("refresh_tokens").createIndex(
      { userId: 1 },
      { name: "refresh_tokens_user" },
    ),
    db.collection("refresh_tokens").createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: "refresh_tokens_ttl" },
    ),
    db.collection("webhook_events").createIndex(
      { eventId: 1 },
      { unique: true, name: "unique_webhook_event" },
    ),
    db.collection("audit_logs").createIndex(
      { createdAt: -1 },
      { name: "audit_created" },
    ),
    db.collection("audit_logs").createIndex(
      { actorId: 1, createdAt: -1 },
      { name: "audit_actor_created" },
    ),
    db.collection("audit_logs").createIndex(
      { action: 1, createdAt: -1 },
      { name: "audit_action_created" },
    ),
  ]);
};
