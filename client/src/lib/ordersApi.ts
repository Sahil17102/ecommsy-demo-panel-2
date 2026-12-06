import { api } from "./api";
import { downloadBlob } from "./utils";
import type { Order, CreateOrderPayload, TrackingEvent, OrderRate, OrderLogsResponse } from "./ordersTypes";
import type { AvailableCourier } from "./ratesApi";

// Re-export types for backward compatibility
export type { Order, OrderStatus, OrderAddress, OrderProduct, OrderRate, CreateOrderPayload, TrackingEvent } from "./ordersTypes";
export type {
  ActiveJob,
  OrderFailure,
  OrderJourneyEntry,
  OrderAttemptLog,
  OrderJobLog,
  OrderLogsResponse,
} from "./ordersTypes";

export interface OrderStats {
  total: number;
  draft: number;
  queued: number;
  /**
   * Orders with queue work in flight of ANY kind (book / retry / pickup /
   * cancel) — what the Processing tab counts. Wider than `queued`, which is
   * only the status a pending booking sets.
   */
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

export interface OrderListParams {
  search?: string;
  status?: string;
  /** Processing tab: only orders with queue work in flight. */
  inQueue?: boolean;
  orderType?: string;
  paymentType?: string;
  /** Comma-separated `couriers.id` list. */
  courierId?: string;
  /** Comma-separated seller tags; an order matches if it carries any of them. */
  tag?: string;
  /** Substring match against the order's line-item names / SKUs / HSNs. */
  item?: string;
  /** Order-date window, inclusive, as YYYY-MM-DD. */
  dateFrom?: string;
  dateTo?: string;
  /** Weight window in GRAMS. */
  weightMin?: number;
  weightMax?: number;
  page?: number;
  limit?: number;
  sortField?: string;
  sortOrder?: "asc" | "desc";
}

/**
 * Choices behind the Courier and Tag filters — built server-side from every
 * order the seller has, not just the page on screen.
 */
export interface OrderFilterOptions {
  couriers: Array<{ id: string; name: string }>;
  tags: string[];
}

export interface BulkCreateRowResult {
  rowNumber: number;
  orderId: string;
  /** True when a draft was created and queued for background booking. */
  success: boolean;
  draftId?: string;
  error?: string;
}

// A bulk upload just validates and SAVES DRAFTS — no courier, nothing booked, no
// wallet touched. The seller picks couriers and ships them later.
export interface BulkCreateResponse {
  success: boolean;
  total: number;
  /** Drafts created. */
  draftCount: number;
  /** Rows that couldn't be saved even as a draft (e.g. duplicate order ID). */
  failedCount: number;
  results: BulkCreateRowResult[];
}

/** Courier options for one draft, keyed by order id (not array position). */
export interface DraftRateResult {
  orderId: string;
  couriers: AvailableCourier[];
  error?: string;
}

/** One draft + the courier the seller picked for it, sent to /orders/ship-drafts. */
export interface ShipDraftItem {
  orderId: string;
  courierId: string;
  chargeableWeight: number;
  rate: OrderRate;
}

export interface ShipDraftsResponse {
  success: boolean;
  batchId: string;
  total: number;
  queued: number;
  failedCount: number;
  results: Array<{ orderId: string; success: boolean; error?: string }>;
}

// A draft can be saved mid-flow, so every field except order identity is optional.
export type DraftOrderPayload = Partial<CreateOrderPayload> & {
  orderId: string;
  orderType: "B2B" | "B2C";
};

export type RtoRiskLevel = "none" | "low" | "medium" | "high";

export interface RtoRiskResult {
  riskLevel: RtoRiskLevel;
  totalOrders: number;
  rtoOrders: number;
  rtoRate: number; // 0..1
  lastRtoAt: string | null;
  reasons: string[];
}

export interface RtoRiskInput {
  phone?: string;
  pincode?: string;
  email?: string;
}

export interface OrderListResponse {
  orders: Order[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  stats: OrderStats;
  filters?: OrderFilterOptions;
}

export const ordersApi = {
  create: async (data: CreateOrderPayload): Promise<Order> => {
    const { data: result } = await api.post("/orders", data);
    return result.order as Order;
  },

  getAll: async (params?: OrderListParams): Promise<OrderListResponse> => {
    const { data } = await api.get("/orders", { params });
    return data as OrderListResponse;
  },

  // ── Drafts ──

  saveDraft: async (data: DraftOrderPayload): Promise<Order> => {
    const { data: result } = await api.post("/orders/draft", data);
    return result.order as Order;
  },

  /** Edit an existing draft (stays a draft). */
  updateDraft: async (id: string, data: DraftOrderPayload): Promise<Order> => {
    const { data: result } = await api.patch(`/orders/${id}/draft`, data);
    return result.order as Order;
  },

  /** Book a single draft immediately (synchronous). */
  bookDraft: async (id: string): Promise<Order> => {
    const { data } = await api.post(`/orders/${id}/book`);
    return data.order as Order;
  },

  /** Queue many drafts for asynchronous booking by the background worker. */
  bookDrafts: async (orderIds: string[]): Promise<{ queued: number; skipped: number }> => {
    const { data } = await api.post("/orders/book-drafts", { orderIds });
    return data as { queued: number; skipped: number };
  },

  /**
   * Courier options for the given drafts. Sends ONLY order ids — the server
   * resolves pickup/destination/weight from each order, so the browser can't
   * send a stale or empty origin.
   */
  draftRates: async (orderIds: string[]): Promise<DraftRateResult[]> => {
    const { data } = await api.post("/orders/draft-rates", { orderIds }, { timeout: 120_000 });
    return (data.results ?? []) as DraftRateResult[];
  },

  /** Ship drafts with the couriers the seller chose (assign + queue booking). */
  shipDrafts: async (items: ShipDraftItem[]): Promise<ShipDraftsResponse> => {
    const { data } = await api.post("/orders/ship-drafts", { items }, { timeout: 120_000 });
    return data as ShipDraftsResponse;
  },

  /** Re-queue orders whose booking failed. Each retry is its own batch. */
  retryFailed: async (orderIds: string[]): Promise<{ batchId: string; queued: number; skipped: number }> => {
    const { data } = await api.post("/orders/retry-failed", { orderIds });
    return data as { batchId: string; queued: number; skipped: number };
  },

  /**
   * The full booking journey for one order — every queue attempt with the
   * courier request/response captured at the time. Powers the failure drawer.
   */
  getLogs: async (id: string): Promise<OrderLogsResponse> => {
    const { data } = await api.get(`/orders/${id}/logs`);
    return data as OrderLogsResponse;
  },

  /** Queue many orders for cancellation. */
  bulkCancel: async (orderIds: string[]): Promise<{ queued: number; skipped: number }> => {
    const { data } = await api.post("/orders/bulk-cancel", { orderIds });
    return data as { queued: number; skipped: number };
  },

  deleteDraft: async (id: string): Promise<void> => {
    await api.delete(`/orders/${id}`);
  },

  getById: async (id: string): Promise<Order> => {
    const { data } = await api.get(`/orders/${id}`);
    return data.order as Order;
  },

  downloadLabel: async (id: string, awb: string, format: "thermal" | "a4" = "thermal"): Promise<void> => {
    const { data } = await api.get(`/orders/${id}/label`, { params: { format }, responseType: "blob" });
    downloadBlob(data, `label-${awb}-${format}.pdf`);
  },

  downloadInvoice: async (id: string, orderId: string): Promise<void> => {
    const { data } = await api.get(`/orders/${id}/invoice`, { responseType: "blob" });
    downloadBlob(data, `invoice-${orderId}.pdf`);
  },

  /**
   * Manifest for a single shipment — the same courier-wise sheet the bulk
   * download produces, holding just this one order. Shares the bulk endpoint;
   * only the file name differs, so the seller can tell the two apart on disk.
   */
  downloadOrderManifest: async (id: string, orderId: string): Promise<void> => {
    const { data } = await api.post("/orders/manifest", { orderIds: [id] }, { responseType: "blob" });
    downloadBlob(data, `manifest-${orderId}.pdf`);
  },

  // ── Bulk documents ──
  // Each returns ONE pdf holding every selected order's document, a page each,
  // so a seller prints a stack in a single trip to the printer.

  downloadBulkLabels: async (orderIds: string[], format: "thermal" | "a4" = "thermal"): Promise<{ count: number; skipped: string[] }> => {
    const response = await api.post("/orders/documents/labels", { orderIds, format }, { responseType: "blob", timeout: 180_000 });
    const count = Number(response.headers["x-label-count"] ?? orderIds.length);
    const skipped = String(response.headers["x-skipped-orders"] ?? "").split(",").filter(Boolean);
    downloadBlob(response.data, `labels-${format}-${count}.pdf`);
    return { count, skipped };
  },

  downloadBulkInvoices: async (orderIds: string[]): Promise<{ count: number }> => {
    const response = await api.post("/orders/documents/invoices", { orderIds }, { responseType: "blob", timeout: 180_000 });
    const count = Number(response.headers["x-invoice-count"] ?? orderIds.length);
    downloadBlob(response.data, `invoices-${count}.pdf`);
    return { count };
  },

  /** One manifest sheet per courier, batched into a single document. */
  downloadManifest: async (orderIds: string[]): Promise<void> => {
    const { data } = await api.post("/orders/manifest", { orderIds }, { responseType: "blob", timeout: 180_000 });
    downloadBlob(data, `manifest-${orderIds.length}-shipments.pdf`);
  },

  // ── Seller tags ──

  setOrderTags: async (id: string, tags: string[]): Promise<string[]> => {
    const { data } = await api.patch(`/orders/${id}/tags`, { tags });
    return data.tags as string[];
  },

  tagOrders: async (orderIds: string[], change: { add?: string[]; remove?: string[] }): Promise<number> => {
    const { data } = await api.post("/orders/tags", { orderIds, ...change });
    return data.updated as number;
  },

  // ── New lifecycle APIs ──

  manifestOrders: async (orderIds: string[]): Promise<{ ordersProcessed: number; errors: Array<{ awb: string; error: string }> }> => {
    const { data } = await api.post("/orders/manifest-orders", { orderIds });
    return data;
  },

  // ── RTO risk (advisory, non-blocking) ──

  riskCheck: async (input: RtoRiskInput): Promise<RtoRiskResult> => {
    const { data } = await api.post("/orders/risk-check", input);
    return data.risk as RtoRiskResult;
  },

  riskCheckBulk: async (customers: RtoRiskInput[]): Promise<RtoRiskResult[]> => {
    const { data } = await api.post("/orders/risk-check-bulk", { customers });
    return data.results as RtoRiskResult[];
  },

  // ── Bulk B2C ──

  // Bulk upload saves DRAFTS (no courier). Payloads are partial — courier/rate
  // are chosen later at ship time.
  bulkCreate: async (orders: DraftOrderPayload[]): Promise<BulkCreateResponse> => {
    const { data } = await api.post("/orders/bulk-create", { orders }, { timeout: 180_000 });
    return data as BulkCreateResponse;
  },

  bulkCreateB2B: async (orders: DraftOrderPayload[]): Promise<BulkCreateResponse> => {
    const { data } = await api.post("/orders/bulk-create-b2b", { orders }, { timeout: 180_000 });
    return data as BulkCreateResponse;
  },

  bulkManifest: async (orderIds: string[]): Promise<{ queued: number; skipped: number }> => {
    const { data } = await api.post("/orders/bulk-manifest", { orderIds });
    return data as { queued: number; skipped: number };
  },

  downloadBulkTemplate: async (): Promise<void> => {
    const { data } = await api.get("/orders/bulk-template", { responseType: "blob" });
    downloadBlob(data, "b2c-bulk-upload-template.csv");
  },

  cancelOrder: async (id: string, reason?: string): Promise<Order> => {
    const { data } = await api.post(`/orders/${id}/cancel`, { reason });
    return data.order as Order;
  },

  /**
   * Release the AWB but keep the order — it returns to New Orders, unpriced,
   * ready for a different courier. The freight is refunded to the wallet.
   */
  unassignAwb: async (id: string, reason?: string): Promise<Order> => {
    const { data } = await api.post(`/orders/${id}/unassign-awb`, { reason });
    return data.order as Order;
  },

  getTracking: async (id: string): Promise<TrackingEvent[]> => {
    const { data } = await api.get(`/orders/${id}/tracking`);
    return data as TrackingEvent[];
  },

  // ── NDR ──

  listNdr: async (params?: { page?: number; limit?: number; search?: string; sortField?: string; sortOrder?: string }): Promise<{ orders: Order[]; total: number }> => {
    const { data } = await api.get("/orders/ndr/list", { params });
    return data;
  },

  takeNdrAction: async (id: string, payload: { action: "reattempt" | "rto" | "reschedule"; remarks?: string }): Promise<void> => {
    await api.post(`/orders/${id}/ndr-action`, payload);
  },

  // ── RTO ──

  listRto: async (params?: { page?: number; limit?: number; search?: string; rtoPhase?: string; sortField?: string; sortOrder?: string }): Promise<{ orders: Order[]; total: number }> => {
    const { data } = await api.get("/orders/rto/list", { params });
    return data;
  },
};
