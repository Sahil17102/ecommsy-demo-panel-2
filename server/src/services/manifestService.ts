import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../config/db.js";
import { orders, pickupAddresses, trackingEvents } from "../db/schema.js";
import { getOrderLabel, getOrderInvoice, generateManifest as generateManifestPdf } from "./documents/index.js";
import { dispatchWebhookEvent } from "./webhook.js";
import { notifyAsync } from "./notificationService.js";
import { createProvider, resolveAccountForOrder } from "./providers/index.js";
import { AppError } from "../utils/AppError.js";
import { sanitizeSellerMessage } from "../utils/sellerErrors.js";
import { getSellerCourierLabel } from "../utils/sellerRates.js";
import logger from "../config/logger.js";
import { MANIFEST_WRITE_STATUSES } from "./orderStatus.js";

const TAG = "[ManifestService]";

type OrderRow = typeof orders.$inferSelect;

export class ManifestError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "ManifestError";
  }
}

export interface ManifestResult {
  manifestUrl?: string;
  ordersProcessed: number;
  errors: Array<{ awb: string; error: string }>;
}

/**
 * Generate manifest for a list of orders.
 * This is THE key action after order creation — it does:
 * 1. Generate label (if missing)
 * 2. Generate invoice (if missing)
 * 3. Request pickup via courier API (if supported + not already requested)
 * 4. Update status → pickup_initiated (non-manual only)
 * 5. Generate manifest PDF
 */
export async function manifestOrders(
  orderIds: string[],
  userId: string,
): Promise<ManifestResult> {
  if (orderIds.length === 0) {
    throw new ManifestError(400, "No order IDs provided");
  }

  const rows = await db
    .select()
    .from(orders)
    .where(and(inArray(orders.id, orderIds), eq(orders.userId, userId)));

  if (rows.length === 0) {
    throw new ManifestError(404, "No orders found");
  }

  const errors: Array<{ awb: string; error: string }> = [];
  let processedCount = 0;

  // Each order's manifest step hits the courier's pickup API, so process a
  // bounded number concurrently — otherwise large batches serialize into a
  // request timeout. Per-order failures are isolated.
  const MANIFEST_CONCURRENCY = 25;
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(MANIFEST_CONCURRENCY, rows.length) }, async () => {
      while (true) {
        const i = next++;
        if (i >= rows.length) return;
        const order = rows[i];
        try {
          await processOrderForManifest(order);
          processedCount++;
        } catch (err) {
          errors.push({ awb: order.awb ?? "", error: (err as Error).message });
          logger.error(`${TAG} Failed to manifest AWB=${order.awb}: ${(err as Error).message}`);
        }
      }
    }),
  );

  // If every order failed, surface it as a real error response rather than a
  // 200 with ordersProcessed=0 — otherwise the client renders a success toast
  // for a manifest that never happened. Partial success (some processed, some
  // failed) still returns 200 below so the caller can show a per-order summary.
  if (processedCount === 0 && errors.length > 0) {
    throw new ManifestError(502, errors[0].error || "Manifest failed for all orders");
  }

  // Generate manifest PDF for all successfully processed orders
  let manifestUrl: string | undefined;
  try {
    const successOrderIds = rows
      .filter((o) => !errors.find((e) => e.awb === o.awb))
      .map((o) => o.id);

    if (successOrderIds.length > 0) {
      // persist: this IS the ship action, so the orders are genuinely
      // manifested — a plain re-download from the orders list is not.
      await generateManifestPdf(successOrderIds, userId, { persist: true });
      // manifestResult returns { buffer, contentType } — the URL is set inside the function
      manifestUrl = `manifest-${Date.now()}`;
    }
  } catch (err) {
    logger.error(`${TAG} Failed to generate manifest PDF: ${(err as Error).message}`);
  }

  return { manifestUrl, ordersProcessed: processedCount, errors };
}

/**
 * Process a single order for manifest:
 * 1. Generate label if missing
 * 2. Generate invoice if missing
 * 3. Request pickup if supported and not yet requested
 * 4. Update status
 */
export async function processOrderForManifest(order: OrderRow, opts: { silent?: boolean } = {}): Promise<void> {
  // The row handed in was read when the job was claimed, which may be seconds
  // (or a retry backoff) ago. Re-read before spending a courier call on it: the
  // seller may have cancelled the order in the meantime, and requesting a pickup
  // for a cancelled shipment — then stamping it "pickup_initiated" — is what
  // used to bring cancelled orders back to life.
  const current = await db.query.orders.findFirst({ where: eq(orders.id, order.id) });
  if (!current) {
    logger.warn(`${TAG} Order ${order.orderId} vanished before manifesting — skipping`);
    return;
  }
  if (!MANIFEST_WRITE_STATUSES.includes(current.status)) {
    logger.warn(
      `${TAG} Order ${current.orderId} is "${current.status}" — no longer manifestable, skipping (was "${order.status}" when queued)`,
    );
    return;
  }
  if (current.manifestUrl) {
    logger.info(`${TAG} Order ${current.orderId} already manifested — skipping`);
    return;
  }
  order = current;

  const awb = order.awb ?? "";
  const isTemporaryAwb = awb.startsWith("TEMP-") || awb.startsWith("SHIP-") || awb.startsWith("MAN");

  if (!order.labelUrl && !isTemporaryAwb) {
    try {
      await getOrderLabel(order);
      logger.info(`${TAG} Label generated for AWB=${awb}`);
    } catch (err) {
      logger.warn(`${TAG} Label generation failed for AWB=${awb}: ${(err as Error).message}`);
    }
  }

  const metadata = (order.metadata as Record<string, unknown> | null) ?? {};
  const invoiceUrl = metadata.invoiceUrl as string | undefined;
  if (!invoiceUrl) {
    try {
      await getOrderInvoice(order);
      logger.info(`${TAG} Invoice generated for AWB=${awb}`);
    } catch (err) {
      logger.warn(`${TAG} Invoice generation failed for AWB=${awb}: ${(err as Error).message}`);
    }
  }

  const pickupRequestedAt = metadata.pickupRequestedAt as string | undefined;
  if (!pickupRequestedAt) {
    const account = await resolveAccountForOrder(order);
    const provider = account ? createProvider(account) : null;
    if (provider) {
      // Delhivery (and other portal-registered couriers) raise pickups against the
      // *registered warehouse name*, which we register as the pickup address nickname
      // (see pickupAddress.ts → registerPickupAddress). Without it DelhiveryProvider
      // rejects the pickup with "Missing pickup_location" and every manifest fails.
      let pickupLocation: string | undefined;
      if (order.pickupAddressId) {
        const pickup = await db.query.pickupAddresses.findFirst({
          where: eq(pickupAddresses.id, order.pickupAddressId),
          columns: { nickname: true },
        });
        pickupLocation = pickup?.nickname ?? undefined;
      }

      // Aggregators (Shiprocket, NimbusPost) raise pickups against their own
      // shipment id, not the AWB. It is stamped on the order at booking time.
      // Shiprocket returns an order id AND a shipment id and only accepts the
      // latter here ("Invalid shipment id" otherwise), so prefer the dedicated
      // field and fall back to providerOrderId for orders booked before it
      // existed — ShiprocketProvider re-resolves that case from the AWB.
      const shipmentIdSource = metadata.providerShipmentId ?? metadata.providerOrderId;
      const shipmentId = shipmentIdSource != null ? String(shipmentIdSource) : undefined;

      const result = await provider.requestPickup(awb, {
        pickupDate: (metadata.preferredPickupDate as string) ?? "",
        pickupTime: (metadata.preferredPickupTime as string) ?? "",
        pickupLocation,
        shipmentId,
      });
      if (!result.success) {
        // Abort the manifest for this order — do NOT advance to pickup_initiated
        // when the courier rejected the pickup. Otherwise our DB shows "manifested"
        // while the courier portal still has the shipment in "ready to ship".
        // The outer loop records this as an error and leaves the order in its
        // previous status so the user can retry.
        // Worded for the seller: the courier they picked, never the account /
        // aggregator slug we booked it through (see utils/sellerErrors.ts).
        const courierName = await getSellerCourierLabel(order);
        throw new ManifestError(
          502,
          `Pickup request rejected by ${courierName ?? "the courier partner"}: ` +
            `${(await sanitizeSellerMessage(result.error, courierName)) || "Unknown error"}`,
        );
      }
    }
  }

  // Guarded write: only advance an order that is STILL manifestable. If the
  // seller cancelled it while the courier call was in flight this matches zero
  // rows, and we leave it cancelled instead of dragging it back into the
  // pipeline (which would let it be cancelled — and refunded — a second time).
  const [advanced] = await db
    .update(orders)
    .set({
      status: "pickup_initiated",
      manifestUrl: `manifested-${Date.now()}`,
      metadata: sql`COALESCE(${orders.metadata}, '{}'::jsonb) || ${JSON.stringify({
        pickupRequestedAt: new Date().toISOString(),
      })}::jsonb`,
      updatedAt: new Date(),
    })
    .where(and(eq(orders.id, order.id), inArray(orders.status, MANIFEST_WRITE_STATUSES)))
    .returning({ id: orders.id });

  if (!advanced) {
    logger.warn(
      `${TAG} Order ${order.orderId} changed status while its pickup was being requested — not advancing to pickup_initiated`,
    );
    return;
  }

  await db.insert(trackingEvents).values({
    orderId: order.id,
    userId: order.userId,
    awb: order.awb,
    statusCode: "pickup_initiated",
    statusText: "Manifest Generated - Pickup Initiated",
    source: "system",
  });

  dispatchWebhookEvent(order.userId, "order.pickup_initiated", {
    order_id: order.orderId,
    awb_number: order.awb,
    status: "pickup_initiated",
    courier_partner: order.serviceProvider,
    manifested_at: new Date().toISOString(),
  });

  if (!opts.silent) {
    notifyAsync({
      userId: order.userId,
      event: "order.pickup_initiated",
      data: {
        orderId: order.orderId,
        orderObjectId: order.id,
        awb: order.awb,
        courier: order.serviceProvider,
      },
    });
  }
}
