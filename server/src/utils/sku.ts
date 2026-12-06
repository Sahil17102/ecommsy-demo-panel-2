/**
 * Resolve the SKU to send to a courier for one line item.
 *
 * Sellers may leave the SKU blank — plenty of them ship one-off items — but
 * most courier APIs treat `sku` as a required, non-empty string on each order
 * item and reject the whole booking when it is missing. Before the SKU field
 * existed, providers papered over this by sending the product NAME (or the HSN)
 * in the SKU slot, which is why a courier's own dashboard shows "Cotton Kurta
 * (Blue, M)" where the seller expects "KRT-BLU-M".
 *
 * So: the seller's SKU when there is one, the product name when there isn't,
 * and a positional `SKU-n` only when both are blank. Trimmed and length-capped
 * because several couriers cap the field (Xpressbees at 50, Shiprocket at 100)
 * and truncate silently rather than erroring.
 *
 * @param product   line item off `CreateOrderInput["products"]`
 * @param index     zero-based position, used only for the last-resort fallback
 * @param maxLength courier's own cap, if it is tighter than ours
 */
export function resolveSku(
  product: { sku?: string | null; name?: string | null },
  index: number,
  maxLength = 64,
): string {
  const sku = (product.sku ?? "").trim();
  const name = (product.name ?? "").trim();
  return (sku || name || `SKU-${index + 1}`).slice(0, maxLength);
}
