import { nairaToKobo } from "../utils/money.js";

const migrateWalletBalancesToKobo = async (db) => {
  const cursor = db.collection("wallets").find({
    balance: { $exists: true },
    balanceKobo: { $exists: false },
  });

  while (await cursor.hasNext()) {
    const wallet = await cursor.next();
    const balanceKobo = nairaToKobo(wallet.balance);
    if (balanceKobo === null) {
      throw new Error("Cannot migrate an invalid wallet balance to kobo.");
    }

    await db.collection("wallets").updateOne(
      { _id: wallet._id, balanceKobo: { $exists: false } },
      { $set: { balanceKobo }, $unset: { balance: "" } },
    );
  }
};

export const ensureIndexes = async (db) => {
  await migrateWalletBalancesToKobo(db);
  await Promise.all([
    db.collection("users").createIndex(
      { emailNormalized: 1 },
      { unique: true, name: "unique_email_normalized" },
    ),
    db.collection("wallets").createIndex(
      { userId: 1 },
      { unique: true, name: "unique_wallet_user" },
    ),
    db.collection("wallet_accounts").createIndex(
      { userId: 1 },
      { unique: true, name: "unique_wallet_account_user" },
    ),
    db.collection("wallet_accounts").createIndex(
      { accountReference: 1 },
      { unique: true, name: "unique_wallet_account_reference" },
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
    db.collection("service_requests").createIndex(
      { "formUploads.id": 1 },
      { name: "service_requests_form_upload_id" },
    ),
    db.collection("service_requests").createIndex(
      { userId: 1, formSlug: 1, createdAt: -1 },
      { name: "service_requests_user_form_created" },
    ),
    db.collection("service_requests").createIndex(
      { userId: 1, trackingIdHash: 1 },
      {
        name: "service_requests_user_tracking_hash",
        partialFilterExpression: { requestType: "bulk_job" },
      },
    ),
    db.collection("service_requests").createIndex(
      { requestType: 1, serviceId: 1, status: 1, createdAt: -1 },
      { name: "service_requests_bulk_queue" },
    ),
    db.collection("bulk_submissions").createIndex(
      { userId: 1, idempotencyKey: 1 },
      { unique: true, name: "unique_bulk_submission_idempotency" },
    ),
    db.collection("pin_stock").createIndex(
      { keyedHash: 1 },
      { unique: true, name: "unique_pin_stock_keyed_hash" },
    ),
    db.collection("pin_stock").createIndex(
      { serviceId: 1, status: 1, createdAt: 1 },
      { name: "pin_stock_service_status_created" },
    ),
    db.collection("pin_stock").createIndex(
      { requestId: 1 },
      { name: "pin_stock_request" },
    ),
    db.collection("bulk_submissions").createIndex(
      { userId: 1, createdAt: -1 },
      { name: "bulk_submissions_user_created" },
    ),
    db.collection("forms").createIndex(
      { slug: 1 },
      { unique: true, name: "unique_form_slug" },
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
    db.collection("monnify_transactions").createIndex(
      { transactionReference: 1 },
      { unique: true, name: "unique_monnify_transaction_reference" },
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
    db.collection("notifications").createIndex(
      { userId: 1, createdAt: -1 },
      { name: "notifications_user_created" },
    ),
    db.collection("notifications").createIndex(
      { userId: 1, readAt: 1 },
      { name: "notifications_user_read" },
    ),
    db.collection("email_verification_tokens").createIndex(
      { tokenHash: 1 },
      { unique: true, name: "unique_email_verification_token_hash" },
    ),
    db.collection("email_verification_tokens").createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: "email_verification_tokens_ttl" },
    ),
    db.collection("password_reset_tokens").createIndex(
      { tokenHash: 1 },
      { unique: true, name: "unique_password_reset_token_hash" },
    ),
    db.collection("password_reset_tokens").createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: "password_reset_tokens_ttl" },
    ),
  ]);
};
