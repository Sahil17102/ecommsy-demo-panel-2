import dotenv from "dotenv";
import { eq } from "drizzle-orm";
import { connectDB, disconnectDB, db } from "../config/db.js";
import { couriers } from "../db/schema.js";
import logger from "../config/logger.js";
import { NIMBUSPOST_ACTIVE_COURIERS } from "./nimbuspostActiveCouriers.js";

dotenv.config();

const TAG = "[SyncNimbuspostCourierStatus]";

/**
 * Enable exactly the NimbusPost couriers that are active on the account, and
 * disable the rest.
 *
 * Why this exists: `GET /api/couriers` returns NimbusPost's FULL catalogue (~66
 * entries) with no flag saying which ones the account can actually book. The
 * portal (Settings → Courier Management) shows only the 23 that are live. A
 * seller picking one of the other 43 gets the booking rejected with
 * "<Courier>(<id>): Unable to calculate freight" — the courier looked available
 * right up until it failed.
 *
 * `couriers.isEnabled` is the lever: courierAvailability only considers rows
 * where `isEnabled = true`, so disabled couriers stop being offered at all.
 *
 * This script only flips `isEnabled` on existing rows. Unlike
 * seedNimbuspostCouriers.ts it does NOT delete and re-insert, so b2c_pricing
 * rows are left untouched — safe to run against a live database.
 *
 * Run: npm run sync:nimbuspost-courier-status
 */
async function sync() {
  await connectDB();
  logger.info(`${TAG} Connected to Postgres`);

  const activeByName = new Map(
    NIMBUSPOST_ACTIVE_COURIERS.map((name) => [name.trim().toLowerCase(), name]),
  );

  const rows = await db
    .select()
    .from(couriers)
    .where(eq(couriers.serviceProvider, "nimbuspost"));

  if (rows.length === 0) {
    logger.warn(`${TAG} No NimbusPost couriers found — run seed:couriers-nimbuspost first`);
    await disconnectDB();
    return;
  }

  const seenActive = new Set<string>();
  const enabled: string[] = [];
  const disabled: string[] = [];

  for (const row of rows) {
    const key = row.name.trim().toLowerCase();
    const shouldBeEnabled = activeByName.has(key);
    if (shouldBeEnabled) seenActive.add(key);

    if (row.isEnabled !== shouldBeEnabled) {
      await db
        .update(couriers)
        .set({ isEnabled: shouldBeEnabled })
        .where(eq(couriers.id, row.id));
    }

    (shouldBeEnabled ? enabled : disabled).push(row.name);
  }

  logger.info(`${TAG} Enabled ${enabled.length} courier(s): ${enabled.sort().join(", ")}`);
  logger.info(`${TAG} Disabled ${disabled.length} courier(s)`);

  // Any active courier we have no row for is one the seller CANNOT be offered
  // even though the account supports it — the catalogue needs its NimbusPost
  // courier_id, which only `GET /api/couriers` can supply.
  const missing = [...activeByName.values()].filter(
    (name) => !seenActive.has(name.trim().toLowerCase()),
  );
  if (missing.length > 0) {
    logger.warn(
      `${TAG} ${missing.length} active courier(s) are NOT in our catalogue and cannot be offered: ` +
        `${missing.join(", ")}. Add them to NIMBUSPOST_COURIERS in seedNimbuspostCouriers.ts ` +
        `with their courier_id from GET https://ship.nimbuspost.com/api/couriers.`,
    );
  }

  logger.info(`${TAG} Done — ${enabled.length} enabled / ${disabled.length} disabled`);
  await disconnectDB();
}

sync().catch((err) => {
  logger.error(`${TAG} Sync failed`, err);
  process.exit(1);
});
