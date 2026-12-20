import supertest from "supertest";
import { MongoMemoryReplSet } from "mongodb-memory-server";

import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { connectMongo, runInTransaction } from "../src/db/mongo.js";
import { creditWallet } from "../src/services/ledger.js";
import { createUser } from "../src/services/users.js";
import { createLogger } from "../src/utils/logger.js";
import { toObjectId } from "../src/utils/ids.js";

export const baseTestEnv = {
  NODE_ENV: "test",
  MONGODB_URI: "mongodb://127.0.0.1:27017/unused",
  JWT_ACCESS_SECRET: "test-access-secret-0123456789abcdefghij",
  JWT_REFRESH_SECRET: "test-refresh-secret-0123456789abcdefghij",
  ACCESS_TOKEN_TTL: "15m",
  REFRESH_TOKEN_TTL: "7d",
  IDENTIFIER_HASH_SECRET: "test-identifier-hash-secret-0123456789",
  FIELD_ENCRYPTION_KEY: "01234567890123456789012345678901",
  WALLET_FUNDING_WEBHOOK_SECRET: "test-webhook-secret-0123456789abcdefghij",
  ENABLE_NIMC_SERVICES: "false",
  PROVIDER_MODE: "mock",
  BCRYPT_ROUNDS: "4",
  RATE_LIMIT_WINDOW_MS: "60000",
  RATE_LIMIT_MAX: "1000",
  AUTH_RATE_LIMIT_MAX: "1000",
  CORS_ORIGINS: "http://localhost",
  LOG_LEVEL: "debug",
};

export const makeConfig = (envOverrides = {}) =>
  loadConfig({ ...baseTestEnv, ...envOverrides });

export const buildApp = (
  ctx,
  { env = {}, providerAdapter, catalogue, logger } = {},
) => {
  const config = makeConfig({ ...ctx.envBase, ...env });
  const app = createApp({
    db: ctx.db,
    client: ctx.client,
    config,
    logger: logger || ctx.logger,
    providerAdapter,
    catalogue,
  });
  return { app, config, request: supertest(app) };
};

export const createTestContext = async ({ env = {} } = {}) => {
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  const uri = replSet.getUri();
  const dbName = `dosaclick_test_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 10)}`;
  const { client, db } = await connectMongo({ uri, dbName });
  await client.db(dbName).command({ ping: 1 });

  const logs = [];
  const logger = createLogger({
    level: "debug",
    sink: (line) => logs.push(line),
  });

  const ctx = {
    replSet,
    uri,
    dbName,
    client,
    db,
    envBase: env,
    logs,
    logger,
  };

  const defaultBuilt = buildApp(ctx);
  ctx.request = defaultBuilt.request;
  ctx.app = defaultBuilt.app;
  ctx.config = defaultBuilt.config;

  ctx.cleanup = async () => {
    try {
      await db.dropDatabase();
    } catch {
      // ignore cleanup errors
    }
    await client.close();
    await replSet.stop();
  };

  return ctx;
};

export const registerUser = async (
  request,
  {
    email = `user_${Date.now()}_${Math.random().toString(36).slice(2, 7)}@example.com`,
    password = "Password123!",
    name = "Test User",
  } = {},
) => {
  const response = await request
    .post("/api/auth/register")
    .send({ email, password, name });
  return { response, body: response.body, email, password };
};

export const createAndLogin = async (
  ctx,
  request,
  {
    email = `user_${Date.now()}_${Math.random().toString(36).slice(2, 7)}@example.com`,
    role = "user",
    name = "Test User",
    password = "Password123!",
  } = {},
) => {
  const user = await createUser({
    db: ctx.db,
    client: ctx.client,
    email,
    name,
    password,
    role,
    bcryptRounds: 4,
  });
  const login = await request.post("/api/auth/login").send({ email, password });
  if (login.status !== 200) {
    throw new Error(
      `Test login failed (${login.status}): ${login.body?.error?.message}`,
    );
  }
  return {
    user: { ...user, id: user._id.toString() },
    email,
    password,
    token: login.body.accessToken,
    refreshToken: login.body.refreshToken,
    authHeader: { Authorization: `Bearer ${login.body.accessToken}` },
  };
};

let fundSequence = 0;

export const fundWalletDirect = async (
  ctx,
  userId,
  amount,
  idempotencyKey = `test-fund-${++fundSequence}-${Date.now()}`,
) => {
  return runInTransaction(ctx.client, (session) =>
    creditWallet({
      db: ctx.db,
      session,
      userId: toObjectId(userId),
      amount,
      idempotencyKey,
      reference: `TEST-FUND-${fundSequence}`,
      reason: "test_funding",
    }),
  );
};
