import { useState, useMemo, useDeferredValue } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  PackageX,
  Search,
  RotateCcw,
  ArrowRightLeft,
  Calendar,
  MapPin,
  Truck,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useNdrOrders, useNdrAction } from "@/queries/useOrders";
import { formatCurrency, formatDate } from "@/lib/utils";
import { ORDER_STATUS_CONFIG } from "@/lib/ordersConfig";
import { CopyButton, CollapsibleFilters } from "@/components/common";
import type { FilterItem } from "@/components/common";
import type { Order } from "@/lib/ordersTypes";

// ── NDR action options ──

const NDR_ACTIONS = [
  { value: "reattempt" as const, label: "Reattempt", icon: RotateCcw },
  { value: "rto" as const, label: "RTO", icon: ArrowRightLeft },
  { value: "reschedule" as const, label: "Reschedule", icon: RotateCcw },
];

// ── Sub-components ──

function StatusBadge({ label, className }: { label: string; className: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-full border ${className}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-current opacity-70" />
      {label}
    </span>
  );
}

// ── NDR Action Modal ──

function NdrActionModal({
  order,
  onClose,
}: {
  order: Order;
  onClose: () => void;
}) {
  const [action, setAction] = useState<"reattempt" | "rto" | "reschedule" | null>(null);
  const [remarks, setRemarks] = useState("");
  const ndrAction = useNdrAction();

  const handleSubmit = () => {
    if (!action) return;
    ndrAction.mutate(
      { id: order.id, action, remarks },
      { onSuccess: () => { onClose(); } },
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        transition={{ duration: 0.15 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-background-elevated rounded-2xl border border-border-light shadow-xl p-6 w-full max-w-md mx-4"
      >
        <h3 className="text-sm font-bold text-foreground mb-1">NDR Action</h3>
        <p className="text-xs text-muted mb-4">
          Order: <span className="font-mono font-semibold">{order.orderId}</span> — AWB: <span className="font-mono">{order.awb}</span>
        </p>

        <div className="flex gap-2 mb-4">
          {NDR_ACTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => setAction(opt.value)}
              className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-all ${
                action === opt.value
                  ? opt.value === "rto"
                    ? "border-red-300 bg-red-50 text-red-600"
                    : "border-primary/40 bg-primary/[0.06] text-primary"
                  : "border-border-light text-muted hover:border-primary/20"
              }`}
            >
              <opt.icon className="w-3.5 h-3.5" />
              {opt.label}
            </button>
          ))}
        </div>

        <textarea
          placeholder="Remarks (optional)"
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
          rows={3}
          className="w-full rounded-xl border border-border-light bg-background px-3 py-2 text-sm text-foreground placeholder:text-tertiary focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 resize-none mb-4"
        />

        {action === "rto" && (
          <div className="rounded-xl border border-orange-200 bg-orange-50 p-3 text-xs text-orange-700 mb-4">
            RTO charges will be debited from your wallet.
          </div>
        )}

        <div className="flex gap-2 justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-muted border border-border-light hover:bg-surface-muted/40 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={!action || ndrAction.isPending}
            className={`px-4 py-2 rounded-xl text-xs font-semibold text-white transition-all disabled:opacity-50 ${
              action === "rto"
                ? "bg-red-500 hover:bg-red-600"
                : "bg-primary hover:bg-primary/90"
            }`}
          >
            {ndrAction.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1 inline" /> : null}
            Confirm {action ?? "Action"}
          </button>
        </div>
      </motion.div>
    </div>
  );
}

// ── Order Row ──

function NdrRow({ order, index, onAction }: { order: Order; index: number; onAction: (order: Order) => void }) {
  const status = ORDER_STATUS_CONFIG[order.status];
  const createdDate = order.ndrAttemptedAt ? formatDate(order.ndrAttemptedAt) : formatDate(order.createdAt);

  return (
    <motion.div
      initial={{ opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.035, duration: 0.22 }}
    >
      {/* Desktop */}
      <Link
        to={`/orders/${order.id}`}
        className="group hidden md:grid grid-cols-[minmax(0,1fr)_130px_140px_156px_90px_130px] items-center gap-4 px-5 py-4 hover:bg-surface-muted/40 transition-colors no-underline border-b border-border-light/60 last:border-0"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[13px] font-bold text-foreground truncate">{order.orderId}</span>
            <StatusBadge label={status.label} className={status.className} />
          </div>
          <span className="flex items-center gap-1 text-[11px] text-tertiary">
            <Calendar className="w-3 h-3 shrink-0" />
            {createdDate}
          </span>
        </div>

        <div className="flex items-center gap-1.5 min-w-0">
          <MapPin className="w-3.5 h-3.5 text-tertiary shrink-0" />
          <span className="text-[12px] text-muted truncate">
            {order.deliveryAddress?.city ?? "—"}, {order.deliveryAddress?.pincode ?? "—"}
          </span>
        </div>

        <div className="flex items-center min-w-0">
          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] bg-primary/[0.06] border border-primary/[0.12] text-primary font-bold truncate max-w-full">
            <Truck className="w-3 h-3 shrink-0" />
            <span className="truncate">{order.courierName || "Searchcraft Courier"}</span>
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.preventDefault()}>
          <span className="text-[12px] font-semibold text-foreground font-mono truncate">{order.awb}</span>
          <span className="opacity-0 group-hover:opacity-100 transition-opacity">
            <CopyButton text={order.awb ?? ""} title="Copy AWB" />
          </span>
        </div>

        <div className="text-right shrink-0">
          <p className="text-[13px] font-bold text-foreground tabular-nums">{formatCurrency(order.orderAmount)}</p>
        </div>

        <div className="flex items-center justify-end" onClick={(e) => e.preventDefault()}>
          <button
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); onAction(order); }}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold rounded-lg bg-primary text-white shadow-sm shadow-primary/20 hover:bg-primary/90 transition-all"
          >
            <AlertTriangle className="w-3 h-3" />
            Take Action
          </button>
        </div>
      </Link>

      {/* Mobile */}
      <Link
        to={`/orders/${order.id}`}
        className="group flex md:hidden flex-col px-4 py-3.5 gap-2.5 hover:bg-surface-muted/40 transition-colors no-underline border-b border-border-light/60 last:border-0"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-bold text-foreground truncate">{order.orderId}</p>
            <div className="flex items-center gap-1.5 mt-1">
              <StatusBadge label={status.label} className={status.className} />
            </div>
          </div>
          <div className="text-right shrink-0">
            <p className="text-[13px] font-bold text-foreground tabular-nums">{formatCurrency(order.orderAmount)}</p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-border-light/50">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex items-center gap-1 text-[11px] text-muted shrink-0">
              <MapPin className="w-3 h-3 text-tertiary shrink-0" />
              {order.deliveryAddress?.city ?? "—"}
            </span>
            <span className="text-[12px] font-semibold font-mono text-foreground truncate">{order.awb}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 pt-2 border-t border-border-light/50" onClick={(e) => e.preventDefault()}>
          <button
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); onAction(order); }}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold rounded-lg bg-primary text-white shadow-sm shadow-primary/20 hover:bg-primary/90 transition-all"
          >
            <AlertTriangle className="w-3 h-3" />
            Take Action
          </button>
        </div>
      </Link>
    </motion.div>
  );
}

// ── Page ──

const DESKTOP_COLUMNS = [
  { key: "order", label: "Order" },
  { key: "destination", label: "Destination" },
  { key: "courier", label: "Courier" },
  { key: "awb", label: "AWB" },
  { key: "amount", label: "Amount", className: "text-right" },
  { key: "actions", label: "", className: "text-right" },
];

const TABLE_GRID = "grid-cols-[minmax(0,1fr)_130px_140px_156px_90px_130px]";

export function NdrPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();
  const deferredSearch = useDeferredValue(search);
  const { data, isLoading } = useNdrOrders({ page, limit: 20, search: deferredSearch, sortField, sortOrder });
  const [actionOrder, setActionOrder] = useState<Order | null>(null);

  const orders = data?.orders ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.ceil(total / 20);

  const filters: FilterItem[] = useMemo(() => [
    {
      key: "search",
      label: "Search",
      width: "260px",
      render: (
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-tertiary" />
          <input
            type="text"
            placeholder="Order ID, AWB..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-border-light bg-background text-sm text-foreground placeholder:text-tertiary focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40"
          />
        </div>
      ),
    },
    {
      key: "sort",
      label: "Sort",
      width: "180px",
      render: (
        <select
          value={sortField ? `${sortField}_${sortOrder}` : ""}
          onChange={(e) => {
            const v = e.target.value;
            if (!v) { setSortField(undefined); setSortOrder(undefined); return; }
            const [f, o] = v.split("_") as [string, "asc" | "desc"];
            setSortField(f); setSortOrder(o);
          }}
          className="w-full py-1.5 px-2.5 rounded-lg border border-border-light bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40"
        >
          <option value="">Latest first</option>
          <option value="ndrAttemptedAt_asc">NDR Date (oldest)</option>
          <option value="orderAmount_desc">Amount (high to low)</option>
          <option value="orderAmount_asc">Amount (low to high)</option>
        </select>
      ),
    },
  ], [search, sortField, sortOrder]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="max-w-5xl mx-auto"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-0 sm:justify-between mb-6">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-rose-100 flex items-center justify-center">
              <PackageX className="w-4.5 h-4.5 text-rose-500" />
            </div>
            <h1 className="text-lg font-bold text-foreground">NDR</h1>
          </div>
          <p className="text-xs text-muted mt-1">Non-delivery reports — take action on failed deliveries</p>
        </div>
        <span className="hidden lg:inline-flex text-xs font-bold text-rose-500 bg-rose-50 border border-rose-200/60 px-3 py-1.5 rounded-full">
          {total} NDR
        </span>
      </div>

      {/* Filters */}
      <div className="mb-4">
        <CollapsibleFilters
          primary={filters}
          activeCount={search ? 1 : 0}
          onClearAll={() => { setSearch(""); setPage(1); }}
          extra={
            <span className="text-xs font-bold text-rose-500 bg-rose-50 border border-rose-200/60 px-3 py-1.5 rounded-full lg:hidden">
              {total} NDR
            </span>
          }
        />
      </div>

      {/* Loading */}
      {isLoading && (
        <div className="bg-background-elevated rounded-2xl border border-border-light p-12 flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </div>
      )}

      {/* Empty */}
      {!isLoading && orders.length === 0 && (
        <motion.div
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          className="bg-background-elevated rounded-2xl border border-border-light p-12 sm:p-16 flex flex-col items-center text-center"
        >
          <div className="w-16 h-16 rounded-2xl bg-rose-50 flex items-center justify-center mb-5">
            <PackageX className="w-8 h-8 text-rose-500" />
          </div>
          <h2 className="text-base font-bold text-foreground mb-2">No NDR orders</h2>
          <p className="text-sm text-muted max-w-sm">
            No non-delivery reports found. All your deliveries are on track!
          </p>
        </motion.div>
      )}

      {/* Orders list */}
      {!isLoading && orders.length > 0 && (
        <>
          <div className="bg-background-elevated rounded-2xl border border-border-light overflow-hidden">
            <div className={`hidden md:grid ${TABLE_GRID} items-center gap-4 px-5 py-2.5 border-b border-border-light bg-surface-muted/30`}>
              {DESKTOP_COLUMNS.map(({ key, label, className }) => (
                <span key={key} className={`text-[10px] font-semibold text-tertiary uppercase tracking-wider ${className ?? ""}`}>
                  {label}
                </span>
              ))}
            </div>

            <div className="flex md:hidden items-center justify-between px-4 py-2.5 border-b border-border-light bg-surface-muted/30">
              <span className="text-[10px] font-semibold text-tertiary uppercase tracking-wider">NDR Orders</span>
              <span className="text-[10px] font-bold text-rose-500 bg-rose-50 px-2 py-0.5 rounded-full">{total}</span>
            </div>

            {orders.map((order, i) => (
              <NdrRow key={order.id} order={order} index={i} onAction={setActionOrder} />
            ))}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-2 mt-4">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-border-light text-muted hover:bg-surface-muted/40 disabled:opacity-40 transition-colors"
              >
                Previous
              </button>
              <span className="text-xs text-muted">
                Page {page} of {totalPages}
              </span>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page === totalPages}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-border-light text-muted hover:bg-surface-muted/40 disabled:opacity-40 transition-colors"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}

      {/* NDR Action Modal */}
      <AnimatePresence>
        {actionOrder && (
          <NdrActionModal order={actionOrder} onClose={() => setActionOrder(null)} />
        )}
      </AnimatePresence>
    </motion.div>
  );
}
