import dotenv from "dotenv";
import { pathToFileURL } from "node:url";
import { and, count, eq } from "drizzle-orm";
import { connectDB, disconnectDB, db } from "../config/db.js";
import { couriers, serviceProviders } from "../db/schema.js";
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

async function upsertCourierCatalog() {
  const accounts = await db.select().from(serviceProviders);
  const accountBySlug = new Map<string, (typeof accounts)[number]>();
  for (const account of accounts) {
    if (!accountBySlug.has(account.slug)) accountBySlug.set(account.slug, account);
  }

  for (const c of courierDefs) {
    const account = accountBySlug.get(c.serviceProvider);
    if (!account) {
      logger.warn(`Skipping ${c.name}: no service-provider account for ${c.serviceProvider}`);
      continue;
    }
    const metaData = { ...c.metaData, serviceProviderId: account.id };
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
          metaData,
          updatedAt: new Date(),
        })
        .where(eq(couriers.id, existing.id));
    } else {
      await db.insert(couriers).values({ ...c, metaData });
    }
    logger.info(`Seeded courier: ${c.name} (${c.serviceProvider})`);
  }

  logger.info(`Courier seeding complete — ${courierDefs.length} couriers`);
}

/** Populate a fresh install without changing an existing courier catalog. */
export async function ensureCouriers() {
  const [row] = await db.select({ value: count() }).from(couriers);
  if ((row?.value ?? 0) > 0) return;
  await upsertCourierCatalog();
}

async function seed() {
  await connectDB();
  logger.info("Connected to Postgres for courier seeding");
  await upsertCourierCatalog();
  await disconnectDB();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seed().catch((err) => {
    logger.error("Courier seeding failed", err);
    process.exit(1);
  });
}
