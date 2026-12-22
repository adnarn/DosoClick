import { describe, expect, it } from "vitest";

import {
  formatKobo,
  koboToNaira,
  nairaToKobo,
  parseVerifiedNairaAmount,
} from "../src/utils/money.js";

describe("money helpers", () => {
  it("parses verified decimal-string amounts exactly into integer kobo", () => {
    expect(parseVerifiedNairaAmount("100.00")).toBe(10000);
    expect(parseVerifiedNairaAmount("1000.50")).toBe(100050);
    expect(parseVerifiedNairaAmount("1000.05")).toBe(100005);
    expect(parseVerifiedNairaAmount("19.99")).toBe(1999);
    expect(parseVerifiedNairaAmount("1")).toBe(100);
    expect(parseVerifiedNairaAmount("1.5")).toBe(150);
  });

  it("accepts finite positive numbers for verified amounts", () => {
    expect(parseVerifiedNairaAmount(100)).toBe(10000);
    expect(parseVerifiedNairaAmount(1000.5)).toBe(100050);
  });

  it.each([
    ["missing", undefined],
    ["null", null],
    ["empty string", ""],
    ["non-numeric string", "abc"],
    ["negative string", "-5"],
    ["zero string", "0"],
    ["zero decimal string", "0.00"],
    ["zero number", 0],
    ["negative number", -5],
    ["more than two decimals", "1.234"],
    ["scientific notation string", "1e3"],
    ["whitespace-padded string", " 100"],
    ["non-finite number", Number.POSITIVE_INFINITY],
    ["non-finite number", Number.NaN],
    ["object", {}],
  ])("rejects %s verified amounts", (_label, amount) => {
    expect(parseVerifiedNairaAmount(amount)).toBeNull();
  });

  it("converts and formats kobo without floating-point rounding artifacts", () => {
    expect(nairaToKobo("1000.50")).toBe(100050);
    expect(nairaToKobo("0.29")).toBe(29);
    expect(koboToNaira(100050)).toBe(1000.5);
    expect(formatKobo(100050)).toBe("1000.50");
    expect(formatKobo(10000)).toBe("100");
  });
});
