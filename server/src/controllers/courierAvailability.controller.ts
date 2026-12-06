import type { Request, Response } from "express";
import { eq } from "drizzle-orm";
import { db } from "../config/db.js";
import { users } from "../db/schema.js";
import { fetchAvailableCouriers, fetchAvailableCouriersBulk, type AvailableCourierParams } from "../services/courierAvailability.js";
import { forSellerEyes, type PricedCourier } from "../utils/sellerRates.js";
import logger from "../config/logger.js";

export async function handleFetchAvailableCouriers(req: Request, res: Response) {
  const {
    origin,
    destination,
    weight,
    length,
    breadth,
    height,
    paymentType,
    orderAmount,
    orderType,
    plan: requestedPlan,
  } = req.body;

  // Resolve user's plan from their profile (admins can override via body.plan)
  let plan = requestedPlan as string | undefined;
  if (!plan) {
    const user = await db.query.users.findFirst({
      where: eq(users.id, (req as unknown as { userId: string }).userId),
      columns: { plan: true },
    });
    plan = user?.plan ?? "basic";
  }

  const couriers = await fetchAvailableCouriers({
    origin,
    destination,
    weight: Number(weight),
    length: length ? Number(length) : undefined,
    breadth: breadth ? Number(breadth) : undefined,
    height: height ? Number(height) : undefined,
    paymentType,
    orderAmount: orderAmount ? Number(orderAmount) : undefined,
    orderType: orderType || undefined,
    plan,
  });

  // The service already prints the full availability summary for this route.
  // Sellers get the courier only — the aggregator behind each rate is stripped.
  res.json({ success: true, data: forSellerEyes(couriers as PricedCourier[], req) });
}

/**
 * POST /rates/available-bulk — price available couriers for many rows in one
 * request. Body: { rows: [{ origin, destination, weight, ... }], plan? }.
 * Returns results[i] aligned to rows[i] (each { index, couriers, error? }).
 */
export async function handleFetchAvailableCouriersBulk(req: Request, res: Response) {
  const rawRows = (req.body.rows as Array<Record<string, unknown>>) ?? [];

  // Resolve the user's plan once and apply it to every row (admins can override).
  let plan = req.body.plan as string | undefined;
  if (!plan) {
    const user = await db.query.users.findFirst({
      where: eq(users.id, (req as unknown as { userId: string }).userId),
      columns: { plan: true },
    });
    plan = user?.plan ?? "basic";
  }

  // Validate each row on its own so one bad row can't fail the whole batch.
  // Bad rows get a human reason; good rows are still priced.
  function rowProblem(r: Record<string, unknown>): string | null {
    const pin = (v: unknown) => typeof v === "string" && /^\d{6}$/.test(v.trim());
    if (!pin(r.origin)) {
      return String(r.origin ?? "").trim()
        ? `Pickup pincode "${String(r.origin).trim()}" is not a valid 6-digit pincode`
        : "No pickup address on this order — set one before shipping";
    }
    if (!pin(r.destination)) {
      return String(r.destination ?? "").trim()
        ? `Delivery pincode "${String(r.destination).trim()}" is not a valid 6-digit pincode`
        : "Delivery pincode is missing on this order";
    }
    const weight = Number(r.weight);
    if (!Number.isFinite(weight) || weight < 1) {
      return `Weight must be at least 1 gram (got "${String(r.weight ?? "")}")`;
    }
    if (r.paymentType !== "prepaid" && r.paymentType !== "cod") {
      return `Payment type must be prepaid or COD (got "${String(r.paymentType ?? "")}")`;
    }
    return null;
  }

  const results: Array<{ index: number; couriers: unknown[]; error?: string }> = new Array(rawRows.length);
  const priceable: Array<{ index: number; params: AvailableCourierParams }> = [];

  rawRows.forEach((r, i) => {
    const problem = rowProblem(r);
    if (problem) {
      results[i] = { index: i, couriers: [], error: problem };
      return;
    }
    priceable.push({
      index: i,
      params: {
        origin: String(r.origin).trim(),
        destination: String(r.destination).trim(),
        weight: Number(r.weight),
        length: r.length != null ? Number(r.length) : undefined,
        breadth: r.breadth != null ? Number(r.breadth) : undefined,
        height: r.height != null ? Number(r.height) : undefined,
        paymentType: r.paymentType as "prepaid" | "cod",
        orderAmount: r.orderAmount != null ? Number(r.orderAmount) : undefined,
        orderType: typeof r.orderType === "string" ? (r.orderType.toUpperCase() as "B2B" | "B2C") : undefined,
        plan,
      },
    });
  });

  const priced = await fetchAvailableCouriersBulk(priceable.map((p) => p.params));
  priceable.forEach((p, k) => {
    results[p.index] = {
      index: p.index,
      couriers: forSellerEyes((priced[k]?.couriers ?? []) as PricedCourier[], req),
      error: priced[k]?.error,
    };
  });

  // Group rejected rows by reason so a 500-row upload reports 3 lines, not 500.
  const rejected = new Map<string, number>();
  for (const r of results) {
    if (r.error) rejected.set(r.error, (rejected.get(r.error) ?? 0) + 1);
  }
  const badRows = [...rejected.values()].reduce((a, b) => a + b, 0);
  logger.info(
    `[CourierAvailability] Bulk responded — ${rawRows.length} row(s), ${priceable.length} priceable, ${badRows} rejected`,
  );
  for (const [reason, count] of [...rejected.entries()].sort((a, b) => b[1] - a[1])) {
    logger.warn(`[CourierAvailability]    ✖ ${count}× ${reason}`);
  }
  res.json({ success: true, results });
}
