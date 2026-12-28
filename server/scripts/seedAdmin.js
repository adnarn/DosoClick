import "dotenv/config";

import { MongoClient } from "mongodb";

import { loadConfig } from "../src/config/env.js";
import { createLogger } from "../src/utils/logger.js";
import { createUser } from "../src/services/users.js";

const run = async () => {
  const config = loadConfig(process.env);
  const logger = createLogger({ level: config.logLevel });

  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;

  if (!adminEmail || !adminPassword) {
    throw new Error(
      "ADMIN_EMAIL and ADMIN_PASSWORD environment variables are required.",
    );
  }

  const uri = config.mongoUri;
  const dbName = config.mongoDbName || "dosaclick";

  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(dbName);

  try {
    const existingAdmin = await db
      .collection("users")
      .findOne({ role: "admin" });

    if (existingAdmin) {
      logger.info("Admin already exists. Seeding aborted.", {
        adminEmail: existingAdmin.email,
      });
      process.exit(0);
    }

    const user = await createUser({
      db,
      client,
      email: adminEmail,
      name: "Admin",
      password: adminPassword,
      role: "admin",
      status: "active",
      emailVerified: true,
      bcryptRounds: config.bcryptRounds,
    });

    logger.info("Admin user created successfully.", {
      adminId: user._id.toString(),
      adminEmail: user.email,
    });
  } finally {
    await client.close();
  }
};

run().catch((error) => {
  // eslint-disable-next-line no-console
  console.error("Seed failed:", error?.message || error);
  process.exit(1);
});
