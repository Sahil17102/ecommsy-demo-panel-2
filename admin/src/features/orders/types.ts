import type { Pagination } from "../service-providers/types";

/**
 * A delivery address. Every field is optional: a draft is stored with whatever
 * the seller had typed when it was saved, so a half-filled address is a normal
 * value here, not a broken one.
 */
export interface OrderAddress {
  contactName?: string;
  phone?: string;
  email?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  country?: string;
  pincode?: string;
}

export interface OrderProduct {
  name: string;
  /** Seller's stock-keeping code — shown on the label, manifest and invoice. */
  sku?: string;
  unitPrice: number;
  quantity: number;
  hsn?: string;
  taxRate?: number;
}

export interface OrderRate {
  forward: number;
  rto: number;
  codCharges: number;
  otherCharges: number;
  freightCharge: number;
  totalCharge: number;
  zone: string;
}

export interface OrderUser {
  id: string;
  name?: string;
  email?: string;
  phone?: string;
  businessName?: string;
}

export interface OrderCourier {
  id: string;
  name: string;
  serviceProvider: string;
  courierType?: string | null;
  logo?: string | null;
}

// Generic expand-key types. A field is only present when the caller passed
// `expand=<key>` on the request — keep them optional everywhere.
export type ExpandableOrderRelation = "user" | "courier" | "pickupAddress";

/**
 * A row as the admin API returns it.
 *
 * Everything a seller fills in during the create-order flow is nullable: a
 * draft is saved mid-flow, so it can reach the admin with no courier, no rate
 * snapshot, no AWB and not even a delivery address, and `serializeOrder` passes
 * those nulls straight through. Keep them nullable here — that is what forces
 * every cell to render a fallback instead of throwing and blanking the page.
 */
export interface OrderListItem {
  id: string;
  userId: string;
  courierId: string | null;
  pickupAddressId: string | null;
  orderId: string;
  /**
   * Stored lowercase ("b2b" / "b2c") — `orders.order_type` is written through
   * `.toLowerCase()` on every path. Compare with {@link isB2b}, never `=== "B2B"`.
   */
  orderType: string;
  paymentType: "prepaid" | "cod" | null;
  status: OrderStatus;
  /** Internal aggregator identity is intentionally omitted by order APIs. */
  serviceProvider?: string | null;
  /** Actual courier/service selected for this parcel. */
  courierName: string | null;
  awb: string | null;
  deliveryAddress: OrderAddress | null;
  weight: number | null;
  chargeableWeight: number | null;
  /** Dimensions in cm. Absent until the seller fills in the parcel size. */
  length: number | null;
  breadth: number | null;
  height: number | null;
  /** A draft can be saved before any line item is entered. */
  products: OrderProduct[] | null;
  /** The seller's own labels on the order. */
  tags?: string[] | null;
  orderAmount: number;
  codAmount: number;
  rate: OrderRate | null;
  createdAt: string;
  /** Queue work in flight right now, if any. */
  activeJob?: ActiveJob | null;

  // Populated only when the request included the matching `expand=` key.
  user?: OrderUser | null;
  courier?: OrderCourier | null;
  pickupAddress?: PickupAddressDetail | null;
}

/** Live background-queue work on an order (booking, retry, pickup, cancel). */
export interface ActiveJob {
  type: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  batchId: string | null;
  nextRunAt: string;
  lastError: string | null;
}

export type OrderStatus =
  | "draft"
  | "queued"
  /** Booking was attempted and gave up — see metadata.failure. */
  | "failed"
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

export interface OrderStats {
  total: number;
  draft: number;
  queued: number;
  /** Orders with queue work in flight of any kind — the Processing tab count. */
  in_queue: number;
  failed: number;
  created: number;
  processing: number;
  booked: number;
  pickup_initiated: number;
  shipped: number;
  in_transit: number;
  out_for_delivery: number;
  delivered: number;
  ndr: number;
  rto_initiated: number;
  rto_in_transit: number;
  rto_delivered: number;
  cancelled: number;
  lost: number;
  totalRevenue: number;
}

// ── Tracking & NDR/RTO types ──

export interface TrackingEvent {
  id: string;
  orderId: string;
  awb: string;
  statusCode: string;
  statusText: string;
  location?: string;
  remarks?: string;
  source: "webhook" | "admin" | "system" | "polling";
  courierEventCode?: string;
  eventTimestamp?: string;
  createdAt: string;
}

export interface NdrEventItem {
  id: string;
  orderId: string;
  awb: string;
  status: string;
  reason: string;
  remarks?: string;
  nextAction?: "reattempt" | "rto" | "reschedule";
  location?: string;
  attemptDate?: string;
  attemptCount: number;
  actionTaken?: string;
  actionTakenAt?: string;
  source: string;
  createdAt: string;
}

export interface RtoEventItem {
  id: string;
  orderId: string;
  awb: string;
  status: string;
  phase: "initiated" | "in_transit" | "delivered";
  reason?: string;
  remarks?: string;
  rtoCharges?: number;
  source: string;
  createdAt: string;
}

export interface ListOrdersResponse {
  orders: OrderListItem[];
  pagination: Pagination;
  stats: OrderStats;
}

// ── Single order detail ──

export interface PickupAddressDetail {
  id: string;
  nickname: string;
  contactName: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  pincode: string;
}

export interface OrderPackage {
  boxId: string;
  quantity?: number;
  weight: number;
  length: number;
  breadth: number;
  height: number;
}

export interface OrderDetail extends OrderListItem {
  orderDate: string | null;
  length: number | null;
  breadth: number | null;
  height: number | null;
  shippedAt?: string;
  deliveredAt?: string;
  cancelledAt?: string;
  updatedAt: string;
  // NDR/RTO fields
  ndrReason?: string;
  ndrAttemptedAt?: string;
  ndrNextAction?: string;
  rtoStatus?: "not_started" | "initiated" | "in_transit" | "delivered";
  rtoBilled?: boolean;
  rtoRemarks?: string;
  rtoReturnedAt?: string;
  rtoCharges?: number;
  codCollected?: boolean;
  codCollectedAmount?: number;
  pickupRequestedAt?: string;
  manifestUrl?: string;
  // B2B
  packages?: OrderPackage[];
}

export interface GetOrderDetailResponse {
  order: OrderDetail;
}
