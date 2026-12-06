export type OrderStatus =
  | "draft"
  | "queued"
  /** Booking was attempted and gave up — see metadata.failure for the reason. */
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

export interface OrderAddress {
  contactName: string;
  phone: string;
  email?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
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

export interface Order {
  id: string;
  userId: string;
  orderId: string;
  orderType: "B2B" | "B2C";
  /** Null on a draft saved before the payment mode was chosen. */
  paymentType: "prepaid" | "cod" | null;
  status: OrderStatus;
  // ── Everything below is NULLABLE on a draft ──
  // A draft is saved mid-flow (see server buildDraftValues): no courier picked
  // yet means no rate snapshot, no AWB, and possibly no delivery address,
  // products, weight or dimensions. The API serialises those as `null`, so any
  // screen that can show a draft must guard them.
  courierId: string | null;
  /** Admin-only integration slug; omitted from seller/Open API responses. */
  serviceProvider?: string | null;
  /** Actual courier name (e.g. "Blue Dart Surface"), resolved from courierId. */
  courierName?: string | null;
  awb: string | null;
  pickupAddressId: string | null;
  deliveryAddress: OrderAddress | null;
  rtoAddress?: OrderAddress;
  weight: number | null;
  length: number | null;
  breadth: number | null;
  height: number | null;
  chargeableWeight: number | null;
  products: OrderProduct[] | null;
  orderAmount: number;
  codAmount: number;
  rate: OrderRate | null;
  labelUrl?: string;
  invoiceUrl?: string;
  manifestUrl?: string;
  shippedAt?: string;
  deliveredAt?: string;
  cancelledAt?: string;
  pickupRequestedAt?: string;
  ndrReason?: string;
  ndrAttemptedAt?: string;
  rtoStatus?: string;
  rtoReturnedAt?: string;
  /** Seller's own labels. Filterable on the orders list; nothing else reads them. */
  tags?: string[];
  createdAt: string;
  updatedAt: string;
  /** Queue work in flight right now (booking, retry, pickup, cancel), if any. */
  activeJob?: ActiveJob | null;
  /**
   * Server metadata bag. Carries `batchId` (which bulk action queued this order)
   * and, once a booking gives up, `failure` — the reason shown in the Failed tab.
   */
  metadata?: {
    batchId?: string | null;
    draftError?: string;
    failure?: OrderFailure;
    [key: string]: unknown;
  };
  // ── B2B-specific fields ──
  companyName?: string;
  companyGst?: string;
  packages?: OrderPackage[];
  invoices?: OrderInvoice[];
  chargesBreakdown?: ChargesBreakdown;
}

/**
 * Work the background queue currently has in flight for an order. Present on an
 * order regardless of its status: booking a draft flips the status to "queued",
 * but a pickup request or a cancellation leaves the status alone — this is the
 * only signal that something is happening.
 */
export interface ActiveJob {
  /** "book" (includes retries) | "manifest" (pickup) | "cancel". */
  type: string;
  /** "pending" (waiting / backing off) | "processing" (running now). */
  status: string;
  attempts: number;
  maxAttempts: number;
  batchId: string | null;
  nextRunAt: string;
  /** Error from the previous attempt, when this is a retry. */
  lastError: string | null;
}

/** Why a booking gave up — written by the queue worker onto the order. */
export interface OrderFailure {
  error: string | null;
  /** The bulk action this order was part of. */
  batchId: string | null;
  jobId: string | null;
  attempts: number | null;
  failedAt: string | null;
  /** Journey step that was in flight when it broke, e.g. "provider.rejected". */
  stage: string | null;
}

/** One step of the developer journey trail captured during a booking attempt. */
export interface OrderJourneyEntry {
  at: string;
  /** Milliseconds since the attempt started. */
  t: number;
  level: "info" | "warn" | "error";
  step: string;
  message: string;
  data?: unknown;
  durationMs?: number;
}

/** One recorded attempt at booking/shipping/cancelling an order. */
export interface OrderAttemptLog {
  attempt: number;
  batchId: string | null;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  outcome: "success" | "retry" | "failed" | "skipped";
  error?: string;
  errorName?: string;
  errorStack?: string;
  entries: OrderJourneyEntry[];
}

export interface OrderJobLog {
  id: string;
  type: string;
  status: string;
  batchId: string | null;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  lastErrorAt: string | null;
  failedAt: string | null;
  nextRunAt: string;
  createdAt: string;
  updatedAt: string;
  /** Newest attempt first. */
  logs: OrderAttemptLog[];
}

export interface OrderLogsResponse {
  order: {
    id: string;
    orderId: string;
    status: string;
    courierId: string | null;
    serviceProvider: string | null;
    createdAt: string;
    updatedAt: string;
  };
  failure: OrderFailure | null;
  jobs: OrderJobLog[];
}

export interface TrackingEvent {
  id: string;
  orderId: string;
  awb: string;
  statusCode: string;
  statusText: string;
  location?: string;
  remarks?: string;
  source: string;
  eventTimestamp?: string;
  createdAt: string;
}

export interface OrderPackage {
  boxId: string;
  quantity?: number; // number of identical boxes; defaults to 1
  weight: number; // kg per box
  length: number; // cm
  breadth: number; // cm
  height: number; // cm
}

export interface OrderInvoice {
  invoiceNumber: string;
  invoiceDate: string;
  invoiceValue: number;
  ebn?: string;
  ebnExpiry?: string; // YYYY-MM-DD
  fileUrl?: string;
}

export interface ChargesBreakdown {
  baseFreight: number;
  overheads: Array<{
    code: string;
    name: string;
    type: string;
    amount: number;
  }>;
  total: number;
}

export interface CreateOrderPayload {
  orderId: string;
  orderDate: string;
  orderType: "B2B" | "B2C";
  paymentType: "prepaid" | "cod";

  // Delivery
  buyerName: string;
  buyerPhone: string;
  buyerEmail?: string;
  address: string;
  address2?: string;
  city: string;
  state: string;
  pincode: string;

  // Package
  weight: number;
  length: number;
  breadth: number;
  height: number;
  chargeableWeight: number;

  // Products & value
  products: OrderProduct[];
  orderAmount: number;
  codAmount: number;
  discount?: number;

  // Courier & pickup
  courierId: string;
  pickupAddressId: string;
  preferredPickupDate: string;
  preferredPickupTime?: string;

  // Rate snapshot
  rate: OrderRate;

  // ── B2B-specific fields ──
  companyName?: string;
  companyGst?: string;
  packages?: OrderPackage[];
  invoices?: OrderInvoice[];
  chargesBreakdown?: ChargesBreakdown;
}
