import { and, eq, sql } from "drizzle-orm";
import { db } from "../config/db.js";
import { orders, trackingEvents, ndrEvents, rtoEvents, wallets } from "../db/schema.js";
import { createWalletTransaction, TransactionType } from "./wallet.js";
import { dispatchWebhookEvent } from "./webhook.js";
import { notifyAsync } from "./notificationService.js";
import { resolveOrderStatus, statusToWebhookEvent, isPickupSchedulingScan } from "../config/courierStatusMap.js";
import { createCodRemittance } from "./codRemittance.js";
import { hasRefundFor, REFUND_REASON } from "./orderCancellation.js";
import { getSellerCourierLabel } from "../utils/sellerRates.js";
import logger from "../config/logger.js";
import { isBackwardStatusTransition } from "./orderStatus.js";
import { refundCreditUsage } from "./prepaidCredit.js";

const TAG = "[WebhookProcessor]";

type OrderRow = typeof orders.$inferSelect;
// Internal status union — mirrors the old OrderStatus type.
type OrderStatus = string;

// ── Normalized webhook payload ──

export interface NormalizedWebhookPayload {
  awb: string;
  provider: string;
  courierStatus: string;
  courierStatusCode?: string;
  remark?: string;
  location?: string;
  eventTimestamp?: string;
  chargedWeight?: number;
  rawPayload: Record<string, unknown>;
}

// ── Helpers for jsonb-stored fields ──

function readRate(o: OrderRow): { freightCharge: number; rto: number; totalCharge: number } {
  const r = (o.rateSnapshot ?? {}) as Record<string, number | undefined>;
  return {
    freightCharge: Number(r.freightCharge ?? 0),
    rto: Number(r.rto ?? 0),
    totalCharge: Number(r.totalCharge ?? 0),
  };
}

function readMetaFlag(o: OrderRow, key: string): unknown {
  const m = (o.metadata ?? {}) as Record<string, unknown>;
  return m[key];
}

// Patch jsonb `metadata` shallow-merging in JS, since the controller already
// reads the order doc fully.
function mergeMetadata(o: OrderRow, patch: Record<string, unknown>): Record<string, unknown> {
  const m = (o.metadata ?? {}) as Record<string, unknown>;
  return { ...m, ...patch };
}

// ── Main processor ──

export async function processWebhookEvent(
  payload: NormalizedWebhookPayload,
  source: "webhook" | "polling" = "webhook",
): Promise<{ processed: boolean; orderId?: string; newStatus?: string }> {
  const { awb, provider, courierStatus, courierStatusCode, remark, location, eventTimestamp, rawPayload } = payload;

  const startMs = Date.now();

  // 1. Find order
  const order = await db.query.orders.findFirst({ where: eq(orders.awb, awb) });
  if (!order) {
    logger.warn(`${TAG} Order not found for AWB=${awb} provider=${provider} courierStatus="${courierStatus}" — stale webhook?`, {
      awb, provider, courierStatus, source,
    });
    return { processed: false };
  }

  const orderId = order.id;
  const logCtx = { awb, orderId: order.orderId, provider, courierStatus, courierStatusCode, source };

  // 2. Resolve status
  const resolvedStatus = resolveOrderStatus(order.serviceProvider ?? "", courierStatus, remark || "", courierStatusCode);
  if (!resolvedStatus) {
    logger.info(`${TAG} Unmapped courier status — logging event only`, {
      ...logCtx, remark: remark?.slice(0, 200), location,
    });
    await logTrackingEvent(order, courierStatus, courierStatusCode, remark, location, eventTimestamp, rawPayload, source);
    return { processed: true, orderId };
  }

  // 3. Duplicate check — skip if already in this status (prevent double processing)
  if (order.status === resolvedStatus) {
    logger.info(`${TAG} Duplicate — AWB=${awb} already "${resolvedStatus}", event logged`, logCtx);
    await logTrackingEvent(order, courierStatus, courierStatusCode, remark, location, eventTimestamp, rawPayload, source);
    return { processed: true, orderId, newStatus: resolvedStatus };
  }

  // Polling commonly returns an older provider snapshot after our own ship /
  // manifest action has already advanced the order. Record that scan for the
  // audit trail, but never regress the seller-facing workflow (for example,
  // ShipMaxx SPB/Booked must not undo Pickup Initiated).
  if (isBackwardStatusTransition(order.status, resolvedStatus)) {
    logger.info(
      `${TAG} Ignoring backward status transition ${order.status} → ${resolvedStatus} for AWB=${awb} — event logged only`,
      logCtx,
    );
    await logTrackingEvent(order, courierStatus, courierStatusCode, remark, location, eventTimestamp, rawPayload, source);
    return { processed: true, orderId, newStatus: order.status };
  }

  // 3b. Pickup-scheduling scans may only CONFIRM a pickup we asked for.
  //     Couriers and aggregators raise a pickup per courier + location + date,
  //     so shipping ONE order makes every other ready shipment at that pickup
  //     address report "Pickup Generated" on the next poll. Acting on that
  //     would move orders the seller never selected into pickup_initiated —
  //     notifying them and firing the merchant webhook for a handover that
  //     never happened. Only our own ship/manifest action starts that leg, and
  //     it stamps `metadata.pickupRequestedAt`. A real collection scan
  //     ("Picked Up", "In Transit", …) is not a scheduling scan and still
  //     advances the order on its own.
  if (
    resolvedStatus === "pickup_initiated" &&
    isPickupSchedulingScan(courierStatus) &&
    !readMetaFlag(order, "pickupRequestedAt")
  ) {
    logger.info(
      `${TAG} Ignoring courier pickup-scheduling scan "${courierStatus}" for un-shipped AWB=${awb} — event logged only`,
      logCtx,
    );
    await logTrackingEvent(order, courierStatus, courierStatusCode, remark, location, eventTimestamp, rawPayload, source);
    return { processed: true, orderId, newStatus: order.status };
  }

  // 4. Build update object — the schema only has a subset of the legacy
  //    columns directly; everything else flows into `metadata` (jsonb).
  const updateFields: Record<string, unknown> = {
    status: resolvedStatus,
  };
  const metadataPatch: Record<string, unknown> = {};

  // 5. Handle special statuses
  await handleSpecialStatus(order, resolvedStatus, payload, updateFields, metadataPatch);

  // 6. Capture weight data if provided (no chargeableWeight column → metadata)
  if (payload.chargedWeight && payload.chargedWeight > 0) {
    metadataPatch.chargeableWeight = payload.chargedWeight;
  }

  // 7. Update order — fold metadataPatch into the row's metadata
  if (Object.keys(metadataPatch).length > 0) {
    updateFields.metadata = mergeMetadata(order, metadataPatch);
  }
  updateFields.updatedAt = new Date();
  await db.update(orders).set(updateFields).where(eq(orders.id, order.id));

  // 8. Log tracking event
  await logTrackingEvent(order, courierStatus, courierStatusCode, remark, location, eventTimestamp, rawPayload, source);

  // 9. Dispatch outgoing webhook to merchant
  const webhookEvent = statusToWebhookEvent(resolvedStatus);
  if (webhookEvent) {
    const delivery = (order.deliveryAddress ?? {}) as Record<string, unknown>;
    dispatchWebhookEvent(order.userId, webhookEvent as never, {
      order_id: order.orderId,
      awb_number: order.awb,
      status: resolvedStatus,
      courier_partner: order.serviceProvider,
      courier_status: courierStatus,
      location: location || null,
      remark: remark || null,
      event_timestamp: eventTimestamp || new Date().toISOString(),
    });

    notifyAsync({
      userId: order.userId,
      event: webhookEvent,
      data: {
        orderId: order.orderId,
        orderObjectId: order.id,
        awb: order.awb,
        courier: order.serviceProvider,
        location: location ?? "",
        reason: remark ?? "",
        city: (delivery.city as string | undefined) ?? "",
      },
    });
  }

  const durationMs = Date.now() - startMs;
  logger.info(`${TAG} AWB=${awb} status ${order.status} → ${resolvedStatus} (${durationMs}ms)`, {
    ...logCtx, previousStatus: order.status, newStatus: resolvedStatus,
    durationMs, remark: remark?.slice(0, 200), location,
  });
  return { processed: true, orderId, newStatus: resolvedStatus };
}

// ── Special status handlers ──

async function handleSpecialStatus(
  order: OrderRow,
  newStatus: OrderStatus,
  payload: NormalizedWebhookPayload,
  updateFields: Record<string, unknown>,
  metadataPatch: Record<string, unknown>,
): Promise<void> {
  const rate = readRate(order);
  // paymentMode is the schema-native field; old code referenced `paymentType`.
  const paymentMode = order.paymentMode ?? "";
  const isCod = paymentMode === "cod";

  switch (newStatus) {
    case "delivered":
      updateFields.deliveredAt = new Date();
      // COD: auto-create remittance record for tracking
      if (isCod && !readMetaFlag(order, "codCollected")) {
        metadataPatch.codCollected = false; // will be set to true by admin
        try {
          const codAmount = Number(order.codAmount ?? 0);
          // orderType in schema is varchar lowercase (b2b/b2c); the remittance
          // service expects uppercase. Coerce here.
          const orderTypeUpper = (order.orderType ?? "b2c").toUpperCase() as "B2B" | "B2C";
          await createCodRemittance({
            userId: order.userId,
            orderId: order.id,
            orderType: orderTypeUpper,
            orderNumber: order.orderId,
            awbNumber: order.awb ?? "",
            courierPartner: order.serviceProvider ?? "",
            codAmount,
          });
        } catch (err) {
          logger.error(`${TAG} Failed to create COD remittance for AWB=${order.awb}: ${(err as Error).message}`);
        }
      }
      break;

    case "ndr":
      // ndrReason / ndrAttemptedAt don't exist as columns → metadata
      metadataPatch.ndrReason = payload.remark || payload.courierStatus;
      metadataPatch.ndrAttemptedAt = new Date().toISOString();
      // Create NDR event record
      await db.insert(ndrEvents).values({
        orderId: order.id,
        userId: order.userId,
        awb: order.awb,
        status: payload.courierStatus,
        reason: payload.remark || payload.courierStatus || "Delivery failed",
        location: payload.location,
        attemptDate: payload.eventTimestamp ? new Date(payload.eventTimestamp) : new Date(),
        source: "webhook",
        rawPayload: payload.rawPayload,
      });
      break;

    case "rto_initiated":
      metadataPatch.rtoStatus = "initiated";
      metadataPatch.rtoInitiatedAt = new Date().toISOString();
      // Debit wallet for RTO charges if not already billed
      if (!readMetaFlag(order, "rtoBilled") && rate.rto > 0) {
        try {
          const wallet = await db.query.wallets.findFirst({
            where: eq(wallets.userId, order.userId),
          });
          if (wallet) {
            await createWalletTransaction({
              walletId: wallet.id,
              amount: rate.rto,
              type: TransactionType.DEBIT,
              reason: "RTO Charges",
              ref: order.awb ?? order.id,
              meta: {
                awb: order.awb,
                orderId: order.orderId,
                courier_name: await getSellerCourierLabel(order),
                rto_charges: rate.rto,
              },
            });
            metadataPatch.rtoBilled = true;
            metadataPatch.rtoCharges = rate.rto;
          }
        } catch (err) {
          logger.error(`${TAG} Failed to debit RTO charges for AWB=${order.awb}: ${(err as Error).message}`);
        }
      }
      await db.insert(rtoEvents).values({
        orderId: order.id,
        userId: order.userId,
        awb: order.awb,
        status: payload.courierStatus,
        phase: "initiated",
        reason: payload.remark || "RTO initiated by courier",
        source: "webhook",
        rtoCharges: String(rate.rto || 0),
        rawPayload: payload.rawPayload,
      });
      break;

    case "rto_in_transit":
      metadataPatch.rtoStatus = "in_transit";
      await db.insert(rtoEvents).values({
        orderId: order.id,
        userId: order.userId,
        awb: order.awb,
        status: payload.courierStatus,
        phase: "in_transit",
        source: "webhook",
        rawPayload: payload.rawPayload,
      });
      break;

    case "rto_delivered":
      metadataPatch.rtoStatus = "delivered";
      metadataPatch.rtoReturnedAt = new Date().toISOString();
      await db.insert(rtoEvents).values({
        orderId: order.id,
        userId: order.userId,
        awb: order.awb,
        status: payload.courierStatus,
        phase: "delivered",
        source: "webhook",
        rawPayload: payload.rawPayload,
      });
      break;

    case "cancelled":
      updateFields.cancelledAt = new Date();
      // Refund freight to wallet
      try {
        const wallet = await db.query.wallets.findFirst({
          where: eq(wallets.userId, order.userId),
        });
        if (wallet) {
          const refundAmount = rate.freightCharge || rate.totalCharge || 0;
          // A seller cancel and a courier "cancelled" webhook are two paths to
          // the same refund; the ledger is the only thing both can see, so it is
          // what decides whether the money has already gone back.
          const alreadyRefunded = await hasRefundFor(wallet.id, [order.awb, order.id]);
          if (refundAmount > 0 && !alreadyRefunded) {
            const reference = order.awb ?? order.id;
            const creditRefund = await refundCreditUsage({
              userId: order.userId,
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
                  awb: order.awb,
                  orderId: order.orderId,
                  courier_name: await getSellerCourierLabel(order),
                  refund_amount: refundAmount,
                  credit_repaid: creditRefund,
                  wallet_refund: walletRefund,
                },
              });
            }
          }
        }
      } catch (err) {
        logger.error(`${TAG} Failed to refund freight for AWB=${order.awb}: ${(err as Error).message}`);
      }
      break;

    case "lost":
      // Credit wallet (platform liability)
      try {
        const wallet = await db.query.wallets.findFirst({
          where: eq(wallets.userId, order.userId),
        });
        if (wallet) {
          const creditAmount = rate.totalCharge || 0;
          if (creditAmount > 0) {
            await createWalletTransaction({
              walletId: wallet.id,
              amount: creditAmount,
              type: TransactionType.CREDIT,
              reason: "Shipment Lost - Platform Refund",
              ref: order.awb ?? order.id,
              meta: {
                awb: order.awb,
                orderId: order.orderId,
                courier_name: await getSellerCourierLabel(order),
              },
            });
          }
        }
      } catch (err) {
        logger.error(`${TAG} Failed to credit lost shipment refund for AWB=${order.awb}: ${(err as Error).message}`);
      }
      break;

    case "shipped":
    case "pickup_initiated":
      // No `shippedAt` column in the schema — record in metadata if not set.
      if (!readMetaFlag(order, "shippedAt")) {
        metadataPatch.shippedAt = new Date().toISOString();
      }
      break;
  }
}

// ── Tracking event logger ──

async function logTrackingEvent(
  order: OrderRow,
  courierStatus: string,
  courierStatusCode: string | undefined,
  remark: string | undefined,
  location: string | undefined,
  eventTimestamp: string | undefined,
  rawPayload: Record<string, unknown>,
  source: "webhook" | "polling",
): Promise<void> {
  try {
    // Dedup guard: polling re-fetches the same scan every cycle, so without this
    // a shipment sitting in one status accrues an identical row on every poll
    // (every 3h). Skip if an event for this order with the same courier scan
    // already exists. A genuinely new scan carries a new eventTimestamp (or a
    // changed status/code), so real progress is still logged.
    const parsedTs = eventTimestamp ? new Date(eventTimestamp) : undefined;
    const validTs = parsedTs && !Number.isNaN(parsedTs.getTime()) ? parsedTs : undefined;
    const existing = await db.query.trackingEvents.findFirst({
      where: and(
        eq(trackingEvents.orderId, order.id),
        eq(trackingEvents.statusText, courierStatus),
        validTs
          ? eq(trackingEvents.eventTimestamp, validTs)
          : eq(trackingEvents.statusCode, courierStatusCode || courierStatus),
      ),
      columns: { id: true },
    });

    if (existing) {
      logger.info(`${TAG} Skipping duplicate tracking event for AWB=${order.awb} status="${courierStatus}"`);
      return;
    }

    await db.insert(trackingEvents).values({
      orderId: order.id,
      userId: order.userId,
      awb: order.awb,
      statusCode: courierStatusCode || courierStatus,
      statusText: courierStatus,
      location,
      remarks: remark,
      source,
      rawPayload,
      courierEventCode: courierStatusCode,
      eventTimestamp: validTs,
    });
  } catch (err) {
    logger.error(`${TAG} Failed to log tracking event for AWB=${order.awb}: ${(err as Error).message}`);
  }
}

// keep sql reference (unused otherwise)
void sql;
void and;

// ── Courier-specific payload normalizers (unchanged from Mongoose version) ──

export function normalizeDelhiveryWebhook(body: Record<string, unknown>): NormalizedWebhookPayload | null {
  const shipment = body.Shipment as Record<string, unknown> | undefined;
  if (!shipment) return null;

  const status = shipment.Status as Record<string, unknown> | undefined;
  if (!status) return null;

  return {
    awb: (shipment.AWB as string) || "",
    provider: "delhivery",
    courierStatus: (status.Status as string) || "",
    courierStatusCode: (status.StatusType as string) || undefined,
    remark: (status.Instructions as string) || undefined,
    location: (status.StatusLocation as string) || undefined,
    eventTimestamp: (status.StatusDateTime as string) || undefined,
    rawPayload: body,
  };
}

export function normalizeDelhiveryB2bWebhook(body: Record<string, unknown>): NormalizedWebhookPayload | null {
  const lr =
    (body.lrn as string) ||
    (body.LRN as string) ||
    (body.lr_number as string) ||
    (body.lrNumber as string) ||
    (body.awb as string) ||
    (body.AWB as string);

  if (!lr) return null;

  const status =
    (body.status as string) ||
    (body.Status as string) ||
    (body.current_status as string) ||
    "";

  const statusType =
    (body.status_type as string) ||
    (body.StatusType as string) ||
    (body.statusType as string) ||
    undefined;

  return {
    awb: lr,
    provider: "delhivery_b2b",
    courierStatus: status,
    courierStatusCode: statusType,
    remark: (body.remarks as string) || (body.Remarks as string) || (body.instructions as string) || undefined,
    location: (body.location as string) || (body.Location as string) || undefined,
    eventTimestamp:
      (body.scan_datetime as string) ||
      (body.EventDateTime as string) ||
      (body.event_time as string) ||
      undefined,
    rawPayload: body,
  };
}

export function normalizeEkartWebhook(body: Record<string, unknown>): NormalizedWebhookPayload | null {
  const trackingId = (body.id as string) || (body.wbn as string);
  if (!trackingId) return null;

  const ctime = body.ctime as number | string | undefined;
  const eventTimestamp =
    typeof ctime === "number"
      ? new Date(ctime).toISOString()
      : typeof ctime === "string" && ctime
        ? ctime
        : undefined;

  return {
    awb: String(trackingId),
    provider: "ekart",
    courierStatus: (body.status as string) || "",
    remark: (body.desc as string) || undefined,
    location: (body.location as string) || undefined,
    eventTimestamp,
    rawPayload: body,
  };
}

export function normalizeXpressbeesWebhook(body: Record<string, unknown>): NormalizedWebhookPayload | null {
  const awb = (body.awb_number as string) || (body.awb as string);
  if (!awb) return null;

  return {
    awb,
    provider: "xpressbees",
    courierStatus: (body.status as string) || "",
    courierStatusCode: (body.status_code as string) || undefined,
    remark: (body.message as string) || (body.remark as string) || undefined,
    location: (body.location as string) || undefined,
    eventTimestamp: (body.event_time as string) || undefined,
    rawPayload: body,
  };
}

/**
 * NimbusPost push webhook (dashboard → Settings → Webhooks).
 *
 * NimbusPost does NOT document the webhook body in either of its published
 * Postman collections, so this reads defensively: every field is looked up
 * under the aliases NimbusPost uses elsewhere in its API, and the untouched
 * body is stored in `rawPayload`. The receiving route logs the full body, so
 * the first live delivery tells us the exact shape and this can be tightened.
 *
 * Accepts both the bare object and a `{ data: {...} }` wrapper.
 */
export function normalizeNimbuspostWebhook(
  body: Record<string, unknown>,
): NormalizedWebhookPayload | null {
  const root =
    body.data && typeof body.data === "object" && !Array.isArray(body.data)
      ? (body.data as Record<string, unknown>)
      : body;

  const str = (...keys: string[]): string | undefined => {
    for (const k of keys) {
      const v = root[k];
      if (typeof v === "string" && v.trim()) return v.trim();
      if (typeof v === "number") return String(v);
    }
    return undefined;
  };

  const awb = str("awb_number", "awb", "waybill", "tracking_number");
  if (!awb) return null;

  // Some pushes carry the event detail in a `history`/`scans` array rather than
  // at the top level — take the newest entry (NimbusPost lists oldest-first).
  const history = (root.history ?? root.scans ?? root.events) as
    | Array<Record<string, unknown>>
    | undefined;
  const latest = Array.isArray(history) && history.length > 0 ? history[history.length - 1] : undefined;
  const fromLatest = (...keys: string[]): string | undefined => {
    if (!latest) return undefined;
    for (const k of keys) {
      const v = latest[k];
      if (typeof v === "string" && v.trim()) return v.trim();
    }
    return undefined;
  };

  let courierStatus =
    str("status", "current_status", "shipment_status", "status_text") ??
    fromLatest("status", "message") ??
    "";

  // Same RTO synthesis as the polling path: NimbusPost reports a delivered
  // return as status="rto" + rto_status="delivered", which our status map only
  // understands as the combined "rto_delivered".
  const rtoStatus = str("rto_status") ?? "";
  if (courierStatus.toLowerCase() === "rto" && rtoStatus.toLowerCase() === "delivered") {
    courierStatus = "rto_delivered";
  }

  if (!courierStatus) return null;

  return {
    awb,
    provider: "nimbuspost",
    courierStatus,
    courierStatusCode: str("status_code", "code") ?? fromLatest("status_code"),
    remark: str("message", "remark", "remarks", "status_message", "description") ?? fromLatest("message"),
    location: str("location", "city") ?? fromLatest("location"),
    eventTimestamp:
      str("event_time", "event_date", "status_date", "timestamp", "updated_at") ??
      fromLatest("event_time"),
    rawPayload: body,
  };
}

export function normalizeShipexTracking(
  awb: string,
  trackingData: Record<string, unknown>,
): NormalizedWebhookPayload | null {
  const tracking = trackingData.tracking as Array<Record<string, unknown>> | undefined;
  const latestEvent = tracking?.[tracking.length - 1];

  return {
    awb,
    provider: "shipexindia",
    courierStatus: (trackingData.status as string) || (latestEvent?.status as string) || "",
    remark: (latestEvent?.instructions as string) || undefined,
    location: (latestEvent?.location as string) || undefined,
    eventTimestamp: (latestEvent?.dateTime as string) || undefined,
    rawPayload: trackingData,
  };
}

export function normalizeXpressbeesTracking(
  awb: string,
  trackingData: Record<string, unknown>,
): NormalizedWebhookPayload | null {
  const root =
    (trackingData.data as Record<string, unknown> | undefined) ??
    trackingData;

  const history =
    (root.history as Array<Record<string, unknown>> | undefined) ??
    (root.tracking as Array<Record<string, unknown>> | undefined) ??
    (root.scans as Array<Record<string, unknown>> | undefined);

  const latest = history?.[history.length - 1];

  const status =
    (root.current_status as string) ||
    (root.status as string) ||
    (latest?.status as string) ||
    "";

  if (!status) return null;

  return {
    awb,
    provider: "xpressbees",
    courierStatus: status,
    courierStatusCode: (root.status_code as string) || (latest?.status_code as string) || undefined,
    remark: (latest?.message as string) || (latest?.remark as string) || undefined,
    location: (latest?.location as string) || undefined,
    eventTimestamp:
      (latest?.event_time as string) ||
      (latest?.date_time as string) ||
      (latest?.scan_datetime as string) ||
      undefined,
    rawPayload: trackingData,
  };
}

export function normalizeDelhiveryTracking(
  awb: string,
  trackingData: Record<string, unknown>,
): NormalizedWebhookPayload | null {
  const shipments = trackingData.ShipmentData as Array<Record<string, unknown>> | undefined;
  const first = shipments?.[0];
  const shipment = (first?.Shipment as Record<string, unknown> | undefined) ?? undefined;
  if (!shipment) return null;

  const status = shipment.Status as Record<string, unknown> | undefined;
  if (!status) return null;

  return {
    awb,
    provider: "delhivery",
    courierStatus: (status.Status as string) || "",
    courierStatusCode: (status.StatusType as string) || undefined,
    remark: (status.Instructions as string) || undefined,
    location: (status.StatusLocation as string) || undefined,
    eventTimestamp: (status.StatusDateTime as string) || undefined,
    rawPayload: trackingData,
  };
}

export function normalizeDelhiveryB2bTracking(
  awb: string,
  trackingData: Record<string, unknown>,
): NormalizedWebhookPayload | null {
  const root =
    (trackingData.data as Record<string, unknown> | undefined) ??
    trackingData;

  const status =
    (root.status as string) ||
    (root.current_status as string) ||
    (root.Status as string) ||
    "";

  if (!status) return null;

  const statusType =
    (root.status_type as string) ||
    (root.StatusType as string) ||
    (root.statusType as string) ||
    undefined;

  const scans = root.scans as Array<Record<string, unknown>> | undefined;
  const latest = scans?.[scans.length - 1];

  return {
    awb,
    provider: "delhivery_b2b",
    courierStatus: status,
    courierStatusCode: statusType,
    remark:
      (latest?.remarks as string) ||
      (root.remarks as string) ||
      (root.instructions as string) ||
      undefined,
    location:
      (latest?.location as string) ||
      (root.current_location as string) ||
      (root.location as string) ||
      undefined,
    eventTimestamp:
      (latest?.scan_datetime as string) ||
      (root.last_scan_datetime as string) ||
      (root.scan_datetime as string) ||
      undefined,
    rawPayload: trackingData,
  };
}

/**
 * Shiprocket "Track by AWB" payload normalizer.
 *
 * Shape: { tracking_data: { shipment_track: [{ current_status, ... }],
 *          shipment_track_activities: [{ date, status, activity, location,
 *          "sr-status", "sr-status-label" }] } }
 */
export function normalizeShiprocketTracking(
  awb: string,
  trackingData: Record<string, unknown>,
): NormalizedWebhookPayload | null {
  const td =
    (trackingData.tracking_data as Record<string, unknown> | undefined) ?? trackingData;

  const track = (td.shipment_track as Array<Record<string, unknown>> | undefined)?.[0];
  const activities = td.shipment_track_activities as Array<Record<string, unknown>> | undefined;
  const latest = activities?.[0]; // Shiprocket lists most-recent first

  const status =
    (track?.current_status as string) ||
    (latest?.["sr-status-label"] as string) ||
    (latest?.status as string) ||
    "";

  if (!status) return null;

  return {
    awb,
    provider: "shiprocket",
    courierStatus: status,
    courierStatusCode: (latest?.["sr-status"] as string) || undefined,
    remark: (latest?.activity as string) || undefined,
    location: (latest?.location as string) || undefined,
    eventTimestamp: (latest?.date as string) || undefined,
    rawPayload: trackingData,
  };
}

/**
 * NimbusPost "Track Single Shipment" payload normalizer.
 *
 * trackOrder() already unwraps `data`, so we receive:
 *   { status, rto_status, awb_number, history: [{ status_code, location,
 *     event_time, message }] }
 *
 * NimbusPost lists history oldest-first, so the latest event is the LAST entry.
 * We drive the internal status off the top-level `status` field, but synthesize
 * "rto_delivered" when a shipment is RTO'd all the way back (status="rto" +
 * rto_status="delivered").
 */
export function normalizeNimbuspostTracking(
  awb: string,
  trackingData: Record<string, unknown>,
): NormalizedWebhookPayload | null {
  const history = trackingData.history as Array<Record<string, unknown>> | undefined;
  const latest = history?.[history.length - 1]; // NimbusPost lists oldest-first

  let status = (trackingData.status as string) || "";
  const rtoStatus = (trackingData.rto_status as string) || "";
  if (status.toLowerCase() === "rto" && rtoStatus.toLowerCase() === "delivered") {
    status = "rto_delivered";
  }

  if (!status) return null;

  return {
    awb,
    provider: "nimbuspost",
    courierStatus: status,
    courierStatusCode: (latest?.status_code as string) || undefined,
    remark: (latest?.message as string) || undefined,
    location: (latest?.location as string) || undefined,
    eventTimestamp: (latest?.event_time as string) || undefined,
    rawPayload: trackingData,
  };
}
