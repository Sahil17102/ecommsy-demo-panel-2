import dotenv from "dotenv";
import { and, eq } from "drizzle-orm";
import { connectDB, disconnectDB, db } from "../config/db.js";
import {
  b2bAdditionalCharges, b2bPincodes, b2bZoneRates, b2bZones,
  b2cPricing, b2cZones, couriers, plans, serviceProviders,
} from "../db/schema.js";
import logger from "../config/logger.js";

dotenv.config();

const TAG = "[SeedFlexiworldDemo]";

// Names/codes are from the live Flexiworld production response for 126116 -> 126116.
const B2C = [
  [1000, "xpressbees_surface", "Xpressbees Surface", 62.71, "surface"],
  [1004, "delhivery_surface_500", "Delhivery Surface .5 KG", 45.76, "surface"],
  [1002, "shadowfax", "Shadowfax", 50, "surface"],
  [1009, "Ekart_surface_0.5kg", "Ekart 0.5 KG", 51.69, "surface"],
  [1006, "delhivery_surface_5kg", "Delhivery Surface 5 KG", 262.71, "surface"],
  [1007, "delhivery_surface_10kg", "Delhivery Surface 10 KG", 402.54, "surface"],
  [1019, "Delhivery_air_1kg", "Delhivery Air 1KG", 268, "air"],
  [1017, "Delhivery_air_250", "Delhivery Air .25 KG", 145, "air"],
  [1018, "Delhivery_air_500", "Delhivery Air .5 KG", 142, "air"],
  [1016, "Delhivery_surface_250", "Delhivery Surface .25 KG", 93, "surface"],
  [1005, "delhivery_surface_2kg", "Delhivery Surface 2 KG", 149, "surface"],
  [1026, "Delhivery_surface_1kg", "Delhivery Surface 1KG", 93, "surface"],
  [1031, "FlexiGo", "FlexiGo 0.5 KG", 37, "surface"],
] as const;

const B2B = [
  ["Delhivery LTL 15CFT", 6.02],
  ["Delhivery LTL 7CFT", 9.43],
  ["Movin 6CFT-surface", 11.25],
] as const;

const zoneMultiplier: Record<string, number> = {
  WITHIN_CITY: 0.9, WITHIN_STATE: 1, WITHIN_REGION: 1.1,
  METRO_TO_METRO: 1.15, ROI: 1.3, SPECIAL_ZONE: 1.55,
};
const planMultiplier: Record<string, number> = {
  basic: 1, gold: 0.95, platinum: 0.9, diamond: 0.85, aalam: 0.82,
  "digitime-basic": 1, new: 1,
};
const money = (value: number) => Math.round(value * 100) / 100;

async function seed() {
  await connectDB();
  const [provider] = await db.select().from(serviceProviders)
    .where(and(eq(serviceProviders.slug, "flexiworld"), eq(serviceProviders.isActive, true))).limit(1);
  if (!provider) throw new Error("Active Flexiworld provider not found");

  // Preserve every saved credential and only enable the confirmed terms/B2B reuse.
  const credentials = (provider.credentials ?? {}) as Record<string, any>;
  const b2c = (credentials.b2c ?? {}) as Record<string, any>;
  await db.update(serviceProviders).set({
    credentials: {
      ...credentials,
      b2c: { ...b2c, values: { ...(b2c.values ?? {}), policyAccepted: "true" } },
      b2b: { ...(credentials.b2b ?? {}), sameAsB2c: true },
    },
    updatedAt: new Date(),
  }).where(eq(serviceProviders.id, provider.id));

  const existing = await db.select().from(couriers).where(eq(couriers.serviceProvider, "flexiworld"));
  const existingKeys = new Set(existing.map((c) => {
    const meta = (c.metaData ?? {}) as Record<string, unknown>;
    return meta.courier_code ? `code:${meta.courier_code}` : `name:${c.name}`;
  }));
  const missing = [
    ...B2C.filter(([code]) => !existingKeys.has(`code:${code}`)).map(([code, providerCode, name, , mode]) => ({
      name, serviceProvider: "flexiworld", courierType: mode, businessType: ["b2c"], isEnabled: true,
      metaData: { serviceProviderId: provider.id, courier_code: code, courierCode: code, providerCode, mode, source: "flexiworld-production" },
    })),
    ...B2B.filter(([name]) => !existingKeys.has(`name:${name}`)).map(([name]) => ({
      name, serviceProvider: "flexiworld", courierType: "cargo", businessType: ["b2b"], isEnabled: true,
      metaData: { serviceProviderId: provider.id, mode: "surface", source: "flexiworld-production", demoPricing: true },
    })),
  ];
  if (missing.length) await db.insert(couriers).values(missing);

  const flexiCouriers = await db.select().from(couriers).where(eq(couriers.serviceProvider, "flexiworld"));
  const activePlans = await db.select().from(plans).where(eq(plans.isActive, true));
  const activeB2cZones = await db.select().from(b2cZones).where(eq(b2cZones.isActive, true));
  const activeB2bZones = await db.select().from(b2bZones).where(eq(b2bZones.isActive, true));

  let b2cInserted = 0;
  for (const courier of flexiCouriers) {
    const meta = (courier.metaData ?? {}) as Record<string, any>;
    const definition = B2C.find(([code]) => code === Number(meta.courier_code));
    if (!definition) continue;
    const base = definition[3];
    for (const plan of activePlans) {
      const pm = planMultiplier[plan.slug] ?? 1;
      const zoneRates = activeB2cZones.map((zone) => {
        const forward = money(base * (zoneMultiplier[zone.code] ?? 1.2) * pm);
        return { zone: zone.id, slabRates: [{ forward, rto: money(forward * 0.85), codCharges: 30, codPercent: 1.5 }] };
      });
      const rows = await db.insert(b2cPricing).values({
        courierId: courier.id, plan: plan.slug, mode: definition[4], otherCharges: "0",
        weightSlabs: [{ minWeight: 0, maxWeight: null }], zoneRates,
      }).onConflictDoNothing({ target: [b2cPricing.courierId, b2cPricing.plan] }).returning({ id: b2cPricing.id });
      b2cInserted += rows.length;
    }
  }

  let b2bPincodesInserted = 0, b2bRatesInserted = 0, b2bChargesInserted = 0;
  const zoneByCode = new Map(activeB2bZones.map((z) => [z.code, z]));
  const originZone = zoneByCode.get("C") ?? activeB2bZones[0];
  const destinationZone = zoneByCode.get("A") ?? activeB2bZones[0];
  if (!originZone || !destinationZone) throw new Error("Active B2B zones not found");

  for (const [name, liveRate] of B2B) {
    const courier = flexiCouriers.find((c) => c.name === name);
    if (!courier) continue;
    for (const pin of [
      { pincode: "226016", city: "Lucknow", state: "Uttar Pradesh", zoneId: originZone.id },
      { pincode: "110001", city: "New Delhi", state: "Delhi", zoneId: destinationZone.id },
    ]) {
      const rows = await db.insert(b2bPincodes).values({
        ...pin, courierId: courier.id, serviceProvider: "flexiworld", flags: {}, isActive: true,
      }).onConflictDoNothing({ target: [b2bPincodes.pincode, b2bPincodes.courierId] }).returning({ id: b2bPincodes.id });
      b2bPincodesInserted += rows.length;
    }
    for (const plan of activePlans) {
      const pm = planMultiplier[plan.slug] ?? 1;
      for (const from of activeB2bZones) for (const to of activeB2bZones) {
        const distanceFactor = 1 + Math.abs(activeB2bZones.indexOf(from) - activeB2bZones.indexOf(to)) * 0.08;
        const rate = money(liveRate * pm * distanceFactor);
        const rows = await db.insert(b2bZoneRates).values({
          plan: plan.slug, originZoneId: from.id, destinationZoneId: to.id, courierId: courier.id,
          serviceProvider: "flexiworld", ratePerKg: String(rate), rtoRatePerKg: String(money(rate * 0.85)),
          volumetricDivisor: 5000, isActive: true,
        }).onConflictDoNothing({ target: [b2bZoneRates.plan, b2bZoneRates.courierId, b2bZoneRates.originZoneId, b2bZoneRates.destinationZoneId] })
          .returning({ id: b2bZoneRates.id });
        b2bRatesInserted += rows.length;
      }
      const charges = await db.insert(b2bAdditionalCharges).values({
        plan: plan.slug, courierId: courier.id, serviceProvider: "flexiworld", awbCharges: "55",
        minimumChargeableWeight: "20", minimumChargeableAmount: "200", codChargesFlat: "50",
        codPercent: "1.50", fuelSurchargePercent: "15", greenTax: "50", odaCharges: "100",
        handlingCharges: [{ min: 0, max: 20, charge: 0 }, { min: 20, max: 999999, charge: 50 }],
        rovPercent: "1", extras: { demoPricing: true, editableInAdmin: true }, isActive: true,
      }).onConflictDoNothing({ target: [b2bAdditionalCharges.plan, b2bAdditionalCharges.courierId] })
        .returning({ id: b2bAdditionalCharges.id });
      b2bChargesInserted += charges.length;
    }
  }

  logger.info(`${TAG} Added ${missing.length} couriers, ${b2cInserted} B2C prices, ${b2bPincodesInserted} B2B pincodes, ${b2bRatesInserted} B2B rates, ${b2bChargesInserted} B2B charge rows. Existing rows were preserved.`);
  await disconnectDB();
}

seed().catch(async (error) => {
  logger.error(`${TAG} Failed`, error);
  await disconnectDB().catch(() => undefined);
  process.exit(1);
});
