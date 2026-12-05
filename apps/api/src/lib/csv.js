// CSV for spreadsheet exports (decision 55 remainder: the email log). Every cell is quoted (a quote doubled), and a
// cell that a spreadsheet would read as a formula (it starts with =, +, -, @, a tab or a carriage return) gets a leading
// apostrophe, so it shows as text (CSV / formula injection, OWASP). A UTF-8 BOM lets Excel read names like "Peña".

const FORMULA_START = /^[=+\-@\t\r]/;

/** One cell: null / undefined → empty; numbers and text as text; formula starts neutralised; always quoted. */
export function csvCell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

/**
 * The whole file: BOM + header + rows, lines ended with CRLF (RFC 4180).
 * @param {string[]} header
 * @param {unknown[][]} rows
 */
export function toCsv(header, rows) {
  return `﻿${[header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}
