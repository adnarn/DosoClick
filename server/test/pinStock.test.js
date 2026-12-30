import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";

import { decryptValue } from "../src/utils/encryption.js";
import { UPLOAD_ROOT } from "../src/services/formUploads.js";
import {
  createAndLogin,
  createTestContext,
  fundWalletDirect,
} from "./helpers.js";

let ctx;
let admin;
let buyerSequence = 0;
const rawSecrets = [];

const secret = (label) => {
  const value = `STOCK-${label}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 10)}`.toUpperCase();
  rawSecrets.push(value);
  return value;
};

const resetStock = async () => {
  await ctx.db.collection("pin_stock").deleteMany({});
  await ctx.db.collection("notifications").deleteMany({});
};

const addStock = (payload) =>
  ctx.request.post("/api/admin/pin-stock").set(admin.authHeader).send(payload);

const buyService = (buyer, serviceId, key, inputs, quantity) =>
  ctx.request
    .post(`/api/services/${serviceId}`)
    .set(buyer.authHeader)
    .set("Idempotency-Key", key)
    .send({
      inputs,
      ...(quantity === undefined ? {} : { quantity }),
    });

const createBuyer = async (balance = 10000, label = "buyer") => {
  buyerSequence += 1;
  const email = `${label}-${buyerSequence}-${Date.now()}@example.test`;
  const user = await createAndLogin(ctx, ctx.request, {
    email,
    emailVerified: true,
    name: "Stock Buyer",
  });
  await fundWalletDirect(ctx, user.user._id, balance);
  return user;
};

const walkFiles = (dir) => {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(dir, entry.name);
    return entry.isDirectory() ? walkFiles(target) : [target];
  });
};

beforeAll(async () => {
  ctx = await createTestContext({ env: { PIN_STOCK_LOW_THRESHOLD: "2" } });
  admin = await createAndLogin(ctx, ctx.request, {
    email: `stock-admin-${Date.now()}@example.test`,
    role: "admin",
    emailVerified: true,
    name: "Stock Admin",
  });
}, 120000);

afterAll(async () => {
  await ctx.cleanup();
}, 60000);

describe("PIN stock fulfilment", () => {
  it("restricts stock management to admins, enforces field rules and masks listed values", async () => {
    await resetStock();
    const user = await createBuyer(1000, "nonadmin");
    const staff = await createAndLogin(ctx, ctx.request, {
      email: `stock-staff-${Date.now()}@example.test`,
      role: "staff",
      emailVerified: true,
    });
    for (const actor of [user, staff]) {
      const deniedList = await ctx.request
        .get("/api/admin/pin-stock")
        .set(actor.authHeader);
      expect(deniedList.status).toBe(403);
      const deniedAdd = await ctx.request
        .post("/api/admin/pin-stock")
        .set(actor.authHeader)
        .send({
          serviceId: "waec-checker-pin",
          pin: secret("DENIED-PIN"),
          serial: secret("DENIED-SERIAL"),
        });
      expect(deniedAdd.status).toBe(403);
    }

    const waecPin = secret("WAEC-PIN");
    const waecSerial = secret("WAEC-SERIAL");
    const missingSerial = await addStock({
      serviceId: "waec-checker-pin",
      pin: waecPin,
    });
    expect(missingSerial.status).toBe(400);
    expect(missingSerial.body.error.code).toBe("VALIDATION_ERROR");
    expect(JSON.stringify(missingSerial.body)).not.toContain(waecPin);

    const unsupported = await addStock({
      serviceId: "nin-verification",
      pin: secret("UNSUPPORTED-PIN"),
      serial: secret("UNSUPPORTED-SERIAL"),
    });
    expect(unsupported.status).toBe(400);
    expect(unsupported.body.error.code).toBe("PIN_STOCK_NOT_SUPPORTED");

    const added = await addStock({
      serviceId: "waec-checker-pin",
      pin: waecPin,
      serial: waecSerial,
      batch: "batch-a",
    });
    expect(added.status).toBe(201);
    expect(added.body.item).toMatchObject({
      serviceId: "waec-checker-pin",
      status: "available",
      batch: "batch-a",
      hasSerial: true,
      costPrice: 3500,
    });
    expect(JSON.stringify(added.body)).not.toContain(waecPin);
    expect(JSON.stringify(added.body)).not.toContain(waecSerial);
    const stockId = added.body.item.id;

    const duplicate = await addStock({
      serviceId: "waec-checker-pin",
      pin: waecPin,
      serial: secret("OTHER-SERIAL"),
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("PIN_DUPLICATE");

    const necoPin = secret("NECO-TOKEN");
    const addedNeco = await addStock({
      serviceId: "neco-token",
      token: necoPin,
    });
    expect(addedNeco.status).toBe(201);
    expect(addedNeco.body.item).toMatchObject({
      serviceId: "neco-token",
      status: "available",
      hasSerial: false,
      serialMasked: null,
      costPrice: 3000,
    });

    const list = await ctx.request
      .get("/api/admin/pin-stock?serviceId=waec-checker-pin")
      .set(admin.authHeader);
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].pinMasked).toBeTruthy();
    expect(list.body.counts["waec-checker-pin"].available).toBe(1);
    expect(list.body.counts["neco-token"].available).toBe(1);
    expect(list.body.lowStockThreshold).toBe(2);
    const serializedList = JSON.stringify(list.body);
    for (const value of [waecPin, waecSerial, necoPin]) {
      expect(serializedList).not.toContain(value);
    }
    expect(serializedList).not.toContain("keyedHash");
    expect(serializedList).not.toContain("authTag");

    const counts = await ctx.request
      .get("/api/admin/pin-stock/counts")
      .set(admin.authHeader);
    expect(counts.status).toBe(200);
    for (const serviceId of [
      "waec-checker-pin",
      "waec-verification-pin",
      "neco-token",
      "neco-everify-pin",
    ]) {
      expect(counts.body.counts[serviceId]).toBeTruthy();
    }

    const disabled = await ctx.request
      .post(`/api/admin/pin-stock/${stockId}/disable`)
      .set(admin.authHeader);
    expect(disabled.status).toBe(200);
    expect(disabled.body.item.status).toBe("disabled");

    const disabledAgain = await ctx.request
      .post(`/api/admin/pin-stock/${stockId}/disable`)
      .set(admin.authHeader);
    expect(disabledAgain.status).toBe(409);
    expect(disabledAgain.body.error.code).toBe("PIN_STOCK_NOT_AVAILABLE");

    const notifications = await ctx.request
      .get("/api/notifications?limit=50")
      .set(admin.authHeader);
    const low = notifications.body.notifications.find(
      (entry) =>
        entry.type === "pin_stock_low" &&
        entry.serviceId === "waec-checker-pin",
    );
    expect(low).toBeTruthy();
    expect(low.body).toContain("(threshold 2)");
    const notificationsText = JSON.stringify(notifications.body);
    for (const value of [waecPin, waecSerial, necoPin]) {
      expect(notificationsText).not.toContain(value);
    }

    const auditEntries = await ctx.db
      .collection("audit_logs")
      .find({
        action: {
          $in: ["admin.pin_stock.added", "admin.pin_stock.disabled"],
        },
      })
      .toArray();
    expect(auditEntries.length).toBeGreaterThanOrEqual(3);
    const auditText = JSON.stringify(auditEntries);
    for (const value of [waecPin, waecSerial, necoPin]) {
      expect(auditText).not.toContain(value);
    }
  }, 30000);

  it("previews and imports CSV rows without storing the uploaded file and blocks duplicates", async () => {
    await resetStock();
    const existingPin = secret("CSV-EXISTING-PIN");
    const existingSerial = secret("CSV-EXISTING-SERIAL");
    const existing = await addStock({
      serviceId: "waec-checker-pin",
      pin: existingPin,
      serial: existingSerial,
      batch: "batch-existing",
    });
    expect(existing.status).toBe(201);

    const csvWaecPin = secret("CSV-WAEC-PIN");
    const csvWaecSerial = secret("CSV-WAEC-SERIAL");
    const missingSerialPin = secret("CSV-MISSING-SERIAL-PIN");
    const duplicateSerial = secret("CSV-DUP-SERIAL");
    const csvNecoPin = secret("CSV-NECO-PIN");
    const unknownPin = secret("CSV-UNKNOWN-PIN");
    const csv = [
      "serviceId,pin,serial,batch,costPrice",
      `waec-checker-pin,${csvWaecPin},${csvWaecSerial},batch-csv,1200`,
      `waec-checker-pin,${missingSerialPin},,batch-csv,1200`,
      `waec-checker-pin,${csvWaecPin},${duplicateSerial},batch-csv,1200`,
      `waec-checker-pin,${existingPin},${existingSerial},batch-csv,1200`,
      `neco-token,${csvNecoPin},,batch-csv,900`,
      `unknown-service,${unknownPin},,batch-csv,900`,
    ].join("\n");
    const csvSecrets = [
      existingPin,
      existingSerial,
      csvWaecPin,
      csvWaecSerial,
      missingSerialPin,
      duplicateSerial,
      csvNecoPin,
      unknownPin,
    ];

    const preview = await ctx.request
      .post("/api/admin/pin-stock/csv/preview")
      .set(admin.authHeader)
      .send({ csv });
    expect(preview.status).toBe(200);
    expect(preview.body.summary).toMatchObject({
      total: 6,
      valid: 2,
      invalid: 2,
      duplicate: 2,
    });
    expect(preview.body.summary.byService["waec-checker-pin"]).toMatchObject({
      valid: 1,
      invalid: 1,
      duplicate: 2,
    });
    expect(preview.body.summary.byService["neco-token"]).toMatchObject({
      valid: 1,
    });
    expect(preview.body.summary.byService.unknown).toMatchObject({
      invalid: 1,
    });
    for (const value of csvSecrets) {
      expect(JSON.stringify(preview.body)).not.toContain(value);
    }

    const imported = await ctx.request
      .post("/api/admin/pin-stock/csv/import")
      .set(admin.authHeader)
      .attach("file", Buffer.from(csv, "utf8"), {
        filename: "stock-upload.csv",
        contentType: "text/csv",
      })
      .field("batch", "default-batch-ignored");
    expect(imported.status).toBe(201);
    expect(imported.body.insertedCount).toBe(2);
    expect(imported.body.summary).toMatchObject({
      total: 6,
      valid: 2,
      invalid: 2,
      duplicate: 2,
    });
    expect(
      await ctx.db.collection("pin_stock").countDocuments({}),
    ).toBe(3);

    const storedStockText = JSON.stringify(
      await ctx.db.collection("pin_stock").find({}).toArray(),
    );
    for (const value of csvSecrets) {
      expect(storedStockText).not.toContain(value);
    }
    const importedNeco = await ctx.db
      .collection("pin_stock")
      .findOne({ serviceId: "neco-token" });
    expect(importedNeco).toBeTruthy();
    expect(importedNeco.serial).toBeUndefined();
    expect(importedNeco.costPrice).toBe(900);
    expect(importedNeco.batch).toBe("batch-csv");
    expect(importedNeco.pin.encrypted).toBe(true);

    const importAudit = await ctx.db
      .collection("audit_logs")
      .findOne(
        { action: "admin.pin_stock.imported" },
        { sort: { createdAt: -1 } },
      );
    expect(importAudit.metadata).toMatchObject({
      inserted: 2,
      invalid: 2,
      duplicate: 2,
      total: 6,
    });
    for (const value of csvSecrets) {
      expect(JSON.stringify(importAudit)).not.toContain(value);
    }

    const uploadedCsvFiles = walkFiles(UPLOAD_ROOT).filter((file) =>
      path.basename(file).includes("stock-upload.csv"),
    );
    expect(uploadedCsvFiles).toEqual([]);

    const reimported = await ctx.request
      .post("/api/admin/pin-stock/csv/import")
      .set(admin.authHeader)
      .send({ csv });
    expect(reimported.status).toBe(201);
    expect(reimported.body.insertedCount).toBe(0);
    expect(reimported.body.summary).toMatchObject({
      total: 6,
      valid: 0,
      invalid: 2,
      duplicate: 4,
    });
    expect(
      await ctx.db.collection("pin_stock").countDocuments({}),
    ).toBe(3);
  }, 30000);

  it("sells one PIN atomically, replays the same PIN and never debits when out of stock", async () => {
    await resetStock();
    const pin = secret("BUY-PIN");
    const serial = secret("BUY-SERIAL");
    const seeded = await addStock({
      serviceId: "waec-checker-pin",
      pin,
      serial,
    });
    expect(seeded.status).toBe(201);
    const stockId = seeded.body.item.id;

    const buyer = await createBuyer(10000, "buyer");
    const key = `buy-${Date.now()}`;
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    let first;
    let replay;
    let reveal;
    let emailOutput = "";
    try {
      first = await buyService(buyer, "waec-checker-pin", key, {});
      replay = await buyService(buyer, "waec-checker-pin", key, {});
      reveal = await ctx.request
        .get(`/api/requests/${first.body.requestId}/pin`)
        .set(buyer.authHeader);
      emailOutput = logSpy.mock.calls.flat().join("\n");
    } finally {
      logSpy.mockRestore();
    }

    expect(emailOutput).not.toContain(pin);
    expect(emailOutput).not.toContain(serial);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      success: true,
      status: "completed",
      serviceId: "waec-checker-pin",
      amount: 3500,
      balance: 6500,
      result: { type: "pin", title: "PIN ready", pin, serial },
    });
    expect(replay.status).toBe(200);
    expect(replay.body.idempotentReplay).toBe(true);
    expect(replay.body.requestId).toBe(first.body.requestId);
    expect(replay.body.balance).toBe(6500);
    expect(replay.body.result).toEqual(first.body.result);

    const stockDoc = await ctx.db
      .collection("pin_stock")
      .findOne({ _id: new ObjectId(stockId) });
    expect(stockDoc.status).toBe("sold");
    expect(stockDoc.requestId.toString()).toBe(first.body.requestId);
    expect(stockDoc.soldAt).toBeInstanceOf(Date);

    const requestDoc = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(first.body.requestId) });
    expect(requestDoc).toMatchObject({
      status: "completed",
      fulfilment: "stock",
      resultType: "pin",
      maskedInputs: {},
    });
    expect(requestDoc.result.pin.encrypted).toBe(true);
    expect(requestDoc.result.serial.encrypted).toBe(true);
    const storedRequestText = JSON.stringify(requestDoc);
    expect(storedRequestText).not.toContain(pin);
    expect(storedRequestText).not.toContain(serial);

    const buyerDebits = await ctx.db
      .collection("transactions")
      .find({ userId: buyer.user._id, type: "debit" })
      .toArray();
    expect(buyerDebits).toHaveLength(1);
    expect(buyerDebits[0]).toMatchObject({
      idempotencyKey: key,
      amountKobo: 350000,
      status: "completed",
    });
    expect(
      (
        await ctx.db
          .collection("wallets")
          .findOne({ userId: buyer.user._id })
      ).balanceKobo,
    ).toBe(650000);

    expect(reveal.status).toBe(200);
    expect(reveal.body).toEqual({ success: true, pin, serial });

    const otherBuyer = await createBuyer(10000, "other");
    const deniedReveal = await ctx.request
      .get(`/api/requests/${first.body.requestId}/pin`)
      .set(otherBuyer.authHeader);
    expect(deniedReveal.status).toBe(403);

    const responsesToCheck = [
      (
        await ctx.request
          .get("/api/services/waec-checker-pin/requests")
          .set(buyer.authHeader)
      ).body,
      (
        await ctx.request
          .get("/api/services/history")
          .set(buyer.authHeader)
      ).body,
      (
        await ctx.request
          .get("/api/notifications")
          .set(buyer.authHeader)
      ).body,
      (
        await ctx.request
          .get("/api/admin/pin-stock?serviceId=waec-checker-pin")
          .set(admin.authHeader)
      ).body,
      (
        await ctx.request
          .get(`/api/requests/${first.body.requestId}/receipt`)
          .set(buyer.authHeader)
      ).body,
    ];
    for (const response of responsesToCheck) {
      const text = JSON.stringify(response);
      expect(text).not.toContain(pin);
      expect(text).not.toContain(serial);
    }

    const auditEntries = await ctx.db
      .collection("audit_logs")
      .find({ resourceId: new ObjectId(first.body.requestId) })
      .toArray();
    expect(auditEntries.length).toBeGreaterThan(0);
    const auditText = JSON.stringify(auditEntries);
    expect(auditText).not.toContain(pin);
    expect(auditText).not.toContain(serial);

    const adminNotifications = await ctx.request
      .get("/api/notifications?limit=50")
      .set(admin.authHeader);
    const lowNotification = adminNotifications.body.notifications.find(
      (entry) =>
        entry.type === "pin_stock_low" &&
        entry.serviceId === "waec-checker-pin",
    );
    expect(lowNotification).toBeTruthy();
    expect(JSON.stringify(adminNotifications.body)).not.toContain(pin);
    expect(JSON.stringify(adminNotifications.body)).not.toContain(serial);

    // Out of stock: clear error and no debit for a fresh buyer.
    const outOfStockKey = `out-${Date.now()}`;
    const outOfStock = await buyService(
      otherBuyer,
      "waec-checker-pin",
      outOfStockKey,
      {},
    );
    expect(outOfStock.status).toBe(409);
    expect(outOfStock.body.error.code).toBe("OUT_OF_STOCK");
    expect(outOfStock.body.error.message).toMatch(/out of stock/i);
    expect(
      await ctx.db
        .collection("wallets")
        .findOne({ userId: otherBuyer.user._id }),
    ).toMatchObject({ balanceKobo: 1000000 });
    expect(
      await ctx.db.collection("transactions").countDocuments({
        userId: otherBuyer.user._id,
        type: "debit",
      }),
    ).toBe(0);
    expect(
      await ctx.db.collection("service_requests").countDocuments({
        userId: otherBuyer.user._id,
      }),
    ).toBe(0);
    expect(JSON.stringify(ctx.logs)).not.toContain(pin);
    expect(JSON.stringify(ctx.logs)).not.toContain(serial);
  }, 30000);

  it("supports NECO tokens without a serial through purchase and PIN reveal", async () => {
    await resetStock();
    const token = secret("NECO-TOKEN-ONLY");
    const added = await addStock({ serviceId: "neco-token", token });
    expect(added.status).toBe(201);
    expect(added.body.item.hasSerial).toBe(false);

    const buyer = await createBuyer(10000, "neco");
    const purchased = await buyService(
      buyer,
      "neco-token",
      `neco-${Date.now()}`,
      {},
    );
    expect(purchased.status).toBe(200);
    expect(purchased.body.status).toBe("completed");
    expect(purchased.body.balance).toBe(7000);
    expect(purchased.body.result).toMatchObject({
      type: "pin",
      title: "PIN ready",
      pin: token,
    });
    expect(purchased.body.result).not.toHaveProperty("serial");

    const stored = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(purchased.body.requestId) });
    expect(stored.result.pin.encrypted).toBe(true);
    expect(stored.result.serial).toBeUndefined();

    const reveal = await ctx.request
      .get(`/api/requests/${purchased.body.requestId}/pin`)
      .set(buyer.authHeader);
    expect(reveal.status).toBe(200);
    expect(reveal.body).toEqual({ success: true, pin: token });
  }, 30000);

  it("sells exactly 5 PINs to 20 parallel buyers with exactly 5 debits", async () => {
    await resetStock();
    const seededPins = new Set();
    for (let index = 0; index < 5; index += 1) {
      const pin = secret(`PARALLEL-PIN-${index}`);
      const serial = secret(`PARALLEL-SERIAL-${index}`);
      seededPins.add(pin);
      const added = await addStock({
        serviceId: "waec-verification-pin",
        pin,
        serial,
      });
      expect(added.status).toBe(201);
    }

    const buyers = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        createBuyer(10000, `parallel-${index}`),
      ),
    );
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const responses = await Promise.all(
      buyers.map((buyer, index) =>
        buyService(
          buyer,
          "waec-verification-pin",
          `parallel-${suffix}-${index}`,
          {},
        ),
      ),
    );

    const successes = responses.filter((response) => response.status === 200);
    const failures = responses.filter((response) => response.status === 409);
    expect(successes).toHaveLength(5);
    expect(failures).toHaveLength(15);
    for (const failure of failures) {
      expect(failure.body.error.code).toBe("OUT_OF_STOCK");
    }

    const returnedPins = successes.map(
      (response) => response.body.result.pin,
    );
    expect(returnedPins.filter(Boolean)).toHaveLength(5);
    expect(new Set(returnedPins).size).toBe(5);
    expect(new Set(returnedPins)).toEqual(seededPins);
    expect(
      new Set(successes.map((response) => response.body.requestId)).size,
    ).toBe(5);

    expect(
      await ctx.db.collection("pin_stock").countDocuments({
        serviceId: "waec-verification-pin",
        status: "sold",
      }),
    ).toBe(5);
    expect(
      await ctx.db.collection("pin_stock").countDocuments({
        serviceId: "waec-verification-pin",
        status: "available",
      }),
    ).toBe(0);
    expect(
      await ctx.db.collection("service_requests").countDocuments({
        serviceId: "waec-verification-pin",
        status: "completed",
      }),
    ).toBe(5);
    const debits = await ctx.db
      .collection("transactions")
      .find({
        type: "debit",
        idempotencyKey: { $regex: `^parallel-${suffix}-` },
      })
      .toArray();
    expect(debits).toHaveLength(5);
    expect(
      debits.reduce((sum, transaction) => sum + transaction.amountKobo, 0),
    ).toBe(5 * 500000);

    for (let index = 0; index < buyers.length; index += 1) {
      const buyer = buyers[index];
      const response = responses[index];
      const wallet = await ctx.db
        .collection("wallets")
        .findOne({ userId: buyer.user._id });
      const debitCount = await ctx.db
        .collection("transactions")
        .countDocuments({ userId: buyer.user._id, type: "debit" });
      if (response.status === 200) {
        expect(wallet.balanceKobo).toBe(500000);
        expect(debitCount).toBe(1);
        expect(response.body.result.pin).toBeTruthy();
        expect(response.body.status).toBe("completed");
        const request = await ctx.db
          .collection("service_requests")
          .findOne({ _id: new ObjectId(response.body.requestId) });
        expect(request.debitTransactionId).toBeTruthy();
        expect(request.stockItemId).toBeTruthy();
      } else {
        expect(wallet.balanceKobo).toBe(1000000);
        expect(debitCount).toBe(0);
      }
    }
  }, 60000);

  it("replaces a faulty sold PIN once and refunds once without restocking sold PINs", async () => {
    await resetStock();
    const pinA = secret("REPLACE-PIN-A");
    const serialA = secret("REPLACE-SERIAL-A");
    const pinB = secret("REFUND-PIN-B");
    const serialB = secret("REFUND-SERIAL-B");
    const pinC = secret("REPLACE-PIN-C");
    const serialC = secret("REPLACE-SERIAL-C");
    const itemA = await addStock({
      serviceId: "waec-checker-pin",
      pin: pinA,
      serial: serialA,
    });
    const itemB = await addStock({
      serviceId: "waec-checker-pin",
      pin: pinB,
      serial: serialB,
    });
    const itemC = await addStock({
      serviceId: "waec-checker-pin",
      pin: pinC,
      serial: serialC,
    });
    expect([itemA.status, itemB.status, itemC.status]).toEqual([201, 201, 201]);

    const buyer1 = await createBuyer(20000, "replace");
    const buyer2 = await createBuyer(20000, "refund");
    const boughtA = await buyService(
      buyer1,
      "waec-checker-pin",
      `replace-a-${Date.now()}`,
      {},
    );
    const boughtB = await buyService(
      buyer2,
      "waec-checker-pin",
      `refund-b-${Date.now()}`,
      {},
    );
    expect(boughtA.status).toBe(200);
    expect(boughtA.body.result).toMatchObject({ pin: pinA, serial: serialA });
    expect(boughtB.status).toBe(200);
    expect(boughtB.body.result).toMatchObject({ pin: pinB, serial: serialB });

    const soldA = await ctx.db
      .collection("pin_stock")
      .findOne({ requestId: new ObjectId(boughtA.body.requestId) });
    const soldB = await ctx.db
      .collection("pin_stock")
      .findOne({ requestId: new ObjectId(boughtB.body.requestId) });
    expect(soldA._id.toString()).toBe(itemA.body.item.id);
    expect(soldB._id.toString()).toBe(itemB.body.item.id);
    expect(
      await ctx.db
        .collection("pin_stock")
        .countDocuments({ status: "available" }),
    ).toBe(1);

    const missingReason = await ctx.request
      .post(`/api/admin/pin-stock/${soldA._id}/replace`)
      .set(admin.authHeader)
      .send({});
    expect(missingReason.status).toBe(400);
    expect(missingReason.body.error.code).toBe("VALIDATION_ERROR");

    const replaced = await ctx.request
      .post(`/api/admin/pin-stock/${soldA._id}/replace`)
      .set(admin.authHeader)
      .send({ reason: "Faulty PIN" });
    expect(replaced.status).toBe(200);
    expect(replaced.body.item.replacedAt).toBeTruthy();
    expect(replaced.body.replacement.status).toBe("sold");
    expect(replaced.body.replacement.id).toBe(itemC.body.item.id);
    const replacedText = JSON.stringify(replaced.body);
    for (const value of [pinA, serialA, pinB, serialB, pinC, serialC]) {
      expect(replacedText).not.toContain(value);
    }

    const oldStock = await ctx.db
      .collection("pin_stock")
      .findOne({ _id: soldA._id });
    expect(oldStock.status).toBe("sold");
    expect(oldStock.replacedByItemId.toString()).toBe(itemC.body.item.id);
    const replacementStock = await ctx.db
      .collection("pin_stock")
      .findOne({ _id: new ObjectId(itemC.body.item.id) });
    expect(replacementStock.status).toBe("sold");
    expect(replacementStock.replacementForItemId.toString()).toBe(
      soldA._id.toString(),
    );
    expect(replacementStock.requestId.toString()).toBe(
      boughtA.body.requestId,
    );
    expect(
      await ctx.db
        .collection("pin_stock")
        .countDocuments({ status: "available" }),
    ).toBe(0);

    const requestA = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(boughtA.body.requestId) });
    expect(
      decryptValue(requestA.result.pin, ctx.config.fieldEncryptionKey),
    ).toBe(pinC);
    expect(
      decryptValue(requestA.result.serial, ctx.config.fieldEncryptionKey),
    ).toBe(serialC);
    const revealA = await ctx.request
      .get(`/api/requests/${boughtA.body.requestId}/pin`)
      .set(buyer1.authHeader);
    expect(revealA.status).toBe(200);
    expect(revealA.body).toEqual({ success: true, pin: pinC, serial: serialC });

    const replaceAudit = await ctx.db
      .collection("audit_logs")
      .findOne({ action: "admin.pin_stock.replaced" });
    expect(replaceAudit.resourceId.toString()).toBe(boughtA.body.requestId);
    expect(replaceAudit.metadata.reason).toBe("Faulty PIN");
    for (const value of [pinA, serialA, pinB, serialB, pinC, serialC]) {
      expect(JSON.stringify(replaceAudit)).not.toContain(value);
    }

    const secondReplace = await ctx.request
      .post(`/api/admin/pin-stock/${soldA._id}/replace`)
      .set(admin.authHeader)
      .send({ reason: "Still faulty" });
    expect(secondReplace.status).toBe(409);
    expect(secondReplace.body.error.code).toBe("PIN_ALREADY_REPLACED");

    const refundAfterReplace = await ctx.request
      .post(`/api/admin/pin-stock/${soldA._id}/refund`)
      .set(admin.authHeader)
      .send({ reason: "Refund instead" });
    expect(refundAfterReplace.status).toBe(409);
    expect(refundAfterReplace.body.error.code).toBe("PIN_ALREADY_REPLACED");

    // No spare stock remains for replacing B, and B is unchanged.
    const replaceWithoutStock = await ctx.request
      .post(`/api/admin/pin-stock/${soldB._id}/replace`)
      .set(admin.authHeader)
      .send({ reason: "Bad token" });
    expect(replaceWithoutStock.status).toBe(409);
    expect(replaceWithoutStock.body.error.code).toBe("OUT_OF_STOCK");

    const refunded = await ctx.request
      .post(`/api/admin/pin-stock/${soldB._id}/refund`)
      .set(admin.authHeader)
      .send({ reason: "Dead PIN" });
    expect(refunded.status).toBe(200);
    expect(refunded.body.idempotentReplay).toBe(false);
    expect(refunded.body.refundReference).toBeTruthy();
    expect(refunded.body.balanceAfter).toBe(20000);
    expect(refunded.body.item.status).toBe("sold");
    expect(refunded.body.item.refundedAt).toBeTruthy();

    const refundReplay = await ctx.request
      .post(`/api/admin/pin-stock/${soldB._id}/refund`)
      .set(admin.authHeader)
      .send({ reason: "Dead PIN" });
    expect(refundReplay.status).toBe(200);
    expect(refundReplay.body.idempotentReplay).toBe(true);
    expect(refundReplay.body.refundReference).toBe(
      refunded.body.refundReference,
    );
    expect(refundReplay.body.balanceAfter).toBe(20000);

    const refundedRequest = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(boughtB.body.requestId) });
    expect(refundedRequest.status).toBe("refunded");
    expect(refundedRequest.refundReference).toBe(
      refunded.body.refundReference,
    );
    const buyer2Transactions = await ctx.db
      .collection("transactions")
      .find({ userId: buyer2.user._id })
      .toArray();
    expect(
      buyer2Transactions.filter((entry) => entry.type === "debit"),
    ).toHaveLength(1);
    const refundCredits = buyer2Transactions.filter(
      (entry) => entry.type === "credit" && entry.reason === "refund",
    );
    expect(refundCredits).toHaveLength(1);
    expect(refundCredits[0]).toMatchObject({
      amountKobo: 350000,
      reason: "refund",
    });
    expect(
      (
        await ctx.db
          .collection("wallets")
          .findOne({ userId: buyer2.user._id })
      ).balanceKobo,
    ).toBe(2000000);

    const refundedStock = await ctx.db
      .collection("pin_stock")
      .findOne({ _id: soldB._id });
    expect(refundedStock.status).toBe("sold");
    expect(refundedStock.refundedAt).toBeTruthy();
    expect(
      await ctx.db
        .collection("pin_stock")
        .countDocuments({ status: "available" }),
    ).toBe(0);
    expect(
      await ctx.db.collection("pin_stock").countDocuments({
        serviceId: "waec-checker-pin",
        status: "sold",
      }),
    ).toBe(3);

    const refundAudit = await ctx.db
      .collection("audit_logs")
      .findOne({ action: "admin.pin_stock.refunded" });
    expect(refundAudit.metadata.reason).toBe("Dead PIN");
    for (const value of [pinA, serialA, pinB, serialB, pinC, serialC]) {
      expect(JSON.stringify(refundAudit)).not.toContain(value);
    }
    const buyerNotifications = await ctx.request
      .get("/api/notifications?limit=50")
      .set(buyer2.authHeader);
    expect(
      buyerNotifications.body.notifications.some(
        (entry) => entry.type === "refunded",
      ),
    ).toBe(true);
    for (const value of [pinA, serialA, pinB, serialB, pinC, serialC]) {
      expect(JSON.stringify(buyerNotifications.body)).not.toContain(value);
    }
    const adminStockList = await ctx.request
      .get("/api/admin/pin-stock?limit=100")
      .set(admin.authHeader);
    for (const value of [pinA, serialA, pinB, serialB, pinC, serialC]) {
      expect(JSON.stringify(adminStockList.body)).not.toContain(value);
    }
  }, 30000);

  it("notifies admins at the configured low-stock threshold and deduplicates unread alerts", async () => {
    await resetStock();
    expect(ctx.config.pinStockLowThreshold).toBe(2);
    const pin1 = secret("LOW-PIN-1");
    const pin2 = secret("LOW-PIN-2");
    const pin3 = secret("LOW-PIN-3");
    expect(
      (await addStock({ serviceId: "neco-everify-pin", pin: pin1 })).status,
    ).toBe(201);
    expect(
      (await addStock({ serviceId: "neco-everify-pin", pin: pin2 })).status,
    ).toBe(201);
    expect(
      await ctx.db.collection("notifications").countDocuments({
        type: "pin_stock_low",
      }),
    ).toBe(0);

    const buyer = await createBuyer(20000, "lowstock");
    const buy1 = await buyService(
      buyer,
      "neco-everify-pin",
      `low-1-${Date.now()}`,
      {},
    );
    expect(buy1.status).toBe(200);

    let lowNotifications = await ctx.db
      .collection("notifications")
      .find({
        type: "pin_stock_low",
        serviceId: "neco-everify-pin",
      })
      .toArray();
    expect(lowNotifications).toHaveLength(1);
    expect(lowNotifications[0].userId.toString()).toBe(
      admin.user._id.toString(),
    );
    expect(lowNotifications[0].body).toContain("1 PIN(s) available");
    expect(lowNotifications[0].body).toContain("threshold 2");
    for (const value of [pin1, pin2, pin3]) {
      expect(JSON.stringify(lowNotifications)).not.toContain(value);
    }
    const notificationId = lowNotifications[0]._id.toString();

    const buy2 = await buyService(
      buyer,
      "neco-everify-pin",
      `low-2-${Date.now()}`,
      {},
    );
    expect(buy2.status).toBe(200);
    lowNotifications = await ctx.db
      .collection("notifications")
      .find({
        type: "pin_stock_low",
        serviceId: "neco-everify-pin",
      })
      .toArray();
    expect(lowNotifications).toHaveLength(1);

    const markRead = await ctx.request
      .post(`/api/notifications/${notificationId}/read`)
      .set(admin.authHeader);
    expect(markRead.status).toBe(200);

    const addedThird = await addStock({
      serviceId: "neco-everify-pin",
      pin: pin3,
    });
    expect(addedThird.status).toBe(201);
    const disabledThird = await ctx.request
      .post(`/api/admin/pin-stock/${addedThird.body.item.id}/disable`)
      .set(admin.authHeader);
    expect(disabledThird.status).toBe(200);
    lowNotifications = await ctx.db
      .collection("notifications")
      .find({
        type: "pin_stock_low",
        serviceId: "neco-everify-pin",
      })
      .toArray();
    expect(lowNotifications).toHaveLength(2);
    expect(lowNotifications[1].body).toContain("0 PIN(s) available");
    const adminNotifications = await ctx.request
      .get("/api/notifications?limit=50")
      .set(admin.authHeader);
    for (const value of [pin1, pin2, pin3]) {
      expect(JSON.stringify(adminNotifications.body)).not.toContain(value);
    }
  }, 30000);

  it("still lets staff manually complete legacy pending WAEC and NECO PIN requests", async () => {
    const staff = await createAndLogin(ctx, ctx.request, {
      email: `legacy-staff-${Date.now()}@example.test`,
      role: "staff",
      emailVerified: true,
    });
    const waecBuyer = await createBuyer(10000, "legacy-waec");
    const necoBuyer = await createBuyer(10000, "legacy-neco");

    const insertPending = async ({
      buyer,
      serviceId,
      serviceName,
      category,
      amount,
      providerKey,
    }) => {
      const _id = new ObjectId();
      const now = new Date();
      const reference = `SRV-${_id.toHexString().toUpperCase()}`;
      await ctx.db.collection("service_requests").insertOne({
        _id,
        userId: buyer.user._id,
        serviceId,
        resultType: "pin",
        serviceName,
        category,
        amount,
        currency: "NGN",
        reference,
        status: "pending",
        idempotencyKey: `legacy-${serviceId}-${Date.now()}-${Math.random()}`,
        maskedInputs: {
          deliveryEmail: { encrypted: false, masked: "le***@example.test" },
        },
        sensitiveHashes: {},
        providerKey,
        fulfilment: "manual",
        createdAt: now,
        updatedAt: now,
      });
      return _id.toHexString();
    };

    const waecRequestId = await insertPending({
      buyer: waecBuyer,
      serviceId: "waec-checker-pin",
      serviceName: "Checker PIN",
      category: "waec",
      amount: 3500,
      providerKey: "waec.pin",
    });
    const necoRequestId = await insertPending({
      buyer: necoBuyer,
      serviceId: "neco-token",
      serviceName: "Token",
      category: "neco",
      amount: 3000,
      providerKey: "neco.pin",
    });

    for (const id of [waecRequestId, necoRequestId]) {
      const claimed = await ctx.request
        .post(`/api/staff/queue/${id}/claim`)
        .set(staff.authHeader)
        .send({});
      expect(claimed.status).toBe(200);
    }

    const manualWaecPin = secret("LEGACY-WAEC-PIN");
    const manualWaecSerial = secret("LEGACY-WAEC-SERIAL");
    const manualNecoPin = secret("LEGACY-NECO-TOKEN");

    const waecMissingSerial = await ctx.request
      .post(`/api/staff/queue/${waecRequestId}/complete`)
      .set(staff.authHeader)
      .send({ result: { pin: manualWaecPin } });
    expect(waecMissingSerial.status).toBe(400);
    expect(waecMissingSerial.body.error.code).toBe("INVALID_PIN_RESULT");
    expect(JSON.stringify(waecMissingSerial.body)).not.toContain(manualWaecPin);

    const completedWaec = await ctx.request
      .post(`/api/staff/queue/${waecRequestId}/complete`)
      .set(staff.authHeader)
      .send({
        result: { pin: manualWaecPin, serial: manualWaecSerial },
      });
    expect(completedWaec.status).toBe(200);
    expect(completedWaec.body.request.status).toBe("completed");
    expect(JSON.stringify(completedWaec.body)).not.toContain(manualWaecPin);
    expect(JSON.stringify(completedWaec.body)).not.toContain(manualWaecSerial);

    const completedNeco = await ctx.request
      .post(`/api/staff/queue/${necoRequestId}/complete`)
      .set(staff.authHeader)
      .send({ result: { pin: manualNecoPin } });
    expect(completedNeco.status).toBe(200);
    expect(completedNeco.body.request.status).toBe("completed");
    expect(JSON.stringify(completedNeco.body)).not.toContain(manualNecoPin);

    const storedNeco = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(necoRequestId) });
    expect(storedNeco.result.pin.encrypted).toBe(true);
    expect(storedNeco.result.serial).toBeUndefined();

    const waecReveal = await ctx.request
      .get(`/api/requests/${waecRequestId}/pin`)
      .set(waecBuyer.authHeader);
    expect(waecReveal.status).toBe(200);
    expect(waecReveal.body).toEqual({
      success: true,
      pin: manualWaecPin,
      serial: manualWaecSerial,
    });

    const necoReveal = await ctx.request
      .get(`/api/requests/${necoRequestId}/pin`)
      .set(necoBuyer.authHeader);
    expect(necoReveal.status).toBe(200);
    expect(necoReveal.body).toEqual({ success: true, pin: manualNecoPin });
  }, 30000);

  it("sells multiple PINs atomically for every stock service with pricing, reveal, replay and history parity", async () => {
    await resetStock();
    const buyer = await createBuyer(200000, "multi");
    const services = [
      {
        id: "waec-checker-pin",
        unitPrice: 3500,
        requiresSerial: true,
      },
      {
        id: "waec-verification-pin",
        unitPrice: 5000,
        requiresSerial: true,
      },
      {
        id: "neco-token",
        unitPrice: 3000,
        requiresSerial: false,
      },
      {
        id: "neco-everify-pin",
        unitPrice: 4500,
        requiresSerial: false,
      },
    ];

    let cumulativeSpent = 0;
    for (const [serviceIndex, item] of services.entries()) {
      const seeded = [];
      for (let index = 0; index < 2; index += 1) {
        const pin = secret(`MULTI-${serviceIndex}-PIN-${index}`);
        const serial = item.requiresSerial
          ? secret(`MULTI-${serviceIndex}-SERIAL-${index}`)
          : undefined;
        const added = await addStock({
          serviceId: item.id,
          pin,
          ...(serial ? { serial } : {}),
        });
        expect(added.status, `${item.id} stock`).toBe(201);
        seeded.push({
          pin,
          ...(serial ? { serial } : {}),
          stockId: added.body.item.id,
        });
      }

      const key = `multi-${item.id}-${Date.now()}`;
      const purchased = await buyService(buyer, item.id, key, {}, 2);
      expect(purchased.status, item.id).toBe(200);
      const expectedAmount = item.unitPrice * 2;
      cumulativeSpent += expectedAmount;
      expect(purchased.body).toMatchObject({
        success: true,
        status: "completed",
        serviceId: item.id,
        amount: expectedAmount,
        quantity: 2,
        balance: 200000 - cumulativeSpent,
        result: {
          type: "pin",
          title: "PIN ready",
          quantity: 2,
        },
      });
      expect(purchased.body.result.pins).toHaveLength(2);
      const byPin = new Map(
        purchased.body.result.pins.map((entry) => [entry.pin, entry]),
      );
      expect(new Set(byPin.keys())).toEqual(
        new Set(seeded.map((entry) => entry.pin)),
      );
      for (const entry of seeded) {
        expect(byPin.get(entry.pin)).toEqual({
          pin: entry.pin,
          ...(entry.serial ? { serial: entry.serial } : {}),
        });
      }

      const requestDoc = await ctx.db
        .collection("service_requests")
        .findOne({ _id: new ObjectId(purchased.body.requestId) });
      expect(requestDoc).toMatchObject({
        status: "completed",
        serviceId: item.id,
        amount: expectedAmount,
        unitPrice: item.unitPrice,
        quantity: 2,
        result: {
          type: "pin",
          title: "PIN ready",
          quantity: 2,
        },
      });
      expect(requestDoc.stockItemId).toBeTruthy();
      expect(requestDoc.stockItemIds).toHaveLength(2);
      expect(requestDoc.stockItemIds.map(String)).toEqual(
        expect.arrayContaining(seeded.map((entry) => entry.stockId)),
      );
      expect(requestDoc.result.pins).toHaveLength(2);
      for (const entry of requestDoc.result.pins) {
        expect(entry.pin.encrypted).toBe(true);
        expect(typeof entry.stockItemId).toBe("string");
        if (item.requiresSerial) {
          expect(entry.serial.encrypted).toBe(true);
        } else {
          expect(entry.serial).toBeUndefined();
        }
      }
      const storedText = JSON.stringify(requestDoc);
      for (const entry of seeded) {
        expect(storedText).not.toContain(entry.pin);
        if (entry.serial) expect(storedText).not.toContain(entry.serial);
      }

      const soldStock = await ctx.db
        .collection("pin_stock")
        .find({ requestId: new ObjectId(purchased.body.requestId) })
        .toArray();
      expect(soldStock).toHaveLength(2);
      expect(soldStock.every((entry) => entry.status === "sold")).toBe(true);

      const reveal = await ctx.request
        .get(`/api/services/${item.id}/requests`)
        .set(buyer.authHeader);
      expect(reveal.status).toBe(200);
      expect(reveal.body.requests[0]).toMatchObject({
        status: "completed",
        price: expectedAmount,
        quantity: 2,
      });
      const history = await ctx.request
        .get("/api/services/history")
        .set(buyer.authHeader);
      const historyEntry = history.body.entries.find(
        (entry) => entry.reference === purchased.body.reference,
      );
      expect(historyEntry).toMatchObject({
        serviceId: item.id,
        amount: expectedAmount,
        quantity: 2,
      });

      const revealed = await ctx.request
        .get(`/api/requests/${purchased.body.requestId}/pin`)
        .set(buyer.authHeader);
      expect(revealed.status, item.id).toBe(200);
      expect(revealed.body.pins).toHaveLength(2);
      expect(new Set(revealed.body.pins.map((entry) => entry.pin))).toEqual(
        new Set(seeded.map((entry) => entry.pin)),
      );

      const replay = await buyService(buyer, item.id, key, {}, 2);
      expect(replay.status).toBe(200);
      expect(replay.body.idempotentReplay).toBe(true);
      expect(replay.body.requestId).toBe(purchased.body.requestId);
      expect(replay.body.balance).toBe(purchased.body.balance);
      expect(replay.body.result).toEqual(purchased.body.result);
    }

    const transactions = await ctx.db
      .collection("transactions")
      .find({ userId: buyer.user._id, type: "debit" })
      .toArray();
    expect(transactions).toHaveLength(services.length);
    expect(
      transactions.reduce((sum, entry) => sum + entry.amountKobo, 0),
    ).toBe(cumulativeSpent * 100);
    expect(transactions.every((entry) => entry.metadata?.quantity === 2)).toBe(
      true,
    );
    expect(
      (
        await ctx.db
          .collection("wallets")
          .findOne({ userId: buyer.user._id })
      ).balanceKobo,
    ).toBe((200000 - cumulativeSpent) * 100);
    const storedLogs = JSON.stringify(ctx.logs);
    for (const value of rawSecrets) {
      expect(storedLogs).not.toContain(value);
    }
  }, 60000);

  it("rejects invalid quantities and rolls back stock when a multi-PIN purchase cannot be fulfilled", async () => {
    await resetStock();
    const buyer = await createBuyer(50000, "invalid-qty");
    const invalidQuantities = [0, -1, 1.5, 21, "2.5", "abc", true, ""];
    for (const [index, quantity] of invalidQuantities.entries()) {
      const response = await buyService(
        buyer,
        "waec-checker-pin",
        `invalid-qty-${index}-${Date.now()}`,
        {},
        quantity,
      );
      expect(response.status, String(quantity)).toBe(422);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
      expect(response.body.error.details.fields.quantity).toMatch(
        /whole number between 1 and 20/i,
      );
    }
    expect(
      await ctx.db
        .collection("transactions")
        .countDocuments({ userId: buyer.user._id, type: "debit" }),
    ).toBe(0);
    expect(
      await ctx.db
        .collection("service_requests")
        .countDocuments({ userId: buyer.user._id }),
    ).toBe(0);

    for (let index = 0; index < 2; index += 1) {
      const added = await addStock({
        serviceId: "waec-checker-pin",
        pin: secret(`ROLLBACK-PIN-${index}`),
        serial: secret(`ROLLBACK-SERIAL-${index}`),
      });
      expect(added.status).toBe(201);
    }

    const tooMany = await buyService(
      buyer,
      "waec-checker-pin",
      `too-many-${Date.now()}`,
      {},
      3,
    );
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error.code).toBe("OUT_OF_STOCK");
    expect(tooMany.body.error.message).toMatch(/no charge was made/i);
    expect(
      await ctx.db
        .collection("transactions")
        .countDocuments({ userId: buyer.user._id, type: "debit" }),
    ).toBe(0);
    expect(
      await ctx.db
        .collection("service_requests")
        .countDocuments({ userId: buyer.user._id }),
    ).toBe(0);
    expect(
      await ctx.db.collection("pin_stock").countDocuments({
        serviceId: "waec-checker-pin",
        status: "available",
      }),
    ).toBe(2);

    const lowBalanceBuyer = await createBuyer(4000, "low-multi");
    const insufficient = await buyService(
      lowBalanceBuyer,
      "waec-checker-pin",
      `insufficient-multi-${Date.now()}`,
      {},
      2,
    );
    expect(insufficient.status).toBe(402);
    expect(insufficient.body.error.code).toBe("INSUFFICIENT_BALANCE");
    expect(
      await ctx.db.collection("pin_stock").countDocuments({
        serviceId: "waec-checker-pin",
        status: "available",
      }),
    ).toBe(2);
    expect(
      await ctx.db
        .collection("service_requests")
        .countDocuments({ userId: lowBalanceBuyer.user._id }),
    ).toBe(0);
    expect(
      (
        await ctx.db
          .collection("wallets")
          .findOne({ userId: lowBalanceBuyer.user._id })
      ).balanceKobo,
    ).toBe(400000);
  }, 30000);

  it("replaces and refunds individual PINs in a multi-PIN purchase without over-refunding", async () => {
    await resetStock();
    const buyer = await createBuyer(20000, "multi-refund");
    const seeded = [];
    for (let index = 0; index < 3; index += 1) {
      const pin = secret(`MULTI-REFUND-PIN-${index}`);
      const serial = secret(`MULTI-REFUND-SERIAL-${index}`);
      const added = await addStock({
        serviceId: "waec-checker-pin",
        pin,
        serial,
      });
      expect(added.status).toBe(201);
      seeded.push({ pin, serial, stockId: added.body.item.id });
    }

    const bought = await buyService(
      buyer,
      "waec-checker-pin",
      `multi-refund-${Date.now()}`,
      {},
      2,
    );
    expect(bought.status).toBe(200);
    expect(bought.body.amount).toBe(7000);
    expect(bought.body.balance).toBe(13000);
    const requestId = bought.body.requestId;
    const requestBefore = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(requestId) });
    const [firstItemId, secondItemId] = requestBefore.stockItemIds.map(String);
    expect(new Set([firstItemId, secondItemId])).toEqual(
      new Set([seeded[0].stockId, seeded[1].stockId]),
    );

    const replaced = await ctx.request
      .post(`/api/admin/pin-stock/${firstItemId}/replace`)
      .set(admin.authHeader)
      .send({ reason: "Faulty first PIN" });
    expect(replaced.status).toBe(200);
    expect(replaced.body.replacement.id).toBe(seeded[2].stockId);
    const afterReplace = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(requestId) });
    expect(afterReplace.stockItemId.toString()).toBe(seeded[2].stockId);
    expect(afterReplace.stockItemIds.map(String)).toEqual([
      seeded[2].stockId,
      secondItemId,
    ]);
    expect(afterReplace.result.pins).toHaveLength(2);
    expect(
      decryptValue(
        afterReplace.result.pins[0].pin,
        ctx.config.fieldEncryptionKey,
      ),
    ).toBe(seeded[2].pin);
    expect(
      decryptValue(
        afterReplace.result.pins[1].pin,
        ctx.config.fieldEncryptionKey,
      ),
    ).toBe(seeded[1].pin);
    expect(afterReplace.result.pins[0].stockItemId).toBe(seeded[2].stockId);
    expect(afterReplace.result.pins[1].stockItemId).toBe(secondItemId);

    const partial = await ctx.request
      .post(`/api/admin/pin-stock/${secondItemId}/refund`)
      .set(admin.authHeader)
      .send({ reason: "Faulty second PIN" });
    expect(partial.status).toBe(200);
    expect(partial.body.idempotentReplay).toBe(false);
    expect(partial.body.refundReference).toBeTruthy();
    expect(partial.body.balanceAfter).toBe(16500);
    const afterPartial = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(requestId) });
    expect(afterPartial.status).toBe("completed");
    expect(afterPartial.refundedAmount).toBe(3500);
    expect(afterPartial.result.pins[0].refunded).not.toBe(true);
    expect(afterPartial.result.pins[1]).toMatchObject({
      refunded: true,
      refundReference: partial.body.refundReference,
    });

    const revealPartial = await ctx.request
      .get(`/api/requests/${requestId}/pin`)
      .set(buyer.authHeader);
    expect(revealPartial.status).toBe(200);
    expect(revealPartial.body).toEqual({
      success: true,
      pins: [{ pin: seeded[2].pin, serial: seeded[2].serial }],
    });

    const partialReplay = await ctx.request
      .post(`/api/admin/pin-stock/${secondItemId}/refund`)
      .set(admin.authHeader)
      .send({ reason: "Faulty second PIN" });
    expect(partialReplay.status).toBe(200);
    expect(partialReplay.body.idempotentReplay).toBe(true);
    expect(partialReplay.body.refundReference).toBe(partial.body.refundReference);
    expect(partialReplay.body.balanceAfter).toBe(16500);

    const remaining = await ctx.request
      .post(`/api/admin/pin-stock/${seeded[2].stockId}/refund`)
      .set(admin.authHeader)
      .send({ reason: "Replacement also faulty" });
    expect(remaining.status).toBe(200);
    expect(remaining.body.idempotentReplay).toBe(false);
    expect(remaining.body.balanceAfter).toBe(20000);
    const afterAll = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(requestId) });
    expect(afterAll.status).toBe("refunded");
    expect(afterAll.refundedAmount).toBe(7000);
    expect(afterAll.result.pins.every((entry) => entry.refunded)).toBe(true);
    const revealAll = await ctx.request
      .get(`/api/requests/${requestId}/pin`)
      .set(buyer.authHeader);
    expect(revealAll.status).toBe(404);
    const cardAll = await ctx.request
      .get(`/api/requests/${requestId}/pin-card`)
      .set(buyer.authHeader);
    expect(cardAll.status).toBe(409);
    expect(cardAll.body.error.code).toBe("PIN_CARD_REFUNDED");
    const credits = await ctx.db
      .collection("transactions")
      .find({
        userId: buyer.user._id,
        type: "credit",
        reason: "refund",
      })
      .toArray();
    expect(credits).toHaveLength(2);
    expect(
      credits.reduce((sum, entry) => sum + entry.amountKobo, 0),
    ).toBe(700000);
    expect(
      (
        await ctx.db
          .collection("wallets")
          .findOne({ userId: buyer.user._id })
      ).balanceKobo,
    ).toBe(2000000);
    expect(
      await ctx.db.collection("audit_logs").findOne({
        action: "admin.pin_stock.refunded",
        "metadata.stockItemId": secondItemId,
      }),
    ).toMatchObject({
      metadata: {
        partial: true,
        reason: "Faulty second PIN",
      },
    });
    expect(
      await ctx.db.collection("audit_logs").findOne({
        action: "admin.pin_stock.refunded",
        "metadata.stockItemId": seeded[2].stockId,
      }),
    ).toMatchObject({
      metadata: {
        partial: false,
        reason: "Replacement also faulty",
      },
    });

    // A whole-request admin refund after a partial item refund only returns
    // the remaining balance for the request.
    const extra = [];
    for (let index = 0; index < 2; index += 1) {
      const pin = secret(`MULTI-REMAINDER-PIN-${index}`);
      const serial = secret(`MULTI-REMAINDER-SERIAL-${index}`);
      const added = await addStock({
        serviceId: "waec-checker-pin",
        pin,
        serial,
      });
      expect(added.status).toBe(201);
      extra.push({ pin, serial, stockId: added.body.item.id });
    }
    const buyer2 = await createBuyer(20000, "multi-remainder");
    const secondBuy = await buyService(
      buyer2,
      "waec-checker-pin",
      `multi-remainder-${Date.now()}`,
      {},
      2,
    );
    expect(secondBuy.status).toBe(200);
    expect(secondBuy.body.balance).toBe(13000);
    const secondRequest = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(secondBuy.body.requestId) });
    const partialSecond = await ctx.request
      .post(
        `/api/admin/pin-stock/${secondRequest.stockItemIds[0].toString()}/refund`,
      )
      .set(admin.authHeader)
      .send({ reason: "One bad PIN" });
    expect(partialSecond.status).toBe(200);
    expect(partialSecond.body.balanceAfter).toBe(16500);
    const wholeRefund = await ctx.request
      .post(`/api/admin/service-requests/${secondBuy.body.requestId}/refund`)
      .set(admin.authHeader)
      .send({ reason: "Refund the rest" });
    expect(wholeRefund.status).toBe(200);
    expect(wholeRefund.body.balanceAfter).toBe(20000);
    const secondCredits = await ctx.db
      .collection("transactions")
      .find({
        userId: buyer2.user._id,
        type: "credit",
        reason: "refund",
      })
      .toArray();
    expect(secondCredits).toHaveLength(2);
    expect(
      secondCredits.reduce((sum, entry) => sum + entry.amountKobo, 0),
    ).toBe(700000);
    const secondFinal = await ctx.db
      .collection("service_requests")
      .findOne({ _id: new ObjectId(secondBuy.body.requestId) });
    expect(secondFinal.status).toBe("refunded");
    expect(secondFinal.refundedAmount).toBe(7000);
  }, 30000);

  it("never writes raw PINs or serials into logs, audit, notifications or stored records", async () => {
    expect(rawSecrets.length).toBeGreaterThan(0);
    expect(ctx.logs.length).toBeGreaterThan(0);
    const logText = JSON.stringify(ctx.logs);
    const collections = [
      "audit_logs",
      "notifications",
      "pin_stock",
      "service_requests",
      "transactions",
    ];
    const storedTexts = {};
    for (const name of collections) {
      storedTexts[name] = JSON.stringify(
        await ctx.db.collection(name).find({}).toArray(),
      );
    }
    for (const value of rawSecrets) {
      expect(logText).not.toContain(value);
      for (const name of collections) {
        expect(storedTexts[name], `${name} leaked raw secret`).not.toContain(
          value,
        );
      }
    }
  });
});
