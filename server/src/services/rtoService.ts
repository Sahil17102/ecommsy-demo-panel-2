import { and, asc, desc, eq, ilike, inArray, or, sql, count } from "drizzle-orm";
import { db } from "../config/db.js";
import { orders } from "../db/schema.js";
import { AppError } from "../utils/AppError.js";

// RTO phase enum (inlined from old models/RtoEvent.ts).
export const RTO_PHASES = ["initiated", "in_transit", "delivered"] as const;
export type RtoPhase = (typeof RTO_PHASES)[number];

export type Order = typeof orders.$inferSelect;

export class RtoError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "RtoError";
  }
}

const ORDER_SORTABLE = {
  createdAt: orders.createdAt,
  updatedAt: orders.updatedAt,
} as const;

/**
 * List RTO orders for admin panel.
 */
export async function listRtoOrders(params: {
  page?: number;
  limit?: number;
  search?: string;
  rtoPhase?: RtoPhase;
  userId?: string;
  sort?: Record<string, 1 | -1>;
}): Promise<{ orders: Order[]; total: number }> {
  const page = params.page ?? 1;
  const limit = params.limit ?? 20;
  const skip = (page - 1) * limit;

  const conditions = [
    inArray(orders.status, ["rto_initiated", "rto_in_transit", "rto_delivered"]),
  ];
  if (params.userId) conditions.push(eq(orders.userId, params.userId));
  // rtoStatus / rtoPhase isn't a top-level column on the new schema; it lives in metadata.
  if (params.rtoPhase) {
    conditions.push(sql`${orders.metadata}->>'rtoStatus' = ${params.rtoPhase}`);
  }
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

  // Resolve sort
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
