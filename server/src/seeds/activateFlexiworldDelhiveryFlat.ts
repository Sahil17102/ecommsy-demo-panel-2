import dotenv from "dotenv";
import { and, eq, ne } from "drizzle-orm";
import { connectDB, disconnectDB, db } from "../config/db.js";
import { couriers, serviceProviders } from "../db/schema.js";
import logger from "../config/logger.js";

dotenv.config();

const TAG = "[ActivateFlexiworldDelhiveryFlat]";
const COURIER_CODE = 1044;

async function run() {
  await connectDB();
  const [provider] = await db.select().from(serviceProviders)
    .where(and(eq(serviceProviders.slug, "flexiworld"), eq(serviceProviders.isActive, true))).limit(1);
  if (!provider) throw new Error("Active Flexiworld provider not found");

  const rows = await db.select().from(couriers).where(eq(couriers.serviceProvider, "flexiworld"));
  const target = rows.find((courier) => Number((courier.metaData as Record<string, unknown> | null)?.courier_code) === COURIER_CODE)
    ?? rows.find((courier) => Number((courier.metaData as Record<string, unknown> | null)?.courier_code) === 1004)
    ?? rows.find((courier) => /delhivery.*(?:\.5|500)/i.test(courier.name));
  if (!target) {
    throw new Error("No existing Flexiworld Delhivery 500g courier was found; refusing to create an unpriced courier");
  }

  const metaData = (target.metaData ?? {}) as Record<string, unknown>;
  await db.update(couriers).set({
    name: "Delhivery Flat 500g",
    courierType: "surface",
    businessType: ["b2c"],
    isEnabled: true,
    metaData: {
      ...metaData,
      serviceProviderId: provider.id,
      courier_code: COURIER_CODE,
      courierCode: COURIER_CODE,
      upstreamCourierCode: 1004,
      providerCode: "delhivery_flat_500g",
      mode: "surface",
      source: "flexiworld-production",
    },
    updatedAt: new Date(),
  }).where(eq(couriers.id, target.id));

  await db.update(couriers).set({ isEnabled: false, updatedAt: new Date() })
    .where(and(eq(couriers.serviceProvider, "flexiworld"), ne(couriers.id, target.id)));

  logger.info(`${TAG} Enabled courier ${target.id} with code ${COURIER_CODE}; disabled ${Math.max(rows.length - 1, 0)} other Flexiworld couriers`);
  await disconnectDB();
}

run().catch(async (error) => {
  logger.error(`${TAG} Failed`, error);
  await disconnectDB().catch(() => undefined);
  process.exit(1);
});
