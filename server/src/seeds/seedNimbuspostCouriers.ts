import dotenv from "dotenv";
import { and, eq, inArray } from "drizzle-orm";
import { connectDB, disconnectDB, db } from "../config/db.js";
import { b2cPricing, couriers, serviceProviders } from "../db/schema.js";
import logger from "../config/logger.js";
import {
  NIMBUSPOST_ACTIVE_COURIERS,
  NIMBUSPOST_ACTIVE_LOOKUP,
} from "./nimbuspostActiveCouriers.js";

dotenv.config();

const TAG = "[SeedNimbuspostCouriers]";

/**
 * NimbusPost courier catalogue (from GET /v1/courier — "Courier List").
 * NimbusPost is a multi-courier aggregator; each entry is a rate-card/service
 * offered under the account. `id` is the NimbusPost `courier_id` passed to
 * POST /shipments to force a specific courier (omitted → NimbusPost auto-picks).
 *
 * This is the FULL catalogue — most of it is not live on the account. Seeding
 * is gated on NIMBUSPOST_ACTIVE_COURIERS above; see that comment.
 *
 * Refresh this list from the live API once account credentials are configured.
 */
const NIMBUSPOST_COURIERS: Array<{ id: string; name: string }> = [
  { id: "383", name: "Amazon 250" },
  { id: "415", name: "Amazon 250_Stressed" },
  { id: "387", name: "Amazon 500 g" },
  { id: "416", name: "Amazon 500_Stressed" },
  { id: "66", name: "Amazon Shipping" },
  { id: "159", name: "Amazon Shipping 20 KG" },
  { id: "337", name: "Blitz NDD" },
  { id: "336", name: "Blitz SDD" },
  { id: "179", name: "Blue dart" },
  { id: "191", name: "Bluedart Air IND" },
  { id: "192", name: "Bluedart Air IND RAS" },
  { id: "419", name: "Bluedart Brand" },
  { id: "186", name: "Bluedart Surface" },
  { id: "251", name: "Bluedart Surface 1Kg" },
  { id: "112", name: "Delhivery 10KG Reverse" },
  { id: "113", name: "Delhivery 20KG Reverse" },
  { id: "111", name: "Delhivery 5KG Reverse" },
  { id: "1", name: "Delhivery Air" },
  { id: "306", name: "Delhivery Air 250 Gm" },
  { id: "92", name: "Delhivery Air Reverse" },
  { id: "421", name: "Delhivery Brand 0.25 kg" },
  { id: "429", name: "Delhivery Brand 1 KG" },
  { id: "6", name: "Delhivery Surface" },
  { id: "13", name: "Delhivery Surface 10 K.G" },
  { id: "35", name: "Delhivery Surface 20 K.G" },
  { id: "11", name: "Delhivery Surface 5 K.G" },
  { id: "324", name: "Delhivery Surface DS 1 Kg" },
  { id: "371", name: "Delhivery WH SFC 500 GM_Stressed" },
  { id: "350", name: "Delhivery WH SFC 500gm" },
  { id: "80", name: "DTDC Surface" },
  { id: "30", name: "DTDC Surface 1 K.G" },
  { id: "313", name: "E-kart 1 kg" },
  { id: "314", name: "E-kart 2 kg" },
  { id: "15", name: "Ekart" },
  { id: "25", name: "Ekart 1 K.G" },
  { id: "60", name: "Ekart 10 K.G" },
  { id: "27", name: "Ekart 2 K.G" },
  { id: "61", name: "Ekart 3 K.G" },
  { id: "28", name: "Ekart 5 K.G" },
  { id: "349", name: "Ekart CDM 500 Gms" },
  { id: "339", name: "Nimbuspost - Delhivery Reverse QC" },
  { id: "4", name: "Shadowfax" },
  { id: "32", name: "Shadowfax 1 K.G" },
  { id: "428", name: "Shadowfax DS 1KG" },
  { id: "427", name: "Shadowfax DS 500Gm" },
  { id: "83", name: "Shadowfax Reverse QC" },
  { id: "245", name: "Shadowfax-Surface 1 K.G" },
  { id: "246", name: "Shadowfax-Surface 2 K.G" },
  { id: "247", name: "Shadowfax-Surface 3 K.G" },
  { id: "248", name: "Shadowfax-Surface 4 K.G" },
  { id: "249", name: "Shadowfax-Surface 5 K.G" },
  { id: "214", name: "Shree-Maruti" },
  { id: "216", name: "Shree-Maruti 250 gm" },
  { id: "232", name: "Shree-Maruti Surface" },
  { id: "361", name: "XB Direct 1 kg" },
  { id: "329", name: "XB DS 500g" },
  { id: "369", name: "XB DS 500_Stressed" },
  { id: "42", name: "Xpressbees 1 K.G" },
  { id: "47", name: "Xpressbees 10 K.G" },
  { id: "45", name: "Xpressbees 2 K.G" },
  { id: "46", name: "Xpressbees 5 K.G" },
  { id: "3", name: "Xpressbees Air" },
  { id: "74", name: "Xpressbees Reverse" },
  { id: "75", name: "Xpressbees Reverse QC" },
  { id: "14", name: "Xpressbees Surface" },
];

async function seed() {
  await connectDB();
  logger.info(`${TAG} Connected to Postgres`);

  // 1. Resolve the active NimbusPost account so couriers bind to it via
  //    metaData.serviceProviderId (used by resolveAccountForCourier). If the
  //    provider row hasn't been seeded yet we still seed couriers, letting the
  //    slug-based fallback resolve the account at booking time.
  const account = await db.query.serviceProviders.findFirst({
    where: and(
      eq(serviceProviders.slug, "nimbuspost"),
      eq(serviceProviders.isActive, true),
    ),
  });
  if (account) {
    logger.info(`${TAG} Bound to NimbusPost account "${account.name}" (${account.id})`);
  } else {
    logger.warn(
      `${TAG} No active NimbusPost service_providers row found — run seed:providers first. ` +
        `Seeding couriers without serviceProviderId (slug fallback will apply).`,
    );
  }

  // 2. Clear existing NimbusPost couriers (and their pricing) for idempotence.
  const oldCouriers = await db
    .select()
    .from(couriers)
    .where(eq(couriers.serviceProvider, "nimbuspost"));
  if (oldCouriers.length > 0) {
    const oldIds = oldCouriers.map((c) => c.id);
    const pricingDeleted = await db
      .delete(b2cPricing)
      .where(inArray(b2cPricing.courierId, oldIds))
      .returning({ id: b2cPricing.id });
    const courierDeleted = await db
      .delete(couriers)
      .where(eq(couriers.serviceProvider, "nimbuspost"))
      .returning({ id: couriers.id });
    logger.info(
      `${TAG} Cleared ${courierDeleted.length} old courier(s) and ${pricingDeleted.length} pricing row(s)`,
    );
  }

  // 3. Seed the courier catalogue. All entries are B2C; `courierId` is what the
  //    NimbusPostProvider passes to POST /shipments as courier_id.
  let enabledCount = 0;
  for (const c of NIMBUSPOST_COURIERS) {
    const businessType = c.name.toLowerCase().includes("b2b") ? ["b2b"] : ["b2c"];
    // Only couriers live on the account are enabled — the rest stay in the
    // catalogue (so pricing/history keep resolving) but are never offered.
    const isEnabled = NIMBUSPOST_ACTIVE_LOOKUP.has(c.name.trim().toLowerCase());
    if (isEnabled) enabledCount += 1;

    await db.insert(couriers).values({
      name: c.name,
      serviceProvider: "nimbuspost",
      courierType: "delivery",
      businessType,
      isEnabled,
      logo: null,
      metaData: {
        courierId: c.id,
        ...(account ? { serviceProviderId: account.id } : {}),
      },
    });
  }

  const missing = NIMBUSPOST_ACTIVE_COURIERS.filter(
    (name) => !NIMBUSPOST_COURIERS.some((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase()),
  );
  if (missing.length > 0) {
    logger.warn(
      `${TAG} ${missing.length} active courier(s) missing from the catalogue: ${missing.join(", ")}. ` +
        `Add them with their courier_id from GET https://ship.nimbuspost.com/api/couriers.`,
    );
  }

  logger.info(
    `${TAG} Done — ${NIMBUSPOST_COURIERS.length} NimbusPost courier(s) seeded (${enabledCount} enabled, ${NIMBUSPOST_COURIERS.length - enabledCount} disabled)`,
  );
  await disconnectDB();
}

seed().catch((err) => {
  logger.error(`${TAG} Seed failed`, err);
  process.exit(1);
});
