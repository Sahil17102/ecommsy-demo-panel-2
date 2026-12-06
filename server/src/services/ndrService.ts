import { and, asc, count, desc, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "../config/db.js";
import { orders, ndrEvents, trackingEvents } from "../db/schema.js";
import { dispatchWebhookEvent } from "./webhook.js";
import { createProvider, resolveAccountForOrder } from "./providers/index.js";
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";

const TAG = "[NdrService]";

// NDR actions inlined from old models/NdrEvent.ts.
export const NDR_ACTIONS = ["reattempt", "rto", "reschedule"] as const;
export type NdrAction = (typeof NDR_ACTIONS)[number];

export type Order = typeof orders.$inferSelect;

export class NdrError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "NdrError";
  }
}

const ORDER_SORTABLE = {
  createdAt: orders.createdAt,
  updatedAt: orders.updatedAt,
} as const;

/**
 * Record an NDR event (from admin or webhook).
 */
export async function recordNdr(params: {
  orderId: string;
  userId: string;
  reason: string;
  remarks?: string;
  location?: string;
  attemptDate?: string;
  nextAction?: NdrAction;
  source?: "admin" | "webhook" | "system";
}): Promise<void> {
  const order = await db.query.orders.findFirst({ where: eq(orders.id, params.orderId) });
  if (!order) throw new NdrError(404, "Order not found");

  const attempt = params.attemptDate ? new Date(params.attemptDate) : new Date();

  // Update order — stash ndrReason / ndrAttemptedAt / ndrNextAction in metadata
  // (top-level columns don't exist on the new schema).
  const mergedMetadata = {
    ...((order.metadata as Record<string, unknown> | null) ?? {}),
    ndrReason: params.reason,
    ndrAttemptedAt: attempt.toISOString(),
    ndrNextAction: params.nextAction,
  };

  await db
    .update(orders)
    .set({ status: "ndr", metadata: mergedMetadata, updatedAt: new Date() })
    .where(eq(orders.id, order.id));

  // Count previous NDR events
  const [{ value: prevCount }] = await db
    .select({ value: count() })
    .from(ndrEvents)
    .where(eq(ndrEvents.orderId, order.id));

  // Create NDR event
  await db.insert(ndrEvents).values({
    orderId: order.id,
    userId: order.userId,
    awb: order.awb,
    status: "ndr",
    reason: params.reason,
    remarks: params.remarks,
    nextAction: params.nextAction,
    location: params.location,
    attemptDate: attempt,
    attemptCount: prevCount + 1,
    source: params.source || "admin",
  });

  // Log tracking event
  await db.insert(trackingEvents).values({
    orderId: order.id,
    userId: order.userId,
    awb: order.awb,
    statusCode: "ndr",
    statusText: `NDR - ${params.reason}`,
    location: params.location,
    remarks: params.remarks,
    source: params.source || "admin",
  });

  // Dispatch webhook
  dispatchWebhookEvent(order.userId, "order.ndr", {
    order_id: order.orderId,
    awb_number: order.awb,
    status: "ndr",
    ndr_reason: params.reason,
    attempt_count: prevCount + 1,
    next_action: params.nextAction,
  });

  logger.info(`${TAG} NDR recorded for AWB=${order.awb}: ${params.reason}`);
}

/**
 * Take action on an NDR (reattempt, RTO, reschedule).
 * Calls courier API if available.
 */
export async function takeNdrAction(params: {
  orderId: string;
  action: NdrAction;
  remarks?: string;
  rescheduledDate?: string;
  updatedPhone?: string;
  updatedAddress?: string;
}): Promise<void> {
  const order = await db.query.orders.findFirst({ where: eq(orders.id, params.orderId) });
  if (!order) throw new NdrError(404, "Order not found");
  if (order.status !== "ndr") {
    throw new NdrError(400, `Cannot take NDR action on order in "${order.status}" status`);
  }

  // Call courier API via the account this order was shipped through
  const account = await resolveAccountForOrder(order);
  const provider = account ? createProvider(account) : null;
  if (provider) {
    const result = await provider.ndrAction(order.awb ?? "", {
      action: params.action,
      rescheduledDate: params.rescheduledDate,
      updatedPhone: params.updatedPhone,
      updatedAddress: params.updatedAddress,
    });
    if (!result.success) {
      logger.warn(`${TAG} Courier NDR API failed for AWB=${order.awb} (${account?.name}): ${result.error}`);
    }
  } else {
    logger.info(`${TAG} No provider for order "${order.id}" (slug=${order.serviceProvider}) — skipping NDR API`);
  }

  // Update latest NDR event with action — pick the most recent NDR row for this order.
  const latestNdr = await db.query.ndrEvents.findFirst({
    where: eq(ndrEvents.orderId, order.id),
    orderBy: desc(ndrEvents.createdAt),
  });
  if (latestNdr) {
    await db
      .update(ndrEvents)
      .set({
        actionTaken: params.action,
        actionTakenAt: new Date(),
        actionResult: params.remarks || `Action: ${params.action}`,
      })
      .where(eq(ndrEvents.id, latestNdr.id));
  }

  // If RTO action, update order status
  const currentMetadata = (order.metadata as Record<string, unknown> | null) ?? {};
  if (params.action === "rto") {
    await db
      .update(orders)
      .set({
        status: "rto_initiated",
        metadata: { ...currentMetadata, rtoStatus: "initiated", ndrNextAction: "rto" },
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id));
  } else {
    await db
      .update(orders)
      .set({
        metadata: { ...currentMetadata, ndrNextAction: params.action },
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id));
  }

  logger.info(`${TAG} NDR action "${params.action}" taken for AWB=${order.awb}`);
}

/**
 * List NDR orders for admin panel.
 */
export async function listNdrOrders(params: {
  page?: number;
  limit?: number;
  search?: string;
  userId?: string;
  sort?: Record<string, 1 | -1>;
}): Promise<{ orders: Order[]; total: number }> {
  const page = params.page ?? 1;
  const limit = params.limit ?? 20;
  const skip = (page - 1) * limit;

  const conditions = [eq(orders.status, "ndr")];
  if (params.userId) conditions.push(eq(orders.userId, params.userId));
  if (params.search) {
    const like = `%${params.search}%`;
    const searchClause = or(
      ilike(orders.orderId, like),
      ilike(orders.awb, like),
      sql`${orders.deliveryAddress}->>'contactName' ILIKE ${like}`,
    );
    if (searchClause) conditions.push(searchClause);
  }

  const whereClause = and(...conditions);

  // Sort — "ndrAttemptedAt" isn't a top-level column, fall back to updatedAt/createdAt.
  const sortEntries = params.sort ? Object.entries(params.sort) : [["updatedAt", -1] as [string, 1 | -1]];
  const [sortField, sortDir] = sortEntries[0];
  const sortCol = ORDER_SORTABLE[sortField] ?? orders.updatedAt;

  const [rows, totalRow] = await Promise.all([
    db
      .select()
      .from(orders)
      .where(whereClause)
      .orderBy(sortDir === 1 ? asc(sortCol) : desc(sortCol))
      .offset(skip)
      .limit(limit),
    db
      .select({ value: count() })
      .from(orders)
      .where(whereClause)
      .then((r) => r[0]?.value ?? 0),
  ]);

  return { orders: rows, total: totalRow };
}
