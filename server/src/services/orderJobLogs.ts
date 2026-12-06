import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "../config/db.js";
import { bookingJobs, orders, type BookingJobAttemptLog } from "../db/schema.js";
import { AppError } from "../utils/AppError.js";
import { sanitizeJourneyEntries, sanitizeSellerMessage } from "../utils/sellerErrors.js";
import { getSellerCourierLabel } from "../utils/sellerRates.js";

/**
 * Read side of the failure diagnostics: everything the Failed tab and the
 * "View logs" drawer need for one order — why it failed, which bulk batch it
 * came from, and the full per-attempt journey trail for a developer.
 */

export interface OrderFailureSummary {
  error: string | null;
  batchId: string | null;
  jobId: string | null;
  attempts: number | null;
  failedAt: string | null;
  /** Journey step that was in flight when it broke, e.g. "provider.rejected". */
  stage: string | null;
}

export interface OrderJobLogsResult {
  order: {
    id: string;
    orderId: string;
    status: string;
    courierId: string | null;
    serviceProvider?: string | null;
    courierName?: string | null;
    createdAt: string;
    updatedAt: string;
  };
  failure: OrderFailureSummary | null;
  jobs: Array<{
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
    logs: BookingJobAttemptLog[];
  }>;
}

/** Lift the failure block the queue writes onto `orders.metadata`. */
export function failureFromMetadata(metadata: unknown): OrderFailureSummary | null {
  const meta = (metadata ?? {}) as Record<string, unknown>;
  const failure = meta.failure as Record<string, unknown> | undefined;
  const legacyError = typeof meta.draftError === "string" ? meta.draftError : null;
  if (!failure && !legacyError) return null;
  return {
    error: (failure?.error as string | undefined) ?? legacyError,
    batchId: (failure?.batchId as string | undefined) ?? (meta.batchId as string | undefined) ?? null,
    jobId: (failure?.jobId as string | undefined) ?? null,
    attempts: (failure?.attempts as number | undefined) ?? null,
    failedAt: (failure?.failedAt as string | undefined) ?? null,
    stage: (failure?.stage as string | undefined) ?? null,
  };
}

/**
 * Full diagnostics for one order. `userId` scopes the lookup to the owning
 * seller; pass undefined for admin/support callers who may read any order.
 */
export async function getOrderJobLogs(orderRowId: string, userId?: string): Promise<OrderJobLogsResult> {
  const order = await db.query.orders.findFirst({
    where: userId ? and(eq(orders.id, orderRowId), eq(orders.userId, userId)) : eq(orders.id, orderRowId),
  });
  if (!order) throw new AppError(404, "Order not found");

  const jobs = await db
    .select()
    .from(bookingJobs)
    .where(eq(bookingJobs.orderId, orderRowId))
    .orderBy(desc(bookingJobs.updatedAt));

  // A seller reading this drawer must see the journey but never the machinery:
  // `entries[].data` carries the provider URL, request body and a curl, and the
  // messages name the account. Admin/support callers (no userId) keep it all.
  const forSeller = !!userId;
  const courierName = forSeller ? await getSellerCourierLabel(order) : null;

  const scrubLogs = async (logs: BookingJobAttemptLog[]): Promise<BookingJobAttemptLog[]> => {
    if (!forSeller) return logs;
    const out: BookingJobAttemptLog[] = [];
    for (const log of logs) {
      const { errorStack: _dropped, ...rest } = log;
      out.push({
        ...rest,
        ...(log.error ? { error: await sanitizeSellerMessage(log.error, courierName) } : {}),
        entries: (await sanitizeJourneyEntries(log.entries ?? [], courierName)) as BookingJobAttemptLog["entries"],
      });
    }
    return out;
  };

  const failure = failureFromMetadata(order.metadata);

  return {
    order: {
      id: order.id,
      orderId: order.orderId,
      status: order.status,
      courierId: order.courierId,
      // The slug is the provider identity — sellers get the courier instead.
      ...(forSeller ? { courierName } : { serviceProvider: order.serviceProvider }),
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
    },
    failure:
      failure && forSeller
        ? { ...failure, error: await sanitizeSellerMessage(failure.error, courierName) }
        : failure,
    jobs: await Promise.all(
      jobs.map(async (j) => ({
        id: j.id,
        type: j.type,
        status: j.status,
        batchId: j.batchId,
        attempts: j.attempts,
        maxAttempts: j.maxAttempts,
        lastError: forSeller ? await sanitizeSellerMessage(j.lastError, courierName) : j.lastError,
        lastErrorAt: j.lastErrorAt?.toISOString() ?? null,
        failedAt: j.failedAt?.toISOString() ?? null,
        nextRunAt: j.nextRunAt.toISOString(),
        createdAt: j.createdAt.toISOString(),
        updatedAt: j.updatedAt.toISOString(),
        // Newest attempt first reads better in the drawer.
        logs: await scrubLogs([...((j.logs ?? []) as BookingJobAttemptLog[])].reverse()),
      })),
    ),
  };
}

// ── Live queue state ──────────────────────────────────────────────────────
// "Processing" means an order has work in flight, whatever kind: booking a
// draft, retrying a failed booking, requesting pickup (manifest), or
// cancelling. Only booking flips orders.status to "queued" — a manifest or
// cancel leaves the order's real status alone — so in-flight-ness has to be
// read off booking_jobs rather than off the status column.

const ACTIVE_JOB_STATUSES = ["pending", "processing"];

/** SQL predicate: this order has a job waiting or running right now. */
export function hasActiveJobSql() {
  return sql`EXISTS (
    SELECT 1 FROM booking_jobs bj
    WHERE bj.order_id = ${orders.id} AND bj.status IN ('pending', 'processing')
  )`;
}

/**
 * Everything the Processing tab should contain: orders with a live job, plus
 * "queued" ones (belt and braces — a book job flips the status first, so the
 * two normally coincide).
 */
export function inQueueCondition() {
  return or(eq(orders.status, "queued"), hasActiveJobSql())!;
}

export interface ActiveJobInfo {
  type: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  batchId: string | null;
  /** When a retry is scheduled — lets the UI say "retrying shortly". */
  nextRunAt: string;
  lastError: string | null;
}

/**
 * The live job per order, for the rows on screen. One row can only have one job
 * per type; if several are somehow live we surface the most recently touched.
 */
export async function getActiveJobs(orderRowIds: string[]): Promise<Record<string, ActiveJobInfo>> {
  if (orderRowIds.length === 0) return {};
  const rows = await db
    .select()
    .from(bookingJobs)
    .where(and(inArray(bookingJobs.orderId, orderRowIds), inArray(bookingJobs.status, ACTIVE_JOB_STATUSES)))
    .orderBy(bookingJobs.updatedAt);

  const out: Record<string, ActiveJobInfo> = {};
  for (const j of rows) {
    // Later rows win — the query is ordered oldest-first.
    out[j.orderId] = {
      type: j.type,
      status: j.status,
      attempts: j.attempts,
      maxAttempts: j.maxAttempts,
      batchId: j.batchId,
      nextRunAt: j.nextRunAt.toISOString(),
      // Rendered on the seller's row while a retry is pending.
      lastError: await sanitizeSellerMessage(j.lastError),
    };
  }
  return out;
}

/**
 * Refuse an action when the queue is already doing something to this order.
 *
 * Synchronous endpoints (book one draft, request one pickup) bypass the queue
 * entirely, so without this a seller can fire one by hand while a bulk job for
 * the same order is mid-flight and have both call the courier. `allowWhile`
 * lists job types that don't conflict — cancelling must stay possible while a
 * booking is stuck, or a stuck order can never be escaped.
 */
export async function assertNotBusy(
  orderRowId: string,
  action: string,
  opts: { conflictsWith?: string[] } = {},
): Promise<void> {
  const active = (await getActiveJobs([orderRowId]))[orderRowId];
  if (!active) return;
  if (opts.conflictsWith && !opts.conflictsWith.includes(active.type)) return;

  const doing =
    active.type === "manifest" ? "having its pickup requested" : active.type === "cancel" ? "being cancelled" : "being booked";
  throw new AppError(409, `This order is already ${doing} in the background — ${action} would run it twice. Try again in a moment.`);
}

export interface BatchSummary {
  batchId: string;
  total: number;
  succeeded: number;
  failed: number;
  pending: number;
  startedAt: string | null;
  finishedAt: string | null;
}

/** Roll-up for one bulk batch — "45 of 50 booked, 5 failed". */
export async function getBatchSummary(batchId: string, userId: string): Promise<BatchSummary> {
  const jobs = await db
    .select()
    .from(bookingJobs)
    .where(and(eq(bookingJobs.batchId, batchId), eq(bookingJobs.userId, userId)));
  if (jobs.length === 0) throw new AppError(404, "Batch not found");

  const succeeded = jobs.filter((j) => j.status === "done").length;
  const failed = jobs.filter((j) => j.status === "failed").length;
  const pending = jobs.filter((j) => j.status === "pending" || j.status === "processing").length;
  const times = jobs.map((j) => j.createdAt.getTime());
  const done = jobs.filter((j) => j.status === "done" || j.status === "failed");

  return {
    batchId,
    total: jobs.length,
    succeeded,
    failed,
    pending,
    startedAt: times.length ? new Date(Math.min(...times)).toISOString() : null,
    finishedAt:
      pending === 0 && done.length
        ? new Date(Math.max(...done.map((j) => j.updatedAt.getTime()))).toISOString()
        : null,
  };
}

/**
 * Failure summaries for many orders in one shot — used by the Failed tab so the
 * list can show the reason and batch per row without N+1 requests.
 */
export async function getFailureSummaries(
  orderRowIds: string[],
  userId: string,
): Promise<Record<string, OrderFailureSummary>> {
  if (orderRowIds.length === 0) return {};
  const rows = await db
    .select({ id: orders.id, metadata: orders.metadata })
    .from(orders)
    .where(and(inArray(orders.id, orderRowIds), eq(orders.userId, userId)));

  const out: Record<string, OrderFailureSummary> = {};
  for (const row of rows) {
    const failure = failureFromMetadata(row.metadata);
    // Seller-facing list — the reason is scrubbed of provider identity here as
    // well as in the drawer, since this is what the Failed tab prints per row.
    if (failure) out[row.id] = { ...failure, error: await sanitizeSellerMessage(failure.error) };
  }
  return out;
}
