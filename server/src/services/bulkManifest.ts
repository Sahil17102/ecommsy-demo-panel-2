import { and, eq, inArray } from "drizzle-orm";
import { db } from "../config/db.js";
import { orders } from "../db/schema.js";
import { manifestOrders, type ManifestResult } from "./manifestService.js";
import { AppError } from "../utils/AppError.js";

/**
 * Bulk ship (manifest) B2C orders. Orders may span multiple service providers —
 * `manifestOrders` resolves the right account per order, so a single request can
 * ship a mixed-courier selection. No hard cap on count; the underlying manifest
 * step runs the provider pickup calls with bounded concurrency.
 */
export async function bulkManifestB2COrders(
  orderIds: string[],
  userId: string,
): Promise<ManifestResult> {
  if (orderIds.length === 0) {
    throw new AppError(400, "No order IDs provided");
  }

  const rows = await db
    .select({
      id: orders.id,
      orderType: orders.orderType,
    })
    .from(orders)
    .where(and(inArray(orders.id, orderIds), eq(orders.userId, userId)));

  if (rows.length !== orderIds.length) {
    throw new AppError(404, "One or more orders were not found");
  }

  // orderType is lowercase varchar (b2c / b2b) in the new schema.
  const nonB2C = rows.find((o) => o.orderType !== "b2c");
  if (nonB2C) {
    throw new AppError(400, "Bulk ship currently supports B2C orders only");
  }

  return manifestOrders(orderIds, userId);
}
