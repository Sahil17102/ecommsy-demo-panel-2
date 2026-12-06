import type { orders } from "../db/schema.js";
import { stripProviderIdentity } from "./providerPrivacy.js";

type OrderRow = typeof orders.$inferSelect;

/**
 * Convert a row from the `orders` table into the shape the existing frontend
 * (built against the old Mongo model) expects.
 *
 * The SQL schema reorganised several fields:
 *  - `rateSnapshot`     → `rate`
 *  - `paymentMode`      → `paymentType`
 *  - `declaredValue`    → `orderAmount` (Postgres numeric → JS number)
 *  - `codAmount`        → number (was a numeric string)
 *  - `items`            → `products`
 *  - `dimensions` JSONB → flat `length` / `breadth` / `height`
 *  - misc fields stashed in `metadata` (orderDate, chargeableWeight, rtoAddress,
 *    providerOrderId, preferredPickup*, B2B fields) → lifted to the top level
 *
 * `_id` is also exposed for frontends that haven't been switched to `id` yet.
 */
export interface SerializeOrderOptions {
  /**
   * Seller-facing output (the default). `serviceProvider` holds an integration
   * slug (shiprocket, nimbuspost, …) which sellers must never see, so it is
   * replaced by the courier that actually carries the parcel. Admin panels pass
   * `forSeller: false` to keep the slug.
   */
  forSeller?: boolean;
  /** `couriers.name` for this order — resolved by the caller (see sellerRates). */
  courierName?: string | null;
}

export function serializeOrder<T extends OrderRow & Record<string, unknown>>(
  row: T,
  opts: SerializeOrderOptions = {},
) {
  const { forSeller = true, courierName = null } = opts;
  const {
    rateSnapshot,
    paymentMode,
    declaredValue,
    codAmount,
    items,
    dimensions,
    metadata,
    serviceProvider,
    ...rest
  } = row;

  const dims = (dimensions ?? {}) as { length?: number; breadth?: number; height?: number };
  const meta = (metadata ?? {}) as Record<string, unknown>;

  const serialized = {
    ...rest,
    _id: row.id,
    ...(forSeller ? {} : { serviceProvider }),
    courierName,
    rate: rateSnapshot ?? null,
    paymentType: paymentMode ?? null,
    orderAmount: declaredValue == null ? 0 : Number(declaredValue),
    codAmount: codAmount == null ? 0 : Number(codAmount),
    products: items ?? [],
    length: dims.length ?? null,
    breadth: dims.breadth ?? null,
    height: dims.height ?? null,
    // Lift commonly-read metadata fields so the old frontend doesn't need to
    // know about the metadata bag. The full bag is also exposed for anything
    // that wants the rest.
    orderDate: meta.orderDate ?? null,
    chargeableWeight: meta.chargeableWeight ?? null,
    ...(forSeller ? {} : { providerOrderId: meta.providerOrderId ?? null }),
    preferredPickupDate: meta.preferredPickupDate ?? null,
    preferredPickupTime: meta.preferredPickupTime ?? null,
    rtoAddress: meta.rtoAddress ?? null,
    companyName: meta.companyName ?? null,
    companyGst: meta.companyGst ?? null,
    packages: meta.packages ?? null,
    invoices: meta.invoices ?? null,
    chargesBreakdown: meta.chargesBreakdown ?? null,
    metadata: forSeller ? stripProviderIdentity(meta) : meta,
  };

  return forSeller ? stripProviderIdentity(serialized) : serialized;
}

export type SerializedOrder = ReturnType<typeof serializeOrder>;
