import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../config/db.js";
import { locations, b2cZones, b2cPricing, couriers } from "../db/schema.js";
import { determineB2CZone } from "../utils/determineB2CZone.js";
import { checkServiceability } from "./serviceability.js";
import logger from "../config/logger.js";
import { brandFor } from "../config/courierBrands.js";
import { AppError } from "../utils/AppError.js";

const TAG = "[CourierAvailability]";

export class CourierAvailabilityError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "CourierAvailabilityError";
  }
}

export interface AvailableCourierParams {
  origin: string;
  destination: string;
  weight: number; // in grams
  length?: number; // cm
  breadth?: number; // cm
  height?: number; // cm
  paymentType: "prepaid" | "cod";
  orderAmount?: number;
  orderType?: "B2B" | "B2C";
  plan?: string;
}

export interface CourierRate {
  forward: number;
  rto: number;
  codCharges: number;
  otherCharges: number;
  freightCharge: number;
  totalCharge: number;
}

export interface AvailableCourier {
  courierId: string;
  name: string;
  /** `service_providers.id` of the account that will fulfil this rate. */
  serviceProviderId: string;
  /** Integration slug (e.g. "xpressbees"). */
  serviceProvider: string;
  /** Account display name (e.g. "Expressbees-2"). */
  serviceProviderDisplayName: string;
  logo: string | null;
  mode: "air" | "surface";
  zone: { code: string; name: string };
  chargeableWeight: number; // grams
  minWeight: number; // grams (slab size)
  rate: CourierRate;
  tag?: "economy" | "fastest";
}

/* ────────────────────────────────────────────────────────────────────────────
 * Diagnostics
 *
 * Every courier that does NOT make it into the response is recorded against
 * one reason instead of being logged on its own line. One request then prints
 * a single summary block ("48 enabled → 12 on a serviceable account → 5 priced"
 * plus a per-reason breakdown) rather than dozens of near-identical warnings.
 * ──────────────────────────────────────────────────────────────────────────── */

export type DropReason =
  | "unbound"
  | "accountMissing"
  | "hubMismatch"
  | "accountNotServiceable"
  | "aggregatorExcluded"
  | "noPricing"
  | "zoneRateMissing"
  | "slabMissing"
  | "slabRateMissing"
  | "zeroPrice";

/** Ordered most-actionable first — this is the order the summary prints in. */
const DROP_ORDER: DropReason[] = [
  "noPricing",
  "zoneRateMissing",
  "slabMissing",
  "slabRateMissing",
  "zeroPrice",
  "unbound",
  "accountMissing",
  "hubMismatch",
  "aggregatorExcluded",
  "accountNotServiceable",
];

const DROP_LABELS: Record<DropReason, string> = {
  noPricing: "no pricing row for this plan → add rates in Admin ▸ Pricing",
  zoneRateMissing: "pricing exists but this zone has no rate → fill the zone column in Admin ▸ Pricing",
  slabMissing: "no weight slab covers this shipment → extend the slabs in Admin ▸ Pricing",
  slabRateMissing: "slab exists but its rate cell is empty → fill it in Admin ▸ Pricing",
  zeroPrice: "priced at ₹0 or less → fix the forward rate in Admin ▸ Pricing",
  unbound: "not linked to a provider account → set the service provider in Admin ▸ Couriers",
  accountMissing: "linked provider account is missing/inactive → re-link in Admin ▸ Couriers",
  hubMismatch: "pickup pincode does not match the provider account's configured hub",
  aggregatorExcluded: "courier name not returned by the aggregator for this route",
  accountNotServiceable: "provider account not serviceable on this route",
};

function configuredHubPincode(
  account: {
    slug?: string;
    credentials: {
      b2c?: { values?: Record<string, string> };
      b2b?: { values?: Record<string, string>; sameAsB2c?: boolean };
    } | null;
  },
  orderType: "B2B" | "B2C" = "B2C",
): string | null {
  // ShipMaxx supports multiple pickup warehouses and the provider integration
  // resolves/creates the matching warehouse for each seller address. Its
  // defaultPincode is only a fallback account setting, not a fixed pickup hub.
  if (account.slug === "shipmaxx") return null;

  const credentials = account.credentials;
  if (!credentials) return null;
  const b2b = credentials.b2b;
  const useB2c =
    orderType === "B2C" ||
    b2b?.sameAsB2c === true ||
    !b2b?.values ||
    Object.keys(b2b.values).length === 0;
  const raw = (useB2c ? credentials.b2c?.values : b2b?.values)?.defaultPincode;
  return raw?.trim() || null;
}

export interface AvailabilityDiagnostics {
  origin: string;
  destination: string;
  weight: number;
  chargeableWeight: number;
  paymentType: "prepaid" | "cod";
  plan: string;
  orderType?: "B2B" | "B2C";
  zone: { code: string; name: string };
  /** Enabled couriers considered before any filtering. */
  totalCouriers: number;
  /** Provider accounts that answered "serviceable" for this route. */
  serviceableAccounts: string[];
  /** Provider accounts that were checked but said no / errored. */
  unserviceableAccounts: string[];
  /** Couriers that survived every account-level filter (i.e. pricing was looked up for them). */
  pricingCandidates: number;
  /** b2c_pricing rows found for those candidates on this plan. */
  pricingRows: number;
  available: { name: string; account: string; mode: string; total: number }[];
  dropped: Partial<Record<DropReason, string[]>>;
  /** Per aggregator account: the courier list it returned, kept for the debug dump. */
  aggregatorLists: Record<string, string[]>;
  elapsedMs: number;
}

/** Max names printed per drop-reason line before we collapse to "+N more". */
const MAX_NAMES_IN_LINE = 12;

function nameList(names: string[], max = MAX_NAMES_IN_LINE): string {
  if (names.length <= max) return names.join(", ");
  return `${names.slice(0, max).join(", ")} … +${names.length - max} more`;
}

/**
 * Prints the human-readable summary for one priced route. `info` level only —
 * everything here is a stat, never a per-courier warning.
 */
export function logAvailabilitySummary(d: AvailabilityDiagnostics): void {
  const droppedTotal = Object.values(d.dropped).reduce((n, list) => n + (list?.length ?? 0), 0);

  logger.info(
    `${TAG} ── ${d.origin} → ${d.destination} · zone ${d.zone.code} (${d.zone.name}) · ${Math.ceil(
      d.chargeableWeight,
    )}g · ${d.paymentType} · plan=${d.plan}${d.orderType ? ` · ${d.orderType}` : ""} (${d.elapsedMs}ms)`,
  );
  logger.info(
    `${TAG} Couriers: ${d.totalCouriers} enabled → ${d.pricingCandidates} on a serviceable account → ${d.pricingRows} priced row(s) → ${d.available.length} available, ${droppedTotal} dropped`,
  );
  logger.info(
    `${TAG} Accounts serviceable: ${d.serviceableAccounts.join(", ") || "none"}${
      d.unserviceableAccounts.length ? ` | not serviceable: ${d.unserviceableAccounts.join(", ")}` : ""
    }`,
  );

  if (d.available.length) {
    logger.info(`${TAG} AVAILABLE (${d.available.length}) — priced, returned to the client:`);
    for (const c of d.available) {
      logger.info(`${TAG}    ✔ ${c.name} via ${c.account} · ${c.mode} · ₹${c.total.toFixed(2)}`);
    }
  } else {
    logger.warn(`${TAG} AVAILABLE (0) — nothing returned to the client for this route`);
  }

  if (droppedTotal) {
    logger.info(`${TAG} NOT AVAILABLE (${droppedTotal}) — grouped by reason:`);
    for (const reason of DROP_ORDER) {
      const names = d.dropped[reason];
      if (!names?.length) continue;
      logger.info(`${TAG}    ✖ ${names.length}× ${DROP_LABELS[reason]}: ${nameList(names)}`);
    }
  }

  // The aggregator's raw courier list is bulky and rarely needed — debug only.
  for (const [account, list] of Object.entries(d.aggregatorLists)) {
    logger.debug(`${TAG}    ↳ ${account} serviceable list (${list.length}): ${nameList(list, 60)}`);
  }
}

const normalizeCourierName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Best-effort "did you mean" for a courier whose name the aggregator did not
 * return. Purely informational — matching itself stays exact.
 */
function suggestName(name: string, allowed: Set<string>): string | null {
  const target = normalizeCourierName(name);
  if (!target) return null;
  let best: { name: string; score: number } | null = null;
  for (const candidate of allowed) {
    const norm = normalizeCourierName(candidate);
    if (!norm) continue;
    let score = 0;
    if (norm === target) score = 100;
    else if (norm.startsWith(target) || target.startsWith(norm)) score = 50 + Math.min(norm.length, target.length);
    else if (norm.includes(target) || target.includes(norm)) score = 20 + Math.min(norm.length, target.length);
    if (score && (!best || score > best.score)) best = { name: candidate, score };
  }
  return best ? best.name : null;
}

function calculateChargeableWeight(
  actualWeightG: number,
  length?: number,
  breadth?: number,
  height?: number,
): number {
  const volumetricG =
    length && breadth && height ? (length * breadth * height) / 5 : 0;
  return Math.max(actualWeightG, volumetricG);
}

function findSlabIndex(
  chargeableWeightG: number,
  slabs: { minWeight: number; maxWeight: number | null }[],
): number {
  return slabs.findIndex(
    (s) =>
      chargeableWeightG >= s.minWeight &&
      (s.maxWeight === null || chargeableWeightG <= s.maxWeight),
  );
}

function calculateCodCharges(
  paymentType: "prepaid" | "cod",
  codChargesFlat: number,
  codPercent: number,
  orderAmount: number,
): number {
  if (paymentType !== "cod") return 0;
  return codChargesFlat + (codPercent / 100) * orderAmount;
}

export async function fetchAvailableCouriers(
  params: AvailableCourierParams,
): Promise<AvailableCourier[]> {
  const priced = await priceRoute(params);
  return priced.couriers;
}

/**
 * Core pricing pass. Returns the priced couriers plus the diagnostics that
 * explain every courier that did *not* make the cut.
 *
 * `logSummary` is off for bulk runs — the batch prints one aggregate block
 * instead of one block per row.
 */
export async function priceRoute(
  params: AvailableCourierParams,
  { logSummary = true }: { logSummary?: boolean } = {},
): Promise<{ couriers: AvailableCourier[]; diagnostics: AvailabilityDiagnostics }> {
  const start = Date.now();
  const {
    origin,
    destination,
    weight,
    length,
    breadth,
    height,
    paymentType,
    orderAmount = 0,
    plan = "basic",
  } = params;

  const dropped: Partial<Record<DropReason, string[]>> = {};
  const drop = (reason: DropReason, label: string) => {
    (dropped[reason] ??= []).push(label);
  };

  logger.debug(
    `${TAG} Pricing ${origin} → ${destination} (${weight}g, ${paymentType}${orderAmount ? `, ₹${orderAmount}` : ""}, plan=${plan})`,
  );

  // 1. Look up origin and destination locations
  const [originLoc, destLoc] = await Promise.all([
    db.query.locations.findFirst({
      where: and(eq(locations.pincode, origin), eq(locations.isActive, true)),
    }),
    db.query.locations.findFirst({
      where: and(eq(locations.pincode, destination), eq(locations.isActive, true)),
    }),
  ]);

  if (!originLoc) {
    logger.warn(`${TAG} Origin pincode ${origin} not found in coverage`);
    throw new CourierAvailabilityError(400, `Origin pincode ${origin} not found in our coverage`);
  }
  if (!destLoc) {
    logger.warn(`${TAG} Destination pincode ${destination} not found in coverage`);
    throw new CourierAvailabilityError(400, `Destination pincode ${destination} not found in our coverage`);
  }

  // 2. Determine zone — adapt rows to the shape determineB2CZone expects.
  const zoneInput = (loc: { city: string | null; state: string | null; tags: string[] | null }) => ({
    city: loc.city ?? "",
    state: loc.state ?? "",
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tags: (loc.tags ?? []) as any,
  });
  const zoneCode = determineB2CZone(zoneInput(originLoc), zoneInput(destLoc));
  const zone = await db.query.b2cZones.findFirst({
    where: and(eq(b2cZones.code, zoneCode), eq(b2cZones.isActive, true)),
  });

  if (!zone) {
    logger.warn(`${TAG} Zone ${zoneCode} is not active`);
    throw new CourierAvailabilityError(400, `Zone ${zoneCode} is not active`);
  }

  logger.debug(`${TAG} Zone resolved — ${zoneCode} (${zone.name})`);

  // 3. Serviceability per account
  const { byAccountId, accounts } = await checkServiceability({
    origin,
    destination,
    weight,
    length,
    breadth,
    height,
    paymentType,
    orderAmount,
  });

  // 4. Build per-account lookup maps for the accounts that passed
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  // For aggregator-style providers that return a serviceableCouriers list,
  // capture which courier names are allowed per account.
  const serviceableCouriersByAccount = new Map<string, Set<string>>();
  const liveQuotesByAccount = new Map<string, Map<string, number>>();
  const serviceableAccountIds = new Set<string>();

  for (const account of accounts) {
    const result = byAccountId.get(account.id);
    if (!result || !result.serviceable) continue;
    serviceableAccountIds.add(account.id);
    if (result.serviceableCouriers?.length) {
      serviceableCouriersByAccount.set(
        account.id,
        new Set(result.serviceableCouriers.map((n) => n.toLowerCase())),
      );
    }
    if (result.quotes?.length) {
      liveQuotesByAccount.set(
        account.id,
        new Map(result.quotes.map((quote) => [quote.courierName.toLowerCase(), quote.rate])),
      );
    }
  }

  const serviceableAccountNames = accounts
    .filter((a) => serviceableAccountIds.has(a.id))
    .map((a) => a.name);
  const unserviceableAccountNames = accounts
    .filter((a) => !serviceableAccountIds.has(a.id))
    .map((a) => a.name);

  // 5. Calculate chargeable weight
  const chargeableWeight = calculateChargeableWeight(weight, length, breadth, height);
  logger.debug(`${TAG} Chargeable weight: ${Math.ceil(chargeableWeight)}g (actual: ${weight}g)`);

  // Filter by businessType jsonb array when orderType is specified.
  const businessTypeKey = params.orderType ? params.orderType.toLowerCase() : undefined;

  // Pull every enabled courier so we can match against accounts via metaData.
  const courierConditions = [eq(couriers.isEnabled, true)];
  if (businessTypeKey) {
    courierConditions.push(
      sql`${couriers.businessType} ? ${businessTypeKey}` as unknown as ReturnType<typeof eq>,
    );
  }

  const allCourierRows = await db
    .select({
      id: couriers.id,
      name: couriers.name,
      serviceProvider: couriers.serviceProvider,
      logo: couriers.logo,
      metaData: couriers.metaData,
    })
    .from(couriers)
    .where(and(...courierConditions));

  // 6. Bind each courier to its specific account (via metaData.serviceProviderId).
  // Couriers without a binding are skipped with a warning — admin needs to set it.
  type BoundCourier = {
    id: string;
    name: string;
    serviceProvider: string;
    logo: string | null;
    accountId: string;
    mode: "air" | "surface";
    minWeight: number;
  };

  const boundCouriers: BoundCourier[] = [];
  const aggregatorLists: Record<string, string[]> = {};

  for (const c of allCourierRows) {
    const meta = (c.metaData ?? {}) as Record<string, unknown>;
    const boundAccountId = typeof meta.serviceProviderId === "string" ? meta.serviceProviderId : null;

    if (!boundAccountId) {
      drop("unbound", `${c.name} (slug=${c.serviceProvider})`);
      continue;
    }

    const account = accountById.get(boundAccountId);
    if (!account) {
      drop("accountMissing", `${c.name} (account=${boundAccountId})`);
      continue;
    }

    const hubPincode = configuredHubPincode(account, params.orderType ?? "B2C");
    if (hubPincode && hubPincode !== origin) {
      drop("hubMismatch", `${c.name} @${account.name} (${origin} != ${hubPincode})`);
      continue;
    }

    if (!serviceableAccountIds.has(boundAccountId)) {
      drop("accountNotServiceable", `${c.name} @${account.name}`);
      continue;
    }

    // For aggregator providers, also enforce per-courier-name filter.
    const allowedNames = serviceableCouriersByAccount.get(boundAccountId);
    if (allowedNames && !allowedNames.has(c.name.toLowerCase())) {
      aggregatorLists[account.name] ??= [...allowedNames];
      const hint = suggestName(c.name, allowedNames);
      drop("aggregatorExcluded", `${c.name} @${account.name}${hint ? ` (closest: "${hint}")` : ""}`);
      continue;
    }

    boundCouriers.push({
      id: c.id,
      name: c.name,
      serviceProvider: c.serviceProvider,
      logo: c.logo,
      accountId: boundAccountId,
      mode: meta.mode === "air" ? "air" : "surface",
      minWeight: Number(meta.weightSlabGrams) > 0 ? Number(meta.weightSlabGrams) : 500,
    });
  }

  // 7. Pricing lookup — zone match happens in-memory since zoneRates is jsonb.
  const pricingDocs = boundCouriers.length > 0
    ? await db
        .select()
        .from(b2cPricing)
        .where(
          and(
            inArray(b2cPricing.courierId, boundCouriers.map((c) => c.id)),
            eq(b2cPricing.plan, plan),
          ),
        )
    : [];

  logger.debug(
    `${TAG} ${pricingDocs.length} pricing row(s) for ${boundCouriers.length} candidate courier(s) (plan=${plan}, zone=${zoneCode})`,
  );

  // 8. Build results
  const courierMap = new Map(boundCouriers.map((c) => [c.id, c]));
  const results: AvailableCourier[] = [];

  // Candidates with no b2c_pricing row at all on this plan — the single most
  // common "why isn't this courier showing up" cause.
  const pricedCourierIds = new Set(pricingDocs.map((p) => p.courierId));
  for (const c of boundCouriers) {
    const liveRate = liveQuotesByAccount.get(c.accountId)?.get(c.name.toLowerCase());
    if (!pricedCourierIds.has(c.id) && !(Number(liveRate) > 0)) {
      drop("noPricing", `${c.name} @${accountById.get(c.accountId)?.name ?? "?"}`);
    }
  }

  for (const pricing of pricingDocs) {
    const courier = courierMap.get(pricing.courierId);
    if (!courier) continue;
    const account = accountById.get(courier.accountId);
    if (!account) continue;
    const label = `${courier.name} @${account.name}`;

    const zoneRates = pricing.zoneRates ?? [];
    const zoneRate = zoneRates.find((zr) => zr.zone === zone.id || zr.zone === zone.code);
    if (!zoneRate) {
      drop("zoneRateMissing", `${label} (zone ${zone.code})`);
      continue;
    }

    const weightSlabs = pricing.weightSlabs ?? [];
    const slabIdx = findSlabIndex(chargeableWeight, weightSlabs);
    if (slabIdx === -1) {
      drop("slabMissing", `${label} (${Math.ceil(chargeableWeight)}g)`);
      continue;
    }
    const slab = weightSlabs[slabIdx];
    const slabRate = zoneRate.slabRates?.[slabIdx];
    if (!slabRate) {
      drop("slabRateMissing", `${label} (slab ${slabIdx + 1})`);
      continue;
    }

    const freightCharge = slabRate.forward;
    const codCharges = calculateCodCharges(paymentType, slabRate.codCharges, slabRate.codPercent, orderAmount);
    const otherCharges = Number(pricing.otherCharges ?? 0);
    const totalCharge = freightCharge + codCharges + otherCharges;

    if (totalCharge <= 0) {
      drop("zeroPrice", `${label} (fwd=₹${slabRate.forward}, slab ${slab.minWeight}-${slab.maxWeight ?? "∞"}g)`);
      continue;
    }

    const brand = brandFor(account.slug);
    results.push({
      courierId: courier.id,
      name: courier.name,
      serviceProviderId: account.id,
      serviceProvider: account.slug,
      serviceProviderDisplayName: brand.name,
      logo: courier.logo || brand.logoUrl || null,
      mode: (pricing.mode as "air" | "surface" | null) ?? "surface",
      zone: { code: zone.code, name: zone.name },
      chargeableWeight: Math.ceil(chargeableWeight),
      minWeight: slab.minWeight,
      rate: {
        forward: slabRate.forward,
        rto: slabRate.rto,
        codCharges,
        otherCharges,
        freightCharge,
        totalCharge,
      },
    });
  }

  // ShipMaxx returns the actual lane quote from its serviceability endpoint.
  // If admin pricing is absent, expose that exact amount instead of hiding the
  // courier. This keeps a real shipment bookable without inventing a margin.
  for (const courier of boundCouriers) {
    if (pricedCourierIds.has(courier.id)) continue;
    const account = accountById.get(courier.accountId);
    if (!account) continue;
    const liveRate = Number(liveQuotesByAccount.get(courier.accountId)?.get(courier.name.toLowerCase()));
    if (!Number.isFinite(liveRate) || liveRate <= 0) continue;
    const brand = brandFor(account.slug);
    results.push({
      courierId: courier.id,
      name: courier.name,
      serviceProviderId: account.id,
      serviceProvider: account.slug,
      serviceProviderDisplayName: brand.name,
      logo: courier.logo || brand.logoUrl || null,
      mode: courier.mode,
      zone: { code: zone.code, name: zone.name },
      chargeableWeight: Math.ceil(chargeableWeight),
      minWeight: courier.minWeight,
      rate: {
        forward: liveRate,
        rto: 0,
        codCharges: 0,
        otherCharges: 0,
        freightCharge: liveRate,
        totalCharge: liveRate,
      },
    });
  }

  // 9. Sort by total charge (economy first)
  results.sort((a, b) => a.rate.totalCharge - b.rate.totalCharge);

  // 10. Tag economy and fastest
  if (results.length > 0) {
    results[0].tag = "economy";
    const expressCourier = results.find((c) => c.mode === "air");
    if (expressCourier && expressCourier !== results[0]) {
      expressCourier.tag = "fastest";
    }
  }

  const diagnostics: AvailabilityDiagnostics = {
    origin,
    destination,
    weight,
    chargeableWeight,
    paymentType,
    plan,
    orderType: params.orderType,
    zone: { code: zone.code, name: zone.name },
    totalCouriers: allCourierRows.length,
    serviceableAccounts: serviceableAccountNames,
    unserviceableAccounts: unserviceableAccountNames,
    pricingCandidates: boundCouriers.length,
    pricingRows: pricingDocs.length,
    available: results.map((r) => ({
      name: r.name,
      account: r.serviceProviderDisplayName,
      mode: r.mode,
      total: r.rate.totalCharge,
    })),
    dropped,
    aggregatorLists,
    elapsedMs: Date.now() - start,
  };

  if (logSummary) logAvailabilitySummary(diagnostics);

  return { couriers: results, diagnostics };
}

export interface BulkAvailabilityResultRow {
  index: number;
  couriers: AvailableCourier[];
  error?: string;
}

/**
 * Batch variant of {@link fetchAvailableCouriers}: price many rows in ONE server
 * request instead of the client firing N HTTP calls (which was slow and prone to
 * per-request timeouts on large uploads).
 *
 * - Runs with bounded server-side concurrency (external serviceability calls
 *   dominate the cost, so we fan them out here rather than on the browser).
 * - De-duplicates identical routes via an in-flight Promise cache, so repeated
 *   rows (same pickup + destination + weight/dims + payment) only price once.
 * - Per-row failures are isolated — a bad row returns `{ error }`, never aborts
 *   the whole batch.
 */
export async function fetchAvailableCouriersBulk(
  rows: AvailableCourierParams[],
  concurrency = 25,
): Promise<BulkAvailabilityResultRow[]> {
  const start = Date.now();
  const results: BulkAvailabilityResultRow[] = new Array(rows.length);
  type Priced = { couriers: AvailableCourier[]; diagnostics: AvailabilityDiagnostics };
  const cache = new Map<string, Promise<Priced>>();
  const keyOf = (p: AvailableCourierParams) =>
    [p.origin, p.destination, p.weight, p.length ?? "", p.breadth ?? "", p.height ?? "", p.paymentType, p.orderAmount ?? 0, p.orderType ?? "", p.plan ?? ""].join("|");

  logger.info(`${TAG} Bulk availability — ${rows.length} row(s), concurrency=${concurrency}`);

  // Per-route summaries would be hundreds of lines here, so each route stays
  // quiet and the batch reports aggregate stats once at the end.
  const diagnostics: AvailabilityDiagnostics[] = [];
  const routeErrors = new Map<string, number>();

  let next = 0;
  const worker = async () => {
    while (true) {
      const i = next++;
      if (i >= rows.length) return;
      const p = rows[i];
      const key = keyOf(p);
      try {
        let promise = cache.get(key);
        if (!promise) {
          promise = priceRoute(p, { logSummary: false }).then((r) => {
            diagnostics.push(r.diagnostics);
            return r;
          });
          cache.set(key, promise);
        }
        results[i] = { index: i, couriers: (await promise).couriers };
      } catch (err) {
        const message = (err as Error).message;
        routeErrors.set(message, (routeErrors.get(message) ?? 0) + 1);
        results[i] = { index: i, couriers: [], error: message };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, rows.length) }, worker));

  logBulkAvailabilitySummary({
    rows: rows.length,
    uniqueRoutes: cache.size,
    diagnostics,
    routeErrors,
    elapsedMs: Date.now() - start,
  });

  return results;
}

/**
 * Aggregate view over a batch: how many routes priced, how many came back
 * empty, which couriers won most often, and the drop reasons ranked by how
 * many routes they cost us.
 */
function logBulkAvailabilitySummary(input: {
  rows: number;
  uniqueRoutes: number;
  diagnostics: AvailabilityDiagnostics[];
  routeErrors: Map<string, number>;
  elapsedMs: number;
}): void {
  const { rows, uniqueRoutes, diagnostics, routeErrors, elapsedMs } = input;
  const empty = diagnostics.filter((d) => !d.available.length);

  logger.info(
    `${TAG} ── Bulk done — ${rows} row(s), ${uniqueRoutes} unique route(s), ${
      diagnostics.length - empty.length
    } priced, ${empty.length} with no courier, ${routeErrors.size ? [...routeErrors.values()].reduce((a, b) => a + b, 0) : 0} errored (${elapsedMs}ms)`,
  );

  // Which couriers actually served the batch, and on how many routes.
  const wins = new Map<string, number>();
  for (const d of diagnostics) {
    for (const c of d.available) {
      const k = `${c.name} @${c.account}`;
      wins.set(k, (wins.get(k) ?? 0) + 1);
    }
  }
  if (wins.size) {
    const ranked = [...wins.entries()].sort((a, b) => b[1] - a[1]);
    logger.info(`${TAG} AVAILABLE couriers across the batch (${ranked.length}):`);
    for (const [name, count] of ranked) {
      logger.info(`${TAG}    ✔ ${name} — priced on ${count}/${diagnostics.length} route(s)`);
    }
  } else if (diagnostics.length) {
    logger.warn(`${TAG} AVAILABLE (0) — no courier priced on any route in this batch`);
  }

  // Drop reasons, ranked by how many distinct couriers they knocked out.
  const reasonCouriers = new Map<DropReason, Set<string>>();
  for (const d of diagnostics) {
    for (const reason of DROP_ORDER) {
      const names = d.dropped[reason];
      if (!names?.length) continue;
      const set = reasonCouriers.get(reason) ?? new Set<string>();
      names.forEach((n) => set.add(n));
      reasonCouriers.set(reason, set);
    }
  }
  if (reasonCouriers.size) {
    logger.info(`${TAG} NOT AVAILABLE — reasons across the batch:`);
    for (const reason of DROP_ORDER) {
      const set = reasonCouriers.get(reason);
      if (!set?.size) continue;
      logger.info(`${TAG}    ✖ ${set.size}× ${DROP_LABELS[reason]}: ${nameList([...set])}`);
    }
  }

  for (const [message, count] of routeErrors) {
    logger.warn(`${TAG}    ✖ ${count}× route error — ${message}`);
  }
}
