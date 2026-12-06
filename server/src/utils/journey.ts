import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Journey tracing — the developer-facing "what actually happened" trail.
 *
 * When a bulk booking fails, a seller sees "Courier partner rejected the order";
 * a developer needs the whole story: which courier account was resolved, what
 * payload went out, what the courier answered, how long it took, which step
 * threw. Winston logs have all of that, but they're interleaved across 25
 * concurrent workers and gone once the container restarts.
 *
 * This module collects the same information PER JOB into an ordered trail that
 * is persisted next to the job row (booking_jobs.logs) and rendered in the UI.
 * It uses AsyncLocalStorage so any code running inside `withJourney` — provider
 * HTTP calls three layers down included — can append without threading a
 * context parameter through every signature.
 *
 * Outside a journey (normal API requests, cron ticks) `trace()` is a no-op, so
 * instrumentation is free for everything that isn't being traced.
 */

export type JourneyLevel = "info" | "warn" | "error";

export interface JourneyEntry {
  /** Absolute time, ISO — so a trail still makes sense weeks later. */
  at: string;
  /** Milliseconds since the journey started; the useful axis when debugging. */
  t: number;
  level: JourneyLevel;
  /** Machine-ish label, e.g. "queue.claim", "provider.request", "wallet.debit". */
  step: string;
  message: string;
  /** Structured detail. Callers must redact secrets BEFORE passing them in. */
  data?: unknown;
  /** Duration of the thing this entry describes (HTTP call, transaction, …). */
  durationMs?: number;
}

export interface Journey {
  entries: JourneyEntry[];
  startedAt: number;
  /** True once MAX_ENTRIES was hit and later entries were dropped. */
  truncated: boolean;
}

const storage = new AsyncLocalStorage<Journey>();

/** A runaway retry loop must not be able to write an unbounded jsonb blob. */
const MAX_ENTRIES = 250;
/** Per-entry payload cap. Courier bulk responses can be megabytes. */
const MAX_DATA_CHARS = 8_000;

/** Serialise-and-cap a payload so one fat response can't bloat the job row. */
function capData(data: unknown): unknown {
  if (data === undefined || data === null) return undefined;
  let json: string;
  try {
    json = JSON.stringify(data);
  } catch {
    return "<unserialisable>";
  }
  if (json.length <= MAX_DATA_CHARS) return data;
  return `${json.slice(0, MAX_DATA_CHARS)}… [truncated ${json.length - MAX_DATA_CHARS} chars]`;
}

/** Start a fresh trail. Pair with `withJourney` to make it the ambient one. */
export function startJourney(): Journey {
  return { entries: [], startedAt: Date.now(), truncated: false };
}

/** Run `fn` with `journey` as the ambient trail every `trace()` call appends to. */
export function withJourney<T>(journey: Journey, fn: () => Promise<T>): Promise<T> {
  return storage.run(journey, fn);
}

/** The trail currently in scope, if any. */
export function currentJourney(): Journey | undefined {
  return storage.getStore();
}

/**
 * Append a step to the ambient trail. No-op when nothing is being traced, so
 * call sites don't need to know whether they're running inside a job.
 */
export function trace(
  step: string,
  message: string,
  opts: { level?: JourneyLevel; data?: unknown; durationMs?: number } = {},
): void {
  const journey = storage.getStore();
  if (!journey) return;
  traceTo(journey, step, message, opts);
}

/**
 * Append to a SPECIFIC trail. For the owner of a journey (the queue worker),
 * which records the steps that bracket the traced work — claiming the job,
 * the final outcome — from outside the `withJourney` scope.
 */
export function traceTo(
  journey: Journey,
  step: string,
  message: string,
  opts: { level?: JourneyLevel; data?: unknown; durationMs?: number } = {},
): void {
  if (journey.entries.length >= MAX_ENTRIES) {
    journey.truncated = true;
    return;
  }
  journey.entries.push({
    at: new Date().toISOString(),
    t: Date.now() - journey.startedAt,
    level: opts.level ?? "info",
    step,
    message,
    ...(opts.data !== undefined ? { data: capData(opts.data) } : {}),
    ...(opts.durationMs !== undefined ? { durationMs: opts.durationMs } : {}),
  });
}

/** Convenience: `trace` at error level. */
export function traceError(step: string, message: string, data?: unknown): void {
  trace(step, message, { level: "error", data });
}

/** Finalised entries, with a marker appended when the cap kicked in. */
export function journeyEntries(journey: Journey): JourneyEntry[] {
  if (!journey.truncated) return journey.entries;
  return [
    ...journey.entries,
    {
      at: new Date().toISOString(),
      t: Date.now() - journey.startedAt,
      level: "warn" as const,
      step: "journey.truncated",
      message: `Trail truncated at ${MAX_ENTRIES} steps — later steps were dropped.`,
    },
  ];
}
