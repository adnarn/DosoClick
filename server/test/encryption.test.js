import { ObjectId } from "mongodb";
import { describe, expect, it, vi } from "vitest";

import {
  decryptServiceInputs,
  encryptValue,
  maskServiceInputs,
} from "../src/utils/encryption.js";

const FIELD_ENCRYPTION_KEY = "01234567890123456789012345678901";
const field = { name: "nin", sensitive: true };

const makeAuditDb = () => {
  const entries = [];
  return {
    entries,
    collection: () => ({
      insertOne: vi.fn(async (entry) => entries.push(entry)),
    }),
  };
};

describe("field encryption", () => {
  it("uses a random IV and persists the GCM authentication tag", () => {
    const first = encryptValue("12345678901", FIELD_ENCRYPTION_KEY);
    const second = encryptValue("12345678901", FIELD_ENCRYPTION_KEY);

    expect(first.iv).not.toBe(second.iv);
    expect(first.authTag).toBeTruthy();
    expect(first.data).not.toContain("12345678901");
    expect(
      maskServiceInputs([field], { nin: "12345678901" }, FIELD_ENCRYPTION_KEY)
        .nin,
    ).toMatchObject({ encrypted: true, authTag: expect.any(String) });
  });

  it("decrypts only for assigned staff or an admin and audits every field", async () => {
    const db = makeAuditDb();
    const actorId = new ObjectId().toString();
    const requestId = new ObjectId();
    const fields = [field, { name: "bvn", sensitive: true }];
    const maskedInputs = maskServiceInputs(
      fields,
      { nin: "12345678901", bvn: "10987654321" },
      FIELD_ENCRYPTION_KEY,
    );
    const request = {
      _id: requestId,
      serviceId: "identity-check",
      claimedBy: actorId,
      maskedInputs,
    };

    await expect(
      decryptServiceInputs({
        db,
        request,
        actor: { id: actorId, role: "staff" },
        inputs: fields,
        fieldEncryptionKey: FIELD_ENCRYPTION_KEY,
      }),
    ).resolves.toEqual({ nin: "12345678901", bvn: "10987654321" });
    expect(db.entries).toHaveLength(2);
    expect(db.entries.map((entry) => entry.action)).toEqual([
      "service.input_decrypted",
      "service.input_decrypted",
    ]);

    await expect(
      decryptServiceInputs({
        db,
        request: { ...request, claimedBy: new ObjectId().toString() },
        actor: { id: actorId, role: "staff" },
        inputs: fields,
        fieldEncryptionKey: FIELD_ENCRYPTION_KEY,
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(db.entries).toHaveLength(2);

    await expect(
      decryptServiceInputs({
        db,
        request,
        actor: { id: new ObjectId().toString(), role: "admin" },
        inputs: fields,
        fieldEncryptionKey: FIELD_ENCRYPTION_KEY,
      }),
    ).resolves.toEqual({ nin: "12345678901", bvn: "10987654321" });
    expect(db.entries).toHaveLength(4);
  });

  it("rejects authentication-tag tampering", async () => {
    const db = makeAuditDb();
    const actorId = new ObjectId().toString();
    const encrypted = encryptValue("12345678901", FIELD_ENCRYPTION_KEY);
    encrypted.authTag = Buffer.alloc(16).toString("base64");

    await expect(
      decryptServiceInputs({
        db,
        request: {
          _id: new ObjectId(),
          claimedBy: actorId,
          maskedInputs: { nin: { encrypted: true, ...encrypted } },
        },
        actor: { id: actorId, role: "staff" },
        inputs: [field],
        fieldEncryptionKey: FIELD_ENCRYPTION_KEY,
      }),
    ).rejects.toThrow();
    expect(db.entries).toHaveLength(1);
  });
});
