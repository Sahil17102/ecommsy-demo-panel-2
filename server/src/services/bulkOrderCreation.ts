import { saveDraftOrder, setDraftCourier, type CreateOrderInput } from "./orderCreation.js";
import { enqueueDraftBookings, kickBookingQueue, newBatchId } from "./bookingQueue.js";
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";
import { notifyAsync } from "./notificationService.js";

const TAG = "[BulkOrderCreation]";

// Saving a draft is a pure DB insert (no external courier call), so this is fast
// and safe to fan out wide.
const DRAFT_CONCURRENCY = Number(process.env.BULK_DRAFT_CONCURRENCY) || 25;

async function runPool(total: number, concurrency: number, worker: (i: number) => Promise<void>): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.min(concurrency, total) }, async () => {
    while (true) {
      const i = next++;
      if (i >= total) return;
      await worker(i);
    }
  });
  await Promise.all(runners);
}

// ── Bulk upload → drafts only ────────────────────────────────────────────

export interface BulkCreateRowResult {
  rowNumber: number;
  orderId: string;
  /** True when a draft was created. */
  success: boolean;
  draftId?: string;
  error?: string;
}

export interface BulkCreateResult {
  total: number;
  /** Drafts created (nothing is booked, no wallet is touched). */
  draftCount: number;
  /** Rows that couldn't be saved even as a draft (e.g. duplicate order ID). */
  failedCount: number;
  results: BulkCreateRowResult[];
}

/**
 * A bulk upload just VALIDATES and saves every row as a DRAFT — no courier is
 * chosen, nothing is booked, and the wallet is never touched. Couriers are
 * selected by the seller later, at ship time (see assignAndBookDrafts). This
 * keeps uploads instant regardless of size and ensures no shipment is ever
 * booked without the seller picking the courier.
 */
async function bulkCreate(
  rows: Array<Omit<CreateOrderInput, "userId">>,
  userId: string,
  flow: "B2C" | "B2B",
): Promise<BulkCreateResult> {
  const start = Date.now();
  logger.info(`${TAG} Bulk ${flow} upload → drafts — userId=${userId}, rows=${rows.length}`);

  const results: BulkCreateRowResult[] = new Array(rows.length);

  // In-request duplicate detection (first occurrence wins; later ones are flagged).
  const seen = new Map<string, number>();
  const isDuplicate = new Array<number | null>(rows.length).fill(null);
  rows.forEach((row, i) => {
    const normalizedId = (row.orderId || "").trim().toLowerCase();
    if (seen.has(normalizedId)) isDuplicate[i] = seen.get(normalizedId)!;
    else seen.set(normalizedId, i + 1);
  });

  await runPool(rows.length, DRAFT_CONCURRENCY, async (i) => {
    const row = rows[i];
    const rowNumber = i + 1;

    if (isDuplicate[i] !== null) {
      results[i] = { rowNumber, orderId: row.orderId, success: false, error: `Duplicate of row ${isDuplicate[i]} in this upload` };
      return;
    }

    try {
      // Courier/rate are intentionally dropped here — a bulk draft is unpriced
      // until the seller ships it. saveDraftOrder tolerates the partial input.
      const draft = await saveDraftOrder({ ...row, userId, courierId: undefined, rate: undefined });
      results[i] = { rowNumber, orderId: row.orderId, success: true, draftId: draft.id };
    } catch (err) {
      const message = err instanceof AppError ? err.message : (err as Error).message || "Unknown error";
      logger.warn(`${TAG} Row ${rowNumber} (${row.orderId}) could not be saved as draft — ${message}`);
      results[i] = { rowNumber, orderId: row.orderId, success: false, error: message };
    }
  });

  const draftCount = results.filter((r) => r.success).length;
  const failedCount = results.length - draftCount;
  logger.info(`${TAG} Bulk ${flow} — ${draftCount}/${rows.length} drafts saved, ${failedCount} failed in ${Date.now() - start}ms`);

  // Keep one durable result per uploaded file, including every row, so the
  // seller can inspect the batch later instead of relying on a brief toast.
  notifyAsync({
    userId,
    event: "order.bulk_upload_completed",
    data: {
      flow,
      total: rows.length,
      succeeded: draftCount,
      failed: failedCount,
      uploadedAt: new Date().toISOString(),
      results,
    },
  });

  return { total: rows.length, draftCount, failedCount, results };
}

export function bulkCreateB2COrders(rows: Array<Omit<CreateOrderInput, "userId">>, userId: string) {
  return bulkCreate(rows, userId, "B2C");
}

export function bulkCreateB2BOrders(rows: Array<Omit<CreateOrderInput, "userId">>, userId: string) {
  return bulkCreate(rows, userId, "B2B");
}

// ── Ship drafts → assign seller-chosen courier + book (async) ─────────────

export interface ShipDraftItem {
  orderId: string; // orders.id (the draft's UUID)
  courierId: string;
  chargeableWeight: number;
  rate: {
    forward: number;
    rto: number;
    codCharges: number;
    otherCharges: number;
    freightCharge: number;
    totalCharge: number;
    zone: string;
  };
}

export interface ShipDraftsResult {
  batchId: string;
  total: number;
  queued: number;
  failedCount: number;
  results: Array<{ orderId: string; success: boolean; error?: string }>;
}

/**
 * Ship a set of drafts with the couriers the SELLER chose. Each draft gets its
 * courier + priced rate attached (still a pure DB update — no wallet debit yet),
 * then all are enqueued for background booking as one batch. The wallet is
 * debited only when the queue actually books each order.
 */
export async function assignAndBookDrafts(items: ShipDraftItem[], userId: string): Promise<ShipDraftsResult> {
  const results: Array<{ orderId: string; success: boolean; error?: string }> = [];
  const ready: string[] = [];

  for (const item of items) {
    try {
      await setDraftCourier(item.orderId, userId, {
        courierId: item.courierId,
        chargeableWeight: item.chargeableWeight,
        rate: item.rate,
      });
      ready.push(item.orderId);
      results.push({ orderId: item.orderId, success: true });
    } catch (err) {
      const message = err instanceof AppError ? err.message : (err as Error).message || "Unknown error";
      logger.warn(`${TAG} Ship-draft ${item.orderId} could not be prepared — ${message}`);
      results.push({ orderId: item.orderId, success: false, error: message });
    }
  }

  let queued = 0;
  const batchId = newBatchId();
  if (ready.length > 0) {
    const enq = await enqueueDraftBookings(ready, userId, batchId);
    queued = enq.queued;
    kickBookingQueue();
  }

  const failedCount = results.filter((r) => !r.success).length;
  logger.info(`${TAG} Ship drafts — ${queued}/${items.length} queued for booking (batch ${batchId})`);
  return { batchId, total: items.length, queued, failedCount, results };
}
