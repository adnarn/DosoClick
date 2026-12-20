import assert from "node:assert/strict";
import crypto from "node:crypto";
import { once } from "node:events";

import { MongoMemoryReplSet } from "mongodb-memory-server";

import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { connectMongo } from "../src/db/mongo.js";
import { createLogger } from "../src/utils/logger.js";
import { createApiClient } from "../../client/src/api/client.js";
import * as tokenStore from "../../client/src/api/tokenStore.js";

const randomSecret = () => crypto.randomBytes(32).toString("hex");

const signWebhook = (rawBody, secret) =>
  `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`;

const runSmoke = async () => {
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });

  let mongoClient;
  let server;
  let db;

  try {
    const uri = replSet.getUri();
    const dbName = `dosaclick_smoke_${Date.now()}`;
    ({ client: mongoClient, db } = await connectMongo({ uri, dbName }));
    await db.command({ ping: 1 });

    const webhookSecret = randomSecret();
    const config = loadConfig({
      NODE_ENV: "test",
      HOST: "127.0.0.1",
      PORT: "0",
      MONGODB_URI: uri,
      MONGODB_DB_NAME: dbName,
      JWT_ACCESS_SECRET: randomSecret(),
      JWT_REFRESH_SECRET: randomSecret(),
      IDENTIFIER_HASH_SECRET: randomSecret(),
      WALLET_FUNDING_WEBHOOK_SECRET: webhookSecret,
      ENABLE_NIMC_SERVICES: "false",
      PROVIDER_MODE: "mock",
      BCRYPT_ROUNDS: "4",
      RATE_LIMIT_WINDOW_MS: "60000",
      RATE_LIMIT_MAX: "1000",
      AUTH_RATE_LIMIT_MAX: "1000",
      CORS_ORIGINS: "http://127.0.0.1:3001",
      LOG_LEVEL: "silent",
    });

    const app = createApp({
      db,
      client: mongoClient,
      config,
      logger: createLogger({ level: "silent" }),
    });

    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address();
    const origin = `http://127.0.0.1:${port}`;
    const apiBaseUrl = `${origin}/api`;

    tokenStore.clearTokens();
    const api = createApiClient({ baseUrl: apiBaseUrl, tokenStore });

    const email = `smoke_${Date.now()}@example.com`;
    const password = `SmokeTest-${crypto.randomBytes(6).toString("hex")}!`;

    // 1. Register
    const registered = await api.post(
      "/auth/register",
      { email, password, name: "Smoke Test User" },
      { auth: false },
    );
    assert.equal(registered.success, true, "register should succeed");
    assert.equal(registered.user.role, "user", "registered role must be user");
    const userId = registered.user.id;
    console.log("PASS 1/7 register user");

    // 2. Login (stores access token in memory via tokenStore)
    const loggedIn = await api.post(
      "/auth/login",
      { email, password },
      { auth: false },
    );
    assert.equal(loggedIn.success, true, "login should succeed");
    assert.ok(loggedIn.accessToken, "login should return accessToken");
    assert.ok(loggedIn.refreshToken, "login should return refreshToken");
    tokenStore.setTokens({
      accessToken: loggedIn.accessToken,
      refreshToken: loggedIn.refreshToken,
    });
    const initialWallet = await api.get("/wallet");
    assert.equal(initialWallet.balance, 0, "initial wallet balance should be 0");
    console.log("PASS 2/7 login and confirm initial balance is 0");

    // 3. Fund via signed test webhook
    const fundingAmount = 5000;
    const webhookPayload = JSON.stringify({
      eventId: `smoke_evt_${Date.now()}`,
      type: "wallet.funding.succeeded",
      data: {
        userId,
        amount: fundingAmount,
        currency: "NGN",
        reference: `SMOKE-FUND-${Date.now()}`,
      },
    });
    const webhookRes = await fetch(`${apiBaseUrl}/webhooks/wallet-funding`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-signature": signWebhook(webhookPayload, webhookSecret),
      },
      body: webhookPayload,
    });
    const webhookBody = await webhookRes.json();
    assert.equal(webhookRes.status, 200, "signed webhook should return 200");
    assert.equal(webhookBody.balance, fundingAmount, "webhook should credit 5000");

    const fundedWallet = await api.get("/wallet");
    assert.equal(fundedWallet.balance, fundingAmount, "wallet balance should be 5000");
    console.log("PASS 3/7 fund wallet via signed test webhook");

    // 4. Run mock NIN verification with fresh idempotency key
    const rawNin = "12345678901";
    const idempotencyKey = `smoke-nin-${crypto.randomUUID()}`;
    const serviceRes = await api.post(
      "/services/nin-verification",
      { inputs: { nin: rawNin } },
      { idempotencyKey },
    );
    assert.equal(serviceRes.success, true, "NIN verification should succeed");
    assert.equal(serviceRes.status, "completed");
    assert.equal(serviceRes.result?.mock, true, "result should be marked mock");
    assert.equal(serviceRes.amount, 1000, "server catalogue price should be 1000");
    assert.equal(serviceRes.balance, 4000, "balance after debit should be 4000");
    assert.equal(serviceRes.maskedInputs?.nin, "12*******01");
    assert.equal(
      JSON.stringify(serviceRes).includes(rawNin),
      false,
      "raw NIN must not appear in response",
    );
    console.log("PASS 4/7 run mock NIN verification");

    // 5. Confirm balance dropped once and history has 1 masked entry
    const afterWallet = await api.get("/wallet");
    assert.equal(afterWallet.balance, 4000, "balance must drop once to 4000");

    const historyRes = await api.get("/services/history");
    assert.equal(historyRes.entries.length, 1, "history must have exactly 1 entry");
    assert.equal(historyRes.entries[0].serviceId, "nin-verification");
    assert.equal(historyRes.entries[0].maskedInputs?.nin, "12*******01");
    assert.equal(
      JSON.stringify(historyRes).includes(rawNin),
      false,
      "raw NIN must not appear in history",
    );
    console.log("PASS 5/7 verify single debit and 1 masked history entry");

    // 6. Replay same idempotency key and confirm no second debit
    const replayRes = await api.post(
      "/services/nin-verification",
      { inputs: { nin: rawNin } },
      { idempotencyKey },
    );
    assert.equal(replayRes.success, true);
    assert.equal(replayRes.idempotentReplay, true, "must indicate idempotent replay");
    assert.equal(replayRes.balance, 4000, "replayed balance must stay 4000");

    const replayWallet = await api.get("/wallet");
    assert.equal(replayWallet.balance, 4000, "replay must not debit a second time");

    const replayHistory = await api.get("/services/history");
    assert.equal(replayHistory.entries.length, 1, "history must still have 1 entry");

    const txRes = await api.get("/wallet/transactions");
    const debits = txRes.transactions.filter((tx) => tx.type === "debit");
    const credits = txRes.transactions.filter((tx) => tx.type === "credit");
    assert.equal(credits.length, 1, "expected 1 credit transaction");
    assert.equal(debits.length, 1, "expected 1 debit transaction after replay");
    console.log("PASS 6/7 replay idempotency key without second debit");

    // 7. Refresh rotation and logout revocation
    const rotated = await api.refreshTokens();
    assert.ok(rotated.accessToken, "refresh should issue a new accessToken");
    const currentRefresh = tokenStore.getRefreshToken();
    const logoutRes = await api.post("/auth/logout", {
      refreshToken: currentRefresh,
    });
    assert.equal(logoutRes.success, true, "logout should succeed");
    tokenStore.clearTokens();

    let revokedFailed = false;
    try {
      await api.post(
        "/auth/refresh",
        { refreshToken: currentRefresh },
        { auth: false },
      );
    } catch (error) {
      revokedFailed = error?.status === 401;
    }
    assert.equal(revokedFailed, true, "revoked refresh token must return 401");
    console.log("PASS 7/7 token refresh rotation and logout revocation");

    console.log("Smoke test passed.");
  } finally {
    tokenStore.clearTokens();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (db) {
      try {
        await db.dropDatabase();
      } catch {
        // ignore cleanup errors
      }
    }
    if (mongoClient) {
      await mongoClient.close();
    }
    await replSet.stop();
  }
};

runSmoke().catch((error) => {
  console.error("Smoke test failed:", error?.message || error);
  process.exit(1);
});
