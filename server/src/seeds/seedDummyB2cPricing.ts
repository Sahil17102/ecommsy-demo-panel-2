import dotenv from "dotenv";
import { eq, sql } from "drizzle-orm";
import { connectDB, disconnectDB, db } from "../config/db.js";
import { b2cPricing, b2cZones, couriers, plans } from "../db/schema.js";
import logger from "../config/logger.js";

dotenv.config();

const TAG = "[SeedDummyB2cPricing]";

/**
 * Fills the B2C pricing matrix — every enabled courier × every active plan ×
 * every active zone — with plausible demo rates so the rate card and the
 * courier-selection flow have something to show end to end.
 *
 * These are REPRESENTATIVE numbers, not a negotiated rate card. Replace them
 * with real contracted rates before going live.
 *
 * Pricing model (all amounts ₹, weights in grams):
 *   forward = zoneBase × slabMultiplier × modeMultiplier × planMultiplier
 *   rto     = 85% of forward (industry norm: return leg slightly cheaper)
 *   cod     = flat ₹30 + 1.5% of order value
 *
 * Flags:
 *   --dry-run       print what would change, write nothing
 *   --missing-only  only create absent (courier, plan) rows; never overwrite
 */

/** Forward rate for the first slab, surface mode, on the default plan. */
const ZONE_BASE: Record<string, number> = {
  WITHIN_CITY: 30,
  WITHIN_STATE: 36,
  WITHIN_REGION: 44,
  METRO_TO_METRO: 48,
  ROI: 54,
  SPECIAL_ZONE: 72, // NE / J&K / islands — the usual premium
};

/** Contiguous slabs: FE validation requires each to start where the last ends. */
const WEIGHT_SLABS: Array<{ minWeight: number; maxWeight: number | null }> = [
  { minWeight: 0, maxWeight: 500 },
  { minWeight: 500, maxWeight: 1000 },
  { minWeight: 1000, maxWeight: 2000 },
  { minWeight: 2000, maxWeight: 5000 },
  { minWeight: 5000, maxWeight: null },
];

/** Roughly per-500g pricing, tapering at the heavy end. Indexes match WEIGHT_SLABS. */
const SLAB_MULTIPLIER = [1, 1.85, 3.1, 5.8, 9.5];

const AIR_MULTIPLIER = 1.35;
const RTO_RATIO = 0.85;
const COD_FLAT = 30;
const COD_PERCENT = 1.5;

/** Better plans get cheaper freight. Keyed by plan slug; falls back to 1. */
const PLAN_MULTIPLIER: Record<string, number> = {
  basic: 1.0,
  gold: 0.93,
  platinum: 0.87,
  diamond: 0.81,
  aalam: 0.75,
};

const hasFlag = (name: string) => process.argv.includes(`--${name}`);

/** Air couriers are flagged in metaData.mode; older rows only say so in the name. */
function courierMode(name: string, metaData: unknown): "air" | "surface" {
  const meta = (metaData ?? {}) as Record<string, unknown>;
  if (meta.mode === "air") return "air";
  if (meta.mode === "surface") return "surface";
  return /\bair\b/i.test(name) ? "air" : "surface";
}

async function seed() {
  const dryRun = hasFlag("dry-run");
  const missingOnly = hasFlag("missing-only");

  await connectDB();
  logger.info(`${TAG} Connected${dryRun ? " (DRY RUN — nothing will be written)" : ""}`);

  const [zoneRows, planRows, courierRows] = await Promise.all([
    db.select().from(b2cZones).where(eq(b2cZones.isActive, true)),
    db.select().from(plans).where(eq(plans.isActive, true)),
    db.select().from(couriers).where(eq(couriers.isEnabled, true)),
  ]);

  if (!zoneRows.length || !planRows.length || !courierRows.length) {
    logger.error(
      `${TAG} Nothing to do — zones=${zoneRows.length} plans=${planRows.length} couriers=${courierRows.length}`,
    );
    await disconnectDB();
    process.exit(1);
  }

  const unpriced = zoneRows.filter((z) => ZONE_BASE[z.code] === undefined);
  if (unpriced.length) {
    logger.error(
      `${TAG} No base rate defined for zone(s): ${unpriced.map((z) => z.code).join(", ")}. ` +
        `Add them to ZONE_BASE — refusing to seed a partial rate card.`,
    );
    await disconnectDB();
    process.exit(1);
  }

  // Existing (courier, plan) pairs, so --missing-only can skip them.
  const existing = await db
    .select({ courierId: b2cPricing.courierId, plan: b2cPricing.plan })
    .from(b2cPricing);
  const existingKeys = new Set(existing.map((e) => `${e.courierId}:${e.plan}`));

  const rows: (typeof b2cPricing.$inferInsert)[] = [];
  let skipped = 0;

  for (const courier of courierRows) {
    const mode = courierMode(courier.name, courier.metaData);
    const modeMult = mode === "air" ? AIR_MULTIPLIER : 1;

    for (const plan of planRows) {
      if (missingOnly && existingKeys.has(`${courier.id}:${plan.slug}`)) {
        skipped++;
        continue;
      }
      const planMult = PLAN_MULTIPLIER[plan.slug] ?? 1;

      const zoneRates = zoneRows.map((zone) => ({
        zone: zone.id,
        slabRates: WEIGHT_SLABS.map((_, i) => {
          const forward = Math.round(ZONE_BASE[zone.code] * SLAB_MULTIPLIER[i] * modeMult * planMult);
          return {
            forward,
            rto: Math.round(forward * RTO_RATIO),
            codCharges: COD_FLAT,
            codPercent: COD_PERCENT,
          };
        }),
      }));

      rows.push({
        courierId: courier.id,
        plan: plan.slug,
        mode,
        otherCharges: "0",
        weightSlabs: WEIGHT_SLABS,
        zoneRates,
        updatedAt: new Date(),
      });
    }
  }

  const created = rows.filter((r) => !existingKeys.has(`${r.courierId}:${r.plan}`)).length;
  logger.info(
    `${TAG} ${courierRows.length} couriers × ${planRows.length} plans × ${zoneRows.length} zones × ` +
      `${WEIGHT_SLABS.length} slabs -> ${rows.length} row(s): ${created} new, ${rows.length - created} overwritten` +
      (missingOnly ? `, ${skipped} left untouched` : ""),
  );

  const sample = rows[0];
  if (sample) {
    const c = courierRows.find((x) => x.id === sample.courierId);
    logger.info(
      `${TAG} Sample — "${c?.name}" plan=${sample.plan} mode=${sample.mode}: ` +
        zoneRows
          .map((z, i) => `${z.code} ₹${sample.zoneRates?.[i]?.slabRates?.[0]?.forward}`)
          .join(", ") +
        ` (first slab, 0–500g)`,
    );
  }

  if (dryRun) {
    logger.info(`${TAG} Dry run — no changes written.`);
    await disconnectDB();
    return;
  }

  // Chunked to keep the parameter count per statement sane over a remote DB.
  const CHUNK = 100;
  let written = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    await db
      .insert(b2cPricing)
      .values(chunk)
      .onConflictDoUpdate({
        target: [b2cPricing.courierId, b2cPricing.plan],
        // `excluded.*` = the value this INSERT tried to write, so each row in the
        // chunk updates with its own values rather than a single shared one.
        set: {
          mode: sql`excluded.mode`,
          otherCharges: sql`excluded.other_charges`,
          weightSlabs: sql`excluded.weight_slabs`,
          zoneRates: sql`excluded.zone_rates`,
          updatedAt: new Date(),
        },
      });
    written += chunk.length;
    logger.info(`${TAG} ${written}/${rows.length}`);
  }

  logger.info(`${TAG} Done — ${written} pricing row(s) written`);
  await disconnectDB();
}

seed().catch((err) => {
  logger.error(`${TAG} Seed failed`, err);
  process.exit(1);
});
