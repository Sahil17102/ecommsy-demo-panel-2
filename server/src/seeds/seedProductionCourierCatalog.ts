import dotenv from "dotenv";
import { db, connectDB, disconnectDB } from "../config/db.js";
import { couriers, orders, serviceProviders } from "../db/schema.js";
import logger from "../config/logger.js";
import { productionCouriers, productionProviders } from "./productionCourierCatalog.js";

dotenv.config();

const TAG = "[SeedProductionCourierCatalog]";

async function seed() {
  await connectDB();

  await db.transaction(async (tx) => {
    // Keep any demo orders, but detach their old courier FK before replacing
    // this isolated catalog. Child pricing rows cascade with the couriers.
    await tx.update(orders).set({ courierId: null });
    await tx.delete(couriers);
    await tx.delete(serviceProviders);

    const accountIdBySourceId = new Map<string, string>();
    for (const provider of productionProviders) {
      const b2cValues = provider.b2cConfigured ? { catalogMode: "isolated-demo" } : {};
      const b2bValues = provider.b2bConfigured && !provider.sameAsB2c
        ? { catalogMode: "isolated-demo" }
        : {};
      const [row] = await tx.insert(serviceProviders).values({
        slug: provider.slug,
        name: provider.name,
        logoUrl: provider.logoUrl || null,
        isActive: provider.isActive,
        credentials: {
          b2c: { values: b2cValues },
          b2b: { values: b2bValues, sameAsB2c: provider.sameAsB2c },
        },
      }).returning({ id: serviceProviders.id });
      accountIdBySourceId.set(provider.sourceId, row.id);
    }

    const rows = productionCouriers.map((courier) => {
      const accountId = accountIdBySourceId.get(courier.providerSourceId);
      if (!accountId) throw new Error(`Missing provider account for ${courier.name}`);
      return {
        name: courier.name,
        serviceProvider: courier.slug,
        courierType: courier.courierType,
        businessType: [...courier.businessType],
        isEnabled: courier.isEnabled,
        logo: courier.logo,
        metaData: {
          serviceProviderId: accountId,
          mode: /air|express/i.test(courier.courierType + " " + courier.name) ? "air" : "surface",
          catalogSource: "authorized-production-snapshot-2026-12-06",
        },
      };
    });

    for (let i = 0; i < rows.length; i += 100) {
      await tx.insert(couriers).values(rows.slice(i, i + 100));
    }
  });

  logger.info(`${TAG} Seeded ${productionProviders.length} provider accounts and ${productionCouriers.length} couriers`);
  await disconnectDB();
}

seed().catch(async (err) => {
  logger.error(`${TAG} Failed`, err);
  await disconnectDB();
  process.exit(1);
});
