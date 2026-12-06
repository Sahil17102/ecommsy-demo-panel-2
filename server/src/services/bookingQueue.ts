import { and, count, eq, inArray, lte, ne, sql } from "drizzle-orm";
import { db } from "../config/db.js";
import { bookingJobs, orders, type BookingJobAttemptLog } from "../db/schema.js";
import { notifyAsync } from "./notificationService.js";
import { randomUUID } from "node:crypto";
import { bookDraftOrder, isDraftBookable, type CreateOrderInput } from "./orderCreation.js";
import { processOrderForManifest } from "./manifestService.js";
import { cancelOrder } from "./orderCancellation.js";
import { AppError } from "../utils/AppError.js";
import { journeyEntries, startJourney, traceTo, withJourney, type Journey, type JourneyEntry } from "../utils/journey.js";
import { sanitizeSellerMessage } from "../utils/sellerErrors.js";
import { getSellerCourierLabel } from "../utils/sellerRates.js";
import { BOOKING_WRITE_STATUSES, CANCELLABLE_STATUSES as CANCELLABLE } from "./orderStatus.js";
import logger from "../config/logger.js";

type JobType = "book" | "manifest" | "cancel";

/** Statuses a book job can be (re-)queued from: never booked, or booked and failed. */
const BOOKABLE_STATUSES = ["draft", "failed"];

/** Keep the last N attempt trails per job — enough to debug, bounded on disk. */
const MAX_ATTEMPT_LOGS = 5;

/**
 * A job that is currently RUNNING must never be reset by a new enqueue.
 *
 * Without this, clicking a bulk action while the previous one is still working
 * flips the in-flight row back to "pending"; the worker that already owns it
 * keeps going while a second worker claims the reset row, and the same order
 * gets booked / manifested / cancelled TWICE. Everything downstream is now
 * guarded too, but the cheapest fix is not to double-run in the first place.
 */
const notRunning = ne(bookingJobs.status, "processing");

/** Fields an enqueue resets a re-queued job to. */
function requeueValues(batchId: string | null) {
  return {
    status: "pending" as const,
    batchId,
    attempts: 0,
    nextRunAt: new Date(),
    lastError: null,
    lastErrorAt: null,
    failedAt: null,
    updatedAt: new Date(),
  };
}

/** A fresh batch id — groups jobs from one bulk action for a single summary. */
export function newBatchId(): string {
  return randomUUID();
}

const TAG = "[BookingQueue]";

// Booking is dominated by external courier calls, so we process a bounded number
// concurrently per worker tick rather than one-at-a-time.
const WORKER_CONCURRENCY = 25;
// How many due jobs a single tick will claim. Keeps each run bounded so a huge
// backlog drains over several ticks instead of one giant burst.
const BATCH_SIZE = 40;
// Exponential-ish backoff between retries (ms), indexed by attempt number.
const RETRY_DELAYS_MS = [0, 30_000, 2 * 60_000, 10 * 60_000];

function backoffFor(attempt: number): Date {
  const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
  return new Date(Date.now() + delay);
}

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

export interface EnqueueResult {
  queued: number;
  skipped: number;
}

/**
 * Enqueue draft orders for asynchronous booking. Only rows that belong to the
 * user AND are queueable (a draft, or a previously FAILED booking being retried)
 * are queued; anything else is skipped. Re-queuing resets the job to pending and
 * clears the previous failure. The order's status is flipped to "queued" so the
 * UI reflects that it's in flight.
 */
export async function enqueueDraftBookings(orderIds: string[], userId: string, batchId?: string): Promise<EnqueueResult> {
  if (orderIds.length === 0) return { queued: 0, skipped: 0 };

  const drafts = await db.query.orders.findMany({
    where: and(
      inArray(orders.id, orderIds),
      eq(orders.userId, userId),
      inArray(orders.status, BOOKABLE_STATUSES),
    ),
    columns: { id: true, metadata: true },
  });

  // Only complete drafts (pickup + courier + rate) can be booked; incomplete
  // ones are skipped so they don't churn through the queue and fail.
  const eligible = drafts
    .filter((d) => isDraftBookable((d.metadata as { draftInput?: Partial<CreateOrderInput> } | null)?.draftInput))
    .map((d) => d.id);
  const skipped = orderIds.length - eligible.length;
  if (eligible.length === 0) return { queued: 0, skipped };

  const queuedIds: string[] = [];
  await db.transaction(async (tx) => {
    for (const id of eligible) {
      const [row] = await tx
        .insert(bookingJobs)
        .values({ orderId: id, userId, type: "book", batchId: batchId ?? null, status: "pending", attempts: 0, nextRunAt: new Date() })
        .onConflictDoUpdate({
          target: [bookingJobs.orderId, bookingJobs.type],
          set: requeueValues(batchId ?? null),
          setWhere: notRunning,
        })
        .returning({ id: bookingJobs.id });
      // No row back → a booking for this order is already running; leave it be.
      if (row) queuedIds.push(id);
    }
    // Stamp the batch on the order itself so the Failed tab can show "which
    // upload was this?" without joining, and drop any previous failure detail —
    // this attempt supersedes it. Only for orders we actually queued.
    if (queuedIds.length > 0) {
      await tx
        .update(orders)
        .set({
          status: "queued",
          metadata: sql`(COALESCE(${orders.metadata}, '{}'::jsonb) - 'draftError' - 'failure') || ${JSON.stringify({
            batchId: batchId ?? null,
          })}::jsonb`,
          updatedAt: new Date(),
        })
        .where(inArray(orders.id, queuedIds));
    }
  });

  const totalSkipped = orderIds.length - queuedIds.length;
  logger.info(`${TAG} Enqueued ${queuedIds.length} draft(s) for booking (userId=${userId}, skipped=${totalSkipped})`);
  return { queued: queuedIds.length, skipped: totalSkipped };
}

// Statuses from which an order can still be manifested (handed to the courier).
const MANIFESTABLE_STATUSES = ["created", "booked"];

/**
 * Enqueue booked orders for asynchronous manifesting (the "ship" action). Only
 * rows that belong to the user, have an AWB, aren't already manifested, and are
 * in a manifestable status are queued. Mixed couriers are fine — each order is
 * manifested against its own courier account by the worker.
 */
export async function enqueueManifests(orderIds: string[], userId: string, batchId?: string): Promise<EnqueueResult> {
  if (orderIds.length === 0) return { queued: 0, skipped: 0 };

  const rows = await db.query.orders.findMany({
    where: and(inArray(orders.id, orderIds), eq(orders.userId, userId)),
    columns: { id: true, awb: true, status: true, manifestUrl: true, serviceProvider: true },
  });

  const eligible = rows
    .filter(
      (o) =>
        !!o.awb &&
        !o.manifestUrl &&
        !o.serviceProvider?.startsWith("manual") &&
        MANIFESTABLE_STATUSES.includes(o.status),
    )
    .map((o) => o.id);
  if (eligible.length === 0) return { queued: 0, skipped: orderIds.length };

  let queued = 0;
  for (const id of eligible) {
    const [row] = await db
      .insert(bookingJobs)
      .values({ orderId: id, userId, type: "manifest", batchId: batchId ?? null, status: "pending", attempts: 0, nextRunAt: new Date() })
      .onConflictDoUpdate({
        target: [bookingJobs.orderId, bookingJobs.type],
        set: requeueValues(batchId ?? null),
        setWhere: notRunning,
      })
      .returning({ id: bookingJobs.id });
    // Already being manifested — a second pickup request would hit the courier
    // twice for one shipment.
    if (row) queued++;
  }

  const skipped = orderIds.length - queued;
  logger.info(`${TAG} Enqueued ${queued} order(s) for manifesting (userId=${userId}, skipped=${skipped})`);
  return { queued, skipped };
}

// Statuses from which an order can be cancelled — shared with orderCancellation
// so the queue and the cancel itself can never disagree.
const CANCELLABLE_STATUSES = CANCELLABLE;

/**
 * Enqueue orders for asynchronous cancellation. Draft/queued orders that were
 * never booked are cancelled locally; booked ones also cancel at the courier and
 * refund freight to the wallet (handled inside cancelOrder).
 */
export async function enqueueCancels(orderIds: string[], userId: string, batchId?: string): Promise<EnqueueResult> {
  if (orderIds.length === 0) return { queued: 0, skipped: 0 };

  const rows = await db.query.orders.findMany({
    where: and(inArray(orders.id, orderIds), eq(orders.userId, userId)),
    columns: { id: true, status: true },
  });

  const eligible = rows.filter((o) => CANCELLABLE_STATUSES.includes(o.status)).map((o) => o.id);
  if (eligible.length === 0) return { queued: 0, skipped: orderIds.length };

  let queued = 0;
  for (const id of eligible) {
    const [row] = await db
      .insert(bookingJobs)
      .values({ orderId: id, userId, type: "cancel", batchId: batchId ?? null, status: "pending", attempts: 0, nextRunAt: new Date() })
      .onConflictDoUpdate({
        target: [bookingJobs.orderId, bookingJobs.type],
        set: requeueValues(batchId ?? null),
        setWhere: notRunning,
      })
      .returning({ id: bookingJobs.id });
    // Already being cancelled — re-running it is how a refund gets paid twice.
    if (row) queued++;
  }

  const skipped = orderIds.length - queued;
  logger.info(`${TAG} Enqueued ${queued} order(s) for cancellation (userId=${userId}, skipped=${skipped})`);
  return { queued, skipped };
}

export interface QueueRunResult {
  claimed: number;
  booked: number;
  retried: number;
  failed: number;
}

/** The step that was in flight when things went wrong — the useful one-word "where". */
function lastFailedStep(entries: JourneyEntry[]): string | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].level === "error") return entries[i].step;
  }
  return entries[entries.length - 1]?.step;
}

/** Package one attempt's trail + outcome for persistence. */
function buildAttemptLog(
  batchId: string | null,
  attempt: number,
  startedAt: Date,
  trail: Journey,
  outcome: BookingJobAttemptLog["outcome"],
  err?: unknown,
): BookingJobAttemptLog {
  const finishedAt = new Date();
  return {
    attempt,
    batchId,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    outcome,
    ...(err
      ? {
          error: err instanceof AppError ? err.message : (err as Error).message || "Unknown error",
          errorName: (err as Error).name,
          // The stack is the fastest route from "courier rejected it" to the
          // line that decided so — kept for the developer view only.
          errorStack: (err as Error).stack?.split("\n").slice(0, 12).join("\n"),
        }
      : {}),
    entries: journeyEntries(trail),
  };
}

/**
 * Append one attempt's trail to the job's `logs`, keeping only the most recent
 * MAX_ATTEMPT_LOGS. `previous` comes from the claimed row — a job is only ever
 * in flight on one worker (claims use FOR UPDATE SKIP LOCKED), so there's no
 * concurrent writer to lose history to. Never throws: a diagnostics write must
 * not be able to fail an otherwise-successful booking.
 */
async function appendAttemptLog(
  jobId: string,
  previous: BookingJobAttemptLog[] | null,
  entry: BookingJobAttemptLog,
): Promise<void> {
  try {
    const logs = [...(previous ?? []), entry].slice(-MAX_ATTEMPT_LOGS);
    await db.update(bookingJobs).set({ logs }).where(eq(bookingJobs.id, jobId));
  } catch (err) {
    logger.warn(`${TAG} Could not persist attempt log for job ${jobId} — ${(err as Error).message}`);
  }
}

/**
 * Worker tick: claim a batch of due jobs, book each referenced draft, and record
 * the outcome — success → job done, transient failure → retry with backoff,
 * exhausted → job failed and the order moves to "failed" (with the reason and a
 * full journey trail attached) so the seller sees it in the Failed tab instead
 * of a draft that silently reappeared.
 *
 * Jobs are claimed by atomically flipping them to "processing" up front, so
 * overlapping ticks never double-book the same order.
 */
export async function processBookingQueue(): Promise<QueueRunResult> {
  // 1. Claim due jobs atomically (pending + due → processing). FOR UPDATE SKIP
  //    LOCKED makes concurrent claimers (the cron tick + the post-upload "kick")
  //    grab DISJOINT rows, so a job is never double-booked.
  const claimed = await db
    .update(bookingJobs)
    .set({ status: "processing", updatedAt: new Date() })
    .where(
      inArray(
        bookingJobs.id,
        db
          .select({ id: bookingJobs.id })
          .from(bookingJobs)
          .where(and(eq(bookingJobs.status, "pending"), lte(bookingJobs.nextRunAt, new Date())))
          .orderBy(bookingJobs.nextRunAt)
          .limit(BATCH_SIZE)
          .for("update", { skipLocked: true }),
      ),
    )
    .returning();

  if (claimed.length === 0) return { claimed: 0, booked: 0, retried: 0, failed: 0 };

  logger.info(`${TAG} Claimed ${claimed.length} booking job(s)`);
  let booked = 0;
  let retried = 0;
  let failed = 0;

  await runPool(claimed.length, WORKER_CONCURRENCY, async (i) => {
    const job = claimed[i];
    const type = job.type as JobType;
    const attempt = job.attempts + 1;
    const order = await db.query.orders.findFirst({ where: eq(orders.id, job.orderId) });
    // Part of a bulk batch → suppress per-order notifications; one summary is
    // sent for the whole batch when it finishes.
    const silent = !!job.batchId;

    // Order gone, or no longer in a state this job can act on → nothing to do.
    const alreadyDone =
      !order ||
      (type === "book" && order.status !== "draft" && order.status !== "queued" && order.status !== "failed") ||
      (type === "manifest" && (!order.awb || !!order.manifestUrl)) ||
      (type === "cancel" && order.status === "cancelled");
    if (alreadyDone) {
      await db.update(bookingJobs).set({ status: "done", updatedAt: new Date() }).where(eq(bookingJobs.id, job.id));
      return;
    }

    // Everything the attempt does — including provider HTTP calls several layers
    // down — appends to this trail (see utils/journey.ts). It's persisted whatever
    // the outcome, so a success that took 4 retries is just as inspectable.
    const trail = startJourney();
    const startedAt = new Date();
    traceTo(trail, "queue.claim", `Claimed ${type} job (attempt ${attempt}/${job.maxAttempts})`, {
      data: {
        jobId: job.id,
        batchId: job.batchId,
        orderRowId: order!.id,
        orderNumber: order!.orderId,
        orderStatus: order!.status,
        courierId: order!.courierId,
        serviceProvider: order!.serviceProvider,
        previousError: job.lastError ?? undefined,
      },
    });

    try {
      await withJourney(trail, async () => {
        if (type === "manifest") {
          await processOrderForManifest(order!, { silent });
        } else if (type === "cancel") {
          await cancelOrder(order!.id, order!.userId, { silent });
        } else {
          await bookDraftOrder(order!, { silent });
        }
      });
      traceTo(trail, "queue.done", `${type} succeeded`);
      await db
        .update(bookingJobs)
        .set({ status: "done", attempts: attempt, lastError: null, updatedAt: new Date() })
        .where(eq(bookingJobs.id, job.id));
      await appendAttemptLog(job.id, job.logs, buildAttemptLog(job.batchId, attempt, startedAt, trail, "success"));
      booked++;
    } catch (err) {
      const message = err instanceof AppError ? err.message : (err as Error).message || "Unknown error";
      const attempts = attempt;
      const permanent = attempts >= job.maxAttempts;
      traceTo(trail, "queue.error", `${type} attempt ${attempts}/${job.maxAttempts} failed — ${message}`, {
        level: "error",
        data: {
          error: message,
          name: (err as Error).name,
          permanent,
          ...(permanent ? {} : { nextRunAt: backoffFor(attempts).toISOString() }),
        },
      });
      const failedAt = new Date();

      if (permanent) {
        await db.transaction(async (tx) => {
          await tx
            .update(bookingJobs)
            .set({ status: "failed", attempts, lastError: message, lastErrorAt: failedAt, failedAt, updatedAt: failedAt })
            .where(eq(bookingJobs.id, job.id));
          // A booking that gave up moves the order to "failed" — a terminal-ish
          // state the seller can see, read the reason on, and retry, instead of
          // a draft that quietly reappeared with no explanation. A manifest
          // failure leaves the order booked (unchanged) — just retry the ship.
          if (type === "book") {
            // `orders.metadata` is serialised straight to the seller (the Failed
            // tab reads metadata.failure), so what lands here is the scrubbed
            // wording — the raw message stays on booking_jobs for support.
            const sellerMessage =
              (await sanitizeSellerMessage(message, await getSellerCourierLabel(order!))) || message;
            // Guarded like every other background write: if the seller cancelled
            // the order while we were failing to book it, leave it cancelled —
            // flipping it to "failed" would put a cancelled order back in front
            // of them as retryable.
            await tx
              .update(orders)
              .set({
                status: "failed",
                metadata: sql`COALESCE(${orders.metadata}, '{}'::jsonb) || ${JSON.stringify({
                  draftError: sellerMessage,
                  failure: {
                    error: sellerMessage,
                    batchId: job.batchId,
                    jobId: job.id,
                    attempts,
                    failedAt: failedAt.toISOString(),
                    stage: lastFailedStep(trail.entries),
                  },
                })}::jsonb`,
                updatedAt: failedAt,
              })
              .where(and(eq(orders.id, job.orderId), inArray(orders.status, BOOKING_WRITE_STATUSES)));
          }
        });
        await appendAttemptLog(job.id, job.logs, buildAttemptLog(job.batchId, attempts, startedAt, trail, "failed", err));
        logger.warn(`${TAG} ${type} job ${job.id} (order ${order!.orderId}) failed permanently — ${message}`);
        failed++;
      } else {
        await db
          .update(bookingJobs)
          .set({
            status: "pending",
            attempts,
            nextRunAt: backoffFor(attempts),
            lastError: message,
            lastErrorAt: failedAt,
            updatedAt: failedAt,
          })
          .where(eq(bookingJobs.id, job.id));
        await appendAttemptLog(job.id, job.logs, buildAttemptLog(job.batchId, attempts, startedAt, trail, "retry", err));
        retried++;
      }
    }
  });

  // Send one summary per bulk batch that finished during this tick.
  const touchedBatches = new Set(claimed.map((j) => j.batchId).filter((b): b is string => !!b));
  for (const batchId of touchedBatches) {
    await maybeSendBatchSummary(batchId);
  }

  logger.info(`${TAG} Tick complete — processed=${booked} retried=${retried} failed=${failed}`);
  return { claimed: claimed.length, booked, retried, failed };
}

// ── Batch summary (one notification per bulk action) ─────────────────────
// In-memory dedup so the summary is sent once even if two ticks finish the
// batch's last jobs concurrently. Single-instance; a rare double-send across
// instances is harmless. Bounded so it can't grow unbounded.
const notifiedBatches = new Set<string>();

const BATCH_LABELS: Record<string, { title: string; noun: string }> = {
  book: { title: "Bulk booking", noun: "orders booked" },
  manifest: { title: "Bulk shipping", noun: "orders shipped" },
  cancel: { title: "Bulk cancellation", noun: "orders cancelled" },
};

async function maybeSendBatchSummary(batchId: string): Promise<void> {
  if (notifiedBatches.has(batchId)) return;

  // Still work left in this batch? Then it's not done yet.
  const [{ pending }] = await db
    .select({ pending: count() })
    .from(bookingJobs)
    .where(and(eq(bookingJobs.batchId, batchId), inArray(bookingJobs.status, ["pending", "processing"])));
  if (Number(pending) > 0) return;

  const jobs = await db
    .select({ status: bookingJobs.status, type: bookingJobs.type, userId: bookingJobs.userId })
    .from(bookingJobs)
    .where(eq(bookingJobs.batchId, batchId));
  if (jobs.length === 0) return;

  if (notifiedBatches.size > 5_000) notifiedBatches.clear();
  notifiedBatches.add(batchId);

  const total = jobs.length;
  const succeeded = jobs.filter((j) => j.status === "done").length;
  const failedCount = total - succeeded;
  const { title, noun } = BATCH_LABELS[jobs[0].type] ?? { title: "Bulk action", noun: "orders" };

  notifyAsync({
    userId: jobs[0].userId,
    event: "order.bulk_completed",
    data: {
      actionTitle: title,
      noun,
      total,
      succeeded,
      failed: failedCount,
      // Land the seller where the work is: the Failed tab when something broke,
      // the plain order list otherwise.
      reviewPath: failedCount > 0 ? "/orders?tab=failed" : "/orders",
      reviewLabel: failedCount > 0 ? `Review ${failedCount} failed` : "View orders",
    },
  });
  logger.info(`${TAG} Batch ${batchId} summary — ${succeeded}/${total} ${noun}, ${failedCount} failed`);
}

/**
 * Fire-and-forget: drain the queue NOW instead of waiting for the next cron tick.
 * Called right after a bulk upload enqueues drafts, so booking starts within
 * seconds. Loops until the queue is empty (bounded) and never throws to callers.
 */
export function kickBookingQueue(): void {
  void (async () => {
    try {
      for (let i = 0; i < 50; i++) {
        const result = await processBookingQueue();
        if (result.claimed === 0) return;
      }
    } catch (err) {
      logger.error(`${TAG} kick failed — ${(err as Error).message}`);
    }
  })();
}
