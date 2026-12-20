import { formatNaira } from "@/utils/formatNaira";

/**
 * Convert a single value to a quoted CSV cell, escaping embedded quotes.
 */
export const escapeCsvCell = (value) => {
  const text =
    value === null || value === undefined
      ? ""
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);

  return `"${text.replace(/"/g, '""')}"`;
};

/**
 * Build a CSV string from report rows. Returns an empty string when there is
 * nothing valid to export so callers can show a friendly empty-state message.
 */
export const buildCsv = (data) => {
  if (!Array.isArray(data) || data.length === 0) return "";

  const rows = data.map((item) => {
    const row = { ...item };
    if (Object.prototype.hasOwnProperty.call(row, "amount")) {
      row.amount = formatNaira(row.amount || 0);
    }
    return row;
  });

  const headers = Object.keys(rows[0] || {});

  return [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => headers.map((header) => escapeCsvCell(row[header])).join(",")),
  ].join("\n");
};
