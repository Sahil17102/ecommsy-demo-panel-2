import { eq } from "drizzle-orm";
import { db } from "../../config/db.js";
import { orders, couriers } from "../../db/schema.js";
import { createProvider, resolveAccountForOrder } from "../providers/index.js";
import { carrierFromName } from "../../utils/sellerRates.js";
import logger from "../../config/logger.js";

/**
 * Carriers whose label we must NOT draw ourselves.
 *
 * Amazon Shipping sorts on a routing block — delivery station, sector, sort
 * zone and the four routing cells — that only Amazon's own sortation assigns.
 * We never receive those values, so a label we render carries empty boxes and
 * gets mis-routed or rejected at the hub. For these carriers the aggregator's
 * label PDF is the only printable one, and the absence of it is an error, not
 * an invitation to print our own.
 *
 * Matched by carrier BRAND (via `carrierFromName`), so "Amazon Shipping 20 KG",
 * "Amazon Transportation" and friends all resolve the same way.
 */
const COURIER_LABEL_ONLY_BRANDS = new Set(["Amazon"]);

const TAG = "[CourierLabel]";

type OrderRow = typeof orders.$inferSelect;

/**
 * Does this order have to print the courier's own label?
 *
 * Reads the real courier name (`couriers.name`), falling back to the provider
 * slug only for manual orders that have no courier row.
 */
export async function requiresCourierLabel(order: OrderRow): Promise<boolean> {
  if (order.serviceProvider === "flexiworld") return true;
  const courier = order.courierId
    ? await db.query.couriers.findFirst({
        where: eq(couriers.id, order.courierId),
        columns: { name: true },
      })
    : undefined;

  const name = courier?.name?.trim() || order.serviceProvider || "";
  const brand = carrierFromName(name);
  return !!brand && COURIER_LABEL_ONLY_BRANDS.has(brand);
}

/**
 * Fetch the courier's own label PDF for a booked order.
 *
 * The URL captured at booking (`metadata.providerLabelUrl`) is the fast path;
 * providers that can re-issue a label from a shipment id handle the rest. Any
 * failure returns null — callers must surface that rather than substituting a
 * house label, which is the whole reason this module exists.
 */
export async function fetchCourierLabel(order: OrderRow): Promise<Buffer | null> {
  if (!order.awb) return null;

  const metadata = (order.metadata as Record<string, unknown> | null) ?? {};
  const labelUrl = typeof metadata.providerLabelUrl === "string" ? metadata.providerLabelUrl : null;
  const shipmentId =
    typeof metadata.providerShipmentId === "string"
      ? metadata.providerShipmentId
      : typeof metadata.providerOrderId === "string"
        ? metadata.providerOrderId
        : null;

  const account = await resolveAccountForOrder(order);
  if (!account) {
    logger.warn(`${TAG} No provider account for order ${order.orderId} (AWB=${order.awb}) — cannot fetch courier label`);
    return null;
  }

  try {
    const provider = createProvider(account, order.orderType?.toUpperCase() === "B2B" ? "B2B" : "B2C");
    if (!provider) {
      logger.warn(`${TAG} No integration class for "${account.slug}" — cannot fetch the courier label for AWB=${order.awb}`);
      return null;
    }
    const buffer = await provider.fetchLabelPdf(order.awb, { shipmentId, labelUrl });
    if (!buffer) {
      logger.warn(`${TAG} ${account.name} returned no label for AWB=${order.awb}`);
      return null;
    }
    return buffer;
  } catch (err) {
    logger.error(`${TAG} Fetching the courier label for AWB=${order.awb} failed — ${(err as Error).message}`);
    return null;
  }
}

/** The message a seller sees when the carrier's own label can't be produced. */
export function courierLabelUnavailableMessage(order: OrderRow): string {
  return `This shipment ships with a carrier that issues its own label, and we could not retrieve it (AWB ${order.awb}). Printing a substitute label would get the parcel mis-sorted. Please retry in a few minutes — if it keeps failing, contact support.`;
}
