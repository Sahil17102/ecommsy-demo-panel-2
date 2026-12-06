import { formatKeyword } from "@/lib/utils";
import type { ActiveJob, OrderAddress, OrderRate, OrderStatus } from "./types";

export const STATUS_CONFIG: Record<OrderStatus, { label: string; color: string }> = {
  draft: { label: "Draft", color: "default" },
  queued: { label: "Processing", color: "cyan" },
  failed: { label: "Failed", color: "red" },
  created: { label: "Pending", color: "blue" },
  processing: { label: "Processing", color: "gold" },
  booked: { label: "Booked", color: "cyan" },
  pickup_initiated: { label: "Pickup Initiated", color: "geekblue" },
  shipped: { label: "Shipped", color: "geekblue" },
  in_transit: { label: "In Transit", color: "purple" },
  out_for_delivery: { label: "Out for Delivery", color: "cyan" },
  delivered: { label: "Delivered", color: "green" },
  ndr: { label: "NDR", color: "volcano" },
  rto_initiated: { label: "RTO Initiated", color: "orange" },
  rto_in_transit: { label: "RTO In Transit", color: "magenta" },
  rto_delivered: { label: "RTO Delivered", color: "red" },
  cancelled: { label: "Cancelled", color: "default" },
  lost: { label: "Lost", color: "red" },
};

export const STATUS_OPTIONS = Object.entries(STATUS_CONFIG).map(([value, { label }]) => ({
  label,
  value,
}));

/**
 * Tag metadata for any status string, including ones this build doesn't know —
 * tracking events carry courier status codes, and the server can ship a new
 * order status before the admin does. Indexing STATUS_CONFIG directly threw on
 * `undefined.color` and took the whole page down with it.
 */
export function statusMeta(status: string): { label: string; color: string } {
  return STATUS_CONFIG[status as OrderStatus] ?? { label: formatKeyword(status), color: "default" };
}

/**
 * True for a B2B order. The column stores "b2b"/"b2c" (every write goes through
 * `.toLowerCase()`), so a `=== "B2B"` check silently never matched: B2B orders
 * were tagged as B2C and their HSN/box sections stayed hidden.
 */
export function isB2b(orderType: string): boolean {
  return orderType?.toLowerCase() === "b2b";
}

/** Display label for the order type ("B2B" / "B2C"). */
export function orderTypeLabel(orderType: string): string {
  return (orderType ?? "").toUpperCase();
}

/** Any address-shaped object: an order's delivery address, a pickup address, … */
type AddressLike = Partial<Record<keyof OrderAddress, string | null | undefined>>;

/**
 * Comma-joined address parts for a compact cell ("Pune, Maharashtra").
 * A draft may carry no delivery address at all, and a half-filled one can be
 * missing any single field, so empty parts are dropped rather than rendered as
 * "undefined" or a dangling comma.
 */
export function formatAddressParts(
  addr: AddressLike | null | undefined,
  keys: Array<keyof OrderAddress> = ["city", "state"],
): string {
  const parts = keys.map((k) => addr?.[k]).filter(Boolean);
  return parts.length ? parts.join(", ") : "—";
}

/**
 * Zero-filled rate for orders with no rate snapshot yet (a draft has no courier
 * picked, so nothing has been priced). Lets the breakdown render as zeros
 * instead of crashing on `rate.forward`.
 */
export const EMPTY_RATE: OrderRate = {
  forward: 0,
  rto: 0,
  codCharges: 0,
  otherCharges: 0,
  freightCharge: 0,
  totalCharge: 0,
  zone: "",
};

// ── Status tabs ──

/**
 * Groups the 14 order statuses into the lifecycle stages ops staff work in.
 * Every status belongs to exactly one tab, so "All" is the only tab that can
 * surface an order the others don't.
 */
export type OrderTabKey =
  | "all"
  | "drafts"
  | "queued"
  | "failed"
  | "pending"
  | "ready_to_ship"
  | "in_transit"
  | "delivered"
  | "ndr"
  | "rto"
  | "cancelled";

export interface OrderTabDef {
  key: OrderTabKey;
  label: string;
  /** Statuses the tab spans. Empty = no status filter. */
  statuses: OrderStatus[];
  /**
   * Tab is defined by live queue work rather than status — the server filters
   * on "has a pending/processing booking job" instead of `status IN (…)`.
   */
  inQueue?: true;
}

export const STATUS_TABS: OrderTabDef[] = [
  { key: "all", label: "All", statuses: [] },
  { key: "drafts", label: "Drafts", statuses: ["draft"] },
  // Every kind of live queue work, not one status: a pickup request or a
  // cancellation leaves the order's status alone (see inQueue on the API).
  // Bookings the queue gave up on — support's first stop when a seller asks
  // "why didn't my bulk upload ship?".
  { key: "ready_to_ship", label: "Ready to Ship", statuses: ["booked", "pickup_initiated"] },
  { key: "in_transit", label: "In Transit", statuses: ["shipped", "in_transit", "out_for_delivery"] },
  { key: "delivered", label: "Delivered", statuses: ["delivered"] },
  { key: "ndr", label: "NDR", statuses: ["ndr"] },
  { key: "rto", label: "RTO", statuses: ["rto_initiated", "rto_in_transit", "rto_delivered"] },
  { key: "cancelled", label: "Cancelled", statuses: ["cancelled", "lost"] },
];

export function statusesForTab(key: OrderTabKey): OrderStatus[] {
  return STATUS_TABS.find((t) => t.key === key)?.statuses ?? [];
}

/** True for tabs the server filters by live queue work instead of by status. */
export function tabIsQueueDriven(key: OrderTabKey): boolean {
  return !!STATUS_TABS.find((t) => t.key === key)?.inQueue;
}

/** What the queue is doing to this order right now, or null if nothing is. */
export function activeJobLabel(order: { status: string; activeJob?: ActiveJob | null }): string | null {
  const job = order.activeJob;
  if (!job) return order.status === "queued" ? "Booking…" : null;
  switch (job.type) {
    case "manifest":
      return job.status === "processing" ? "Requesting pickup…" : "Pickup queued…";
    case "cancel":
      return job.status === "processing" ? "Cancelling…" : "Cancellation queued…";
    default:
      if (job.attempts > 0) return `Retrying (attempt ${job.attempts + 1}/${job.maxAttempts})…`;
      return job.status === "processing" ? "Booking…" : "Booking queued…";
  }
}

/**
 * Which tab a `?status=` deep link belongs to, so inbound links from the
 * dashboard land on the matching tab instead of resetting to All. Falls back to
 * "all" when the statuses span more than one tab.
 */
export function tabForStatuses(statuses: string[]): OrderTabKey {
  if (statuses.length === 0) return "all";
  const match = STATUS_TABS.find(
    (t) => t.statuses.length > 0 && statuses.every((s) => t.statuses.includes(s as OrderStatus)),
  );
  return match?.key ?? "all";
}
