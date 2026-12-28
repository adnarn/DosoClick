// Starts a local single-node MongoDB replica set for development using the
// mongodb-memory-server devDependency. No system MongoDB install is required.
// Data is persisted in server/.mongo-data between runs.
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MongoMemoryReplSet } from "mongodb-memory-server";

const serverDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.DEV_DB_PORT || 27017);
const dbPath = resolve(
  process.env.DEV_DB_PATH || resolve(serverDirectory, ".mongo-data"),
);
const replSetName = process.env.DEV_DB_REPLSET || "rs0";

mkdirSync(dbPath, { recursive: true });

console.log("Starting local MongoDB replica set...");
console.log(
  "(The first run downloads the MongoDB binary, which can take a few minutes.)",
);

const replSet = await MongoMemoryReplSet.create({
  replSet: { count: 1, name: replSetName, storageEngine: "wiredTiger" },
  instanceOpts: [{ port, dbPath }],
});

console.log(`MongoDB replica set "${replSetName}" is ready.`);
console.log(
  `URI: mongodb://127.0.0.1:${port}/dosaclick?replicaSet=${replSetName}`,
);
console.log(`Data directory: ${dbPath}`);
console.log("Keep this terminal open while the server runs. Press Ctrl+C to stop.");

let stopping = false;
const shutdown = async (signal) => {
  if (stopping) return;
  stopping = true;
  console.log(`\nStopping local MongoDB replica set (${signal})...`);
  try {
    await replSet.stop({ doCleanup: false });
  } finally {
    process.exit(0);
  }
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
