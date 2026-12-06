export const SHIPMAXX_ACCOUNT_NUMBER = "190808267485326";

export const SHIPMAXX_COURIERS = [
  { carrierVariantId: 74, name: "Blue Dart Air 500g", mode: "air", weightSlabGrams: 500 },
  { carrierVariantId: 77, name: "Blue Dart Surface 500g", mode: "surface", weightSlabGrams: 500 },
  { carrierVariantId: 79, name: "Blue Dart Surface 2kg", mode: "surface", weightSlabGrams: 2000 },
  { carrierVariantId: 76, name: "Blue Dart Air 2kg", mode: "air", weightSlabGrams: 2000 },
] as const;

export const SHIPMAXX_COURIER_NAME_BY_ID = new Map<number, string>(
  SHIPMAXX_COURIERS.map((courier) => [courier.carrierVariantId, courier.name]),
);
