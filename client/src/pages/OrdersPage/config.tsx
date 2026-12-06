import { Package, Building2, UserRound } from "lucide-react";
import { ORDER_STATUS_CONFIG } from "@/lib/ordersConfig";
import type { Order } from "@/lib/ordersApi";
import type { OrderStatus } from "@/lib/ordersTypes";

// ── Page labels ──

export const PAGE_LABELS: Record<string, { title: string; description: string; icon: React.ReactNode }> = {
  all: {
    title: "Orders",
    description: "Manage and track all your shipping orders",
    icon: <Package className="w-8 h-8 text-primary" />,
  },
  b2b: {
    title: "B2B Orders",
    description: "Manage your business-to-business shipments",
    icon: <Building2 className="w-8 h-8 text-primary" />,
  },
  b2c: {
    title: "B2C Orders",
    description: "Manage your business-to-consumer shipments",
    icon: <UserRound className="w-8 h-8 text-primary" />,
  },
};

// ── Filter options ──

export const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "All Statuses" },
  ...Object.entries(ORDER_STATUS_CONFIG).map(([value, { label }]) => ({ value, label })),
];

export const PAYMENT_OPTIONS = [
  { value: "", label: "All Payments" },
  { value: "prepaid", label: "Prepaid" },
  { value: "cod", label: "COD" },
];

// ── Status tabs ──

/**
 * Groups the 14 order statuses into the lifecycle stages sellers actually think
 * in. NDR and RTO are deliberately absent: they have dedicated pages under
 * /operations, and this page redirects those statuses there.
 */
export type OrderTabKey =
  | "all"
  | "drafts"
  | "failed"
  | "ready_to_ship"
  | "in_transit"
  | "delivered"
  | "cancelled";

export interface OrderTabDef {
  key: OrderTabKey;
  label: string;
  /** Statuses the tab spans. Empty = no status filter. */
  statuses: OrderStatus[];
  /**
   * Tab is defined by live queue work rather than by status — the server
   * filters on "has a pending/processing job" instead of `status IN (…)`.
   */
  inQueue?: true;
}

export const STATUS_TABS: OrderTabDef[] = [
  { key: "all", label: "All", statuses: [] },
  // Saved but not yet booked. Sellers read these as their new, unshipped
  // orders — "Drafts" made them sound like something half-finished.
  { key: "drafts", label: "New Orders", statuses: ["draft"] },
  // Anything the queue is working on: booking a draft, retrying a failed
  // booking, requesting pickup, or cancelling. Only booking sets status
  // "queued", so this tab can't be a pure status filter.
  // Bookings the queue gave up on. They keep their courier + rate, so the tab is
  // actionable: read the reason, fix it or retry.
  { key: "ready_to_ship", label: "Ready to Ship", statuses: ["booked", "pickup_initiated"] },
  { key: "in_transit", label: "In Transit", statuses: ["shipped", "in_transit", "out_for_delivery"] },
  { key: "delivered", label: "Delivered", statuses: ["delivered"] },
  { key: "cancelled", label: "Cancelled", statuses: ["cancelled", "lost"] },
];

export function statusesForTab(key: OrderTabKey): OrderStatus[] {
  return STATUS_TABS.find((t) => t.key === key)?.statuses ?? [];
}

/** True for tabs the server filters by live queue work instead of by status. */
export function tabIsQueueDriven(key: OrderTabKey): boolean {
  return !!STATUS_TABS.find((t) => t.key === key)?.inQueue;
}

// ── Live queue work ──

/**
 * What the queue is doing to this order right now, in the seller's words.
 * Returns null when nothing is in flight. A "book" job that has already burnt
 * an attempt is a retry, and says so — that's the state sellers used to see as
 * an order sitting in Drafts for no visible reason.
 */
export function activeJobLabel(order: Order): string | null {
  const job = order.activeJob;
  if (!job) return order.status === "queued" ? "Booking…" : null;

  const retrying = job.type === "book" && job.attempts > 0;
  switch (job.type) {
    case "manifest":
      return job.status === "processing" ? "Requesting pickup…" : "Pickup queued…";
    case "cancel":
      return job.status === "processing" ? "Cancelling…" : "Cancellation queued…";
    default:
      if (retrying) return `Retrying (attempt ${job.attempts + 1}/${job.maxAttempts})…`;
      return job.status === "processing" ? "Booking…" : "Booking queued…";
  }
}

/** Is the queue currently working on this order? */
export function isInQueue(order: Order): boolean {
  return !!order.activeJob || order.status === "queued";
}

/**
 * Which tab a `?status=` deep link belongs to, so inbound links from the
 * dashboard land on the matching tab instead of resetting to All.
 */
export function tabForStatus(status: string): OrderTabKey {
  if (!status) return "all";
  return STATUS_TABS.find((t) => t.statuses.includes(status as OrderStatus))?.key ?? "all";
}

// ── Status helpers ──

const CANCELLABLE_STATUSES = ["draft", "queued", "failed", "created", "processing", "booked", "pickup_initiated"];
const MANIFESTABLE_STATUSES = ["created", "booked"];

/**
 * Every action below is refused while the queue already has work in flight for
 * the order. Two actions racing on one order is what let a cancelled order be
 * resurrected by the pickup that was still running — and then cancelled, and
 * refunded, twice. The server enforces this too; this keeps the button honest.
 */
export function canManifest(order: Order): boolean {
  return (
    !!order.awb &&
    !order.manifestUrl &&
    !isInQueue(order) &&
    !order.serviceProvider?.startsWith("manual") &&
    MANIFESTABLE_STATUSES.includes(order.status)
  );
}

export function canCancel(order: Order): boolean {
  return !isInQueue(order) && CANCELLABLE_STATUSES.includes(order.status);
}

/**
 * Can this order's AWB be released without ending the order?
 *
 * The same window as a cancel, but it needs an AWB to give back — and never for
 * a manual order, whose "AWB" was typed in by the seller rather than issued by
 * a courier we can unbook.
 */
export function canUnassignAwb(order: Order): boolean {
  return (
    !!order.awb &&
    !order.serviceProvider?.startsWith("manual") &&
    !isInQueue(order) &&
    CANCELLABLE_STATUSES.includes(order.status)
  );
}

/** Any draft (may be incomplete — saved mid-flow) that isn't already being booked. */
export function isDraft(order: Order): boolean {
  return order.status === "draft" && !isInQueue(order);
}

/** A booking the queue gave up on. Never got an AWB; retryable. */
export function isFailed(order: Order): boolean {
  return order.status === "failed";
}

/** A draft is ready to ship/book once it has a pickup, a courier, and a priced rate. */
export function canBook(order: Order): boolean {
  return order.status === "draft" && !!order.courierId && !!order.pickupAddressId && !!order.rate;
}

/**
 * Retry sends the order straight back through the booking queue, which needs the
 * courier + rate it already carries. Without them the seller has to open it and
 * pick a courier again, so we point them at Edit instead.
 */
export function canRetry(order: Order): boolean {
  return (
    order.status === "failed" &&
    !isInQueue(order) &&
    !!order.courierId &&
    !!order.pickupAddressId &&
    !!order.rate
  );
}

/** Only unbooked, idle rows can be deleted: drafts, and failed bookings. */
export function canDeleteDraft(order: Order): boolean {
  return (order.status === "draft" || order.status === "failed") && !isInQueue(order);
}

/** Why this order failed, if it did. Written by the queue worker. */
export function failureOf(order: Order) {
  const failure = order.metadata?.failure;
  if (failure) return failure;
  const legacy = order.metadata?.draftError;
  return legacy
    ? { error: legacy, batchId: order.metadata?.batchId ?? null, jobId: null, attempts: null, failedAt: null, stage: null }
    : null;
}
