import { MongoClient } from "mongodb";

import { ensureIndexes } from "./indexes.js";

export const connectMongo = async ({ uri, dbName }) => {
  const client = new MongoClient(uri);
  await client.connect();
  console.log("Connected to MongoDB");
  const db = dbName ? client.db(dbName) : client.db();
  await db.command({ ping: 1 });
  await ensureIndexes(db);
  return { client, db };
};

export const runInTransaction = async (client, callback) => {
  const session = client.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await callback(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};
