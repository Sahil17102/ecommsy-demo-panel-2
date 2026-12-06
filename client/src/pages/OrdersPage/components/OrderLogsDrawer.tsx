import { useMemo, useState } from "react";
import { Drawer, Tag, Spin, Tooltip } from "antd";
import { AlertTriangle, ChevronRight, Download, RefreshCw, Copy, Check } from "lucide-react";
import { useOrderLogs, useRetryFailed } from "@/queries/useOrders";
import type { OrderAttemptLog, OrderJourneyEntry } from "@/lib/ordersTypes";

/**
 * "Why did this order fail?" — the whole story in one panel.
 *
 * Top half is for the seller: the error in plain words, which bulk batch it came
 * from, how many attempts were made. Bottom half is for whoever has to fix it:
 * the per-attempt journey trail the queue recorded, including the exact courier
 * request and response (credentials redacted server-side), copyable as JSON.
 */

const OUTCOME_COLOR: Record<OrderAttemptLog["outcome"], string> = {
  success: "green",
  retry: "orange",
  failed: "red",
  skipped: "default",
};

const LEVEL_STYLE: Record<OrderJourneyEntry["level"], string> = {
  info: "text-muted",
  warn: "text-amber-500",
  error: "text-red-500",
};

const LEVEL_DOT: Record<OrderJourneyEntry["level"], string> = {
  info: "bg-border",
  warn: "bg-amber-500",
  error: "bg-red-500",
};

function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/** Copy-to-clipboard that confirms itself, for ids and JSON blobs. */
function CopyChip({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => {
        navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border-light text-[11px] font-medium text-muted hover:text-foreground hover:bg-surface-muted transition-colors"
    >
      {copied ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
      {copied ? "Copied" : label}
    </button>
  );
}

/** One journey step — collapsed to a line, expandable to its raw payload. */
function JourneyStep({ entry }: { entry: OrderJourneyEntry }) {
  const [open, setOpen] = useState(entry.level === "error");
  const hasData = entry.data !== undefined && entry.data !== null;

  return (
    <div className="relative pl-5 pb-2.5">
      <span className={`absolute left-0 top-[6px] w-2 h-2 rounded-full ${LEVEL_DOT[entry.level]}`} />
      <button
        onClick={() => hasData && setOpen((o) => !o)}
        className={`w-full text-left flex items-start gap-2 ${hasData ? "cursor-pointer" : "cursor-default"}`}
      >
        {hasData && (
          <ChevronRight
            size={12}
            className={`mt-[3px] shrink-0 text-tertiary transition-transform ${open ? "rotate-90" : ""}`}
          />
        )}
        <span className="min-w-0 flex-1">
          <span className="font-mono text-[10px] uppercase tracking-wide text-tertiary mr-2">{entry.step}</span>
          <span className={`text-xs ${LEVEL_STYLE[entry.level]}`}>{entry.message}</span>
        </span>
        <span className="text-[10px] text-tertiary tabular-nums shrink-0">
          +{entry.t}ms{entry.durationMs != null ? ` · ${entry.durationMs}ms` : ""}
        </span>
      </button>
      {open && hasData && (
        <pre className="mt-1.5 ml-4 p-2 rounded-lg bg-surface-muted border border-border-light text-[10px] leading-relaxed text-foreground overflow-x-auto whitespace-pre-wrap break-words max-h-72">
          {typeof entry.data === "string" ? entry.data : JSON.stringify(entry.data, null, 2)}
        </pre>
      )}
    </div>
  );
}

/** One booking attempt: outcome header + the steps it walked through. */
function AttemptBlock({ log, defaultOpen }: { log: OrderAttemptLog; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl border border-border-light overflow-hidden">
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-2 px-3 py-2 bg-surface-muted/60 hover:bg-surface-muted transition-colors"
      >
        <ChevronRight size={13} className={`text-tertiary transition-transform ${open ? "rotate-90" : ""}`} />
        <span className="text-xs font-semibold text-foreground">Attempt {log.attempt}</span>
        <Tag color={OUTCOME_COLOR[log.outcome]} bordered={false} className="!text-[10px]">
          {log.outcome}
        </Tag>
        <span className="text-[11px] text-muted">{formatTime(log.startedAt)}</span>
        <span className="ml-auto text-[11px] text-tertiary tabular-nums">{log.durationMs}ms</span>
      </button>
      {open && (
        <div className="p-3 space-y-2">
          {log.error && (
            <div className="px-2.5 py-2 rounded-lg bg-red-500/[0.06] border border-red-500/20">
              <p className="text-xs text-red-500 font-medium break-words">{log.error}</p>
              {log.errorName && <p className="text-[10px] text-muted mt-0.5">{log.errorName}</p>}
            </div>
          )}
          <div className="border-l border-border-light ml-1">
            {log.entries.length === 0 ? (
              <p className="text-xs text-muted pl-4">No steps were recorded for this attempt.</p>
            ) : (
              log.entries.map((entry, i) => <JourneyStep key={`${entry.step}-${i}`} entry={entry} />)
            )}
          </div>
          {log.errorStack && (
            <details className="text-[10px]">
              <summary className="cursor-pointer text-tertiary hover:text-muted">Stack trace</summary>
              <pre className="mt-1 p-2 rounded-lg bg-surface-muted border border-border-light overflow-x-auto whitespace-pre-wrap text-foreground">
                {log.errorStack}
              </pre>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

interface OrderLogsDrawerProps {
  /** Order row id; null closes the drawer. */
  orderId: string | null;
  /** Seller-facing order number, for the title. */
  orderNumber?: string;
  onClose: () => void;
}

export default function OrderLogsDrawer({ orderId, orderNumber, onClose }: OrderLogsDrawerProps) {
  const { data, isLoading, isError, error } = useOrderLogs(orderId);
  const retryFailed = useRetryFailed();

  const failure = data?.failure ?? null;
  const bookJob = useMemo(() => data?.jobs.find((j) => j.type === "book") ?? data?.jobs[0] ?? null, [data]);
  const batchId = failure?.batchId ?? bookJob?.batchId ?? null;

  function downloadJson() {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `order-${data.order.orderId}-logs.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Drawer
      open={!!orderId}
      onClose={onClose}
      width={640}
      title={
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-foreground">Booking journey</span>
          {orderNumber && <span className="text-xs text-muted font-mono">{orderNumber}</span>}
        </div>
      }
      styles={{ body: { padding: 16 } }}
    >
      {isLoading ? (
        <div className="flex justify-center py-16">
          <Spin />
        </div>
      ) : isError ? (
        <p className="text-sm text-red-500">{(error as Error)?.message ?? "Could not load the logs."}</p>
      ) : !data ? null : (
        <div className="space-y-4">
          {/* Why it failed — the seller-readable part */}
          {failure?.error && (
            <div className="p-3 rounded-xl bg-red-500/[0.06] border border-red-500/20">
              <div className="flex items-start gap-2">
                <AlertTriangle size={15} className="text-red-500 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-red-500">Booking failed</p>
                  <p className="text-sm text-foreground mt-1 break-words">{failure.error}</p>
                  <p className="text-[11px] text-muted mt-1.5">
                    {failure.attempts ?? bookJob?.attempts ?? "—"} attempt
                    {(failure.attempts ?? bookJob?.attempts) === 1 ? "" : "s"} · failed{" "}
                    {formatTime(failure.failedAt ?? bookJob?.failedAt)}
                    {failure.stage ? ` · stopped at ${failure.stage}` : ""}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Identifiers a developer will want to paste into a query */}
          <div className="flex flex-wrap items-center gap-2">
            {batchId && (
              <Tooltip title="The bulk action this order was part of">
                <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                  Batch
                  <code className="font-mono text-foreground">{batchId.slice(0, 8)}…</code>
                  <CopyChip value={batchId} label="Copy batch id" />
                </span>
              </Tooltip>
            )}
            <CopyChip value={data.order.id} label="Copy order id" />
            {bookJob && <CopyChip value={bookJob.id} label="Copy job id" />}
            <div className="ml-auto flex items-center gap-2">
              <button
                onClick={() => navigator.clipboard.writeText(JSON.stringify(data, null, 2))}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border-light text-[11px] font-medium text-muted hover:text-foreground hover:bg-surface-muted transition-colors"
              >
                <Copy size={12} /> Copy all JSON
              </button>
              <button
                onClick={downloadJson}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border-light text-[11px] font-medium text-muted hover:text-foreground hover:bg-surface-muted transition-colors"
              >
                <Download size={12} /> Download
              </button>
            </div>
          </div>

          {/* Per-job, per-attempt trails */}
          {data.jobs.length === 0 ? (
            <p className="text-sm text-muted">
              No queue activity recorded for this order — it was never handed to the booking queue.
            </p>
          ) : (
            data.jobs.map((job) => (
              <div key={job.id} className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-foreground capitalize">{job.type} job</span>
                  <Tag
                    bordered={false}
                    color={job.status === "failed" ? "red" : job.status === "done" ? "green" : "processing"}
                    className="!text-[10px]"
                  >
                    {job.status}
                  </Tag>
                  <span className="text-[11px] text-muted">
                    {job.attempts}/{job.maxAttempts} attempts · updated {formatTime(job.updatedAt)}
                  </span>
                </div>
                {job.logs.length === 0 ? (
                  <p className="text-xs text-muted">
                    {job.lastError ??
                      "No attempt trail stored — this job ran before journey logging was enabled."}
                  </p>
                ) : (
                  job.logs.map((log, i) => (
                    <AttemptBlock key={`${log.attempt}-${log.startedAt}`} log={log} defaultOpen={i === 0} />
                  ))
                )}
              </div>
            ))
          )}

          {data.order.status === "failed" && (
            <button
              onClick={async () => {
                await retryFailed.mutateAsync([data.order.id]);
                onClose();
              }}
              disabled={retryFailed.isPending}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-white bg-primary hover:bg-primary/90 disabled:opacity-50 transition-colors"
            >
              <RefreshCw size={14} className={retryFailed.isPending ? "animate-spin" : ""} />
              {retryFailed.isPending ? "Queueing…" : "Retry this order"}
            </button>
          )}
        </div>
      )}
    </Drawer>
  );
}
