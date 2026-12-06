const INDIA_OFFSET = "+05:30";
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

function nextCalendarDate(value: string): string {
  const match = DATE_ONLY.exec(value);
  if (!match) return value;

  const [, year, month, day] = match;
  const next = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day) + 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
}

export function offsetCalendarDate(value: string, offsetDays: number): string {
  const match = DATE_ONLY.exec(value);
  if (!match) return value;
  const [, year, month, day] = match;
  const shifted = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day) + offsetDays));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-${String(shifted.getUTCDate()).padStart(2, "0")}`;
}

export function calendarDaysInclusive(from: string, to: string): number {
  return Math.max(1, Math.round((dateStart(to).getTime() - dateStart(from).getTime()) / 86_400_000) + 1);
}

/** Parse a calendar date as the start of that date in the app's India timezone. */
export function dateStart(value: string): Date {
  return DATE_ONLY.test(value)
    ? new Date(`${value}T00:00:00.000${INDIA_OFFSET}`)
    : new Date(value);
}

/** Exclusive upper bound so a selected end date includes every timestamp on that day. */
export function dateEndExclusive(value: string): Date {
  if (DATE_ONLY.test(value)) {
    return new Date(`${nextCalendarDate(value)}T00:00:00.000${INDIA_OFFSET}`);
  }
  return new Date(new Date(value).getTime() + 1);
}

/** Convert a JS Date to its YYYY-MM-DD calendar date in India. */
export function indiaCalendarDate(value: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
