import { readFileSync } from "node:fs";
import axios from "axios";
import dotenv from "dotenv";
import { and, eq, inArray } from "drizzle-orm";
import { connectDB, disconnectDB, db } from "../config/db.js";
import { b2cPricing, couriers, serviceProviders } from "../db/schema.js";
import { externalUrls } from "../config/externalUrls.js";
import { HTTP_TIMEOUT_SHORT, HTTP_TIMEOUT_MEDIUM } from "../config/constants.js";
import logger from "../config/logger.js";

dotenv.config();

const TAG = "[SeedShiprocketCouriers]";

/**
 * Seeds the Shiprocket courier catalogue.
 *
 * Source: GET /courier/courierListWithCounts (https://apidocs.shiprocket.in/)
 * which returns { total_courier_count, courier_data: [...] }.
 *
 * By default the list is fetched live using the credentials stored on the
 * active `shiprocket` service_providers row, so the catalogue always matches
 * the account. Pass `--file=<path>` to seed from a saved copy of that API
 * response instead (useful offline or when creds aren't configured yet).
 *
 * The seed aborts if `courier_data` is shorter than `total_courier_count` —
 * a truncated payload would silently seed a partial catalogue. Override with
 * `--allow-partial` if that's genuinely what you want.
 */

/** One entry of Shiprocket's `courier_data`. Only the fields we map are typed. */
interface ShiprocketCourier {
  id: number;
  name: string;
  min_weight: number;
  /** 0 = surface, 1 = air */
  mode: number;
  /** 1 = forward, 2 = reverse, 3 = hyperlocal, 0 = other (cargo/international) */
  service_type: number;
  is_hyperlocal: number;
  /** 1 once the courier is activated on the account. */
  status: number;
  type: number;
  master_company?: string;
  realtime_tracking?: string;
  pod_available?: string;
  call_before_delivery?: string;
  activated_date?: string | null;
}

interface CourierListResponse {
  total_courier_count?: number;
  courier_data?: ShiprocketCourier[];
}

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit?.slice(name.length + 3);
}
const hasFlag = (name: string) => process.argv.includes(`--${name}`);

/** Log in with the account's stored email/password → JWT. */
async function login(email: string, password: string): Promise<string | null> {
  try {
    const { data } = await axios.post(
      externalUrls.shiprocket.login,
      { email, password },
      { timeout: HTTP_TIMEOUT_SHORT },
    );
    const token = data?.token as string | undefined;
    if (!token) {
      logger.error(`${TAG} Login failed: ${data?.message || "no token in response"}`);
      return null;
    }
    return token;
  } catch (err) {
    const msg = axios.isAxiosError(err)
      ? `${err.response?.status ?? ""} ${JSON.stringify(err.response?.data ?? err.message)}`
      : String(err);
    logger.error(`${TAG} Login request failed — ${msg}`);
    return null;
  }
}

async function fetchLive(account: typeof serviceProviders.$inferSelect): Promise<CourierListResponse | null> {
  const creds = (account.credentials as Record<string, { values?: Record<string, string> }> | null)
    ?.b2c?.values;
  const email = creds?.email || creds?.username;
  const password = creds?.password;
  if (!email || !password) {
    logger.error(`${TAG} Shiprocket account has no email/password configured`);
    return null;
  }

  const token = await login(email, password);
  if (!token) return null;

  try {
    const { data } = await axios.get<CourierListResponse>(externalUrls.shiprocket.courierList, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: HTTP_TIMEOUT_MEDIUM,
    });
    return data;
  } catch (err) {
    const msg = axios.isAxiosError(err)
      ? `${err.response?.status ?? ""} ${JSON.stringify(err.response?.data ?? err.message)}`
      : String(err);
    logger.error(`${TAG} Courier list request failed — ${msg}`);
    return null;
  }
}

function loadFile(path: string): CourierListResponse {
  return JSON.parse(readFileSync(path, "utf8")) as CourierListResponse;
}

async function seed() {
  await connectDB();
  logger.info(`${TAG} Connected to Postgres`);

  // 1. Resolve the active Shiprocket account. Couriers bind to it via
  //    metaData.serviceProviderId (used by resolveAccountForCourier); without
  //    it the slug-based fallback applies at booking time.
  const account = await db.query.serviceProviders.findFirst({
    where: and(eq(serviceProviders.slug, "shiprocket"), eq(serviceProviders.isActive, true)),
  });

  // 2. Get the catalogue — live by default, from --file= if asked.
  const file = arg("file");
  let payload: CourierListResponse | null = null;

  if (file) {
    logger.info(`${TAG} Reading courier list from ${file}`);
    payload = loadFile(file);
  } else if (account) {
    logger.info(`${TAG} Fetching live courier list as "${account.name}" (${account.id})`);
    payload = await fetchLive(account);
  } else {
    logger.error(`${TAG} No active shiprocket service_providers row — run seed:providers first`);
  }

  const list = payload?.courier_data ?? [];
  if (list.length === 0) {
    logger.error(
      `${TAG} No couriers to seed. Fix the credentials, or save the ` +
        `courierListWithCounts response and re-run with --file=<path>. Nothing was changed.`,
    );
    await disconnectDB();
    process.exit(1);
  }

  // 3. Refuse to seed a truncated catalogue unless explicitly allowed.
  const expected = payload?.total_courier_count;
  if (expected && list.length < expected && !hasFlag("allow-partial")) {
    logger.error(
      `${TAG} Payload is incomplete: courier_data has ${list.length} of ${expected} couriers. ` +
        `Nothing was changed. Re-run with a complete payload, or pass --allow-partial to seed anyway.`,
    );
    await disconnectDB();
    process.exit(1);
  }

  if (!account) {
    logger.warn(`${TAG} Seeding without serviceProviderId — slug fallback will apply`);
  }

  // 4. Clear existing Shiprocket couriers (and their pricing) for idempotence.
  const old = await db.select().from(couriers).where(eq(couriers.serviceProvider, "shiprocket"));
  if (old.length > 0) {
    const oldIds = old.map((c) => c.id);
    const pricingDeleted = await db
      .delete(b2cPricing)
      .where(inArray(b2cPricing.courierId, oldIds))
      .returning({ id: b2cPricing.id });
    const courierDeleted = await db
      .delete(couriers)
      .where(eq(couriers.serviceProvider, "shiprocket"))
      .returning({ id: couriers.id });
    logger.info(
      `${TAG} Cleared ${courierDeleted.length} old courier(s) and ${pricingDeleted.length} pricing row(s)`,
    );
  }

  // 5. Seed. Everything ships enabled: Shiprocket's `status` does NOT mean
  //    "usable on this account". Blue Dart Air/Surface carry status=0 yet are
  //    the only couriers its serviceability API offers on some routes, so
  //    gating isEnabled on status hides couriers that actually work. The real
  //    gate is the per-route serviceability check at request time
  //    (courierAvailability drops anything absent from the aggregator's list).
  //    The raw flag is kept under metaData.shiprocket.status for reference.
  const rows = list.map((c) => ({
    name: c.name.trim(),
    serviceProvider: "shiprocket",
    courierType: "delivery",
    businessType: ["b2c"],
    isEnabled: true,
    logo: null,
    metaData: {
      courierId: String(c.id),
      ...(account ? { serviceProviderId: account.id } : {}),
      mode: c.mode === 1 ? "air" : "surface",
      isReverse: c.service_type === 2,
      isHyperlocal: c.is_hyperlocal === 1,
      minWeight: c.min_weight,
      masterCompany: c.master_company ?? null,
      // Raw upstream flags, kept for auditability against the API response.
      shiprocket: {
        serviceType: c.service_type,
        status: c.status,
        type: c.type,
        realtimeTracking: c.realtime_tracking ?? null,
        podAvailable: c.pod_available ?? null,
        callBeforeDelivery: c.call_before_delivery ?? null,
        activatedDate: c.activated_date ?? null,
      },
    },
  }));

  await db.insert(couriers).values(rows);

  logger.info(`${TAG} Done — ${rows.length} Shiprocket courier(s) seeded (all enabled)`);
  await disconnectDB();
}

seed().catch((err) => {
  logger.error(`${TAG} Seed failed`, err);
  process.exit(1);
});
