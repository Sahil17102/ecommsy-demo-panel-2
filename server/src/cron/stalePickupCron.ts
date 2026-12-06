import { and, inArray, isNull, lte } from "drizzle-orm";
import { registerCron } from "./index.js";
import { db } from "../config/db.js";
import { orders } from "../db/schema.js";
import { cancelOrder } from "../services/orderCancellation.js";
import logger from "../config/logger.js";

const TAG = "[StalePickupCron]";
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

registerCron({
  name: "stale-pickup-auto-cancel",
  schedule: "15 * * * *", // hourly, away from the top-of-hour provider load
  handler: async () => {
    const cutoff = new Date(Date.now() - SEVEN_DAYS_MS);
    const stale = await db
      .select({ id: orders.id, userId: orders.userId, orderId: orders.orderId })
      .from(orders)
      .where(and(
        inArray(orders.status, ["created", "processing", "booked", "pickup_initiated"]),
        isNull(orders.pickedUpAt),
        lte(orders.createdAt, cutoff),
      ))
      .limit(100);

    let cancelled = 0;
    for (const order of stale) {
      try {
        await cancelOrder(order.id, order.userId, {
          reason: "Automatically cancelled because pickup did not happen within 7 days",
        });
        cancelled += 1;
      } catch (error) {
        logger.warn(`${TAG} Could not auto-cancel ${order.orderId}: ${(error as Error).message}`);
      }
    }
    if (stale.length > 0) logger.info(`${TAG} checked=${stale.length} cancelled=${cancelled}`);
  },
});
