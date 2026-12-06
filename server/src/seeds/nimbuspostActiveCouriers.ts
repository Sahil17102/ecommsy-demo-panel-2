/**
 * Couriers that are ACTIVE on the NimbusPost account (portal → Settings →
 * Courier Management), as of 2026-07-25.
 *
 * NimbusPost's courier list API (`GET /api/couriers`) returns its full ~66-entry
 * catalogue with no flag saying which entries the account can actually book —
 * the portal shows only these 23. Booking a courier the account isn't live on
 * is rejected with "<Courier>(<id>): Unable to calculate freight", which reaches
 * the seller as a failed booking on a courier that looked available.
 *
 * Keep this in sync whenever couriers are switched on/off in the NimbusPost
 * portal, then run `npm run sync:nimbuspost-courier-status`.
 *
 * Lives in its own module so it can be imported without triggering the seed
 * script's side effects.
 */
export const NIMBUSPOST_ACTIVE_COURIERS: string[] = [
  "Amazon 250",
  "Amazon 250_Stressed",
  "Amazon 500 g",
  "Amazon 500_Stressed",
  "Bluedart Brand",
  "Bluedart Surface 1Kg",
  "DTDC Surface",
  "DTDC Surface 1 K.G",
  "DTDC Surface 1 K.G_Stressed",
  "Delhivery Brand 1 KG",
  "Delhivery Brand 1 KG_Stressed",
  "Delhivery WH SFC 500 GM_Stressed",
  "Delhivery WH SFC 500gm",
  "E-kart 1 kg",
  "E-kart 1 kg_Stressed",
  "E-kart 2 kg",
  "Ekart CDM 500 Gms",
  "Shadowfax DS 1KG",
  "Shadowfax DS 500Gm",
  "XB DS 500_Stressed",
  "XB DS 500g",
  "XB Direct 1 kg",
  "XB Direct 1 kg_Stressed",
];

/** Case-insensitive membership test against the active list. */
export const NIMBUSPOST_ACTIVE_LOOKUP = new Set(
  NIMBUSPOST_ACTIVE_COURIERS.map((n) => n.trim().toLowerCase()),
);
