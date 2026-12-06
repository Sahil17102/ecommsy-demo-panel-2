/** Generate order ID like "ORD-48291" */
export function generateOrderId(): string {
  let num = String(Math.floor(Math.random() * 9) + 1);
  for (let i = 1; i < 5; i++) {
    num += String(Math.floor(Math.random() * 10));
  }
  return `ORD-${num}`;
}

/** Generate 10-digit invoice number like "INV-4829173056" */
export function generateInvoiceNumber(): string {
  let num = String(Math.floor(Math.random() * 9) + 1);
  for (let i = 1; i < 10; i++) {
    num += String(Math.floor(Math.random() * 10));
  }
  return `INV-${num}`;
}

/** Format today's date as YYYY-MM-DD for input[type=date] */
export function getTodayDate(): string {
  return toDateInput(new Date());
}

/** YYYY-MM-DD in the LOCAL day, not UTC — `toISOString()` rolls over at 05:30 IST. */
export function toDateInput(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().split("T")[0];
}

/**
 * Hour (local, 24h) after which couriers no longer accept a same-day pickup.
 * Past it, a shipment created today is collected tomorrow.
 */
export const PICKUP_CUTOFF_HOUR = 12;

/** True once today's pickup cutoff has passed. */
export function isPastPickupCutoff(now: Date = new Date()): boolean {
  return now.getHours() >= PICKUP_CUTOFF_HOUR;
}

/**
 * The earliest pickup date a courier will actually honour.
 *
 * Sellers creating an order in the afternoon were being defaulted to a same-day
 * pickup no courier would come for, so the order sat unattended until someone
 * noticed. After the {@link PICKUP_CUTOFF_HOUR} the default (and the earliest
 * selectable date) rolls to tomorrow.
 */
export function getEarliestPickupDate(now: Date = new Date()): string {
  const date = new Date(now);
  if (isPastPickupCutoff(now)) date.setDate(date.getDate() + 1);
  return toDateInput(date);
}

/** Calculate volumetric weight in kg from dimensions in cm */
export function calcVolumetricWeight(l: number, b: number, h: number): number {
  return (l * b * h) / 5000;
}

/** Calculate chargeable weight with 0.5 kg minimum */
export function calcChargeableWeight(
  actualKg: number,
  volumetricKg: number,
): number {
  return Math.max(actualKg, volumetricKg, 0.5);
}

/** Calculate product subtotal */
export function calcSubtotal(
  products: { unitPrice: number; quantity: number }[],
): number {
  return products.reduce(
    (sum, p) => sum + (p.unitPrice || 0) * (p.quantity || 0),
    0,
  );
}

/** Format currency in INR */
export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
  }).format(amount);
}
