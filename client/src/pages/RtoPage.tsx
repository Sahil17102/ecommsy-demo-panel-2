import { useState, useMemo, useDeferredValue } from "react";
import { motion } from "framer-motion";
import {
  RotateCcw,
  Search,
  Calendar,
  MapPin,
  Truck,
  Loader2,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useRtoOrders } from "@/queries/useOrders";
import { formatCurrency, formatDate } from "@/lib/utils";
import { ORDER_STATUS_CONFIG } from "@/lib/ordersConfig";
import { CopyButton, CollapsibleFilters } from "@/components/common";
import type { FilterItem } from "@/components/common";
import type { Order } from "@/lib/ordersTypes";

// ── Phase config ──

const RTO_PHASE_OPTIONS = [
  { value: "", label: "All Phases" },
  { value: "initiated", label: "Initiated" },
  { value: "in_transit", label: "In Transit" },
  { value: "delivered", label: "Delivered" },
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

// ── Order Row ──

function RtoRow({ order, index }: { order: Order; index: number }) {
  const status = ORDER_STATUS_CONFIG[order.status];
  const dateStr = order.rtoReturnedAt ? formatDate(order.rtoReturnedAt) : formatDate(order.updatedAt);

  return (
    <motion.div
      initial={{ opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.035, duration: 0.22 }}
    >
      {/* Desktop */}
      <Link
        to={`/orders/${order.id}`}
        className="group hidden md:grid grid-cols-[minmax(0,1fr)_100px_100px_130px_140px_156px_90px] items-center gap-4 px-5 py-4 hover:bg-surface-muted/40 transition-colors no-underline border-b border-border-light/60 last:border-0"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[13px] font-bold text-foreground truncate">{order.orderId}</span>
          </div>
          <span className="flex items-center gap-1 text-[11px] text-tertiary">
            <Calendar className="w-3 h-3 shrink-0" />
            {dateStr}
          </span>
        </div>

        <div>
          <StatusBadge label={status.label} className={status.className} />
        </div>

        <div className="flex items-center gap-1.5 min-w-0">
          <MapPin className="w-3.5 h-3.5 text-tertiary shrink-0" />
          <span className="text-[12px] text-muted truncate">
            {order.deliveryAddress?.city ?? "—"}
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
      </Link>
    </motion.div>
  );
}

// ── Page ──

const DESKTOP_COLUMNS = [
  { key: "order", label: "Order" },
  { key: "phase", label: "Status" },
  { key: "destination", label: "Dest." },
  { key: "courier", label: "Courier" },
  { key: "awb", label: "AWB" },
  { key: "amount", label: "Amount", className: "text-right" },
];

const TABLE_GRID = "grid-cols-[minmax(0,1fr)_100px_100px_130px_140px_156px_90px]";

export function RtoPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [rtoPhase, setRtoPhase] = useState("");
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();
  const deferredSearch = useDeferredValue(search);
  const { data, isLoading } = useRtoOrders({ page, limit: 20, search: deferredSearch, rtoPhase: rtoPhase || undefined, sortField, sortOrder });

  const orders = data?.orders ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.ceil(total / 20);

  const activeCount = [search, rtoPhase].filter(Boolean).length;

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
      key: "phase",
      label: "RTO Phase",
      width: "160px",
      render: (
        <select
          value={rtoPhase}
          onChange={(e) => { setRtoPhase(e.target.value); setPage(1); }}
          className="w-full px-3 py-1.5 rounded-lg border border-border-light bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40"
        >
          {RTO_PHASE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>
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
          <option value="updatedAt_asc">Updated (oldest)</option>
          <option value="orderAmount_desc">Amount (high to low)</option>
          <option value="orderAmount_asc">Amount (low to high)</option>
        </select>
      ),
    },
  ], [search, rtoPhase, sortField, sortOrder]);

  const clearAllFilters = () => {
    setSearch("");
    setRtoPhase("");
    setPage(1);
  };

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
            <div className="w-8 h-8 rounded-lg bg-orange-500/15 flex items-center justify-center">
              <RotateCcw className="w-4.5 h-4.5 text-orange-500" />
            </div>
            <h1 className="text-lg font-bold text-foreground">RTO</h1>
          </div>
          <p className="text-xs text-muted mt-1">Return to origin — track returned shipments</p>
        </div>
        <span className="hidden lg:inline-flex text-xs font-bold text-orange-500 bg-orange-500/10 border border-orange-500/20 px-3 py-1.5 rounded-full">
          {total} RTO
        </span>
      </div>

      {/* Filters */}
      <div className="mb-4">
        <CollapsibleFilters
          primary={filters}
          activeCount={activeCount}
          onClearAll={clearAllFilters}
          extra={
            <span className="text-xs font-bold text-orange-500 bg-orange-500/10 border border-orange-500/20 px-3 py-1.5 rounded-full lg:hidden">
              {total} RTO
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
          <div className="w-16 h-16 rounded-2xl bg-orange-500/10 flex items-center justify-center mb-5">
            <RotateCcw className="w-8 h-8 text-orange-500" />
          </div>
          <h2 className="text-base font-bold text-foreground mb-2">No RTO orders</h2>
          <p className="text-sm text-muted max-w-sm">
            No return-to-origin orders found. All your shipments are progressing normally.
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
              <span className="text-[10px] font-semibold text-tertiary uppercase tracking-wider">RTO Orders</span>
              <span className="text-[10px] font-bold text-orange-500 bg-orange-50 px-2 py-0.5 rounded-full">{total}</span>
            </div>

            {orders.map((order, i) => (
              <RtoRow key={order.id} order={order} index={i} />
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
    </motion.div>
  );
}
