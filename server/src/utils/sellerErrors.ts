import { db } from "../config/db.js";
import { serviceProviders } from "../db/schema.js";
import logger from "../config/logger.js";

/**
 * Seller-facing error sanitiser.
 *
 * Everything a seller reads — a failed booking's reason, a rejected pickup, the
 * booking journey in the logs drawer — is written by code that talks to a
 * `service_providers` account. Those account names ("Expressbees-2",
 * "DTDC-SL2850") and the aggregator slugs behind them (shiprocket, nimbuspost,
 * shipmozo) are OUR supply chain, not the seller's: the seller bought "Bluedart
 * Surface 1Kg" and must never learn which account moved it.
 *
 * This module rewrites those identities out of a message, replacing them with
 * the courier the seller actually chose. URLs go too — an endpoint hostname
 * names the provider just as loudly as the provider does.
 *
 * @see utils/sellerRates.ts for the same rule applied to priced courier rows.
 */

const TAG = "[SellerErrors]";

/** Aggregator identities that must be scrubbed even before a DB lookup. */
const STATIC_TERMS = [
  "shiprocket",
  "nimbuspost",
  "nimbus post",
  "shipmozo",
  "shipex india",
  "shipexindia",
];

/** What a scrubbed identity is replaced with when no courier name is known. */
const FALLBACK = "the courier partner";

const CACHE_TTL_MS = 5 * 60_000;
let cache: { at: number; terms: string[] } | null = null;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Every provider identity worth scrubbing: account names and slugs off
 * `service_providers`, plus the static aggregator list. Cached for five minutes
 * — providers are onboarded by hand, not per request, and this runs on the
 * failure path of every booking.
 */
async function providerTerms(): Promise<string[]> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.terms;

  const terms = new Set(STATIC_TERMS);
  try {
    const rows = await db.select({ slug: serviceProviders.slug, name: serviceProviders.name }).from(serviceProviders);
    for (const row of rows) {
      for (const value of [row.slug, row.name]) {
        const clean = (value ?? "").trim();
        // One- and two-character labels would match inside ordinary words.
        if (clean.length >= 3) terms.add(clean.toLowerCase());
      }
    }
  } catch (err) {
    // A sanitiser that throws would turn a courier rejection into a 500.
    logger.warn(`${TAG} Could not load provider names — falling back to the static list`, err);
  }

  // Longest first so "Expressbees-2" is consumed before a bare "Expressbees".
  const sorted = [...terms].sort((a, b) => b.length - a.length);
  cache = { at: Date.now(), terms: sorted };
  return sorted;
}

/** Drop the cached provider list (used after a provider is added/renamed). */
export function resetProviderTermCache(): void {
  cache = null;
}

/**
 * Rewrite provider identities and endpoint URLs out of one message.
 *
 * `courierName` is what the seller picked ("Bluedart Surface 1Kg"); when it is
 * known the scrubbed identity becomes that, so the sentence still reads like a
 * sentence. Otherwise it becomes {@link FALLBACK}.
 */
export async function sanitizeSellerMessage(
  message: string | null | undefined,
  courierName?: string | null,
): Promise<string> {
  if (!message) return "";
  const replacement = courierName?.trim() || FALLBACK;
  let out = String(message);

  // URLs first — a hostname carries the provider name inside a token a word
  // boundary would never match (api.nimbuspost.com).
  out = out.replace(/\bhttps?:\/\/\S+/gi, "the courier API");
  out = out.replace(/\b(?:[a-z0-9-]+\.)+(?:com|in|net|io|co|org)(?:\/\S*)?/gi, "the courier API");

  for (const term of await providerTerms()) {
    // Bounded on both sides by non-word characters so "dtdc" doesn't fire
    // inside an AWB. Account labels contain "-", which \b treats as a boundary,
    // so the pattern is built from the escaped term directly.
    const pattern = new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(term)}(?![A-Za-z0-9])`, "gi");
    out = out.replace(pattern, (_m, lead: string) => `${lead}${replacement}`);
  }

  // Collapse the "the courier partner (the courier partner)" shapes the
  // replacements above can produce.
  out = out.replace(/\s*\(\s*(the courier partner|the courier API)\s*\)/gi, "");
  out = out.replace(/\s{2,}/g, " ").trim();

  return out;
}

/**
 * Same rule, applied to the journey trail the logs drawer renders.
 *
 * Sellers keep the narrative (what step ran, what went wrong, how long it took)
 * but never the structured payload: `data` holds the full request body, headers
 * and a copy-pasteable curl against the provider's API.
 */
export interface SellerSafeJourneyEntry {
  at: string;
  t: number;
  level: string;
  step: string;
  message: string;
  durationMs?: number;
}

export async function sanitizeJourneyEntries(
  entries: Array<{ at: string; t: number; level: string; step: string; message: string; durationMs?: number }>,
  courierName?: string | null,
): Promise<SellerSafeJourneyEntry[]> {
  const out: SellerSafeJourneyEntry[] = [];
  for (const entry of entries) {
    out.push({
      at: entry.at,
      t: entry.t,
      level: entry.level,
      step: entry.step,
      message: await sanitizeSellerMessage(entry.message, courierName),
      ...(entry.durationMs != null ? { durationMs: entry.durationMs } : {}),
    });
  }
  return out;
}
