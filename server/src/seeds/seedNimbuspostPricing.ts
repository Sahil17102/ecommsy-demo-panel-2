import dotenv from "dotenv";
import { eq, inArray } from "drizzle-orm";
import { connectDB, disconnectDB, db } from "../config/db.js";
import { b2cPricing, b2cZones, couriers } from "../db/schema.js";
import logger from "../config/logger.js";

dotenv.config();

const TAG = "[SeedNimbuspostPricing]";

/**
 * DUMMY B2C pricing for the NimbusPost couriers so they surface in the rate
 * calculator. These are PLACEHOLDER selling rates — tune them via the admin
 * B2C Pricing screen or the CSV bulk import. Re-running replaces existing
 * NimbusPost pricing (idempotent).
 *
 * Shape mirrors b2c_pricing: one row per courier (plan "basic", surface), with
 * 3 contiguous weight slabs and per-zone forward/rto/cod rates.
 */

// Weight slabs (grams). Last slab is open-ended (maxWeight: null = "1kg+").
const WEIGHT_SLABS: Array<{ minWeight: number; maxWeight: number | null }> = [
  { minWeight: 0, maxWeight: 500 },
  { minWeight: 500, maxWeight: 1000 },
  { minWeight: 1000, maxWeight: null },
];

// Base forward charge (₹) for the first slab (0–500g), by zone code. Farther
// zones cost more. Any zone not listed falls back to DEFAULT_BASE.
const ZONE_BASE_FORWARD: Record<string, number> = {
  WITHIN_CITY: 30,
  WITHIN_STATE: 42,
  WITHIN_REGION: 48,
  METRO_TO_METRO: 55,
  ROI: 68,
  SPECIAL_ZONE: 95,
};
const DEFAULT_BASE = 60;

// Extra ₹ added to the base for each successive weight slab.
const SLAB_INCREMENT = [0, 22, 45];

// COD is flat + a % of order value (dummy).
const COD_FLAT = 35;
const COD_PERCENT = 1.75;

function slabRatesForZone(code: string) {
  const base = ZONE_BASE_FORWARD[code] ?? DEFAULT_BASE;
  return WEIGHT_SLABS.map((_, i) => {
    const forward = base + SLAB_INCREMENT[i];
    return {
      forward,
      rto: Math.round(forward * 0.8),
      codCharges: COD_FLAT,
      codPercent: COD_PERCENT,
    };
  });
}

async function seed() {
  await connectDB();
  logger.info(`${TAG} Connected to Postgres`);

  // 1. Load the NimbusPost couriers.
  const nimbusCouriers = await db
    .select({ id: couriers.id, name: couriers.name })
    .from(couriers)
    .where(eq(couriers.serviceProvider, "nimbuspost"));
  if (nimbusCouriers.length === 0) {
    throw new Error("No NimbusPost couriers found — run seed:couriers-nimbuspost first");
  }
  logger.info(`${TAG} Found ${nimbusCouriers.length} NimbusPost courier(s)`);

  // 2. Load active B2C zones — zoneRates[].zone stores the zone id.
  const zones = await db
    .select({ id: b2cZones.id, code: b2cZones.code })
    .from(b2cZones)
    .where(eq(b2cZones.isActive, true));
  if (zones.length === 0) {
    throw new Error("No active B2C zones found — run seed:zones first");
  }
  logger.info(`${TAG} Loaded ${zones.length} zone(s): ${zones.map((z) => z.code).join(", ")}`);

  const zoneRates = zones.map((z) => ({
    zone: z.id,
    slabRates: slabRatesForZone(z.code),
  }));

  // 3. Clear existing NimbusPost pricing (idempotent).
  const courierIds = nimbusCouriers.map((c) => c.id);
  const deleted = await db
    .delete(b2cPricing)
    .where(inArray(b2cPricing.courierId, courierIds))
    .returning({ id: b2cPricing.id });
  if (deleted.length > 0) {
    logger.info(`${TAG} Cleared ${deleted.length} existing NimbusPost pricing row(s)`);
  }

  // 4. Insert one "basic" pricing row per courier.
  const now = new Date();
  const rows = nimbusCouriers.map((c) => ({
    courierId: c.id,
    plan: "basic",
    mode: "surface",
    otherCharges: "0",
    weightSlabs: WEIGHT_SLABS,
    zoneRates,
    updatedAt: now,
  }));

  await db.insert(b2cPricing).values(rows);

  logger.info(
    `${TAG} Done — seeded dummy "basic" pricing for ${rows.length} courier(s) across ${zones.length} zone(s). Tune rates in admin B2C Pricing or via CSV import.`,
  );
  await disconnectDB();
}

seed().catch((err) => {
  logger.error(`${TAG} Seed failed`, err);
  process.exit(1);
});
