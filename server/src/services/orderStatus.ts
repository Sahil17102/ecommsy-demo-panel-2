/**
 * Which order statuses a background writer is allowed to move an order OUT of.
 *
 * Every slow path in this codebase (book, manifest, cancel) reads an order,
 * spends seconds talking to a courier, then writes the result back. In between,
 * the seller may have cancelled the order — from a row button, a bulk action, or
 * another tab. If the late writer updates unconditionally it RESURRECTS the
 * order out of "cancelled", and the seller can then cancel it a second time and
 * be refunded twice for a single booking.
 *
 * So every such write is conditional on the order still being in a status that
 * writer is entitled to advance. Zero rows updated means someone else got there
 * first, and the writer must treat that as "not mine any more" — never as a
 * failure to retry.
 */

/** Finished for good. Nothing may move an order out of these. */
export const TERMINAL_STATUSES = ["cancelled", "delivered", "rto_delivered", "lost"];

/**
 * A booking worker may only write its AWB onto an order still waiting to be
 * booked. Mirrors the statuses `bookDraftOrder` accepts.
 */
export const BOOKING_WRITE_STATUSES = ["draft", "queued", "failed"];

/** Statuses from which an order can still be handed to the courier (manifested). */
export const MANIFEST_WRITE_STATUSES = ["created", "booked"];

/** Statuses from which an order can be cancelled. */
export const CANCELLABLE_STATUSES = [
  "draft",
  "queued",
  // A booking that gave up — nothing exists at the courier, so cancelling is
  // purely local (same as a draft).
  "failed",
  "created",
  "processing",
  "booked",
  "pickup_initiated",
];

export function isTerminal(status: string): boolean {
  return TERMINAL_STATUSES.includes(status);
}

const FORWARD_STATUS_RANK: Record<string, number> = {
  created: 0,
  processing: 1,
  booked: 2,
  pickup_initiated: 3,
  shipped: 4,
  in_transit: 5,
  out_for_delivery: 6,
  delivered: 7,
};

const RTO_STATUS_RANK: Record<string, number> = {
  rto_initiated: 0,
  rto_in_transit: 1,
  rto_delivered: 2,
};

/** Prevent delayed polling/webhook scans from moving an order backwards. */
export function isBackwardStatusTransition(current: string, next: string): boolean {
  if (current === next) return false;
  if (isTerminal(current)) return true;

  const currentForward = FORWARD_STATUS_RANK[current];
  const nextForward = FORWARD_STATUS_RANK[next];
  if (currentForward !== undefined && nextForward !== undefined) {
    return nextForward < currentForward;
  }

  const currentRto = RTO_STATUS_RANK[current];
  const nextRto = RTO_STATUS_RANK[next];
  if (currentRto !== undefined) {
    return nextRto === undefined || nextRto < currentRto;
  }

  return false;
}
