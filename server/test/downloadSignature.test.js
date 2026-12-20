import crypto from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DOWNLOAD_LINK_TTL_MS,
  createDownloadSignature,
  validateDownloadExpiry,
  verifyDownloadSignature,
} from "../src/utils/downloadSignature.js";

const secret = "test-download-signing-secret";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("signed download links", () => {
  it("uses a constant-time comparison for well-formed signatures", () => {
    const expiry = String(Date.now() + 60_000);
    const signature = createDownloadSignature({
      filename: "123e4567-e89b-42d3-a456-426614174000.pdf",
      userId: "owner-id",
      expiry,
      secret,
    });
    const timingSafeEqual = vi.spyOn(crypto, "timingSafeEqual");

    expect(
      verifyDownloadSignature({
        signature,
        filename: "123e4567-e89b-42d3-a456-426614174000.pdf",
        userId: "owner-id",
        expiry,
        secret,
      }),
    ).toBe(true);
    expect(timingSafeEqual).toHaveBeenCalledOnce();
    expect(
      verifyDownloadSignature({
        signature,
        filename: "123e4567-e89b-42d3-a456-426614174000.pdf",
        userId: "another-user",
        expiry,
        secret,
      }),
    ).toBe(false);
    expect(timingSafeEqual).toHaveBeenCalledTimes(2);
  });

  it("rejects expired, malformed, and overlong expiries", () => {
    const now = 1_800_000_000_000;

    expect(validateDownloadExpiry(String(now - 1), now)).toBe(
      "EXPIRED_SIGNATURE",
    );
    expect(validateDownloadExpiry("not-a-timestamp", now)).toBe(
      "INVALID_SIGNATURE",
    );
    expect(
      validateDownloadExpiry(String(now + DOWNLOAD_LINK_TTL_MS + 1), now),
    ).toBe("INVALID_SIGNATURE");
    expect(
      validateDownloadExpiry(String(now + DOWNLOAD_LINK_TTL_MS), now),
    ).toBeNull();
  });
});
