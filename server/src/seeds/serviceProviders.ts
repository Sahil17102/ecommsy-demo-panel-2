import dotenv from "dotenv";
import { eq, notInArray } from "drizzle-orm";
import { connectDB, disconnectDB, db } from "../config/db.js";
import { serviceProviders as serviceProvidersTable } from "../db/schema.js";
import logger from "../config/logger.js";

dotenv.config();

// Shared credential field definitions for DTDC accounts (booking via static
// api-key + customer code; tracking via username/password).
const DTDC_B2C_FIELDS = [
  { key: "apiKey", label: "API Key", type: "password" as const, required: true },
  { key: "customerCode", label: "Customer Code", type: "text" as const, required: true },
  { key: "serviceTypeId", label: "Service Type ID", type: "text" as const, required: false },
  { key: "trackingUsername", label: "Tracking Username", type: "text" as const, required: false },
  { key: "trackingPassword", label: "Tracking Password", type: "password" as const, required: false },
];
const DTDC_B2B_FIELDS = [
  { key: "apiKey", label: "API Key", type: "password" as const, required: true },
  { key: "customerCode", label: "Customer Code", type: "text" as const, required: true },
];
const SHIPEX_B2C_FIELDS = [
  { key: "email", label: "Email", type: "text" as const, required: true },
  { key: "password", label: "Password", type: "password" as const, required: true },
];

const serviceProviders = [
  {
    serviceProvider: "delhivery",
    displayName: "Delhivery",
    description: "Delhivery B2B & B2C logistics.",
    logoUrl: "https://images.seeklogo.com/logo-png/35/2/delhivery-logo-png_seeklogo-356432.png",
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "email", label: "Email", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
          { key: "accessToken", label: "Access Token", type: "password" as const, required: false },
        ],
        description: "Delhivery B2C credentials.",
        values: {
          email: "dinesh@tharwani.in",
          password: "Dream@14",
          accessToken: "",
        },
      },
      b2b: {
        fields: [
          { key: "email", label: "Email", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
        ],
        description: "Delhivery B2B credentials.",
        values: {},
        sameAsB2c: true,
      },
    },
  },
  {
    serviceProvider: "xpressbees",
    displayName: "Xpressbees",
    description: "Xpressbees B2C logistics.",
    logoUrl: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcR5DIXyf1ksuooW7rnfX-uTaCVtR-nM4Zpfqg&s",
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "email", label: "Email", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
          { key: "accessToken", label: "Access Token", type: "password" as const, required: false },
        ],
        description: "Xpressbees B2C credentials.",
        values: {
          email: "damrulogistics@gmail.com",
          password: "Dream@14",
          accessToken: "",
        },
      },
      b2b: {
        fields: [
          { key: "email", label: "Email", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
        ],
        description: "Xpressbees B2B credentials.",
        values: {},
        sameAsB2c: true,
      },
    },
  },
  {
    serviceProvider: "ekart",
    displayName: "Ekart",
    description: "Ekart logistics for B2C and B2B shipments.",
    logoUrl: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRK3lx8d1DCKOUDLv7JcswXAYCAXLPbiGS4gw&s",
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "clientId", label: "Client ID", type: "text" as const, required: true },
          { key: "username", label: "Username", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
        ],
        description: "Ekart B2C credentials. Client ID, username and password are used to fetch auth tokens.",
        values: {
          clientId: "EKART_67c809a373816e7c215d4897",
          username: "dinesh@tharwani.in",
          password: "Reetha@2987",
        },
      },
      b2b: {
        fields: [
          { key: "clientId", label: "Client ID", type: "text" as const, required: true },
          { key: "username", label: "Username", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
        ],
        description: "Ekart B2B credentials.",
        values: {},
        sameAsB2c: true,
      },
    },
  },
  {
    // Shiprocket — multi-courier aggregator.
    // API docs: https://apidocs.shiprocket.in/
    serviceProvider: "shiprocket",
    displayName: "Shiprocket",
    description: "Shiprocket multi-courier aggregator (B2C). API docs: https://apidocs.shiprocket.in/",
    logoUrl:
      "https://t2.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://www.shiprocket.in&size=128",
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "email", label: "Email", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
          { key: "pickupLocation", label: "Default Pickup Location (nickname)", type: "text" as const, required: false },
        ],
        description:
          "Shiprocket B2C credentials. Email/password authenticate the API (returns a 10-day JWT). pickupLocation is the registered pickup nickname used when booking unless overridden per-order.",
        values: {
          // TODO: confirm with account owner — the same value was supplied for
          // both lines, so email and password are seeded identically here.
          email: "clonixelvoro@gmail.com",
          password: "clonixelvoro@gmail.com",
          pickupLocation: "",
        },
      },
      b2b: {
        fields: [
          { key: "email", label: "Email", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
        ],
        description: "Shiprocket B2B credentials.",
        values: {},
        sameAsB2c: true,
      },
    },
  },
  {
    // NimbusPost — multi-courier aggregator.
    // API docs: https://documenter.getpostman.com/view/9692837/TW6wHnoz
    serviceProvider: "nimbuspost",
    displayName: "NimbusPost",
    description: "NimbusPost multi-courier aggregator (B2C). API docs: https://documenter.getpostman.com/view/9692837/TW6wHnoz",
    logoUrl:
      "https://t2.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://nimbuspost.com&size=128",
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "email", label: "Email", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
          { key: "apiKey", label: "Dashboard API Key (for pickup requests)", type: "password" as const, required: false },
          { key: "pickupLocation", label: "Default Pickup Warehouse (name)", type: "text" as const, required: false },
        ],
        description:
          "NimbusPost B2C credentials. Email/password authenticate the Partners API (returns a ~3h JWT) — used for booking, serviceability, tracking, cancel and NDR. apiKey is the dashboard key (Settings → API → Generate API Key) used only for the Seller API pickup request, which the Partners API does not expose; leave blank to rely on auto-pickup at booking. pickupLocation is the registered warehouse name used when booking unless overridden per-order.",
        values: {
          email: "",
          password: "",
          apiKey: "",
          pickupLocation: "",
        },
      },
      b2b: {
        fields: [
          { key: "email", label: "Email", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
        ],
        description: "NimbusPost B2B credentials.",
        values: {},
        sameAsB2c: true,
      },
    },
  },
  {
    serviceProvider: "dpworld",
    displayName: "DP World",
    description: "DP World express logistics.",
    logoUrl: "https://cdn.brandfetch.io/idDcPWYKZz/w/400/h/400/theme/dark/icon.jpeg?c=1bxid64Mup7aczewSAYMX&t=1772442687464",
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: [
          { key: "email", label: "Email", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
          { key: "accessToken", label: "Access Token", type: "password" as const, required: false },
        ],
        description: "DP World credentials.",
        values: {
          email: "dinesh@tharwani.in",
          password: "Dream@14",
          accessToken: "",
        },
      },
      b2b: {
        fields: [
          { key: "email", label: "Email", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
        ],
        description: "DP World B2B credentials.",
        values: {},
        sameAsB2c: true,
      },
    },
  },
  {
    serviceProvider: "shipexindia",
    displayName: "Shipex India",
    description: "Shipex India B2B & B2C logistics.",
    logoUrl: "https://t2.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=http://shipexindia.com&size=128",
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: SHIPEX_B2C_FIELDS,
        description: "Searchcraft authentication uses the account email and password to generate a Bearer token.",
        values: {},
      },
      b2b: {
        fields: [
          { key: "email", label: "Email", type: "text" as const, required: true },
          { key: "password", label: "Password", type: "password" as const, required: true },
        ],
        description: "Shipex India B2B credentials.",
        values: {},
        sameAsB2c: true,
      },
    },
  },
  {
    // DTDC has MULTIPLE accounts under the one "dtdc" slug (one row per customer
    // code — see schema note on service_providers.slug). Each entry sets
    // `matchByName: true` so the upsert targets that specific account row by
    // name instead of an arbitrary LIMIT 1 over the shared slug.
    serviceProvider: "dtdc",
    displayName: "DTDC-SL2850",
    matchByName: true,
    description: "DTDC PX (B2C / Express) — SL2850 account.",
    logoUrl: "https://www.dtdc.com/wp-content/uploads/2025/08/favicon.png",
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: DTDC_B2C_FIELDS,
        description:
          "DTDC B2C credentials. apiKey (static) is sent as the `api-key` header for booking/label/cancel; trackingUsername/Password fetch a short-lived x-access-token for tracking only.",
        values: {
          // Static api-key for booking/label/cancel (header: `api-key`).
          apiKey: "c1cab92366fbea888d51d8a2483e41",
          customerCode: "SL2850",
          // SL2850 is only authorized for B2C PRIORITY and B2C SMART EXPRESS;
          // PREMIUM / GROUND ECONOMY are not authorized and will fail booking.
          serviceTypeId: "B2C PRIORITY",
          trackingUsername: "SL2850_trk_json",
          trackingPassword: "xqoYE",
        },
      },
      b2b: {
        fields: DTDC_B2B_FIELDS,
        description: "DTDC B2B credentials.",
        values: {},
        sameAsB2c: true,
      },
    },
  },
  {
    serviceProvider: "dtdc",
    displayName: "DTDC-SL1404",
    matchByName: true,
    description: "DTDC PX (B2C / Express) — SL1404 account.",
    logoUrl: "https://www.dtdc.com/wp-content/uploads/2025/08/favicon.png",
    isEnabled: true,
    status: "active" as const,
    credentials: {
      b2c: {
        fields: DTDC_B2C_FIELDS,
        description:
          "DTDC B2C credentials. apiKey (static) is sent as the `api-key` header for booking/label/cancel.",
        values: {
          // Per instruction: SL1404 reuses the same static api-key as SL2850,
          // with its own customer code. If DTDC issues SL1404 a distinct key,
          // replace this. Tracking creds are account-specific and unknown for
          // SL1404, so tracking is left unconfigured.
          apiKey: "c1cab92366fbea888d51d8a2483e41",
          customerCode: "SL1404",
          serviceTypeId: "B2C PRIORITY",
          trackingUsername: "",
          trackingPassword: "",
        },
      },
      b2b: {
        fields: DTDC_B2B_FIELDS,
        description: "DTDC B2B credentials.",
        values: {},
        sameAsB2c: true,
      },
    },
  },
];

export async function seedServiceProviders(
  { manageConnection = true }: { manageConnection?: boolean } = {},
) {
  if (manageConnection) {
    await connectDB();
    logger.info("Connected to Postgres for seeding");
  }

  // Remove old service providers not in the new list. Schema field is `slug`.
  const newKeys = serviceProviders.map((sp) => sp.serviceProvider);
  const deleted = await db
    .delete(serviceProvidersTable)
    .where(notInArray(serviceProvidersTable.slug, newKeys))
    .returning({ id: serviceProvidersTable.id });
  if (deleted.length > 0) {
    logger.info(`Removed ${deleted.length} old service provider(s)`);
  }

  for (const sp of serviceProviders) {
    // The new schema has columns: slug, name, baseUrl, credentials, isActive.
    // displayName/description/logoUrl/status/isEnabled aren't represented;
    // we stash them inside the jsonb `credentials` blob under a meta key so
    // downstream consumers can still read them.
    const credentials = {
      ...sp.credentials,
      _meta: {
        displayName: sp.displayName,
        description: sp.description,
        logoUrl: sp.logoUrl,
        status: sp.status,
      },
    };

    const now = new Date();

    // `slug` is intentionally NOT unique — multiple rows can share a brand
    // (one account per franchise, e.g. DTDC SL2850 / SL1404), so we can't use
    // ON CONFLICT here. Manually upsert the canonical row: update the existing
    // one if present, insert otherwise. Other rows sharing the slug (distinct
    // accounts with their own creds) are left untouched.
    //
    // When `matchByName` is set the row is identified by `name` (the account
    // label) instead of `slug`, so multi-account providers update the right row
    // deterministically rather than an arbitrary LIMIT 1 over the shared slug.
    const matchByName = "matchByName" in sp && sp.matchByName === true;
    const existing = await db
      .select({ id: serviceProvidersTable.id, credentials: serviceProvidersTable.credentials })
      .from(serviceProvidersTable)
      .where(
        matchByName
          ? eq(serviceProvidersTable.name, sp.displayName)
          : eq(serviceProvidersTable.slug, sp.serviceProvider),
      )
      .limit(1);

    if (existing.length > 0) {
      // Blank Shipex seed defaults must never erase live credentials saved from
      // the admin credential card.
      const existingCredentials = existing[0].credentials as typeof credentials | null;
      if (sp.serviceProvider === "shipexindia" && existingCredentials?.b2c?.values) {
        const hasExplicitSeedCredentials = Object.values(credentials.b2c.values).some(Boolean);
        if (!hasExplicitSeedCredentials) {
          credentials.b2c.values = existingCredentials.b2c.values;
        }
      }
      await db
        .update(serviceProvidersTable)
        .set({ name: sp.displayName, credentials, isActive: sp.isEnabled, updatedAt: now })
        .where(eq(serviceProvidersTable.id, existing[0].id));
    } else {
      await db.insert(serviceProvidersTable).values({
        slug: sp.serviceProvider,
        name: sp.displayName,
        credentials,
        isActive: sp.isEnabled,
        updatedAt: now,
      });
    }

    const hasB2c = Object.keys(sp.credentials.b2c.values).length > 0;
    const b2bLabel = sp.credentials.b2b.sameAsB2c ? "same-as-b2c" : Object.keys(sp.credentials.b2b.values).length > 0 ? "yes" : "no";
    logger.info(`Seeded: ${sp.serviceProvider} (status: ${sp.status}, b2c: ${hasB2c ? "yes" : "no"}, b2b: ${b2bLabel})`);
  }

  logger.info("Service providers seeding complete");
  if (manageConnection) await disconnectDB();
}

/** Seed a fresh deployment without overwriting providers configured later. */
export async function ensureServiceProviders(): Promise<void> {
  const existing = await db
    .select({ id: serviceProvidersTable.id })
    .from(serviceProvidersTable)
    .limit(1);

  if (existing.length > 0) {
    logger.info("[Seed] Service providers already exist — skipping bootstrap seed");
    return;
  }

  logger.info("[Seed] Empty service provider table — loading bootstrap providers");
  await seedServiceProviders({ manageConnection: false });
}

const invokedDirectly = /[\\/]serviceProviders\.(?:ts|js)$/.test(process.argv[1] ?? "");
if (invokedDirectly) {
  seedServiceProviders().catch((err) => {
    logger.error("Seeding failed", err);
    process.exit(1);
  });
}
