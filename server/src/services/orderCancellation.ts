import { and, eq, inArray } from "drizzle-orm";
import { db } from "../config/db.js";
import { orders, wallets, walletTransactions, trackingEvents } from "../db/schema.js";
import { createWalletTransaction, TransactionType } from "./wallet.js";
import { dispatchWebhookEvent } from "./webhook.js";
import { createProvider, resolveAccountForOrder } from "./providers/index.js";
import { AppError } from "../utils/AppError.js";
import { getSellerCourierLabel } from "../utils/sellerRates.js";
import logger from "../config/logger.js";
import { notifyAsync } from "./notificationService.js";
import { CANCELLABLE_STATUSES as CANCELLABLE } from "./orderStatus.js";
import { refundCreditUsage } from "./prepaidCredit.js";

const TAG = "[OrderCancellation]";

type OrderRow = typeof orders.$inferSelect;
type OrderStatus = OrderRow["status"];

// Single source of truth, shared with the queue and the guarded writers.
const CANCELLABLE_STATUSES: OrderStatus[] = CANCELLABLE;

export class CancellationError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "CancellationError";
  }
}

/** Ledger reason for a cancellation refund — also how we detect an existing one. */
export const REFUND_REASON = "Freight Refund - Order Cancelled";

/**
 * Has this order already been refunded? The atomic status flip above is the
 * primary guard; this is the backstop that survives an order being resurrected
 * out of "cancelled" by a late writer and then cancelled a second time. The
 * ledger is the source of truth for money, so it's what we ask.
 *
 * Takes EVERY reference an order's ledger rows could carry. Refunds are now
 * keyed by AWB (the number a seller quotes), but rows written before that are
 * keyed by the internal order id — miss those and a legacy order could be
 * refunded a second time.
 */
export async function hasRefundFor(
  walletId: string,
  refs: Array<string | null | undefined>,
  reason: string = REFUND_REASON,
): Promise<boolean> {
  const candidates = [...new Set(refs.filter((r): r is string => !!r))];
  if (candidates.length === 0) return false;

  const existing = await db.query.walletTransactions.findFirst({
    where: and(
      eq(walletTransactions.walletId, walletId),
      inArray(walletTransactions.ref, candidates),
      eq(walletTransactions.type, TransactionType.CREDIT),
      eq(walletTransactions.reason, reason),
    ),
    columns: { id: true },
  });
  return !!existing;
}

/**
 * Cancel an order:
 * 1. Validate status is cancellable
 * 2. Call courier cancel API (if supported)
 * 3. Refund freight to wallet
 * 4. Update order status
 * 5. Log tracking event + dispatch webhook
 */
export async function cancelOrder(
  orderId: string,
  userId: string,
  opts: { reason?: string; silent?: boolean } = {},
): Promise<OrderRow> {
  const { reason, silent } = opts;
  const order = await db.query.orders.findFirst({
    where: and(eq(orders.id, orderId), eq(orders.userId, userId)),
  });
  if (!order) throw new CancellationError(404, "Order not found");

  if (!CANCELLABLE_STATUSES.includes(order.status as OrderStatus)) {
    throw new CancellationError(
      400,
      `Cannot cancel order in "${order.status}" status. Cancellable statuses: ${CANCELLABLE_STATUSES.join(", ")}`,
    );
  }

  // ── Atomic claim ──────────────────────────────────────────────────────────
  // Flip the status to "cancelled" ONLY if it's still cancellable, in a single
  // conditional UPDATE. This makes cancellation idempotent: a concurrent or
  // duplicate cancel (double-click, or a manual cancel racing the bulk-cancel
  // queue) matches zero rows here and therefore never reaches the refund below.
  // Previously the status was flipped only AFTER the slow courier API call, so
  // two cancels could both pass the check and BOTH refund the wallet.
  const cancelledAt = new Date();
  const [updated] = await db
    .update(orders)
    .set({ status: "cancelled", cancelledAt, updatedAt: new Date() })
    .where(and(eq(orders.id, order.id), inArray(orders.status, CANCELLABLE_STATUSES)))
    .returning();

  if (!updated) {
    // Lost the race — another call already cancelled it. Do NOT refund again.
    logger.warn(`${TAG} Order ${order.orderId} already cancelled concurrently — skipping duplicate refund`);
    const current = await db.query.orders.findFirst({ where: eq(orders.id, order.id) });
    return current ?? order;
  }

  // Everything below reads `updated` — the row RETURNED by the atomic flip —
  // NOT the `order` we read before it. A booking running concurrently may have
  // stamped an AWB and debited the wallet in between; deciding the refund off
  // the stale read would silently skip a refund the seller is owed.
  const isBooked = !!updated.awb;

  if (isBooked) {
    // Call courier cancel API via the account this order was shipped through
    const account = await resolveAccountForOrder(updated);
    const provider = account ? createProvider(account) : null;
    if (provider) {
      const result = await provider.cancelOrder(updated.awb ?? "");
      if (!result.success) {
        logger.warn(`${TAG} Courier cancel API failed for AWB=${updated.awb} (${account?.name}): ${result.error}`);
        // Don't block cancellation — courier API failure shouldn't prevent local cancel
      }
    } else {
      logger.info(`${TAG} No provider for order "${order.id}" (slug=${updated.serviceProvider}) — skipping cancel API`);
    }
  }

  // Refund freight to wallet — only for orders that were actually booked (and so
  // debited). We only get here if THIS call won the atomic status flip, and the
  // ledger is checked for an existing refund first, so a booking can never be
  // refunded twice however the two cancels were triggered.
  const wallet = isBooked ? await db.query.wallets.findFirst({ where: eq(wallets.userId, userId) }) : null;
  if (wallet) {
    const rateSnapshot = (updated.rateSnapshot as { totalCharge?: number } | null) ?? null;
    const refundAmount = rateSnapshot?.totalCharge ?? 0;
    if (refundAmount > 0) {
      const alreadyRefunded = await hasRefundFor(wallet.id, [updated.awb, order.awb, order.id]);
      if (alreadyRefunded) {
        logger.warn(
          `${TAG} Order ${order.orderId} already has a freight refund in the ledger — skipping duplicate credit`,
        );
      } else {
        const reference = updated.awb ?? order.awb ?? order.id;
        const creditRefund = await refundCreditUsage({
          userId,
          reference,
          amount: refundAmount,
          notes: REFUND_REASON,
        });
        const walletRefund = Math.round((refundAmount - creditRefund) * 100) / 100;
        if (walletRefund > 0) {
          await createWalletTransaction({
            walletId: wallet.id,
            amount: walletRefund,
            type: TransactionType.CREDIT,
            reason: REFUND_REASON,
            ref: reference,
            meta: {
              awb: updated.awb,
              orderId: order.orderId,
              courier_name: await getSellerCourierLabel(updated),
              refund_amount: refundAmount,
              credit_repaid: creditRefund,
              wallet_refund: walletRefund,
              cancel_reason: reason,
            },
          });
        }
      }
    }
  }

  // Log tracking event
  await db.insert(trackingEvents).values({
    orderId: order.id,
    userId: order.userId,
    awb: order.awb,
    statusCode: "cancelled",
    statusText: "Order Cancelled",
    remarks: reason || "Cancelled by user",
    source: "system",
  });

  // Dispatch outgoing webhook
  dispatchWebhookEvent(userId, "order.cancelled", {
    order_id: order.orderId,
    awb_number: order.awb,
    status: "cancelled",
    courier_partner: order.serviceProvider,
    cancelled_at: cancelledAt.toISOString(),
    reason,
  });

  if (!silent) {
    notifyAsync({
      userId,
      event: "order.cancelled",
      data: {
        orderId: order.orderId,
        orderObjectId: order.id,
        awb: order.awb,
        reason: reason ?? "Cancelled by user",
      },
    });
  }

  logger.info(`${TAG} Order ${order.orderId} (AWB=${order.awb}) cancelled`);
  return updated;
}

/* ──────────────────────────── Unassign AWB ─────────────────────────────── */

/** Ledger reason for the freight credit an unassign returns. */
export const UNASSIGN_REFUND_REASON = "Freight Refund - AWB Unassigned";

/**
 * Unassign an order's AWB — the courier booking is undone, but the ORDER lives.
 *
 * This is the move a seller wants when the courier was simply the wrong choice:
 * the pincode turned out to be an out-of-network one, the rate was wrong, the
 * courier's pickup never showed. Cancelling would end the order and force the
 * seller to retype it; unassigning cancels the shipment at the courier, refunds
 * the freight, and drops the row back into New Orders with its address, items,
 * weight and pickup intact so a different courier can be picked.
 *
 * Only valid while the parcel is still ours to unbook — the same window as a
 * cancel. Once a courier has scanned it in, the AWB is a physical fact on a
 * sticker and no database write takes it back.
 *
 * Concurrency: the status flip and the AWB clear happen in ONE conditional
 * UPDATE that requires the AWB still to be there. A second unassign (or an
 * unassign racing a cancel) matches zero rows and returns without refunding —
 * the same guard cancelOrder uses, and for the same reason.
 */
export async function unassignAwb(
  orderId: string,
  userId: string,
  opts: { reason?: string } = {},
): Promise<OrderRow> {
  const { reason } = opts;
  const order = await db.query.orders.findFirst({
    where: and(eq(orders.id, orderId), eq(orders.userId, userId)),
  });
  if (!order) throw new CancellationError(404, "Order not found");

  if (!order.awb) {
    throw new CancellationError(400, "This order has no AWB to unassign.");
  }
  if (!CANCELLABLE_STATUSES.includes(order.status as OrderStatus)) {
    throw new CancellationError(
      400,
      `Cannot unassign the AWB of an order in "${order.status}" status — the shipment has already moved. Cancellable statuses: ${CANCELLABLE_STATUSES.join(", ")}`,
    );
  }

  // Re-booking replays metadata.draftInput. Booked orders carry it (see
  // orderCreation's bookedValues), but an order booked before that was added
  // does not — refuse rather than stranding the seller with a draft that can
  // never be shipped again.
  const meta = (order.metadata as Record<string, unknown> | null) ?? {};
  if (!meta.draftInput) {
    throw new CancellationError(
      400,
      "This order was booked before AWB unassign was supported and cannot be re-couriered. Cancel it and create a fresh order instead.",
    );
  }

  const releasedAwb = order.awb;

  // Which account booked it, and the ids that account issued, are meaningless
  // once the AWB is gone — leaving them would let a later manifest or pickup
  // call address a shipment that no longer exists.
  const {
    serviceProviderId: _accountId,
    serviceProviderName: _accountName,
    providerOrderId: _providerOrderId,
    providerShipmentId: _providerShipmentId,
    ...carriedMeta
  } = meta;

  // The courier and its price come off the replayable input too. Unassigning is
  // how a seller says "not this courier", so the draft must land in New Orders
  // *unpriced* — one "Ship" click away from silently re-booking the courier they
  // just rejected is exactly the wrong default. The ship-drafts flow re-prices.
  const { courierId: _courierId, rate: _rate, ...carriedDraftInput } =
    (meta.draftInput as Record<string, unknown>) ?? {};

  // ── Atomic claim ────────────────────────────────────────────────────────
  // Requires the AWB to still be attached, so exactly one caller wins.
  const [updated] = await db
    .update(orders)
    .set({
      status: "draft",
      awb: null,
      courierId: null,
      serviceProvider: null,
      courierStatus: null,
      // The rate was quoted by the courier we just released.
      rateSnapshot: null,
      // The label/manifest were printed against the AWB we just released.
      labelUrl: null,
      manifestUrl: null,
      metadata: {
        ...carriedMeta,
        draftInput: carriedDraftInput,
        unassignedAwb: releasedAwb,
        unassignedAt: new Date().toISOString(),
        ...(reason ? { unassignReason: reason } : {}),
      },
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(orders.id, order.id),
        eq(orders.awb, releasedAwb),
        inArray(orders.status, CANCELLABLE_STATUSES),
      ),
    )
    .returning();

  if (!updated) {
    logger.warn(
      `${TAG} Order ${order.orderId} changed under the unassign (AWB=${releasedAwb}) — skipping duplicate refund`,
    );
    const current = await db.query.orders.findFirst({ where: eq(orders.id, order.id) });
    return current ?? order;
  }

  // ── Cancel at the courier ───────────────────────────────────────────────
  // Uses `order` (the pre-flip read) because resolving the account needs the
  // provider fields the update just cleared.
  const account = await resolveAccountForOrder(order);
  const provider = account ? createProvider(account) : null;
  if (provider) {
    const result = await provider.cancelOrder(releasedAwb);
    if (!result.success) {
      // Same call as cancel: a courier that won't cancel doesn't get to hold
      // the order hostage. The AWB is released on our side either way, and the
      // seller is told so below via the tracking event.
      logger.warn(
        `${TAG} Courier cancel failed while unassigning AWB=${releasedAwb} (${account?.name}): ${result.error}`,
      );
    }
  } else {
    logger.info(
      `${TAG} No provider for order ${order.id} (slug=${order.serviceProvider}) — releasing AWB ${releasedAwb} locally only`,
    );
  }

  // ── Refund the freight ──────────────────────────────────────────────────
  const wallet = await db.query.wallets.findFirst({ where: eq(wallets.userId, userId) });
  if (wallet) {
    const rateSnapshot = (order.rateSnapshot as { totalCharge?: number } | null) ?? null;
    const refundAmount = rateSnapshot?.totalCharge ?? 0;
    if (refundAmount > 0) {
      // Keyed by the RELEASED AWB, matching how the debit was written. Re-booking
      // issues a new AWB and therefore a new debit, so this can't shadow it.
      const alreadyRefunded = await hasRefundFor(wallet.id, [releasedAwb], UNASSIGN_REFUND_REASON);
      if (alreadyRefunded) {
        logger.warn(`${TAG} AWB ${releasedAwb} already has an unassign refund — skipping duplicate credit`);
      } else {
        const creditRefund = await refundCreditUsage({
          userId,
          reference: releasedAwb,
          amount: refundAmount,
          notes: UNASSIGN_REFUND_REASON,
        });
        const walletRefund = Math.round((refundAmount - creditRefund) * 100) / 100;
        if (walletRefund > 0) {
          await createWalletTransaction({
            walletId: wallet.id,
            amount: walletRefund,
            type: TransactionType.CREDIT,
            reason: UNASSIGN_REFUND_REASON,
            ref: releasedAwb,
            meta: {
              awb: releasedAwb,
              orderId: order.orderId,
              courier_name: await getSellerCourierLabel(order),
              refund_amount: refundAmount,
              credit_repaid: creditRefund,
              wallet_refund: walletRefund,
              unassign_reason: reason,
            },
          });
        }
      }
    }
  }

  await db.insert(trackingEvents).values({
    orderId: order.id,
    userId: order.userId,
    awb: releasedAwb,
    statusCode: "awb_unassigned",
    statusText: "AWB Unassigned",
    remarks: reason || "AWB released by seller — order returned to New Orders",
    source: "system",
  });

  dispatchWebhookEvent(userId, "order.cancelled", {
    order_id: order.orderId,
    awb_number: releasedAwb,
    status: "draft",
    courier_partner: order.serviceProvider,
    cancelled_at: new Date().toISOString(),
    reason: reason || "AWB unassigned",
  });

  logger.info(`${TAG} Order ${order.orderId} — AWB ${releasedAwb} unassigned, returned to New Orders`);
  return updated;
}
