import {
  createProvider,
  loadActiveAccounts,
  type ProviderAccount,
  type ServiceabilityParams,
  type ServiceabilityResult,
} from "./providers/index.js";
import logger from "../config/logger.js";

// Re-export types so existing consumers don't break
export type { ServiceabilityParams, ServiceabilityResult, ProviderAccount };

export interface ServiceabilityCheckResult {
  /** Per-account results keyed by `service_providers.id`. */
  byAccountId: Map<string, ServiceabilityResult>;
  /** All active accounts that were checked (with display info). */
  accounts: ProviderAccount[];
}

const TAG = "[Serviceability]";

/** Max time (ms) to wait for a single provider's serviceability call. */
const SERVICEABILITY_TIMEOUT_MS = Number(process.env.SERVICEABILITY_TIMEOUT_MS) || 6_000;

// ── Serviceability cache ─────────────────────────────────────────────────
// Whether a courier serves a given origin→destination is quasi-static (pincode
// serviceability changes rarely), yet it's the single most expensive thing on
// the rate-availability hot path — one external API call per provider, per
// route. Bulk uploads amplify that into hundreds of calls and cause timeouts.
//
// So we cache each provider's serviceability verdict per (account, origin,
// destination, paymentType) with a TTL. Repeated routes — within a bulk run and
// across runs — become instant in-memory lookups instead of network calls. This
// is the pragmatic, no-Redis version of what large logistics platforms do with a
// precomputed pincode-serviceability matrix.
interface CacheEntry {
  result: ServiceabilityResult;
  expiresAt: number;
}
const svcCache = new Map<string, CacheEntry>();
const SVC_CACHE_TTL_MS = Number(process.env.SERVICEABILITY_CACHE_TTL_MS) || 6 * 60 * 60 * 1000; // 6h
const SVC_CACHE_MAX = 50_000;

// ── Circuit breaker ──────────────────────────────────────────────────────
// If a provider's serviceability API times out, don't let EVERY subsequent route
// in the batch pay the same timeout. Trip a short cooldown for that provider —
// during it we skip the call and treat the provider as not-serviceable, so one
// slow/dead provider can't stall the whole upload.
const providerCooldownUntil = new Map<string, number>();
const COOLDOWN_MS = Number(process.env.SERVICEABILITY_COOLDOWN_MS) || 30_000;

function cacheKey(accountId: string, p: ServiceabilityParams): string {
  // Some aggregators return the live freight quote with serviceability. The
  // shipment shape and value therefore belong in the key; otherwise a 500 g
  // quote can be incorrectly reused for a 2 kg shipment on the same lane.
  return [
    accountId,
    p.origin,
    p.destination,
    p.paymentType,
    p.weight,
    p.length ?? 0,
    p.breadth ?? 0,
    p.height ?? 0,
    p.orderAmount ?? 0,
  ].join("|");
}

async function checkAccount(account: ProviderAccount, params: ServiceabilityParams): Promise<ServiceabilityResult> {
  const fallbackServiceable: ServiceabilityResult = { accountId: account.id, provider: account.slug, serviceable: true };
  const fallbackUnserviceable: ServiceabilityResult = { ...fallbackServiceable, serviceable: false };

  // The isolated demo catalog deliberately contains no production courier
  // credentials. Treat its catalog-backed accounts as serviceable so seller
  // rate selection uses the local demo matrix without calling live providers.
  if (account.credentials?.b2c?.values?.catalogMode === "isolated-demo") {
    return fallbackServiceable;
  }

  const provider = createProvider(account);
  // No integration class → assume serviceable so the brand still shows (the order
  // flow fails loudly later if actually used).
  if (!provider) {
    logger.warn(`${TAG} No provider class for slug "${account.slug}" — defaulting "${account.name}" to serviceable`);
    return fallbackServiceable;
  }

  // 1. Cache hit → instant.
  const key = cacheKey(account.id, params);
  const cached = svcCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.result;

  // 2. Provider cooling down after a recent timeout → skip the call.
  if ((providerCooldownUntil.get(account.id) ?? 0) > Date.now()) {
    return fallbackUnserviceable;
  }

  // 3. Race the external call against a timeout.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"__timeout__">((resolve) => {
    timer = setTimeout(() => resolve("__timeout__"), SERVICEABILITY_TIMEOUT_MS);
  });
  try {
    const outcome = await Promise.race([provider.checkServiceability(params), timeout]);
    if (timer) clearTimeout(timer);

    if (outcome === "__timeout__") {
      providerCooldownUntil.set(account.id, Date.now() + COOLDOWN_MS);
      logger.warn(`${TAG} [${account.slug}/${account.name}] timed out (${SERVICEABILITY_TIMEOUT_MS}ms) — cooling down ${COOLDOWN_MS}ms`);
      return fallbackUnserviceable;
    }

    // Cache the real verdict.
    if (svcCache.size > SVC_CACHE_MAX) svcCache.clear();
    svcCache.set(key, { result: outcome, expiresAt: Date.now() + SVC_CACHE_TTL_MS });
    return outcome;
  } catch (err) {
    if (timer) clearTimeout(timer);
    logger.error(`${TAG} [${account.slug}/${account.name}] rejected — ${(err as Error).message}`);
    return fallbackUnserviceable;
  }
}

export async function checkServiceability(
  params: ServiceabilityParams,
): Promise<ServiceabilityCheckResult> {
  const start = Date.now();
  const accounts = await loadActiveAccounts();

  const results = await Promise.all(accounts.map((account) => checkAccount(account, params)));

  const byAccountId = new Map<string, ServiceabilityResult>();
  for (const result of results) byAccountId.set(result.accountId, result);

  const elapsed = Date.now() - start;
  // Only log at info level when it was actually slow (a cache-warm run is ~0ms).
  const summary = accounts.map((a) => `${a.name}:${byAccountId.get(a.id)?.serviceable ? "Y" : "N"}`).join(" ");
  if (elapsed > 200) {
    logger.info(`${TAG} ${params.origin}→${params.destination} — ${summary} (${elapsed}ms)`);
  }

  return { byAccountId, accounts };
}

/** Clear the serviceability cache — call after admin edits couriers/accounts/coverage. */
export function clearServiceabilityCache(): void {
  svcCache.clear();
  providerCooldownUntil.clear();
  logger.info(`${TAG} cache cleared`);
}
