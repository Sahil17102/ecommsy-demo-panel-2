import dotenv from "dotenv";
import { eq } from "drizzle-orm";
import { connectDB, db, disconnectDB } from "../config/db.js";
import { couriers, serviceProviders } from "../db/schema.js";
import { externalUrls } from "../config/externalUrls.js";
import logger from "../config/logger.js";
import { SHIPMAXX_ACCOUNT_NUMBER, SHIPMAXX_COURIERS } from "../services/providers/shipmaxxCouriers.js";

dotenv.config();

const TAG = "[SeedShipmaxxCouriers]";
const ACCOUNT_NAME = `ShipMaxx-${SHIPMAXX_ACCOUNT_NUMBER}`;

const credentialFields = [
  { key: "email", label: "ShipMaxx Email", type: "text", required: true },
  { key: "password", label: "ShipMaxx Password", type: "password", required: true },
  { key: "channelId", label: "Channel ID", type: "text", required: true },
  { key: "warehouseId", label: "Fallback Warehouse ID", type: "text", required: false },
  { key: "defaultPincode", label: "Booking Hub Pincode", type: "text", required: true },
  { key: "accountNumber", label: "Account Number", type: "text", required: false },
];

async function seed(): Promise<void> {
  await connectDB();

  const existingAccount = await db.query.serviceProviders.findFirst({
    where: eq(serviceProviders.slug, "shipmaxx"),
  });
  const oldCredentials = existingAccount?.credentials as
    | { b2c?: { values?: Record<string, string> }; b2b?: { values?: Record<string, string>; sameAsB2c?: boolean } }
    | null
    | undefined;
  const values = {
    ...(oldCredentials?.b2c?.values ?? {}),
    email: oldCredentials?.b2c?.values?.email || "info@shiproxx.com",
    channelId: oldCredentials?.b2c?.values?.channelId || "3080",
    defaultPincode: oldCredentials?.b2c?.values?.defaultPincode || "122505",
    accountNumber: oldCredentials?.b2c?.values?.accountNumber || SHIPMAXX_ACCOUNT_NUMBER,
  };
  const credentials = {
    b2c: {
      fields: credentialFields,
      description: "ShipMaxx External API credentials and default booking IDs",
      values,
    },
    b2b: {
      fields: credentialFields,
      description: "Uses the B2C ShipMaxx account unless separate values are configured",
      values: oldCredentials?.b2b?.values ?? {},
      sameAsB2c: oldCredentials?.b2b?.sameAsB2c ?? true,
    },
  };

  let accountId: string;
  if (existingAccount) {
    await db
      .update(serviceProviders)
      .set({
        name: ACCOUNT_NAME,
        baseUrl: externalUrls.shipmaxx.baseUrl,
        credentials,
        isActive: true,
        updatedAt: new Date(),
      })
      .where(eq(serviceProviders.id, existingAccount.id));
    accountId = existingAccount.id;
  } else {
    const [created] = await db
      .insert(serviceProviders)
      .values({
        slug: "shipmaxx",
        name: ACCOUNT_NAME,
        baseUrl: externalUrls.shipmaxx.baseUrl,
        credentials,
        isActive: true,
      })
      .returning({ id: serviceProviders.id });
    accountId = created.id;
  }

  const existingCouriers = await db.select().from(couriers).where(eq(couriers.serviceProvider, "shipmaxx"));
  const allowedNames = new Set(SHIPMAXX_COURIERS.map((courier) => courier.name));

  for (const existing of existingCouriers) {
    if (!allowedNames.has(existing.name as (typeof SHIPMAXX_COURIERS)[number]["name"]) && existing.isEnabled) {
      await db
        .update(couriers)
        .set({ isEnabled: false, updatedAt: new Date() })
        .where(eq(couriers.id, existing.id));
    }
  }

  for (const courier of SHIPMAXX_COURIERS) {
    const row = existingCouriers.find((existing) => existing.name === courier.name);
    const values = {
      name: courier.name,
      serviceProvider: "shipmaxx",
      courierType: "delivery",
      businessType: ["b2c"],
      isEnabled: true,
      logo: null,
      metaData: {
        serviceProviderId: accountId,
        carrierVariantId: courier.carrierVariantId,
        courierId: String(courier.carrierVariantId),
        courierName: courier.name,
        masterCompany: "Blue Dart",
        mode: courier.mode,
        weightSlabGrams: courier.weightSlabGrams,
        accountNumber: SHIPMAXX_ACCOUNT_NUMBER,
      },
      updatedAt: new Date(),
    };

    if (row) {
      await db.update(couriers).set(values).where(eq(couriers.id, row.id));
    } else {
      await db.insert(couriers).values(values);
    }
  }

  logger.info(`${TAG} ${ACCOUNT_NAME}: exactly ${SHIPMAXX_COURIERS.length} requested Blue Dart variants enabled`);
}

seed()
  .then(disconnectDB)
  .catch(async (error) => {
    logger.error(`${TAG} Seed failed`, error);
    await disconnectDB();
    process.exit(1);
  });
