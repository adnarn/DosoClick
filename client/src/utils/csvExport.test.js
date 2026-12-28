import { describe, it, expect } from "vitest";
import { buildCsv, escapeCsvCell } from "@/utils/csvExport";

describe("CSV export helpers", () => {
  it("returns an empty string for non-array input", () => {
    expect(buildCsv(null)).toBe("");
    expect(buildCsv(undefined)).toBe("");
    expect(buildCsv({ rows: [] })).toBe("");
    expect(buildCsv("not an array")).toBe("");
  });

  it("returns an empty string for an empty array", () => {
    expect(buildCsv([])).toBe("");
  });

  it("escapes quotes, commas, newlines, and objects in cells", () => {
    expect(escapeCsvCell('Ada "Ace"')).toBe('"Ada ""Ace"""');
    expect(escapeCsvCell("a,b")).toBe('"a,b"');
    expect(escapeCsvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(escapeCsvCell(null)).toBe('""');
    expect(escapeCsvCell(undefined)).toBe('""');
    expect(escapeCsvCell({ a: 1 })).toBe('"{""a"":1}"');

    const csv = buildCsv([
      {
        name: 'Ada "Ace"',
        note: "line1\nline2",
        meta: { a: 1 },
        empty: null,
      },
    ]);

    expect(csv).toBe(
      '"name","note","meta","empty"\n"Ada ""Ace""","line1\nline2","{""a"":1}",""',
    );
  });

  it("formats amount cells as naira", () => {
    const csv = buildCsv([{ label: "Invoice", amount: 1500 }]);
    expect(csv).toBe('"label","amount"\n"Invoice","₦1,500"');
  });
});
