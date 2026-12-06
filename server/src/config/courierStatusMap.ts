// Inlined types so this config doesn't depend on legacy Mongoose model files.
type OrderStatus =
  | "created"
  | "processing"
  | "booked"
  | "pickup_initiated"
  | "shipped"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "ndr"
  | "rto_initiated"
  | "rto_in_transit"
  | "rto_delivered"
  | "cancelled"
  | "lost";

type WebhookEventType =
  | "order.created"
  | "order.booked"
  | "order.pickup_initiated"
  | "order.shipped"
  | "order.in_transit"
  | "order.out_for_delivery"
  | "order.delivered"
  | "order.ndr"
  | "order.rto_initiated"
  | "order.rto_in_transit"
  | "order.rto_delivered"
  | "order.cancelled"
  | "order.lost";

/**
 * Maps courier-specific status strings/codes → our internal OrderStatus.
 * Each courier has different status naming, so we normalize here.
 *
 * Usage: courierStatusMap[providerSlug][courierStatusString] → OrderStatus | undefined
 */
export const courierStatusMap: Record<string, Record<string, OrderStatus>> = {
  flexiworld: {
    booked: "booked", manifested: "booked", "pending pickup": "pickup_initiated",
    "picked up": "shipped", "in transit": "in_transit", "out for delivery": "out_for_delivery",
    delivered: "delivered", cancelled: "cancelled", canceled: "cancelled", lost: "lost",
    ndr: "ndr", "rto initiated": "rto_initiated", "rto in transit": "rto_in_transit",
    "rto delivered": "rto_delivered",
  },
  // ─── Delhivery ──────────────────────────────────────────────
  // Delhivery's webhook pushes BOTH a StatusType code (UD, DL, RT, PP, PU, CN)
  // AND a Status string. The same Status string means different things based on
  // StatusType — e.g. "In Transit" with UD = forward in-transit, but with RT =
  // forward shipment converted to return (RTO initiated). So we key by the
  // composite "StatusType:Status" first, then fall back to the bare Status.
  //
  // Reference: https://one.delhivery.com/developer-portal/document/b2c/detail/webhook_functionality
  //
  // StatusType codes:
  //   UD = Forward, in transit / undelivered states
  //   DL = Delivered (terminal — either delivered or RTO'd to origin)
  //   RT = Return leg (forward shipment converted into return)
  //   PP = Pickup pending (reverse pickup — request lifecycle)
  //   PU = Pickup in transit (reverse pickup — physical leg)
  //   CN = Cancelled (reverse pickup cancellation)
  delhivery: {
    // ── Forward shipment (UD / DL) ─────────────────────────────
    "UD:Manifested": "booked",
    "UD:Not Picked": "booked",
    "UD:In Transit": "in_transit",
    "UD:Pending": "in_transit",            // reached destination city, awaiting OFD
    "UD:Dispatched": "out_for_delivery",
    "DL:Delivered": "delivered",

    // ── Forward → Return (RT) ──────────────────────────────────
    // The forward shipment was undelivered and is being returned to origin.
    "RT:In Transit": "rto_initiated",      // conversion event — RTO has started
    "RT:Pending": "rto_in_transit",        // reached DC near origin
    "RT:Dispatched": "rto_in_transit",     // dispatched for delivery to seller
    "DL:RTO": "rto_delivered",             // returned to origin (terminal)

    // ── Reverse pickup request (PP) ────────────────────────────
    // Reverse pickup = collecting from end customer, delivering to client.
    "PP:Open": "created",
    "PP:Scheduled": "booked",
    "PP:Dispatched": "pickup_initiated",   // FE out to collect from customer

    // ── Reverse pickup in transit (PU) ─────────────────────────
    "PU:In Transit": "in_transit",
    "PU:Pending": "in_transit",
    "PU:Dispatched": "out_for_delivery",   // dispatched to client warehouse
    "DL:DTO": "delivered",                 // delivered to client (terminal)

    // ── Cancellations (CN) ─────────────────────────────────────
    "CN:Canceled": "cancelled",
    "CN:Cancelled": "cancelled",
    "CN:Closed": "cancelled",

    // ── Bare-status fallbacks (when StatusType is missing or for legacy keys) ──
    // These only fire if the composite lookup misses. Kept for safety.
    Manifested: "booked",
    Delivered: "delivered",
    Cancelled: "cancelled",
    LOST: "lost",
    Lost: "lost",
    // NDR is detected via remark keyword matching, not a single status.
  },

  // ─── Delhivery B2B (LTL) ─────────────────────────────────────
  // Distinct from B2C — separate API, separate status taxonomy.
  // Webhook pushes uppercase status strings keyed by status type:
  //   UD = Forward undelivered/in-transit, DL = Delivered (terminal),
  //   RT = Return leg, LT = Lost
  // Reference: https://one.delhivery.com/developer-portal/document/b2b/detail/
  delhivery_b2b: {
    // ── Forward shipment ──
    MANIFESTED: "booked",
    PICKED_UP: "pickup_initiated",
    NOT_PICKED: "cancelled",
    LEFT_ORIGIN: "in_transit",
    "In Transit": "in_transit",
    REACH_DESTINATION: "in_transit",
    Pending: "in_transit",                // reached destination, awaiting OFD
    Dispatched: "out_for_delivery",
    OFD: "out_for_delivery",
    UNDEL_REATTEMPT: "ndr",
    PART_DEL: "out_for_delivery",         // partial delivery — still in flight
    DELIVERED: "delivered",
    Delivered: "delivered",

    // ── Return leg (forward shipment converted to return) ──
    RETURNED_INTRANSIT: "rto_initiated",
    RECEIVED_AT_RETURN_CENTER: "rto_in_transit",
    RETURN_OFD: "rto_in_transit",
    RETURN_DELIVERED: "rto_delivered",
    RTO: "rto_delivered",                 // forward → returned to origin (terminal)

    // ── Terminal failures ──
    LOST: "lost",
    Lost: "lost",
  },

  // ─── Xpressbees ─────────────────────────────────────────────
  // Franchise API status codes
  xpressbees: {
    "Shipment Booked": "booked",
    Manifested: "booked",
    "Picked Up": "pickup_initiated",
    "In Transit": "in_transit",
    "Reached at Destination": "in_transit",
    "Out for Delivery": "out_for_delivery",
    Delivered: "delivered",
    "Non Delivery": "ndr",
    Undelivered: "ndr",
    RTO: "rto_initiated",
    "RTO In Transit": "rto_in_transit",
    "RTO Delivered": "rto_delivered",
    Cancelled: "cancelled",
    Lost: "lost",
  },

  // ─── Xpressbees B2B ─────────────────────────────────────────
  // Tracking endpoint is shared with B2C (same /track_shipment), so the
  // status taxonomy is identical. Aliased to keep status resolution working
  // when an order's serviceProvider is "xpressbees_b2b".
  xpressbees_b2b: {
    "Shipment Booked": "booked",
    Manifested: "booked",
    "Picked Up": "pickup_initiated",
    "In Transit": "in_transit",
    "Reached at Destination": "in_transit",
    "Out for Delivery": "out_for_delivery",
    Delivered: "delivered",
    "Non Delivery": "ndr",
    Undelivered: "ndr",
    RTO: "rto_initiated",
    "RTO In Transit": "rto_in_transit",
    "RTO Delivered": "rto_delivered",
    Cancelled: "cancelled",
    Lost: "lost",
  },

  // ─── Ekart (Elite Ekart Logistics) ──────────────────────────
  // Webhook `track_updated` topic pushes a `status` string field.
  // Reference: https://app.elite.ekartlogistics.in/api/docs#operation/edit_webhook
  ekart: {
    Manifested: "booked",
    Booked: "booked",
    "Pickup Scheduled": "booked",
    "Picked Up": "pickup_initiated",
    "Pickup Done": "pickup_initiated",
    "In Transit": "in_transit",
    "Reached at Destination": "in_transit",
    "Out For Delivery": "out_for_delivery",
    "Out for Delivery": "out_for_delivery",
    Delivered: "delivered",
    "Delivered Successfully": "delivered",
    Undelivered: "ndr",
    "Delivery Attempted": "ndr",
    NDR: "ndr",
    RTO: "rto_initiated",
    "RTO Initiated": "rto_initiated",
    "RTO In Transit": "rto_in_transit",
    "RTO Out For Delivery": "rto_in_transit",
    "RTO Delivered": "rto_delivered",
    Returned: "rto_delivered",
    Cancelled: "cancelled",
    Lost: "lost",
  },

  // ─── DTDC (PX / B2C) ─────────────────────────────────────────
  // DTDC tracking response carries two status surfaces:
  //   1. `trackHeader.strStatus` — coarse header status (DELIVERED, ATTEMPTED,
  //      HELDUP, RTO, "DELIVERY PROCESS IN PROGRESS")
  //   2. `trackDetails[].strAction` — fine-grained event string per scan
  //      (Booked, Picked Up, In Transit, Out For Delivery, Delivered,
  //      Not Delivered, Heldup, Consignment Released, Consignment Has Returned,
  //      POD Dispatched, Pickup Awaited, Pickup Scheduled, Pickup Reassigned,
  //      Not Picked, etc.)
  // Both are folded into a single map; the resolver does a case-insensitive
  // lookup so "DELIVERED" and "Delivered" both hit.
  //
  // "Not Picked" maps to `cancelled` because in DTDC's flow it means the FE
  // failed pickup and the consignment is closed — a fresh booking is required
  // to retry. A regular pickup retry uses "Pickup Reassigned" instead.
  dtdc: {
    // ── Pre-pickup ──
    "Pickup Awaited": "booked",
    "Pickup Scheduled": "booked",
    "Pickup Reassigned": "booked",
    "Not Picked": "cancelled",
    "Picked Up": "pickup_initiated",

    // ── Booked / in-transit ──
    Booked: "booked",
    BOOKED: "booked",
    Dispatched: "in_transit",
    DISPATCHED: "in_transit",
    Received: "in_transit",
    RECEIVED: "in_transit",
    "In Transit": "in_transit",
    "Arrival At Airport": "in_transit",
    "Customs Cleared": "in_transit",
    "Heldup At Customs": "ndr",

    // ── Last mile ──
    "Out For Delivery": "out_for_delivery",
    "Out for Delivery": "out_for_delivery",
    "DELIVERY PROCESS IN PROGRESS": "out_for_delivery",
    Delivered: "delivered",
    DELIVERED: "delivered",
    "Not Delivered": "ndr",
    ATTEMPTED: "ndr",
    Heldup: "ndr",
    HELDUP: "ndr",
    "Consignment Released": "in_transit",
    "POD Dispatched": "delivered",

    // ── RTO leg ──
    RTO: "rto_initiated",
    "Consignment Has Returned": "rto_delivered",
  },

  // ─── Shipex ─────────────────────────────────────────────────
  // Shipex uses polling (no webhook), status from trackOrder response.
  // Shipex returns statuses in two flavours: titlecase ("Booked", "In Transit")
  // for human-readable events and SCREAMING_SNAKE_CASE ("BOOKED", "IN_TRANSIT")
  // for the master status enum. We map both to be safe — the API has been seen
  // returning either across endpoints.
  // Internal model has no "damaged" status, so DAMAGED variants map to "lost"
  // (closest terminal failure).
  shipexindia: {
    // titlecase variants
    new: "created",
    "Booked": "booked",
    "Ready To Ship": "booked",
    "Order Booked": "booked",
    Dispatched: "in_transit",
    "In Transit": "in_transit",
    "Out for Delivery": "out_for_delivery",
    Delivered: "delivered",
    Undelivered: "ndr",
    RTO: "rto_initiated",
    "RTO In Transit": "rto_in_transit",
    "RTO Delivered": "rto_delivered",
    Cancelled: "cancelled",

    // SCREAMING_SNAKE_CASE master enum (per Shipex /statuses API)
    NEW: "created",
    BOOKED: "booked",
    PICKUP_MANIFEST: "booked",
    READY_TO_SHIP: "booked",
    IN_TRANSIT: "in_transit",
    OUT_FOR_DELIVERY: "out_for_delivery",
    DELIVERED: "delivered",
    CANCELLED: "cancelled",
    LOST: "lost",
    DAMAGED: "lost",
    RTO_INITIATED: "rto_initiated",
    RTO_IN_TRANSIT: "rto_in_transit",
    RTO_DELIVERED: "rto_delivered",
    RTO_LOST: "lost",
    RTO_DAMAGED: "lost",
  },

  // ─── Shiprocket ─────────────────────────────────────────────
  // Aggregator — polled via "Track by AWB". We key on the human-readable
  // `current_status` / `sr-status-label` strings Shiprocket returns.
  shiprocket: {
    NEW: "created",
    "AWB ASSIGNED": "booked",
    "LABEL GENERATED": "booked",
    "PICKUP SCHEDULED": "booked",
    "PICKUP QUEUED": "booked",
    "MANIFEST GENERATED": "booked",
    "PICKUP GENERATED": "pickup_initiated",
    "PICKED UP": "pickup_initiated",
    "PICKUP EXCEPTION": "pickup_initiated",
    SHIPPED: "shipped",
    "IN TRANSIT": "in_transit",
    "REACHED AT DESTINATION HUB": "in_transit",
    "OUT FOR DELIVERY": "out_for_delivery",
    DELIVERED: "delivered",
    UNDELIVERED: "ndr",
    "DELIVERY DELAYED": "ndr",
    "CANCELLATION REQUESTED": "cancelled",
    CANCELED: "cancelled",
    CANCELLED: "cancelled",
    "RTO INITIATED": "rto_initiated",
    "RTO IN TRANSIT": "rto_in_transit",
    "RTO DELIVERED": "rto_delivered",
    "RTO ACKNOWLEDGED": "rto_delivered",
    LOST: "lost",
    DAMAGED: "lost",
  },

  shipmaxx: {
    created: "created",
    booked: "booked",
    SPB: "booked",
    spb: "booked",
    manifested: "booked",
    "picked up": "pickup_initiated",
    "Pickup Done": "pickup_initiated",
    picked_up: "pickup_initiated",
    shipped: "shipped",
    "in transit": "in_transit",
    "In-Transit": "in_transit",
    in_transit: "in_transit",
    "out for delivery": "out_for_delivery",
    out_for_delivery: "out_for_delivery",
    delivered: "delivered",
    undelivered: "ndr",
    ndr: "ndr",
    "rto initiated": "rto_initiated",
    rto_initiated: "rto_initiated",
    "rto in transit": "rto_in_transit",
    rto_in_transit: "rto_in_transit",
    "rto delivered": "rto_delivered",
    rto_delivered: "rto_delivered",
    cancelled: "cancelled",
    canceled: "cancelled",
    lost: "lost",

    // Stable ShipMaxx system status codes returned by branded tracking.
    SPD: "booked",
    OFP: "pickup_initiated",
    PKD: "pickup_initiated",
    INT: "in_transit",
    OFD: "out_for_delivery",
    DEL: "delivered",
    UND: "ndr",
    RTO: "rto_initiated",
    RTD: "rto_delivered",
  },

  // ─── NimbusPost ─────────────────────────────────────────────
  // Aggregator — polled via "Track Single Shipment". We key on the top-level
  // `data.status` string (see normalizeNimbuspostTracking). The normalizer
  // synthesizes "rto_delivered" from status="rto" + rto_status="delivered".
  nimbuspost: {
    pending: "created",
    booked: "booked",
    manifested: "booked",
    ready_to_ship: "booked",

    // "pending pickup" (with a space) is what NimbusPost's tracking API actually
    // returns right after booking — it is the FIRST status of every shipment.
    // It maps to pickup_initiated, not booked, because NimbusPostProvider sends
    // `request_auto_pickup: "yes"` at creation, so the pickup really is already
    // requested with the courier by the time this status appears. Showing
    // "Booked" here made our portal contradict the NimbusPost dashboard.
    "pending pickup": "pickup_initiated",
    pending_pickup: "pickup_initiated",
    pickup_pending: "pickup_initiated",
    pickup_scheduled: "pickup_initiated",
    picked_up: "pickup_initiated",
    pickup_generated: "pickup_initiated",

    shipped: "shipped",
    in_transit: "in_transit",
    "in transit": "in_transit",
    intransit: "in_transit",
    transit: "in_transit",
    out_for_delivery: "out_for_delivery",
    "out for delivery": "out_for_delivery",
    ofd: "out_for_delivery",
    delivered: "delivered",
    undelivered: "ndr",
    ndr: "ndr",
    exception: "ndr",
    cancelled: "cancelled",
    canceled: "cancelled",
    rto: "rto_initiated",
    rto_initiated: "rto_initiated",
    rto_in_transit: "rto_in_transit",
    rto_intransit: "rto_in_transit",
    rto_delivered: "rto_delivered",
    lost: "lost",
    damaged: "lost",

    // NimbusPost also stamps a short status_code on every history event
    // (documented in the Postman collection). resolveOrderStatus falls back to
    // these when the status string itself is one we don't recognise.
    PP: "pickup_initiated",   // Pending Pickup
    IT: "in_transit",         // In Transit
    EX: "ndr",                // Exception
    OFD: "out_for_delivery",  // Out For Delivery
    DL: "delivered",          // Delivered
    RT: "rto_initiated",      // RTO
    "RT-IT": "rto_in_transit",
    "RT-DL": "rto_delivered",
  },
};

/**
 * Scans that only announce a *scheduled* pickup — nothing has moved yet.
 *
 * Couriers and aggregators raise pickups per courier + pickup location + date,
 * not per shipment: the moment a seller ships one order, every other ready
 * shipment sitting at that location inherits the same "Pickup Generated" /
 * "Out For Pickup" scan. Treating those as movement flips orders the seller
 * never selected into `pickup_initiated` — notifying them, firing the merchant
 * webhook, and reporting a handover that never happened.
 *
 * So: matched here, they may only *confirm* a pickup we ourselves requested
 * (the ship/manifest action stamps `metadata.pickupRequestedAt`), never start
 * one. A genuine collection scan ("Picked Up", "In Transit", …) is deliberately
 * NOT in this list and still advances the order on its own.
 *
 * Matching is on the courier's status string only — remarks are free text and
 * routinely carry pickup wording on scans that really are movement.
 */
const PICKUP_SCHEDULING_KEYWORDS = [
  "pickup generated",
  "pickup scheduled",
  "pickup queued",
  "pickup requested",
  "pickup awaited",
  "pickup reassigned",
  "pickup exception",
  "pickup rescheduled",
  "out for pickup",
  "manifest generated",
  "manifested",
  "ready to ship",
  "readyforreceive",
  "ready for receive",
];

export function isPickupSchedulingScan(courierStatus: string): boolean {
  const status = (courierStatus || "").toLowerCase();
  // Note: "Picked Up" / "Pickup Done" match none of the keywords above, so a
  // real collection scan is never mistaken for a schedule.
  return PICKUP_SCHEDULING_KEYWORDS.some((kw) => status.includes(kw));
}

/**
 * OFD (Out for Delivery) keyword detection.
 * Some couriers embed OFD info in remarks/instructions rather than status.
 */
const OFD_KEYWORDS = [
  "out for delivery",
  "ofd",
  "dispatched for delivery",
  "out_for_delivery",
  "last mile",
  "delivery dispatched",
  "drs generated",
];

export function isOutForDelivery(status: string, remark: string): boolean {
  const combined = `${status} ${remark}`.toLowerCase();
  return OFD_KEYWORDS.some((kw) => combined.includes(kw));
}

/**
 * NDR keyword detection — for couriers that embed NDR in remarks.
 */
const NDR_KEYWORDS = [
  "undelivered",
  "ndr",
  "attempt failed",
  "door closed",
  "customer not available",
  "address incorrect",
  "refused",
  "phone unreachable",
  "cod not ready",
  "premises closed",
  "rejected",
  "not delivered",
  "delivery failed",
];

export function isNdr(status: string, remark: string): boolean {
  const combined = `${status} ${remark}`.toLowerCase();
  return NDR_KEYWORDS.some((kw) => combined.includes(kw));
}

/**
 * RTO keyword detection.
 */
const RTO_KEYWORDS = [
  "rto",
  "return to origin",
  "rto_in_transit",
  "rto initiated",
  "rto delivered",
  "returned",
];

export function isRto(status: string, remark: string): boolean {
  const combined = `${status} ${remark}`.toLowerCase();
  return RTO_KEYWORDS.some((kw) => combined.includes(kw));
}

/**
 * Map a courier status → our internal status.
 *
 * For couriers like Delhivery whose webhook sends BOTH a status code (e.g.
 * StatusType "UD"/"RT"/"DL") and a status string (e.g. "In Transit"), we look
 * up the composite key `"<statusCode>:<courierStatus>"` first so that the same
 * status string can resolve differently depending on the leg of the shipment.
 *
 * Falls back to bare status lookup, then to keyword detection for OFD/NDR/RTO.
 */
/**
 * Case-insensitive lookup against a courier's status map.
 * Couriers are inconsistent about casing — Xpressbees docs sample shows
 * lowercase ("in transit") while their portal often displays titlecase
 * ("In Transit"), and the same message can flip between them across
 * webhook vs polling responses. Matching exact-case first preserves
 * intentional distinctions (e.g. composite Delhivery keys like
 * "UD:In Transit"), then falls back to a case-insensitive sweep.
 */
function lookupStatus(
  map: Record<string, OrderStatus>,
  key: string,
): OrderStatus | undefined {
  if (map[key]) return map[key];
  const lower = key.toLowerCase();
  for (const k of Object.keys(map)) {
    if (k.toLowerCase() === lower) return map[k];
  }
  return undefined;
}

export function resolveOrderStatus(
  provider: string,
  courierStatus: string,
  remark = "",
  statusCode?: string,
): OrderStatus | null {
  const map = courierStatusMap[provider];
  if (map) {
    // 1. Composite key (statusCode:courierStatus) — required for Delhivery to
    //    distinguish forward "In Transit" from RTO "In Transit", etc.
    if (statusCode) {
      const composite = lookupStatus(map, `${statusCode}:${courierStatus}`);
      if (composite) return composite;
    }
    // 2. Bare status string
    const bare = lookupStatus(map, courierStatus);
    if (bare) return bare;

    // 3. Bare status CODE. Some couriers (NimbusPost) send a short code per
    //    event ("PP", "OFD", "RT-DL") alongside a free-text status we may not
    //    recognise. Only reached when the status string itself is unmapped, so
    //    it can't override a deliberate composite/bare-status decision.
    if (statusCode) {
      const byCode = lookupStatus(map, statusCode);
      if (byCode) return byCode;
    }
  }

  // 4. Keyword fallback
  if (isOutForDelivery(courierStatus, remark)) return "out_for_delivery";
  if (isNdr(courierStatus, remark)) return "ndr";
  if (isRto(courierStatus, remark)) return "rto_initiated";

  return null;
}

/**
 * Maps our internal OrderStatus → the webhook event type.
 */
const STATUS_TO_WEBHOOK: Partial<Record<OrderStatus, WebhookEventType>> = {
  created: "order.created",
  booked: "order.booked",
  pickup_initiated: "order.pickup_initiated",
  shipped: "order.shipped",
  in_transit: "order.in_transit",
  out_for_delivery: "order.out_for_delivery",
  delivered: "order.delivered",
  ndr: "order.ndr",
  rto_initiated: "order.rto_initiated",
  rto_in_transit: "order.rto_in_transit",
  rto_delivered: "order.rto_delivered",
  cancelled: "order.cancelled",
  lost: "order.lost",
};

export function statusToWebhookEvent(status: OrderStatus): WebhookEventType | null {
  return STATUS_TO_WEBHOOK[status] ?? null;
}
