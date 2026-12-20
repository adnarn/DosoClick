import { describe, it, expect } from "vitest";
import { formatNaira } from "@/utils/formatNaira";

describe("formatNaira", () => {
  it("formats whole naira amounts with the NGN symbol and no decimals by default", () => {
    expect(formatNaira(1000)).toBe("₦1,000");
    expect(formatNaira("2500000")).toBe("₦2,500,000");
    expect(formatNaira(0)).toBe("₦0");
  });

  it("rounds to whole naira by default", () => {
    expect(formatNaira(12.5)).toBe("₦13");
  });

  it("supports decimal overrides", () => {
    expect(
      formatNaira(1000, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    ).toBe("₦1,000.00");
  });

  it("falls back to zero for missing or non-numeric values", () => {
    expect(formatNaira(null)).toBe("₦0");
    expect(formatNaira(undefined)).toBe("₦0");
    expect(formatNaira("not-a-number")).toBe("₦0");
  });
});
