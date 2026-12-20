import { describe, it, expect, beforeAll, afterAll } from "vitest";

import { signWebhookPayload } from "../src/services/webhookService.js";
import {
  createAndLogin,
  createTestContext,
  registerUser,
} from "./helpers.js";

let ctx;

beforeAll(async () => {
  ctx = await createTestContext();
}, 120000);

afterAll(async () => {
  await ctx.cleanup();
}, 60000);

const makeWebhook = (userId, amount, eventId, overrides = {}) => {
  const payload = {
    eventId,
    type: "wallet.funding.succeeded",
    data: {
      userId: userId.toString(),
      amount,
      currency: "NGN",
      reference: `FUND-${eventId}`,
      ...overrides,
    },
  };
  const raw = JSON.stringify(payload);
  const signature = signWebhookPayload(raw, ctx.config.webhookSecret);
  return { payload, raw, signature };
};

const sendWebhook = (raw, signature) => {
  const request = ctx.request
    .post("/api/webhooks/wallet-funding")
    .set("Content-Type", "application/json");
  if (signature !== undefined) {
    request.set("x-webhook-signature", signature);
  }
  return request.send(raw);
};

describe("wallet funding webhook", () => {
  it("verifies the signature, credits the ledger, records an audit log and processes replays idempotently", async () => {
    ctx.logs.length = 0;
    const user = await createAndLogin(ctx, ctx.request);
    const eventId = `evt_fund_${Date.now()}`;
    const { raw, signature } = makeWebhook(user.user._id, 12000, eventId);

    const first = await sendWebhook(raw, signature);
    expect(first.status).toBe(200);
    expect(first.body.received).toBe(true);
    expect(first.body.duplicate).toBe(false);
    expect(first.body.balance).toBe(12000);
    expect(first.body.transactionId).toBeTruthy();

    const wallet = await ctx.db
      .collection("wallets")
      .findOne({ userId: user.user._id });
    expect(wallet.balance).toBe(12000);

    const transactions = await ctx.db
      .collection("transactions")
      .find({ userId: user.user._id })
      .toArray();
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({
      type: "credit",
      reason: "wallet_funding",
      amount: 12000,
      balanceBefore: 0,
      balanceAfter: 12000,
      idempotencyKey: `webhook:${eventId}`,
      reference: `FUND-${eventId}`,
    });

    const event = await ctx.db
      .collection("webhook_events")
      .findOne({ eventId });
    expect(event.status).toBe("processed");
    expect(event.transactionId.toString()).toBe(first.body.transactionId);

    const audits = await ctx.db
      .collection("audit_logs")
      .find({ action: "wallet.credited", "metadata.eventId": eventId })
      .toArray();
    expect(audits).toHaveLength(1);
    expect(audits[0].actorRole).toBe("system");
    expect(audits[0].amount).toBe(12000);

    const replay = await sendWebhook(raw, signature);
    expect(replay.status).toBe(200);
    expect(replay.body.duplicate).toBe(true);
    expect(replay.body.eventId).toBe(eventId);

    const walletAfter = await ctx.db
      .collection("wallets")
      .findOne({ userId: user.user._id });
    expect(walletAfter.balance).toBe(12000);
    expect(
      await ctx.db.collection("transactions").countDocuments({
        userId: user.user._id,
      }),
    ).toBe(1);
    expect(
      await ctx.db.collection("webhook_events").countDocuments({ eventId }),
    ).toBe(1);

    const logs = ctx.logs.join("");
    expect(logs).not.toContain(ctx.config.webhookSecret);
    expect(logs).not.toContain(signature);
  });

  it("rejects missing, invalid and mismatched signatures without crediting", async () => {
    const user = await createAndLogin(ctx, ctx.request);
    const eventId = `evt_bad_sig_${Date.now()}`;
    const { raw, signature } = makeWebhook(user.user._id, 9000, eventId);

    const missing = await sendWebhook(raw);
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe("INVALID_SIGNATURE");

    const invalid = await sendWebhook(raw, "sha256=deadbeef");
    expect(invalid.status).toBe(401);

    const tamperedRaw = raw.replace("9000", "9001");
    const tampered = await sendWebhook(tamperedRaw, signature);
    expect(tampered.status).toBe(401);
    expect(tampered.body.error.code).toBe("INVALID_SIGNATURE");

    const wallet = await ctx.db
      .collection("wallets")
      .findOne({ userId: user.user._id });
    expect(wallet.balance).toBe(0);
    expect(
      await ctx.db.collection("transactions").countDocuments({
        userId: user.user._id,
      }),
    ).toBe(0);
    expect(
      await ctx.db.collection("webhook_events").countDocuments({ eventId }),
    ).toBe(0);
  });

  it("validates signed payloads and rejects unknown users without leaving an event", async () => {
    const user = await createAndLogin(ctx, ctx.request);
    const invalidEventId = `evt_invalid_payload_${Date.now()}`;
    const invalid = makeWebhook(user.user._id, -50, invalidEventId);
    const invalidResponse = await sendWebhook(invalid.raw, invalid.signature);
    expect(invalidResponse.status).toBe(400);
    expect(invalidResponse.body.error.code).toBe("VALIDATION_ERROR");

    const unknownUserEventId = `evt_unknown_user_${Date.now()}`;
    const unknownUser = makeWebhook(
      "0123456789abcdef01234567",
      5000,
      unknownUserEventId,
    );
    const unknownResponse = await sendWebhook(
      unknownUser.raw,
      unknownUser.signature,
    );
    expect(unknownResponse.status).toBe(404);
    expect(unknownResponse.body.error.code).toBe("USER_NOT_FOUND");
    expect(
      await ctx.db.collection("webhook_events").countDocuments({
        eventId: unknownUserEventId,
      }),
    ).toBe(0);
    expect(
      (await ctx.db.collection("wallets").findOne({ userId: user.user._id }))
        .balance,
    ).toBe(0);

    const registered = await registerUser(ctx.request, {
      email: `webhook_register_${Date.now()}@example.com`,
    });
    expect(registered.response.status).toBe(201);
  });
});
