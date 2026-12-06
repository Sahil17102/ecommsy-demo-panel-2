import { useState, useMemo, useEffect } from "react";
import { motion } from "framer-motion";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Tag, Tooltip } from "antd";
import {
  Plus,
  Upload,
  ArrowRight,
  Search,
  Package,
  Truck,
  CheckCircle2,
  RotateCcw,
  IndianRupee,
  MapPin,
  X,
  Eye,
  FileText,
  Receipt,
  Trash2,
  Pencil,
  AlertTriangle,
  RefreshCw,
  ScrollText,
  Loader2,
  Unlink,
} from "lucide-react";
import { useOrders, useManifestOrders, useCancelOrder, useUnassignAwb, useBulkManifest, useDeleteDraft, useBulkCancel, useRetryFailed, useBulkDocuments } from "@/queries/useOrders";
import { formatCurrency } from "@/lib/utils";
import { ORDER_STATUS_CONFIG } from "@/lib/ordersConfig";
import type { Order, OrderProduct } from "@/lib/ordersTypes";
import type { OrderStats } from "@/lib/ordersApi";
import { ordersApi } from "@/lib/ordersApi";
import { CollapsibleFilters, ResponsiveTable, CopyButton } from "@/components/common";
import type { FilterItem, ResponsiveColumnsType } from "@/components/common";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import { useDebounce } from "@/hooks/useDebounce";
import {
  PAGE_LABELS,
  STATUS_OPTIONS,
  STATUS_TABS,
  PAYMENT_OPTIONS,
  statusesForTab,
  tabIsQueueDriven,
  tabForStatus,
  activeJobLabel,
  isInQueue,
  canManifest,
  canCancel,
  canUnassignAwb,
  canRetry,
  isDraft,
  isFailed,
  failureOf,
  type OrderTabKey,
} from "./config";
import FilterSelect from "./components/FilterSelect";
import { DateRangeFilter, WeightRangeFilter, TextFilter } from "./components/FilterInputs";
import OrderLogsDrawer from "./components/OrderLogsDrawer";

const PAGE_SIZE = 20;

const STATUS_TAG_COLORS: Record<string, string> = {
  failed: "red",
  created: "default",
  processing: "processing",
  booked: "blue",
  pickup_initiated: "cyan",
  shipped: "blue",
  in_transit: "blue",
  out_for_delivery: "geekblue",
  delivered: "green",
  cancelled: "default",
  rto_initiated: "orange",
  rto_in_transit: "orange",
  rto_delivered: "red",
  ndr: "volcano",
  lost: "red",
};

interface OrdersPageProps {
  type?: "b2b" | "b2c";
}

// ── Cell formatting ──

/**
 * Weights are stored in grams; sellers read, filter and are billed in kilograms.
 * Trailing zeros are dropped so a 2 kg parcel doesn't read "2.00 kg".
 */
function formatKg(grams: number | string | null | undefined): string | null {
  const g = Number(grams);
  if (grams == null || !Number.isFinite(g)) return null;
  const kg = g / 1000;
  return `${kg.toFixed(kg < 1 ? 3 : 2).replace(/\.?0+$/, "")} kg`;
}

/** "2 × Blue Tee · SKU TEE-BLU-M" — one line per item, used in the Items tooltip. */
function itemLine(p: OrderProduct): string {
  const sku = p.sku?.trim();
  return `${p.quantity ?? 1} × ${p.name}${sku ? ` · SKU ${sku}` : ""}`;
}

// ── Stat Card ──

function StatCard({
  icon: Icon,
  label,
  value,
  color,
  index,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string | number;
  color: string;
  index: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.06, duration: 0.3 }}
      className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-background-elevated border border-border-light"
    >
      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${color}`}>
        <Icon className="w-4 h-4" />
      </div>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-foreground tabular-nums leading-tight truncate">{value}</p>
        <p className="text-[10px] text-muted uppercase tracking-wide">{label}</p>
      </div>
    </motion.div>
  );
}

// ── Main Page ──

export function OrdersPage({ type }: OrdersPageProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { title, description, icon } = PAGE_LABELS[type ?? "all"];
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();

  // Redirect NDR/RTO statuses to their dedicated pages
  useEffect(() => {
    const urlStatus = searchParams.get("status");
    if (urlStatus === "ndr") {
      navigate("/operations/ndr", { replace: true });
      return;
    }
    if (urlStatus?.startsWith("rto")) {
      navigate("/operations/rto", { replace: true });
      return;
    }
  }, [searchParams, navigate]);

  // Read initial filter values from URL params
  const initialStatus = searchParams.get("status") ?? "";
  const initialPayment = searchParams.get("payment") ?? "";
  const initialSearch = searchParams.get("search") ?? "";

  // A `?status=` deep link (e.g. from the dashboard) selects the tab that spans
  // that status; the status filter then narrows within it.
  const [activeTab, setActiveTab] = useState<OrderTabKey>(() => {
    const urlTab = searchParams.get("tab");
    if (STATUS_TABS.some((t) => t.key === urlTab)) return urlTab as OrderTabKey;
    return tabForStatus(initialStatus);
  });

  const filters = useDeferredFilters(
    {
      search: initialSearch,
      status: initialStatus,
      payment: initialPayment,
      /** `couriers.id` — the real courier, not the aggregator slug. */
      courier: "" as string,
      /** One of the seller's own tags. */
      tag: "" as string,
      /** Substring match on line-item name / SKU / HSN. */
      item: "" as string,
      dateFrom: searchParams.get("dateFrom") ?? "",
      dateTo: searchParams.get("dateTo") ?? "",
      /** Entered in kg; converted to grams before it reaches the API. */
      weightMinKg: "" as string,
      weightMaxKg: "" as string,
    },
    () => setPage(1),
  );

  // Sync filters back to URL (keep URL in sync when filters change)
  useEffect(() => {
    const params = new URLSearchParams();
    if (activeTab !== "all") params.set("tab", activeTab);
    if (filters.applied.status) params.set("status", filters.applied.status);
    if (filters.applied.payment) params.set("payment", filters.applied.payment);
    if (filters.applied.search) params.set("search", filters.applied.search);
    // A date window is the one filter sellers share as a link ("the 12th–14th").
    if (filters.applied.dateFrom) params.set("dateFrom", filters.applied.dateFrom);
    if (filters.applied.dateTo) params.set("dateTo", filters.applied.dateTo);
    setSearchParams(params, { replace: true });
  }, [
    activeTab,
    filters.applied.status,
    filters.applied.payment,
    filters.applied.search,
    filters.applied.dateFrom,
    filters.applied.dateTo,
    setSearchParams,
  ]);

  const debouncedSearch = useDebounce(filters.applied.search, 400);

  // An explicit status filter wins; otherwise the tab's whole status group.
  const tabStatuses = statusesForTab(activeTab);
  const effectiveStatuses = filters.applied.status ? [filters.applied.status] : tabStatuses;

  // The Processing tab is defined by live queue work, not by status: a pickup
  // request or a cancellation leaves the order's status alone. Sending its
  // statuses too would AND them together and hide exactly those rows.
  const queueDriven = tabIsQueueDriven(activeTab);

  const debouncedItem = useDebounce(filters.applied.item, 400);

  // Weights are entered in kg and stored in grams.
  const kgToGrams = (value: string): number | undefined => {
    const kg = Number(value);
    return value.trim() !== "" && Number.isFinite(kg) && kg >= 0 ? Math.round(kg * 1000) : undefined;
  };

  const params = {
    search: debouncedSearch || undefined,
    status: queueDriven ? undefined : effectiveStatuses.length ? effectiveStatuses.join(",") : undefined,
    inQueue: queueDriven || undefined,
    orderType: type?.toUpperCase() || undefined,
    paymentType: filters.applied.payment || undefined,
    courierId: filters.applied.courier || undefined,
    tag: filters.applied.tag || undefined,
    item: debouncedItem || undefined,
    dateFrom: filters.applied.dateFrom || undefined,
    dateTo: filters.applied.dateTo || undefined,
    weightMin: kgToGrams(filters.applied.weightMinKg),
    weightMax: kgToGrams(filters.applied.weightMaxKg),
    page,
    limit: pageSize,
    sortField,
    sortOrder,
  };

  function handleTabChange(key: OrderTabKey) {
    setActiveTab(key);
    setPage(1);
    // The status options are scoped to the tab, so a carried-over value would
    // contradict the new tab.
    filters.setFilter("status", "", true);
  }

  // In-flight rows finish on their own in the background, so the Processing tab
  // polls — otherwise a seller watching a bulk booking sees a frozen list.
  const { data, isLoading, isFetching } = useOrders(params, { refetchInterval: queueDriven ? 10_000 : undefined });
  const orders = data?.orders ?? [];
  const pagination = data?.pagination;
  const stats = data?.stats;

  const manifestOrders = useManifestOrders();
  const bulkManifest = useBulkManifest();
  const cancelOrder = useCancelOrder();
  const unassignAwb = useUnassignAwb();
  const deleteDraft = useDeleteDraft();
  const bulkCancel = useBulkCancel();
  const retryFailed = useRetryFailed();
  const bulkDocs = useBulkDocuments();
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  // Order whose booking journey is open in the logs drawer.
  const [logsFor, setLogsFor] = useState<Order | null>(null);

  const selectedOrders = useMemo(
    () => orders.filter((o) => selectedRowKeys.includes(o.id)),
    [orders, selectedRowKeys],
  );
  // Booked-but-not-shipped orders → bulk ship = request pickup. Mixed couriers ok.
  const manifestableSelected = useMemo(
    () => selectedOrders.filter((o) => canManifest(o)),
    [selectedOrders],
  );
  const canBulkManifest = manifestableSelected.length > 0;

  // Drafts selected → bulk ship = pick couriers + book (on the Ship screen).
  const draftsSelected = useMemo(
    () => selectedOrders.filter((o) => isDraft(o)),
    [selectedOrders],
  );
  // Anything cancellable (drafts, queued, booked, …).
  const cancellableSelected = useMemo(
    () => selectedOrders.filter((o) => canCancel(o)),
    [selectedOrders],
  );
  // Failed bookings that still have a courier + rate → one click re-queues them.
  const retryableSelected = useMemo(
    () => selectedOrders.filter((o) => canRetry(o)),
    [selectedOrders],
  );

  function handleShipSelectedDrafts() {
    if (draftsSelected.length === 0) return;
    navigate("/orders/ship", { state: { orders: draftsSelected } });
  }

  async function handleBulkCancel() {
    if (cancellableSelected.length === 0) return;
    try {
      await bulkCancel.mutateAsync(cancellableSelected.map((o) => o.id));
      setSelectedRowKeys([]);
    } catch {
      // toast handled in hook
    }
  }

  async function handleRetryFailed() {
    if (retryableSelected.length === 0) return;
    try {
      await retryFailed.mutateAsync(retryableSelected.map((o) => o.id));
      setSelectedRowKeys([]);
    } catch {
      // toast handled in hook
    }
  }

  /**
   * Bulk document downloads.
   *
   * Manifest and label need an AWB (there is nothing to hand over, or scan,
   * before one is issued), so those buttons only light up for booked rows. An
   * invoice is a record of the sale and exists from the moment the order does.
   */
  const bookedSelected = useMemo(() => selectedOrders.filter((o) => !!o.awb), [selectedOrders]);

  const bulkDocButtons = [
    {
      key: "manifest",
      label: "Manifest",
      icon: ScrollText,
      title: bookedSelected.length
        ? `One manifest sheet per courier for these ${bookedSelected.length} shipment(s), ready to be signed at pickup`
        : "Manifests need an AWB — book these orders first",
      pending: bulkDocs.manifests.isPending,
      disabled: bookedSelected.length === 0,
      onClick: () => bulkDocs.manifests.mutate(bookedSelected.map((o) => o.id)),
    },
    {
      key: "labels",
      label: "Labels 4×6",
      icon: FileText,
      title: bookedSelected.length
        ? `Download ${bookedSelected.length} shipping label${bookedSelected.length !== 1 ? "s" : ""} as one PDF`
        : "Labels need an AWB — book these orders first",
      pending: bulkDocs.labels.isPending,
      disabled: bookedSelected.length === 0,
      onClick: () => bulkDocs.labels.mutate(bookedSelected.map((o) => o.id)),
    },
    {
      key: "labels-a4",
      label: "Labels A4",
      icon: FileText,
      title: bookedSelected.length ? `Download ${bookedSelected.length} labels on A4 pages` : "Labels need an AWB",
      pending: bulkDocs.labelsA4.isPending,
      disabled: bookedSelected.length === 0,
      onClick: () => bulkDocs.labelsA4.mutate(bookedSelected.map((o) => o.id)),
    },
    {
      key: "invoices",
      label: "Invoices",
      icon: Receipt,
      title: `Download ${selectedOrders.length} invoice${selectedOrders.length !== 1 ? "s" : ""} as one PDF`,
      pending: bulkDocs.invoices.isPending,
      disabled: selectedOrders.length === 0,
      onClick: () => bulkDocs.invoices.mutate(selectedOrders.map((o) => o.id)),
    },
  ];

  async function handleBulkManifest() {
    if (!canBulkManifest) return;
    const ids = manifestableSelected.map((o) => o.id);
    try {
      await bulkManifest.mutateAsync(ids);
      setSelectedRowKeys([]);
    } catch {
      // toast handled in hook
    }
  }

  // Courier and tag choices come from the server, built across ALL of this
  // seller's orders — deriving them from the rows on screen meant picking a
  // courier could hide the very rows that offered it.
  const courierOptions = useMemo(
    () => [
      { value: "", label: "All Couriers" },
      ...(data?.filters?.couriers ?? []).map((c) => ({ value: c.id, label: c.name })),
    ],
    [data?.filters?.couriers],
  );

  // Restore together with the Tag filter below.
  // const tagOptions = useMemo(
  //   () => [
  //     { value: "", label: "All Tags" },
  //     ...(data?.filters?.tags ?? []).map((t) => ({ value: t, label: t })),
  //   ],
  //   [data?.filters?.tags],
  // );

  const activeFilterCount = [
    filters.applied.status,
    filters.applied.payment,
    filters.applied.courier,
    filters.applied.tag,
    filters.applied.item,
    filters.applied.dateFrom || filters.applied.dateTo,
    filters.applied.weightMinKg || filters.applied.weightMaxKg,
  ].filter(Boolean).length + (filters.applied.search ? 1 : 0);

  // Inside a tab, the status filter narrows within that tab's statuses only.
  // A queue-driven tab spans every status by definition, so narrowing by status
  // there would just contradict the tab.
  const statusOptions = useMemo(() => {
    if (activeTab === "all") return STATUS_OPTIONS;
    if (queueDriven) return [{ value: "", label: "All in progress" }];
    return [
      { value: "", label: "All in tab" },
      ...tabStatuses.map((s) => ({ value: s, label: ORDER_STATUS_CONFIG[s].label })),
    ];
  }, [activeTab, queueDriven, tabStatuses]);

  // Tab badge counts. `stats` spans every status (server ignores the status
  // filter when aggregating), so these stay stable as tabs change.
  const tabCounts = useMemo(() => {
    if (!stats) return {} as Record<OrderTabKey, number>;
    const counts = {} as Record<OrderTabKey, number>;
    for (const tab of STATUS_TABS) {
      // Queue-driven tabs get their own server-side count — summing statuses
      // would miss the pickup/cancel jobs that don't change the status.
      counts[tab.key] = tab.inQueue
        ? stats.in_queue ?? stats.queued
        : tab.statuses.length
          ? tab.statuses.reduce((sum, s) => sum + (stats[s] ?? 0), 0)
          : stats.total;
    }
    return counts;
  }, [stats]);

  // Every filter is applied server-side now, so the rows arrive ready to render
  // — the old client-side courier pass silently fought with pagination.
  const filteredOrders = orders;

  // ── Filters ──

  const primaryFilters: FilterItem[] = [
    {
      key: "search",
      label: "Search",
      width: "240px",
      render: (
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-tertiary" />
          <input
            type="text"
            placeholder="Order ID, AWB, customer..."
            value={filters.draft.search}
            onChange={(e) => filters.setFilter("search", e.target.value)}
            className="w-full h-[34px] pl-8 pr-2.5 rounded-lg border border-border-light bg-background text-xs text-foreground placeholder:text-tertiary focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40"
          />
        </div>
      ),
    },
    {
      key: "status",
      label: "Status",
      width: "160px",
      render: <FilterSelect value={filters.draft.status} onChange={(v) => filters.setFilter("status", v)} options={statusOptions} />,
    },
    {
      key: "payment",
      label: "Payment",
      width: "140px",
      render: <FilterSelect value={filters.draft.payment} onChange={(v) => filters.setFilter("payment", v)} options={PAYMENT_OPTIONS} />,
    },
  ];

  const secondaryFilters: FilterItem[] = [
    {
      key: "courier",
      label: "Courier",
      width: "170px",
      render: <FilterSelect value={filters.draft.courier} onChange={(v) => filters.setFilter("courier", v)} options={courierOptions} />,
    },
    // Tag filter hidden for now — tagging isn't exposed to sellers yet (the
    // TagOrdersPopover below is commented out too). The `tag` filter state and
    // its server-side support stay in place so this is a one-line restore.
    // {
    //   key: "tag",
    //   label: "Tag",
    //   width: "150px",
    //   render: <FilterSelect value={filters.draft.tag} onChange={(v) => filters.setFilter("tag", v)} options={tagOptions} />,
    // },
    {
      key: "dateRange",
      label: "Order Date",
      width: "270px",
      render: (
        <DateRangeFilter
          from={filters.draft.dateFrom}
          to={filters.draft.dateTo}
          onChange={({ from, to }) => {
            filters.setFilter("dateFrom", from);
            filters.setFilter("dateTo", to);
          }}
        />
      ),
    },
    {
      key: "weight",
      label: "Weight (kg)",
      width: "220px",
      render: (
        <WeightRangeFilter
          minKg={filters.draft.weightMinKg}
          maxKg={filters.draft.weightMaxKg}
          onChange={({ minKg, maxKg }) => {
            filters.setFilter("weightMinKg", minKg);
            filters.setFilter("weightMaxKg", maxKg);
          }}
        />
      ),
    },
    {
      key: "item",
      label: "Item",
      width: "180px",
      render: (
        <TextFilter
          value={filters.draft.item}
          onChange={(v) => filters.setFilter("item", v)}
          placeholder="Product, SKU or HSN"
        />
      ),
    },
  ];

  // ── Stats ──

  function buildStats(s: OrderStats) {
    const inTransit = s.shipped + s.in_transit + s.out_for_delivery;
    const rto = s.rto_initiated + s.rto_in_transit + s.rto_delivered;
    return [
      { icon: Package, label: "Total", value: s.total, color: "bg-violet-500/10 text-violet-500" },
      { icon: Truck, label: "In Transit", value: inTransit, color: "bg-blue-500/10 text-blue-500" },
      { icon: CheckCircle2, label: "Delivered", value: s.delivered, color: "bg-emerald-500/10 text-emerald-500" },
      { icon: RotateCcw, label: "RTO", value: rto, color: "bg-orange-500/10 text-orange-500" },
      { icon: IndianRupee, label: "Revenue", value: formatCurrency(s.totalRevenue), color: "bg-amber-500/10 text-amber-600" },
    ];
  }

  // ── Download helpers ──

  async function handleDownload(type: "label" | "invoice", order: Order, e: React.MouseEvent) {
    e.stopPropagation();
    if (type === "label") await ordersApi.downloadLabel(order.id, order.awb ?? "");
    else await ordersApi.downloadInvoice(order.id, order.orderId);
  }

  // ── Table columns ──

  /**
   * Only rendered on the Failed tab: the reason and the batch, right in the row.
   * The whole point of the tab is that a seller shouldn't have to click into an
   * order to find out what went wrong.
   */
  const failureColumn: ResponsiveColumnsType<Order>[number] = {
    title: "Why it failed",
    key: "failure",
    width: 280,
    render: (_, r) => {
      const failure = failureOf(r);
      if (!failure?.error) return <span className="text-xs text-muted">—</span>;
      return (
        <div className="min-w-0">
          <Tooltip title={failure.error}>
            <p className="text-xs text-red-500 line-clamp-2 break-words">{failure.error}</p>
          </Tooltip>
          <div className="flex items-center gap-1.5 mt-0.5">
            {failure.batchId && (
              <Tooltip title={`Batch ${failure.batchId}`}>
                <span className="text-[10px] font-mono text-tertiary">batch {failure.batchId.slice(0, 8)}</span>
              </Tooltip>
            )}
            {failure.stage && <span className="text-[10px] text-tertiary">· {failure.stage}</span>}
            {failure.attempts != null && (
              <span className="text-[10px] text-tertiary">· {failure.attempts} attempts</span>
            )}
          </div>
        </div>
      );
    },
  };

  const columns: ResponsiveColumnsType<Order> = [
    {
      title: "Order",
      key: "order",
      width: 180,
      mobileTitle: true,
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      render: (_, r) => {
        // Pinned to IST, which is the calendar the Order Date filter windows on
        // — a browser in another timezone would otherwise show a day the filter
        // disagrees with.
        const date = new Date(r.createdAt).toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          timeZone: "Asia/Kolkata",
        });
        return (
          <div className="min-w-0">
            <Link to={`/orders/${r.id}`} className="text-sm font-medium text-primary hover:text-primary/80 block truncate no-underline">
              {r.orderId}
            </Link>
            <span className="text-xs text-muted block mt-0.5">{date}</span>
          </div>
        );
      },
    },
    {
      title: "Status",
      key: "status",
      width: 140,
      render: (_, r) => {
        const cfg = ORDER_STATUS_CONFIG[r.status];
        // An order being manifested or cancelled keeps its real status, so the
        // in-flight action is shown under the tag rather than replacing it.
        const inFlight = activeJobLabel(r);
        return (
          <div className="min-w-0">
            <Tag color={STATUS_TAG_COLORS[r.status] ?? "default"} bordered={false}>
              {cfg?.label ?? r.status}
            </Tag>
            {inFlight && (
              <span className="flex items-center gap-1 mt-0.5 text-[10px] text-cyan-600 dark:text-cyan-400">
                <Loader2 size={10} className="animate-spin shrink-0" />
                {inFlight}
              </span>
            )}
          </div>
        );
      },
    },
    {
      title: "Payment",
      key: "payment",
      width: 90,
      render: (_, r) => (
        <Tag bordered={false} color={r.paymentType === "cod" ? "orange" : "green"}>
          {r.paymentType?.toUpperCase() ?? "—"}
        </Tag>
      ),
    },
    // What's in the box. The list is filterable by item name / SKU / HSN, so the
    // matching rows have to show what matched instead of making the seller open
    // each order to find it.
    {
      title: "Items",
      key: "items",
      width: 190,
      sorter: true,
      sortDirections: ["ascend", "descend"] as const,
      render: (_, r) => {
        const items = r.products ?? [];
        if (!items.length) return <span className="text-xs text-muted">—</span>;
        const [first] = items;
        const units = items.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0);
        const sku = first.sku?.trim();
        return (
          <Tooltip
            title={
              <div className="space-y-0.5 max-w-[260px] break-words">
                {items.map((p, i) => (
                  <div key={`${p.sku ?? p.name}-${i}`} className="text-[11px]">
                    {itemLine(p)}
                  </div>
                ))}
              </div>
            }
          >
            {/* The column `width` is only a hint while the table lays itself out
                from its content, so a long item name stretched the cell (and the
                whole table) instead of ellipsising. The pixel cap is what makes
                `truncate` bite — the full text lives in the tooltip. */}
            <div className="min-w-0 max-w-[170px]">
              <p className="text-xs text-foreground truncate">{first.name}</p>
              <span className="text-[10px] text-muted block truncate">
                {sku ? `SKU ${sku}` : "no SKU"}
                {items.length > 1 ? ` · +${items.length - 1} more` : ""}
                {units ? ` · ${units} pcs` : ""}
              </span>
            </div>
          </Tooltip>
        );
      },
    },
    // Chargeable weight is what the seller is billed on, so it leads; the dead
    // weight and dimensions behind it explain a bill that looks too high.
    {
      title: "Weight",
      key: "weight",
      width: 120,
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      render: (_, r) => {
        const dead = formatKg(r.weight);
        const charged = formatKg(r.chargeableWeight);
        const dims =
          r.length && r.breadth && r.height
            ? `${r.length}×${r.breadth}×${r.height} cm`
            : null;
        if (!dead && !charged) return <span className="text-xs text-muted">—</span>;
        return (
          <Tooltip
            title={
              <div className="space-y-0.5 text-[11px]">
                {dead && <div>Dead weight: {dead}</div>}
                {charged && <div>Chargeable: {charged}</div>}
                {dims && <div>Dimensions: {dims}</div>}
              </div>
            }
          >
            <div className="min-w-0">
              <p className="text-xs text-foreground tabular-nums truncate">
                {charged ?? dead}
              </p>
              {dims && (
                <span className="text-[10px] text-muted block truncate">{dims}</span>
              )}
            </div>
          </Tooltip>
        );
      },
    },
    {
      title: "Destination",
      key: "destination",
      width: 150,
      render: (_, r) => (
        <span className="text-xs text-muted flex items-center gap-1.5">
          <MapPin size={13} className="text-muted shrink-0" />
          <span className="truncate">{r.deliveryAddress?.city ?? "—"}{r.deliveryAddress?.state ? `, ${r.deliveryAddress.state}` : ""}</span>
        </span>
      ),
    },
    {
      title: "Courier",
      key: "courier",
      width: 140,
      // Show the courier the parcel actually ships with (e.g. "Blue Dart
      // Surface"), not the aggregator account behind it. Falls back to the
      // provider slug for older orders with no resolvable courier.
      render: (_, r) => {
        const name = r.courierName || "Searchcraft Courier";
        return (
          // antd's Tag is an inline-block with no maximum width, so a long
          // courier name grew past the column and printed on top of the AWB
          // beside it. Clamp it to the cell and put the full name on hover.
          <Tooltip title={name}>
            <Tag bordered={false} className="!max-w-full !truncate !align-middle">
              {name}
            </Tag>
          </Tooltip>
        );
      },
    },
    {
      title: "AWB",
      key: "awb",
      width: 160,
      render: (_, r) =>
        r.awb ? (
          <div className="flex items-center gap-1">
            <span className="text-xs font-mono text-foreground truncate">{r.awb}</span>
            <CopyButton text={r.awb} title="Copy AWB" />
          </div>
        ) : (
          <span className="text-xs text-muted">—</span>
        ),
    },
    {
      title: "Amount",
      key: "amount",
      width: 100,
      align: "right",
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      render: (_, r) => (
        <span className="text-sm font-medium text-foreground tabular-nums">
          {r.rate ? formatCurrency(r.rate.totalCharge) : <span className="text-muted">—</span>}
        </span>
      ),
    },
    // Tags column hidden, alongside the Tag filter and the TagOrdersPopover —
    // sellers have no way to set a tag yet, so the column was always "—".
    // Restore all three together; the API still returns `tags` on every row.
    // {
    //   title: "Tags",
    //   key: "tags",
    //   width: 150,
    //   render: (_, r) => {
    //     const tags = r.tags ?? [];
    //     if (!tags.length) return <span className="text-xs text-muted">—</span>;
    //     return (
    //       <Tooltip title={tags.join(", ")}>
    //         <div className="flex items-center gap-1 min-w-0">
    //           {tags.slice(0, 2).map((t) => (
    //             <Tag
    //               key={t}
    //               bordered={false}
    //               color="blue"
    //               className="!m-0 !max-w-[88px] !truncate !align-middle"
    //             >
    //               {t}
    //             </Tag>
    //           ))}
    //           {tags.length > 2 && (
    //             <span className="text-[10px] text-muted shrink-0">+{tags.length - 2}</span>
    //           )}
    //         </div>
    //       </Tooltip>
    //     );
    //   },
    // },
    {
      title: "Actions",
      key: "actions",
      width: 220,
      align: "right",
      fixed: "right",
      mobileMenu: (r: Order) => {
        // Queue owns the row while work is in flight.
        if (isInQueue(r)) {
          return [{ key: "view", icon: <Eye size={14} />, label: "View Details", onClick: () => navigate(`/orders/${r.id}`) }];
        }
        // A failed booking never got an AWB — offer the reason, a retry and the
        // usual draft edits.
        if (isFailed(r)) {
          return [
            { key: "logs", icon: <ScrollText size={14} />, label: "View logs", onClick: () => setLogsFor(r) },
            ...(canRetry(r)
              ? [{ key: "retry", icon: <RefreshCw size={14} />, label: "Retry booking", onClick: async () => { await retryFailed.mutateAsync([r.id]); } }]
              : []),
            { key: "edit", icon: <Pencil size={14} />, label: "Edit & fix", onClick: () => navigate(`/orders/${r.id}/edit`) },
            { key: "ship", icon: <Truck size={14} />, label: "Pick another courier", onClick: () => navigate("/orders/ship", { state: { orders: [r] } }) },
            { key: "delete", icon: <Trash2 size={14} />, label: "Delete", danger: true, onClick: async () => { await deleteDraft.mutateAsync(r.id); } },
          ];
        }
        // Drafts have no AWB — offer Edit / Ship (pick courier + book) / Delete.
        if (isDraft(r)) {
          return [
            { key: "view", icon: <Eye size={14} />, label: "View Details", onClick: () => navigate(`/orders/${r.id}`) },
            { key: "edit", icon: <Pencil size={14} />, label: "Edit Order", onClick: () => navigate(`/orders/${r.id}/edit`) },
            { key: "ship", icon: <Truck size={14} />, label: "Book & Ship", onClick: () => navigate("/orders/ship", { state: { orders: [r] } }) },
            { key: "delete", icon: <Trash2 size={14} />, label: "Delete Order", danger: true, onClick: async () => { await deleteDraft.mutateAsync(r.id); } },
          ];
        }
        const items: any[] = [
          {
            key: "view",
            icon: <Eye size={14} />,
            label: "View Details",
            onClick: () => navigate(`/orders/${r.id}`),
          },
          { key: "d1", type: "divider" as const },
          {
            key: "label",
            icon: <FileText size={14} />,
            label: "Download Label (4×6)",
            onClick: () => ordersApi.downloadLabel(r.id, r.awb ?? ""),
          },
          {
            key: "label-a4",
            icon: <FileText size={14} />,
            label: "Download Label (A4)",
            onClick: () => ordersApi.downloadLabel(r.id, r.awb ?? "", "a4"),
          },
          {
            key: "invoice",
            icon: <Receipt size={14} />,
            label: "Download Invoice",
            onClick: () => ordersApi.downloadInvoice(r.id, r.orderId),
          },
        ];
        // Manifest for this one shipment — same courier-wise sheet as the bulk
        // download. Needs an AWB: there is nothing to hand over without one.
        if (r.awb) {
          items.push({
            key: "manifest-download",
            icon: <ScrollText size={14} />,
            label: "Download Manifest",
            onClick: () => ordersApi.downloadOrderManifest(r.id, r.orderId),
          });
        }
        if (canManifest(r)) {
          items.splice(1, 0, {
            key: "manifest",
            icon: <Truck size={14} />,
            label: "Request Pickup",
            onClick: async () => { await manifestOrders.mutateAsync([r.id]); },
          });
        }
        if (canCancel(r)) {
          items.splice(canManifest(r) ? 2 : 1, 0, {
            key: "cancel",
            icon: <X size={14} />,
            label: "Cancel Order",
            danger: true,
            onClick: async () => { await cancelOrder.mutateAsync({ id: r.id }); },
          });
        }
        // Sits above Cancel because it is the softer of the two: the shipment is
        // unbooked and the freight refunded, but the order itself survives and
        // goes back to New Orders to be re-couriered.
        if (canUnassignAwb(r)) {
          items.splice(canManifest(r) ? 2 : 1, 0, {
            key: "unassign-awb",
            icon: <Unlink size={14} />,
            label: "Unassign AWB",
            onClick: async () => { await unassignAwb.mutateAsync({ id: r.id }); },
          });
        }
        return items;
      },
      render: (_, r) => {
        // Work in flight — booking, retrying, pickup or cancellation. The
        // worker owns the row until it finishes, so no actions are offered.
        if (isInQueue(r)) {
          return (
            <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
              <Loader2 size={12} className="animate-spin text-cyan-600 dark:text-cyan-400" />
              <span className="text-[11px] text-cyan-600 dark:text-cyan-400">
                {activeJobLabel(r) ?? "Working…"}
              </span>
            </div>
          );
        }
        // Failed rows lead with the two things a seller needs: what happened
        // (logs) and another go at it (retry).
        if (isFailed(r)) {
          return (
            <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
              <Tooltip title="See exactly what happened, step by step">
                <button
                  onClick={(e) => { e.stopPropagation(); setLogsFor(r); }}
                  className="px-2 py-1 text-[11px] font-medium rounded-md border border-border-light text-muted hover:text-foreground hover:bg-surface-muted transition-colors inline-flex items-center gap-1"
                >
                  <ScrollText size={12} /> Logs
                </button>
              </Tooltip>
              {canRetry(r) ? (
                <Tooltip title="Send this order back through the booking queue">
                  <button
                    onClick={async (e) => { e.stopPropagation(); await retryFailed.mutateAsync([r.id]); }}
                    disabled={retryFailed.isPending}
                    className="px-2 py-1 text-[11px] font-medium rounded-md bg-primary text-white hover:bg-primary/90 disabled:opacity-50 transition-colors inline-flex items-center gap-1"
                  >
                    <RefreshCw size={12} /> Retry
                  </button>
                </Tooltip>
              ) : (
                <Tooltip title="This order lost its courier or rate — pick one again">
                  <button
                    onClick={(e) => { e.stopPropagation(); navigate("/orders/ship", { state: { orders: [r] } }); }}
                    className="px-2 py-1 text-[11px] font-medium rounded-md bg-primary text-white hover:bg-primary/90 transition-colors inline-flex items-center gap-1"
                  >
                    <Truck size={12} /> Pick courier
                  </button>
                </Tooltip>
              )}
              <Tooltip title="Edit & fix">
                <button
                  onClick={(e) => { e.stopPropagation(); navigate(`/orders/${r.id}/edit`); }}
                  className="p-1.5 rounded hover:bg-surface-muted transition-colors text-muted hover:text-foreground"
                >
                  <Pencil size={14} />
                </button>
              </Tooltip>
              <Tooltip title="Delete">
                <button
                  onClick={async (e) => { e.stopPropagation(); await deleteDraft.mutateAsync(r.id); }}
                  className="p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors text-muted hover:text-red-500"
                >
                  <Trash2 size={14} />
                </button>
              </Tooltip>
            </div>
          );
        }
        // Draft / queued rows: no AWB, so no label/invoice. Bookable drafts get
        // Ship; incomplete ones get "Assign courier" (→ edit). Queued rows are
        // in-flight at the courier via the worker.
        if (isDraft(r)) {
          return (
            <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
              <Tooltip title="Edit order">
                <button
                  onClick={(e) => { e.stopPropagation(); navigate(`/orders/${r.id}/edit`); }}
                  className="p-1.5 rounded hover:bg-surface-muted transition-colors text-muted hover:text-foreground"
                >
                  <Pencil size={14} />
                </button>
              </Tooltip>
              <Tooltip title="Pick a courier, book & ship">
                <button
                  onClick={(e) => { e.stopPropagation(); navigate("/orders/ship", { state: { orders: [r] } }); }}
                  className="px-2 py-1 text-[11px] font-medium rounded-md bg-primary text-white hover:bg-primary/90 transition-colors inline-flex items-center gap-1"
                >
                  <Truck size={12} /> Book &amp; Ship
                </button>
              </Tooltip>
              <Tooltip title="Delete order">
                <button
                  onClick={async (e) => { e.stopPropagation(); await deleteDraft.mutateAsync(r.id); }}
                  className="p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors text-muted hover:text-red-500"
                >
                  <Trash2 size={14} />
                </button>
              </Tooltip>
            </div>
          );
        }
        return (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {canManifest(r) && (
            <Tooltip title="Hand to courier & request pickup">
              <button
                onClick={async (e) => { e.stopPropagation(); await manifestOrders.mutateAsync([r.id]); }}
                className="px-2 py-1 text-[11px] font-medium rounded-md bg-primary text-white hover:bg-primary/90 transition-colors inline-flex items-center gap-1"
              >
                <Truck size={12} /> Request Pickup
              </button>
            </Tooltip>
          )}
          {canCancel(r) && (
            <Tooltip title="Cancel Order">
              <button
                onClick={async (e) => { e.stopPropagation(); await cancelOrder.mutateAsync({ id: r.id }); }}
                className="px-2 py-1 text-[11px] font-medium rounded-md text-red-500 border border-red-200 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
              >
                Cancel
              </button>
            </Tooltip>
          )}
          <Tooltip title="Download Label">
            <button
              onClick={(e) => handleDownload("label", r, e)}
              className="p-1.5 rounded hover:bg-surface-muted transition-colors text-muted hover:text-foreground"
            >
              <FileText size={14} />
            </button>
          </Tooltip>
          <Tooltip title="Download Invoice">
            <button
              onClick={(e) => handleDownload("invoice", r, e)}
              className="p-1.5 rounded hover:bg-surface-muted transition-colors text-muted hover:text-foreground"
            >
              <Receipt size={14} />
            </button>
          </Tooltip>
        </div>
        );
      },
    },
  ];

  // On the Failed tab, swap the always-empty AWB column for the failure reason.
  const visibleColumns = useMemo(() => {
    if (activeTab !== "failed") return columns;
    const withoutAwb = columns.filter((c) => c.key !== "awb");
    const statusIdx = withoutAwb.findIndex((c) => c.key === "status");
    return [
      ...withoutAwb.slice(0, statusIdx + 1),
      failureColumn,
      ...withoutAwb.slice(statusIdx + 1),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, columns, failureColumn]);

  // ── Empty States ──

  if (!isLoading && stats?.total === 0) {
    return (
      <motion.div
        key={type ?? "all"}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-0 sm:justify-between mb-5">
          <div>
            <h1 className="text-lg font-bold text-foreground">{title}</h1>
            <p className="text-xs text-muted mt-0.5">{description}</p>
          </div>
        </div>
        <div className="bg-background-elevated rounded-2xl border border-border-light p-12 sm:p-16 flex flex-col items-center text-center">
          <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mb-5">
            {icon}
          </div>
          <h2 className="text-base font-bold text-foreground mb-2">
            No {type ? `${type.toUpperCase()} ` : ""}orders yet
          </h2>
          <p className="text-sm text-muted max-w-sm mb-6">
            Create your first shipping order one at a time, or upload many at once with a CSV.
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <Link
              to="/orders/create"
              className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-primary border-2 border-primary/20 hover:bg-primary/[0.04] transition-colors no-underline"
            >
              Create your first order
              <ArrowRight className="w-4 h-4" />
            </Link>
            {(type === "b2c" || type === "b2b") && (
              <Link
                to={`/orders/${type}/bulk-upload`}
                className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-foreground border border-border-light hover:bg-surface-muted transition-colors no-underline"
              >
                <Upload className="w-4 h-4" />
                Bulk Upload
              </Link>
            )}
          </div>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      key={type ?? "all"}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="space-y-4"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-0 sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-foreground">{title}</h1>
          <p className="text-xs text-muted mt-0.5">{description}</p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          {(type === "b2c" || type === "b2b") && (
            <Link
              to={`/orders/${type}/bulk-upload`}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-semibold text-foreground border border-border-light hover:bg-surface-muted transition-colors no-underline"
            >
              <Upload className="w-4 h-4" />
              Bulk Upload
            </Link>
          )}
          <Link
            to="/orders/create"
            className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-accent to-accent-hover shadow-sm hover:shadow-md transition-shadow no-underline flex-1 sm:flex-initial"
          >
            <Plus className="w-4 h-4" />
            Create Order
          </Link>
        </div>
      </div>

      {/* Status tabs */}
      <div className="border-b border-border-light">
        <nav className="flex gap-0 -mb-px overflow-x-auto">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.key}
              onClick={() => handleTabChange(tab.key)}
              className={`flex items-center gap-1.5 px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === tab.key
                  ? "border-primary text-primary"
                  : "border-transparent text-muted hover:text-foreground hover:border-border"
              }`}
            >
              {tab.label}
              {tabCounts[tab.key] != null && (
                <span
                  className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-medium tabular-nums ${
                    activeTab === tab.key ? "bg-primary text-white" : "bg-surface-muted text-muted"
                  }`}
                >
                  {tabCounts[tab.key]}
                </span>
              )}
            </button>
          ))}
        </nav>
      </div>

      {/* Selection action bar */}
      {selectedRowKeys.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 px-3 py-2 rounded-xl bg-primary/[0.04] border border-primary/20 text-xs">
          <span className="font-medium text-foreground">
            {selectedRowKeys.length} selected
          </span>
          {draftsSelected.length > 0 && (
            <span className="text-muted">· {draftsSelected.length} new order{draftsSelected.length !== 1 ? "s" : ""}</span>
          )}
          {manifestableSelected.length > 0 && (
            <span className="text-muted">· {manifestableSelected.length} ready for pickup</span>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button
              onClick={() => setSelectedRowKeys([])}
              className="text-xs text-muted hover:text-foreground"
            >
              Clear
            </button>

            {/* <TagOrdersPopover
              orderIds={selectedOrders.map((o) => o.id)}
              existingTags={data?.filters?.tags ?? []}
              onDone={() => setSelectedRowKeys([])}
            /> */}

            {/* Bulk documents — one PDF each, a page per selected order. */}
            {bulkDocButtons.map(({ key, label, icon: Icon, title, pending, onClick, disabled }) => (
              <Tooltip key={key} title={title}>
                <button
                  onClick={onClick}
                  disabled={disabled || pending}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold text-foreground border border-border-light hover:bg-surface-muted disabled:opacity-40 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5"
                >
                  {pending ? <Loader2 size={13} className="animate-spin" /> : <Icon size={13} />}
                  {label}
                </button>
              </Tooltip>
            ))}
            {cancellableSelected.length > 0 && (
              <Tooltip title="Cancel the selected orders">
                <button
                  onClick={handleBulkCancel}
                  disabled={bulkCancel.isPending}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold text-red-500 border border-red-200 hover:bg-red-50 dark:hover:bg-red-500/10 disabled:opacity-40 transition-colors inline-flex items-center gap-1.5"
                >
                  <X size={13} />
                  {bulkCancel.isPending ? "Cancelling…" : `Cancel ${cancellableSelected.length}`}
                </button>
              </Tooltip>
            )}
            {retryableSelected.length > 0 && (
              <Tooltip title="Send these failed orders back through the booking queue">
                <button
                  onClick={handleRetryFailed}
                  disabled={retryFailed.isPending}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold bg-primary text-white hover:bg-primary/90 disabled:opacity-40 transition-colors inline-flex items-center gap-1.5"
                >
                  <RefreshCw size={13} className={retryFailed.isPending ? "animate-spin" : ""} />
                  {retryFailed.isPending ? "Queueing…" : `Retry ${retryableSelected.length}`}
                </button>
              </Tooltip>
            )}
            {draftsSelected.length > 0 && (
              <Tooltip title="Pick couriers for these orders and book them">
                <button
                  onClick={handleShipSelectedDrafts}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold bg-primary text-white hover:bg-primary/90 transition-colors inline-flex items-center gap-1.5"
                >
                  <Truck size={13} />
                  {`Book & Ship ${draftsSelected.length} new order${draftsSelected.length !== 1 ? "s" : ""}`}
                </button>
              </Tooltip>
            )}
            {manifestableSelected.length > 0 && (
              <Tooltip title="Hand these shipments to their couriers and request pickup">
                <button
                  onClick={handleBulkManifest}
                  disabled={!canBulkManifest || bulkManifest.isPending}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold bg-primary text-white disabled:opacity-40 disabled:cursor-not-allowed hover:bg-primary/90 transition-colors inline-flex items-center gap-1.5"
                >
                  <Truck size={13} />
                  {bulkManifest.isPending ? "Requesting…" : `Request Pickup ${manifestableSelected.length ? `(${manifestableSelected.length})` : ""}`}
                </button>
              </Tooltip>
            )}
          </div>
        </div>
      )}

      {/* Stats */}
      {stats && stats.total > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          {buildStats(stats).map((s, i) => (
            <StatCard key={s.label} icon={s.icon} label={s.label} value={s.value} color={s.color} index={i} />
          ))}
        </div>
      )}

      {/* Filters */}
      <CollapsibleFilters
        primary={primaryFilters}
        secondary={secondaryFilters}
        activeCount={activeFilterCount}
        onApply={filters.apply}
        onClearAll={filters.clearAll}
        extra={
          pagination ? (
            <span className="text-[11px] font-medium text-muted tabular-nums">
              {pagination.total} order{pagination.total !== 1 ? "s" : ""}
            </span>
          ) : null
        }
      />

      {/* The Processing tab spans every kind of queue work, not one status */}
      {queueDriven && (
        <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-cyan-500/[0.05] border border-cyan-500/20">
          <Loader2 size={15} className="text-cyan-600 dark:text-cyan-400 mt-0.5 shrink-0 animate-spin" />
          <p className="text-xs text-muted">
            Orders the background queue is working on right now — booking, retrying, requesting pickup or
            cancelling. They move to their next tab on their own; this list refreshes every few seconds. Anything
            that can't be booked ends up in <span className="font-medium text-foreground">Failed</span> with the reason.
          </p>
        </div>
      )}

      {/* What the Failed tab is, in one line — sellers land here from a bulk upload */}
      {activeTab === "failed" && (stats?.failed ?? 0) > 0 && (
        <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-red-500/[0.05] border border-red-500/20">
          <AlertTriangle size={15} className="text-red-500 mt-0.5 shrink-0" />
          <p className="text-xs text-muted">
            These orders were sent to the courier but couldn't be booked — nothing was charged and no AWB was
            issued. Read the reason on each row, fix it if needed, then <span className="font-medium text-foreground">Retry</span>.
            Open <span className="font-medium text-foreground">Logs</span> for the full step-by-step journey.
          </p>
        </div>
      )}

      {/* Table */}

      <ResponsiveTable
        columns={visibleColumns}
        dataSource={filteredOrders}
        rowKey="id"
        loading={isFetching}
        size="small"
        rowSelection={
          {
                selectedRowKeys,
                onChange: setSelectedRowKeys,
                // Selectable if it supports any bulk action: ship (drafts /
                // booked), retry or cancel. Terminal statuses (delivered,
                // cancelled) aren't — nor is anything the queue is already
                // working on, so a bulk action can never double up on it.
                // An already-selected row stays enabled so it can be unselected
                // even after the queue picks it up.
                getCheckboxProps: (r: Order) => ({
                  disabled:
                    !selectedRowKeys.includes(r.id) &&
                    (isInQueue(r) || (!canManifest(r) && !canCancel(r) && !isDraft(r) && !canRetry(r))),
                }),
              }
        }
        onChange={(_pagination, _filters, sorter) => {
          if (!Array.isArray(sorter) && sorter.order) {
            const fieldMap: Record<string, string> = {
              order: "createdAt",
              amount: "rate.totalCharge",
              weight: "weight",
              // Sorts on the first line item's name — the one the cell shows.
              items: "item",
            };
            setSortField(fieldMap[sorter.columnKey as string] ?? "createdAt");
            setSortOrder(sorter.order === "ascend" ? "asc" : "desc");
          } else {
            setSortField(undefined);
            setSortOrder(undefined);
          }
        }}
        onRow={(record) => ({
          onClick: () => navigate(`/orders/${record.id}`),
          className: "cursor-pointer",
        })}
        pagination={
          pagination
            ? {
                current: pagination.page,
                pageSize: pagination.limit,
                total: pagination.total,
                onChange: (p: number, size: number) => {
                  if (size !== pageSize) {
                    setPageSize(size);
                    setPage(1);
                  } else {
                    setPage(p);
                  }
                },
                showSizeChanger: true,
                pageSizeOptions: ["10", "20", "50", "100"],
                showTotal: (total: number, range: [number, number]) =>
                  `${range[0]}–${range[1]} of ${total}`,
              }
            : false
        }
        scroll={{ x: 1440 }}
        locale={{
          emptyText:
            activeTab === "failed"
              ? "Nothing failed — every order went through."
              : queueDriven
                ? "Nothing in the queue right now."
                : "No matching orders",
        }}
      />

      <OrderLogsDrawer
        orderId={logsFor?.id ?? null}
        orderNumber={logsFor?.orderId}
        onClose={() => setLogsFor(null)}
      />
    </motion.div>
  );
}
