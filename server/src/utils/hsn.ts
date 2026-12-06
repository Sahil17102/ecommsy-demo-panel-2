/**
 * Normalize an HSN code for courier payloads.
 *
 * Couriers validate HSN strictly — Shiprocket, for example, rejects the whole
 * order with 422 ("HSN should be numeric" / "Can have length between 1 to 15")
 * if the field is present but empty or non-numeric. Bulk uploads frequently
 * leave the HSN column blank, so callers must be able to tell "no HSN" apart
 * from "some HSN" and omit the field entirely in the former case.
 *
 * Returns a digits-only string of 1–15 characters, or `undefined` when the input
 * is missing/blank/unusable (e.g. "N/A", "-").
 */
export function sanitizeHsn(hsn: unknown): string | undefined {
  if (hsn == null) return undefined;
  const digits = String(hsn).replace(/\D/g, "");
  if (!digits) return undefined;
  return digits.slice(0, 15);
}
