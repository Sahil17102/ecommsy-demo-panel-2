import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../config/db.js";
import { orders } from "../db/schema.js";
import logger from "../config/logger.js";

const TAG = "[RtoRisk]";

// Same RTO status set the seller/admin dashboards use (see dashboard.controller.ts)
// so the risk score is consistent with the RTO-rate KPIs sellers already see.
const RTO_STATUSES = ["rto_initiated", "rto_in_transit", "rto_delivered"] as const;

export type RtoRiskLevel = "none" | "low" | "medium" | "high";

export interface RtoRiskInput {
  phone?: string | null;
  pincode?: string | null;
  email?: string | null;
}

export interface RtoRiskResult {
  riskLevel: RtoRiskLevel;
  totalOrders: number;
  rtoOrders: number;
  /** Fraction 0..1 of matched past orders that ended in an RTO. */
  rtoRate: number;
  lastRtoAt: string | null; // ISO timestamp of the most recent RTO, if any
  reasons: string[];
}

const NONE: RtoRiskResult = {
  riskLevel: "none",
  totalOrders: 0,
  rtoOrders: 0,
  rtoRate: 0,
  lastRtoAt: null,
  reasons: [],
};

/** Normalise a phone number to its last 10 digits (Indian mobile). Returns null if too short. */
export function normalizePhone(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length < 10) return null;
  return digits.slice(-10);
}

/**
 * RTO-risk classification.
 *
 * We score against *this seller's own* past orders for the same buyer phone —
 * phone is the strongest customer identifier. (Pincode alone is deliberately not
 * used to drive the score: it's an area, not a person, and would flag whole
 * neighbourhoods.) Given the matched history:
 *
 *   rtoOrders   = past orders that ended in an RTO (rto_initiated / rto_in_transit / rto_delivered)
 *   totalOrders = past orders for this buyer
 *   rtoRate     = rtoOrders / totalOrders
 *
 * Thresholds are scaled by sample size so a single fluke doesn't scream "high":
 *   high   — rtoOrders ≥ 3, OR (rtoOrders ≥ 2 AND rtoRate ≥ 0.40)
 *   medium — rtoOrders ≥ 2, OR rtoRate ≥ 0.50 (with ≥ 1 RTO)
 *   low    — exactly one past RTO, below the medium bar
 *   none   — no past RTOs (or no matched history)
 */
function classify(totalOrders: number, rtoOrders: number): RtoRiskLevel {
  if (rtoOrders <= 0) return "none";
  const rate = totalOrders > 0 ? rtoOrders / totalOrders : 0;
  if (rtoOrders >= 3 || (rtoOrders >= 2 && rate >= 0.4)) return "high";
  if (rtoOrders >= 2 || rate >= 0.5) return "medium";
  return "low";
}

function buildReasons(totalOrders: number, rtoOrders: number, lastRtoAt: string | null): string[] {
  const reasons: string[] = [];
  const pct = totalOrders > 0 ? Math.round((rtoOrders / totalOrders) * 100) : 0;
  reasons.push(
    `${rtoOrders} of ${totalOrders} past order${totalOrders === 1 ? "" : "s"} to this customer ` +
      `${rtoOrders === 1 ? "was" : "were"} returned (RTO) — ${pct}% RTO rate`,
  );
  if (lastRtoAt) {
    const days = Math.floor((Date.now() - new Date(lastRtoAt).getTime()) / 86400000);
    reasons.push(
      days <= 0 ? "Most recent RTO was today" : `Last RTO ${days} day${days === 1 ? "" : "s"} ago`,
    );
  }
  return reasons;
}

interface PhoneStats {
  total: number;
  rto: number;
  lastRto: string | null;
}

/**
 * One grouped query returning per-phone stats for the given seller. Efficient for
 * the bulk path — N customers cost a single round-trip, not N queries.
 */
async function queryStatsByPhone(userId: string, phones: string[]): Promise<Map<string, PhoneStats>> {
  const map = new Map<string, PhoneStats>();
  if (phones.length === 0) return map;

  // Consignee phone lives in the delivery_address jsonb (and mirrored in customer).
  const phoneExpr = sql<string>`coalesce(${orders.deliveryAddress}->>'phone', ${orders.customer}->>'phone')`;
  const rtoStatusList = sql.raw(`('${RTO_STATUSES.join("','")}')`);

  const rows = await db
    .select({
      phone: phoneExpr,
      total: sql<number>`count(*)`,
      rto: sql<number>`sum(case when ${orders.status} in ${rtoStatusList} then 1 else 0 end)`,
      lastRto: sql<string | null>`max(case when ${orders.status} in ${rtoStatusList} then ${orders.updatedAt} else null end)`,
    })
    .from(orders)
    .where(and(eq(orders.userId, userId), inArray(phoneExpr, phones)))
    .groupBy(phoneExpr);

  for (const r of rows) {
    if (!r.phone) continue;
    const lastRto = r.lastRto ? new Date(r.lastRto as unknown as string).toISOString() : null;
    map.set(r.phone, { total: Number(r.total ?? 0), rto: Number(r.rto ?? 0), lastRto });
  }
  return map;
}

function resultFromStats(stats: PhoneStats | undefined): RtoRiskResult {
  if (!stats || stats.total === 0) return NONE;
  const level = classify(stats.total, stats.rto);
  if (level === "none") return { ...NONE, totalOrders: stats.total };
  return {
    riskLevel: level,
    totalOrders: stats.total,
    rtoOrders: stats.rto,
    rtoRate: stats.total > 0 ? stats.rto / stats.total : 0,
    lastRtoAt: stats.lastRto,
    reasons: buildReasons(stats.total, stats.rto, stats.lastRto),
  };
}

/** Single-customer risk lookup. */
export async function computeRtoRisk(userId: string, input: RtoRiskInput): Promise<RtoRiskResult> {
  const phone = normalizePhone(input.phone);
  if (!phone) return NONE;
  try {
    const stats = await queryStatsByPhone(userId, [phone]);
    return resultFromStats(stats.get(phone));
  } catch (err) {
    logger.warn(`${TAG} risk lookup failed — ${(err as Error).message}`);
    return NONE;
  }
}

/** Batch risk lookup — result[i] corresponds to inputs[i]. One query for all rows. */
export async function computeRtoRiskBatch(
  userId: string,
  inputs: RtoRiskInput[],
): Promise<RtoRiskResult[]> {
  const normalized = inputs.map((i) => normalizePhone(i.phone));
  const unique = Array.from(new Set(normalized.filter((p): p is string => !!p)));
  if (unique.length === 0) return inputs.map(() => NONE);
  try {
    const stats = await queryStatsByPhone(userId, unique);
    return normalized.map((p) => (p ? resultFromStats(stats.get(p)) : NONE));
  } catch (err) {
    logger.warn(`${TAG} batch risk lookup failed — ${(err as Error).message}`);
    return inputs.map(() => NONE);
  }
}
