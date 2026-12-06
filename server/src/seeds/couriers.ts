import dotenv from "dotenv";
import { and, eq, inArray, ne } from "drizzle-orm";
import { connectDB, disconnectDB, db } from "../config/db.js";
import { couriers } from "../db/schema.js";
import logger from "../config/logger.js";

dotenv.config();

// Helper to build a Shipex courier entry
function shipex(
  name: string,
  courierProviderName: string,
  mode: string,
) {
  return {
    name,
    serviceProvider: "shipexindia",
    courierType: "delivery" as const,
    businessType: ["b2c"],
    isEnabled: true,
    logo: null,
    metaData: { courierProviderName, mode, status: "Active" },
  };
}

// Helper to build a direct courier entry
function direct(name: string, serviceProvider: string) {
  return {
    name,
    serviceProvider,
    courierType: "delivery" as const,
    businessType: ["b2c"],
    isEnabled: true,
    logo: null,
    metaData: {},
  };
}

const courierDefs = [
  // ── Delhivery (direct) — pricing seeded via delhiveryPricing.ts ──
  direct("Delhivery Surface", "delhivery"),
  direct("Delhivery Express", "delhivery"),

  // ── Xpressbees (direct) — couriers seeded dynamically via seedXpressbeesCouriers.ts ──

  // ── DTDC (direct) — couriers seeded dynamically via seedDtdcCouriers.ts (one set per account) ──

  // ── Ekart (direct) ──
  direct("Ekart Surface", "ekart"),

  // ── Shipex India (aggregator) — DTDC (courierId: 03) ──
  shipex("Dtdc Surface 0.5KG", "Dtdc", "Domestic (Surface)"),
  shipex("Dtdc Surface 1KG", "Dtdc", "Domestic (Surface)"),
  shipex("Dtdc Surface 3KG", "Dtdc", "Domestic (Surface)"),
  shipex("Dtdc Surface 5KG", "Dtdc", "Domestic (Surface)"),
  shipex("Dtdc Surface 10KG", "Dtdc", "Domestic (Surface)"),
  shipex("Dtdc Surface 20KG", "Dtdc", "Domestic (Surface)"),
  shipex("Dtdc Air 0.5KG", "Dtdc", "Domestic (Air)"),
  shipex("Dtdc Air 1KG", "Dtdc", "Domestic (Air)"),

  // ── Shipex India (aggregator) — Delhivery (courierId: 02) ──
  shipex("Delhivery Air 0.25KG", "Delhivery", "Domestic (Air)"),
  shipex("Delhivery Air 0.5KG", "Delhivery", "Domestic (Air)"),
  shipex("Delhivery Air 1KG", "Delhivery", "Domestic (Air)"),
  shipex("Delhivery Surface 0.25KG", "Delhivery", "Domestic (Surface)"),
  shipex("Delhivery Surface 0.5KG", "Delhivery", "Domestic (Surface)"),
  shipex("Delhivery Surface 1KG", "Delhivery", "Domestic (Surface)"),
  shipex("Delhivery Surface 2KG", "Delhivery", "Domestic (Surface)"),
  shipex("Delhivery Surface 5KG", "Delhivery", "Domestic (Surface)"),
  shipex("Delhivery Surface 10KG", "Delhivery", "Domestic (Surface)"),

  // ── Shipex India (aggregator) — Bluedart (courierId: 09) ──
  shipex("Bluedart Surface 0.5KG", "Bluedart", "Domestic (Surface)"),
  shipex("Bluedart Surface 1KG", "Bluedart", "Domestic (Surface)"),

  // ── Shipex India (aggregator) — Ekart (courierId: 08) ──
  shipex("Ekart Surface", "Ekart", "Domestic (Surface)"),
  shipex("Ekart Surface 1KG", "Ekart", "Domestic (Surface)"),
  shipex("Ekart Surface 2KG", "Ekart", "Domestic (Surface)"),
  shipex("Ekart Surface 3KG", "Ekart", "Domestic (Surface)"),
  shipex("Ekart Surface 5KG", "Ekart", "Domestic (Surface)"),
  shipex("Ekart Surface 10KG", "Ekart", "Domestic (Surface)"),

  // ── Shipex India (aggregator) — Shadowfax (courierId: 10) ──
  shipex("Shadowfax Surface", "Shadowfax", "Domestic (Surface)"),
  shipex("Shadowfax Surface 1KG", "Shadowfax", "Domestic (Surface)"),
  shipex("Shadowfax Surface 2KG", "Shadowfax", "Domestic (Surface)"),
  shipex("Shadowfax Surface 5KG", "Shadowfax", "Domestic (Surface)"),
];

async function seed() {
  await connectDB();
  logger.info("Connected to Postgres for courier seeding");

  // Remove old couriers not in the new list (by name + serviceProvider combo)
  const validKeys = new Set(courierDefs.map((c) => `${c.name}::${c.serviceProvider}`));
  const allExisting = await db.select().from(couriers);
  const toRemove = allExisting.filter(
    (c) =>
      !validKeys.has(`${c.name}::${c.serviceProvider}`) &&
      c.serviceProvider !== "xpressbees" &&
      c.serviceProvider !== "dtdc",
  );
  if (toRemove.length > 0) {
    await db.delete(couriers).where(inArray(couriers.id, toRemove.map((c) => c.id)));
    logger.info(`Removed ${toRemove.length} old courier(s): ${toRemove.map((c) => c.name).join(", ")}`);
  }

  for (const c of courierDefs) {
    const existing = await db.query.couriers.findFirst({
      where: and(eq(couriers.name, c.name), eq(couriers.serviceProvider, c.serviceProvider)),
    });

    if (existing) {
      await db
        .update(couriers)
        .set({
          courierType: c.courierType,
          businessType: c.businessType,
          isEnabled: c.isEnabled,
          logo: c.logo,
          metaData: c.metaData,
          updatedAt: new Date(),
        })
        .where(eq(couriers.id, existing.id));
    } else {
      await db.insert(couriers).values(c);
    }
    logger.info(`Seeded courier: ${c.name} (${c.serviceProvider})`);
  }

  // suppress unused-import noise
  void ne;

  logger.info(`Courier seeding complete — ${courierDefs.length} couriers`);
  await disconnectDB();
}

seed().catch((err) => {
  logger.error("Courier seeding failed", err);
  process.exit(1);
});
