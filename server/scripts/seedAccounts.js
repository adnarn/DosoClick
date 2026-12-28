import "dotenv/config";

import bcrypt from "bcryptjs";
import { MongoClient } from "mongodb";

import { loadConfig } from "../src/config/env.js";
import { createLogger } from "../src/utils/logger.js";
import {
  createUser,
  findUserByEmail,
  normalizeEmail,
  validatePassword,
} from "../src/services/users.js";

const readAccounts = (env) => {
  const accounts = [
    {
      label: "admin",
      email: env.ADMIN_EMAIL,
      password: env.ADMIN_PASSWORD,
      name: env.ADMIN_NAME || "DosaClick Admin",
      role: "admin",
    },
    {
      label: "user",
      email: env.USER_EMAIL,
      password: env.USER_PASSWORD,
      name: env.USER_NAME || "DosaClick User",
      role: "user",
    },
  ];

  for (const account of accounts) {
    if (!account.email?.trim() || !account.password) {
      throw new Error(
        "ADMIN_EMAIL, ADMIN_PASSWORD, USER_EMAIL, and USER_PASSWORD are required.",
      );
    }
    const passwordErrors = validatePassword(account.password);
    if (passwordErrors.length > 0) {
      throw new Error(`${account.label} password: ${passwordErrors.join(" ")}`);
    }
  }

  const normalized = accounts.map((account) => normalizeEmail(account.email));
  if (normalized[0] === normalized[1]) {
    throw new Error("ADMIN_EMAIL and USER_EMAIL must be different.");
  }

  return accounts;
};

const run = async () => {
  const config = loadConfig(process.env);
  const logger = createLogger({ level: config.logLevel });
  const accounts = readAccounts(process.env);

  const client = new MongoClient(config.mongoUri);
  await client.connect();
  const db = config.mongoDbName
    ? client.db(config.mongoDbName)
    : client.db("dosaclick");

  try {
    for (const account of accounts) {
      const now = new Date();
      const existing = await findUserByEmail(db, account.email);
      let userId;

      if (existing) {
        const passwordHash = await bcrypt.hash(
          account.password,
          config.bcryptRounds,
        );
        await db.collection("users").updateOne(
          { _id: existing._id },
          {
            $set: {
              email: account.email.trim(),
              emailNormalized: normalizeEmail(account.email),
              name: account.name,
              role: account.role,
              status: "active",
              emailVerified: true,
              passwordHash,
              failedLoginCount: 0,
              lockedUntil: null,
              updatedAt: now,
            },
          },
        );
        userId = existing._id;
      } else {
        const created = await createUser({
          db,
          client,
          email: account.email,
          name: account.name,
          password: account.password,
          role: account.role,
          status: "active",
          emailVerified: true,
          bcryptRounds: config.bcryptRounds,
        });
        userId = created._id;
      }

      await db.collection("wallets").updateOne(
        { userId },
        {
          $setOnInsert: {
            userId,
            balanceKobo: 0,
            currency: "NGN",
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true },
      );

      logger.info("Seeded verified account", {
        label: account.label,
        userId: userId.toString(),
        email: normalizeEmail(account.email),
        role: account.role,
        emailVerified: true,
      });
    }
  } finally {
    await client.close();
  }
};

run().catch((error) => {
  // Avoid printing raw credentials or connection strings.
  // eslint-disable-next-line no-console
  console.error("Seed failed:", error?.message || error?.name || "Unknown error");
  process.exit(1);
});
