import type { Request } from "express";
import { inArray } from "drizzle-orm";
import { db } from "../config/db.js";
import { couriers } from "../db/schema.js";
import { COURIER_BRANDS } from "../config/courierBrands.js";

/**
 * Seller-facing sanitiser for priced courier rows.
 *
 * A rate is priced against a specific `service_providers` account, and for
 * aggregator accounts (Shiprocket, NimbusPost, …) that account name is *our*
 * supply chain, not the carrier the parcel actually moves on. Sellers must see
 * the carrier (Delhivery, Bluedart, …) and never the aggregator behind it.
 *
 * Admin panels keep the full row — they need to know which account priced what.
 */

/** Roles allowed to see the account/aggregator behind a rate. */
const PRIVILEGED_ROLES = new Set(["admin", "superadmin"]);

/**
 * Carrier brands that show up inside aggregator courier names
 * (e.g. "Delhivery Air 250 Gm", "Bluedart Surface 1Kg"). Longest/most specific
 * patterns first so "Ecom Express" wins over a bare "Ecom".
 */
const CARRIER_PATTERNS: Array<[RegExp, string]> = [
  [/\becom\s*express\b/i, "Ecom Express"],
  [/\bblue\s*dart\b/i, "Bluedart"],
  [/\bdp\s*world\b/i, "DP World"],
  [/\bshipex\b/i, "Shipex India"],
  [/\bamazon\b/i, "Amazon"],
  [/\bdelhivery\b/i, "Delhivery"],
  [/\b(x|e)pressbees\b/i, "Xpressbees"],
  [/\bdtdc\b/i, "DTDC"],
  [/\bekart\b/i, "Ekart"],
  [/\bshadowfax\b/i, "Shadowfax"],
  [/\bsmartr\b/i, "Smartr"],
  [/\bblitz\b/i, "Blitz"],
  [/\bmovin\b/i, "Movin"],
  [/\btrackon\b/i, "Trackon"],
  [/\bprofessional\b/i, "Professional"],
  [/\bindia\s*post\b/i, "India Post"],
];

/**
 * The subset of an available-courier row this helper touches. Anything else on
 * the row (rate, zone, weights, tag, B2B extras) passes through untouched.
 */
export interface PricedCourier {
  courierId: string;
  name: string;
  serviceProviderId?: string;
  serviceProvider?: string;
  serviceProviderDisplayName?: string;
  logo?: string | null;
}

/**
 * Best-effort carrier brand for a courier name; null when nothing matches.
 *
 * Exported because document generation needs it too: an Amazon shipment prints
 * on Amazon's own label format, and all we have to go on is the courier name
 * the aggregator gave us ("Amazon Shipping 20 KG").
 */
export function carrierFromName(name: string): string | null {
  for (const [pattern, brand] of CARRIER_PATTERNS) {
    if (pattern.test(name)) return brand;
  }
  return null;
}

/** Logo registered for a carrier brand, if we happen to have one. */
function logoForCarrier(carrier: string): string | null {
  const key = carrier.toLowerCase().replace(/\s+/g, "");
  return COURIER_BRANDS[key]?.logoUrl || null;
}

/** True when the caller is an admin/superadmin panel rather than a seller. */
function isPrivileged(req: Request): boolean {
  return PRIVILEGED_ROLES.has(req.userRole ?? "user");
}

/** Strips aggregator identity from one priced row. */
function sanitize<T extends PricedCourier>(courier: T): T {
  const {
    serviceProviderId: _providerId,
    serviceProvider: _provider,
    serviceProviderDisplayName: _providerName,
    ...rest
  } = courier;
  const slug = courier.serviceProvider ?? "";

  const carrier = carrierFromName(courier.name);
  const aggregatorLogo = COURIER_BRANDS[slug]?.logoUrl;
  // Availability falls back to the account's brand logo when the courier has
  // none of its own — for an aggregator that logo is the giveaway, so replace
  // it with the carrier's (or nothing).
  const logo =
    courier.logo && courier.logo === aggregatorLogo
      ? (carrier ? logoForCarrier(carrier) : null)
      : (courier.logo ?? null);

  return {
    ...rest,
    logo,
  } as unknown as T;
}

/**
 * Returns the rows as a seller may see them. Admin/superadmin callers get the
 * list back unchanged.
 */
export function forSellerEyes<T extends PricedCourier>(couriers: T[], req: Request): T[] {
  if (isPrivileged(req)) return couriers;
  return couriers.map(sanitize);
}

/* ────────────────────────────────────────────────────────────────────────────
 * Order-side labels
 *
 * An order row stores `courierId` plus `serviceProvider` (the integration slug
 * that booked it). Anything a seller reads — order lists, wallet ledger meta,
 * labels — must show `couriers.name`, never the slug.
 * ──────────────────────────────────────────────────────────────────────────── */

/** Resolves `couriers.name` for many ids in one query. Unknown ids are absent. */
export async function getSellerCourierNames(
  courierIds: Array<string | null | undefined>,
): Promise<Map<string, string>> {
  const ids = [...new Set(courierIds.filter((id): id is string => !!id))];
  const byId = new Map<string, string>();
  if (ids.length === 0) return byId;

  const rows = await db
    .select({ id: couriers.id, name: couriers.name })
    .from(couriers)
    .where(inArray(couriers.id, ids));
  for (const r of rows) byId.set(r.id, r.name);
  return byId;
}

/**
 * Seller-facing courier label for a single order. Null when the order has no
 * courier yet (draft) or the courier row is gone — callers render a neutral
 * placeholder rather than falling back to the provider slug.
 */
export async function getSellerCourierLabel(order: {
  courierId?: string | null;
}): Promise<string | null> {
  if (!order.courierId) return null;
  const names = await getSellerCourierNames([order.courierId]);
  return names.get(order.courierId) ?? null;
}
