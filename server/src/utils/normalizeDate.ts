/**
 * Lenient date normalizer.
 *
 * Sellers upload bulk order sheets from every imaginable source — Excel, Tally,
 * Shopify exports, hand-typed CSVs — so the incoming date strings come in dozens
 * of shapes: `2025-01-31`, `31/01/2025`, `31-01-2025`, `01/31/2025`, `31.01.2025`,
 * `31 Jan 2025`, `Jan 31, 2025`, ISO timestamps, and even raw Excel serial numbers.
 *
 * Rather than reject anything that isn't `YYYY-MM-DD`, we accept whatever the user
 * sends and normalize it to a canonical `YYYY-MM-DD` string internally. Returns
 * `null` only when the value is genuinely unparseable.
 *
 * Ambiguity policy: for slash/dot/dash separated numeric dates we assume
 * day-first (DD/MM/YYYY) — the dominant convention for this product's Indian user
 * base — UNLESS the first field is clearly > 12 (then it can only be the day) or
 * the value is unambiguously ISO (`YYYY-MM-DD`, first field is the 4-digit year).
 */

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Assemble a canonical string only if the y/m/d triple is a real calendar date. */
function build(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1900 || year > 2200) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > 31) return null;
  // Reject impossible day-of-month (e.g. 31 Feb) via a round-trip through Date.
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Excel/Sheets store dates as a serial day count from 1899-12-30. */
function fromExcelSerial(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 400000) return null;
  const ms = Math.round(serial) * 86400000;
  const epoch = Date.UTC(1899, 11, 30); // 1899-12-30
  const d = new Date(epoch + ms);
  return build(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * Normalize an arbitrary date-ish value to `YYYY-MM-DD`, or `null` if unparseable.
 * Accepts strings, `Date` objects, and numeric Excel serials.
 */
export function normalizeDate(input: unknown): string | null {
  if (input == null) return null;

  if (input instanceof Date) {
    return Number.isNaN(input.getTime())
      ? null
      : build(input.getFullYear(), input.getMonth() + 1, input.getDate());
  }

  // Bare numbers (or numeric strings with no separators) → Excel serial.
  if (typeof input === "number") return fromExcelSerial(input);

  let s = String(input).trim();
  if (!s) return null;

  // Numeric-only string that isn't already a bare year → treat as Excel serial.
  if (/^\d+(\.\d+)?$/.test(s) && !/^\d{4}$/.test(s)) {
    const serial = fromExcelSerial(Number(s));
    if (serial) return serial;
  }

  // Strip a trailing time component ("2025-01-31T10:00:00Z", "31/01/2025 10:00").
  s = s.replace(/[T\s]+\d{1,2}:\d{2}(:\d{2})?(\.\d+)?\s*(z|[+-]\d{2}:?\d{2})?$/i, "").trim();

  // ISO-ish: YYYY-MM-DD or YYYY/MM/DD (4-digit year leads → month-first, no ambiguity).
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return build(Number(m[1]), Number(m[2]), Number(m[3]));

  // Numeric with a 4-digit year trailing: DD/MM/YYYY (day-first by policy).
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) {
    let day = Number(m[1]);
    let month = Number(m[2]);
    // If field 1 can't be a day but field 2 can, it's actually MM/DD/YYYY.
    if (day > 12 && month <= 12) {
      // already day-first; fine
    } else if (month > 12 && day <= 12) {
      [day, month] = [month, day];
    }
    return build(Number(m[3]), month, day);
  }

  // Two-digit year trailing: DD/MM/YY.
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$/);
  if (m) {
    let day = Number(m[1]);
    let month = Number(m[2]);
    if (month > 12 && day <= 12) [day, month] = [month, day];
    const yy = Number(m[3]);
    const year = yy >= 70 ? 1900 + yy : 2000 + yy;
    return build(year, month, day);
  }

  // Named month: "31 Jan 2025", "31-Jan-2025", "Jan 31, 2025", "January 31 2025".
  const cleaned = s.replace(/,/g, " ").replace(/[-/.]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  const parts = cleaned.split(" ");
  if (parts.length === 3) {
    const monIdx = parts.findIndex((p) => MONTHS[p.slice(0, 4)] || MONTHS[p.slice(0, 3)]);
    if (monIdx !== -1) {
      const month = MONTHS[parts[monIdx].slice(0, 4)] ?? MONTHS[parts[monIdx].slice(0, 3)];
      const nums = parts.filter((_, i) => i !== monIdx).map(Number);
      const [a, b] = nums;
      // The 4-digit value is the year; the other is the day.
      const year = a > 31 ? a : b;
      const day = a > 31 ? b : a;
      return build(year, month, day);
    }
  }

  // Last resort: let the JS engine try (handles a few remaining locale shapes).
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return build(parsed.getFullYear(), parsed.getMonth() + 1, parsed.getDate());
  }

  return null;
}
