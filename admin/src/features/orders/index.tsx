import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Tag, Input, Select, Tooltip, Button, DatePicker } from "antd";
import dayjs from "dayjs";
import {
  Package,
  Search,
  MapPin,
  Truck,
  CheckCircle2,
  PackageX,
  RotateCcw,
  IndianRupee,
  Download,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import CollapsibleFilters from "@/components/common/CollapsibleFilters";
import { CopyButton } from "@/components/common/CopyButton";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { formatCurrency, formatDate, exportToCsv } from "@/lib/utils";
import { useDebounce } from "@/hooks/useDebounce";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import { DEFAULT_PAGE_SIZE } from "@/lib/config";
import { useAdminOrders } from "./queries";
import { useUsers } from "@/features/users/queries";
import type { OrderListItem, OrderStatus } from "./types";
import {
  STATUS_CONFIG,
  STATUS_OPTIONS,
  STATUS_TABS,
  formatAddressParts,
  isB2b,
  orderTypeLabel,
  statusMeta,
  statusesForTab,
  tabIsQueueDriven,
  activeJobLabel,
  tabForStatuses,
  type OrderTabKey,
} from "./config";

export default function OrdersPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();

  // `?status=` deep links carry one status, a CSV list, or a repeated param.
  const initialStatuses = searchParams.getAll("status").flatMap((s) => s.split(",")).filter(Boolean);

  const [activeTab, setActiveTab] = useState<OrderTabKey>(() => {
    const urlTab = searchParams.get("tab");
    if (STATUS_TABS.some((t) => t.key === urlTab)) return urlTab as OrderTabKey;
    return tabForStatuses(initialStatuses);
  });

  const filters = useDeferredFilters(
    {
      search: (searchParams.get("search") || "") as string,
      status: (initialStatuses.length ? initialStatuses : undefined) as string[] | undefined,
      orderType: undefined as string | undefined,
      paymentType: undefined as string | undefined,
      userId: undefined as string | undefined,
      dateFrom: undefined as string | undefined,
      dateTo: undefined as string | undefined,
    },
    () => setPage(1),
  );
  const debouncedSearch = useDebounce(filters.applied.search);

  // An explicit status filter wins; otherwise the tab's whole status group.
  const tabStatuses = statusesForTab(activeTab);
  const effectiveStatuses = filters.applied.status?.length ? filters.applied.status : tabStatuses;
  // The Processing tab is defined by live queue work, not status — a pickup or
  // cancel job leaves the order's status untouched, so ANDing the tab statuses
  // would hide exactly those rows.
  const queueDriven = tabIsQueueDriven(activeTab);

  function handleTabChange(key: OrderTabKey) {
    setActiveTab(key);
    setPage(1);
    // The status options are scoped to the tab, so a carried-over value would
    // contradict the new tab.
    filters.setFilter("status", undefined, true);
  }

  const { data: usersData } = useUsers({ limit: 500 });
  const userOptions = (usersData?.users ?? []).map((u) => ({
    label: u.businessName || u.name || u.email || u.phone || u.id,
    value: u.id,
  }));

  const { data, isLoading } = useAdminOrders({
    search: debouncedSearch || undefined,
    status: queueDriven ? undefined : effectiveStatuses.length ? effectiveStatuses : undefined,
    inQueue: queueDriven || undefined,
    orderType: filters.applied.orderType,
    paymentType: filters.applied.paymentType,
    userId: filters.applied.userId,
    dateFrom: filters.applied.dateFrom,
    dateTo: filters.applied.dateTo,
    page,
    limit: pageSize,
    sortField,
    sortOrder,
    expand: ["user"],
  });

  const orders = data?.orders ?? [];
  const pagination = data?.pagination;
  const stats = data?.stats;

  // Inside a tab, the status filter narrows within that tab's statuses only.
  const statusOptions = useMemo(() => {
    if (activeTab === "all") return STATUS_OPTIONS;
    // A queue-driven tab spans every status by definition.
    if (queueDriven) return [];
    return tabStatuses.map((s) => ({ label: STATUS_CONFIG[s].label, value: s }));
  }, [activeTab, queueDriven, tabStatuses]);

  // Tab badge counts. `stats` spans every status (the server ignores the status
  // filter when aggregating), so these stay stable as tabs change.
  const tabCounts = useMemo(() => {
    if (!stats) return {} as Record<OrderTabKey, number>;
    const counts = {} as Record<OrderTabKey, number>;
    for (const tab of STATUS_TABS) {
      // Queue-driven tabs get their own server-side count — summing statuses
      // would miss pickup/cancel jobs that don't change the status.
      counts[tab.key] = tab.inQueue
        ? stats.in_queue ?? stats.queued
        : tab.statuses.length
          ? tab.statuses.reduce((sum, s) => sum + (stats[s] ?? 0), 0)
          : stats.total;
    }
    return counts;
  }, [stats]);

  function handleExportCsv() {
    exportToCsv(orders as unknown as Record<string, unknown>[], "orders", [
      { key: "orderId", label: "Order ID" },
      { key: "status", label: "Status" },
      { key: "orderType", label: "Type" },
      { key: "paymentType", label: "Payment" },
      { key: "courierName", label: "Courier" },
      { key: "awb", label: "AWB" },
      { key: "weight", label: "Weight (g)" },
      { key: "chargeableWeight", label: "Chargeable Weight (g)" },
      { key: "orderAmount", label: "Order Amount" },
      { key: "codAmount", label: "COD Amount" },
      { key: "createdAt", label: "Created At" },
    ]);
  }

  /**
   * Weights are stored in grams; everyone reads and bills in kilograms.
   * Trailing zeros are dropped so a 2 kg parcel doesn't read "2.00 kg".
   */
  function formatKg(grams: number | string | null | undefined): string | null {
    const g = Number(grams);
    if (grams == null || !Number.isFinite(g)) return null;
    const kg = g / 1000;
    return `${kg.toFixed(kg < 1 ? 3 : 2).replace(/\.?0+$/, "")} kg`;
  }

  const columns: ResponsiveColumnsType<OrderListItem> = [
    {
      title: "Order",
      key: "order",
      width: 200,
      render: (_, record) => {
        const user = record.user;
        const displayName = user?.businessName || user?.name || user?.email || user?.phone || "—";
        return (
          <div className="min-w-0">
            <span className="text-sm font-semibold text-foreground block truncate">
              {record.orderId}
            </span>
            <span className="text-xs text-muted truncate block mt-0.5">
              {displayName}
            </span>
          </div>
        );
      },
    },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      width: 150,
      render: (status: OrderStatus, record: OrderListItem) => {
        const config = statusMeta(status);
        // Manifest/cancel jobs don't change the status, so the live action is
        // shown under the tag rather than replacing it.
        const inFlight = activeJobLabel(record);
        return (
          <div>
            <Tag color={config.color} bordered={false}>
              {config.label}
            </Tag>
            {inFlight && (
              <div style={{ fontSize: 10, color: "#0891b2", marginTop: 2 }}>{inFlight}</div>
            )}
          </div>
        );
      },
    },
    {
      title: "Type",
      key: "type",
      width: 100,
      render: (_, record) => (
        <div className="flex flex-wrap gap-1">
          <Tag bordered={false} color={isB2b(record.orderType) ? "geekblue" : "purple"}>
            {orderTypeLabel(record.orderType)}
          </Tag>
          {/* A draft saved before the payment step has no payment mode yet. */}
          {record.paymentType && (
            <Tag bordered={false} color={record.paymentType === "cod" ? "orange" : "green"} className="!text-[10px]">
              {record.paymentType.toUpperCase()}
            </Tag>
          )}
        </div>
      ),
    },
    // What's in the box, and what it weighs. Support answers "which order had
    // that SKU?" and "why was this billed at 3 kg?" off this list — both used to
    // need a trip into the order detail page.
    {
      title: "Items",
      key: "items",
      width: 190,
      render: (_, record) => {
        const items = record.products ?? [];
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
                    {p.quantity ?? 1} × {p.name}
                    {p.sku?.trim() ? ` · SKU ${p.sku.trim()}` : ""}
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
    {
      title: "Weight",
      key: "weight",
      width: 120,
      render: (_, record) => {
        const dead = formatKg(record.weight);
        const charged = formatKg(record.chargeableWeight);
        const dims =
          record.length && record.breadth && record.height
            ? `${record.length}×${record.breadth}×${record.height} cm`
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
              {dims && <span className="text-[10px] text-muted block truncate">{dims}</span>}
            </div>
          </Tooltip>
        );
      },
    },
    {
      title: "Destination",
      key: "destination",
      width: 160,
      render: (_, record) => (
        <span className="text-sm text-foreground flex items-center gap-1.5">
          <MapPin size={13} className="text-muted shrink-0" />
          <span className="truncate">{formatAddressParts(record.deliveryAddress)}</span>
        </span>
      ),
    },
    {
      title: "Courier",
      key: "courierName",
      width: 140,
      render: (_, record) => (
        <span className="text-sm text-foreground">{record.courierName || "Unassigned Courier"}</span>
      ),
    },
    {
      title: "AWB",
      dataIndex: "awb",
      key: "awb",
      width: 160,
      render: (awb: string) =>
        awb ? (
          <div className="flex items-center gap-1">
            <span className="text-xs font-mono text-foreground">{awb}</span>
            <CopyButton text={awb} title="Copy AWB" />
          </div>
        ) : (
          <span className="text-xs text-muted">—</span>
        ),
    },
    // Tags column hidden to match the seller panel, where tagging is switched
    // off — nothing can set a tag yet, so the column would always read "—".
    // Restore it here when the seller-side tag UI comes back; the API already
    // returns `tags` on every row.
    // {
    //   title: "Tags",
    //   key: "tags",
    //   width: 140,
    //   render: (_, record) => {
    //     const tags = record.tags ?? [];
    //     if (!tags.length) return <span className="text-xs text-muted">—</span>;
    //     return (
    //       <Tooltip title={tags.join(", ")}>
    //         <div className="flex items-center gap-1 min-w-0">
    //           {tags.slice(0, 2).map((t) => (
    //             <Tag
    //               key={t}
    //               bordered={false}
    //               color="blue"
    //               className="!m-0 !max-w-[80px] !truncate !align-middle"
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
      title: "Charge",
      key: "charge",
      width: 100,
      align: "right",
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      // Nothing is priced until a courier is picked, so an unbooked draft has
      // no rate snapshot at all.
      render: (_, record) => (
        <span className="text-sm font-semibold text-foreground tabular-nums">
          {record.rate ? formatCurrency(record.rate.totalCharge) : "—"}
        </span>
      ),
    },
    {
      title: "Created",
      key: "createdAt",
      width: 150,
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      render: (_, record) => (
        <Tooltip title={record.createdAt}>
          <span className="text-sm text-muted">{formatDate(record.createdAt)}</span>
        </Tooltip>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        icon={Package}
        title="Orders"
        subtitle="View and manage all orders across users"
        stats={
          stats
            ? [
                { icon: Package, iconColor: "text-indigo-500", value: stats.total, label: "total" },
                { icon: Truck, iconColor: "text-blue-500", value: stats.shipped + stats.in_transit + stats.out_for_delivery, label: "in transit" },
                { icon: CheckCircle2, iconColor: "text-emerald-500", value: stats.delivered, label: "delivered" },
                { icon: PackageX, iconColor: "text-red-400", value: stats.cancelled, label: "cancelled" },
                { icon: RotateCcw, iconColor: "text-orange-500", value: stats.rto_initiated + stats.rto_delivered, label: "RTO" },
                { icon: IndianRupee, iconColor: "text-emerald-600", value: Math.round(stats.totalRevenue), label: "revenue" },
              ]
            : undefined
        }
        filters={
          <CollapsibleFilters
            activeCount={[
              filters.draft.status,
              filters.draft.orderType,
              filters.draft.paymentType,
              filters.draft.userId,
              filters.draft.dateFrom || filters.draft.dateTo,
            ].filter(Boolean).length}
            onApply={filters.apply}
            onClearAll={filters.clearAll}
            primary={[
              {
                key: "search",
                label: "Search",
                width: "240px",
                render: (
                  <Input
                    prefix={<Search size={14} className="text-muted" />}
                    placeholder="Order ID, AWB, name, city..."
                    value={filters.draft.search}
                    onChange={(e) => filters.setFilter("search", e.target.value)}
                    allowClear
                    className="w-full"
                    size="middle"
                  />
                ),
              },
              {
                key: "status",
                label: "Status",
                width: "220px",
                render: (
                  <Select
                    mode="multiple"
                    allowClear
                    showSearch
                    optionFilterProp="label"
                    maxTagCount="responsive"
                    placeholder={activeTab === "all" ? "All statuses" : "All in tab"}
                    value={filters.draft.status}
                    onChange={(val) => filters.setFilter("status", val?.length ? val : undefined)}
                    className="w-full"
                    size="middle"
                    options={statusOptions}
                  />
                ),
              },
            ]}
            secondary={[
              {
                key: "dateRange",
                label: "Order Date",
                width: "270px",
                render: (
                  <DatePicker.RangePicker
                    value={
                      filters.draft.dateFrom || filters.draft.dateTo
                        ? [
                            filters.draft.dateFrom ? dayjs(filters.draft.dateFrom) : null,
                            filters.draft.dateTo ? dayjs(filters.draft.dateTo) : null,
                          ]
                        : null
                    }
                    allowEmpty={[true, true]}
                    format="DD MMM YYYY"
                    onChange={(dates) => {
                      filters.setFilter("dateFrom", dates?.[0]?.format("YYYY-MM-DD"));
                      filters.setFilter("dateTo", dates?.[1]?.format("YYYY-MM-DD"));
                    }}
                    className="w-full"
                    size="middle"
                  />
                ),
              },
              {
                key: "userId",
                label: "User",
                width: "200px",
                render: (
                  <Select
                    allowClear
                    showSearch
                    optionFilterProp="label"
                    placeholder="All users"
                    value={filters.draft.userId}
                    onChange={(val) => filters.setFilter("userId", val || undefined)}
                    className="w-full"
                    size="middle"
                    options={userOptions}
                  />
                ),
              },
              {
                key: "orderType",
                label: "Order Type",
                width: "130px",
                render: (
                  <Select
                    allowClear
                    placeholder="All types"
                    value={filters.draft.orderType}
                    onChange={(val) => filters.setFilter("orderType", val || undefined)}
                    className="w-full"
                    size="middle"
                    options={[
                      { label: "B2B", value: "B2B" },
                      { label: "B2C", value: "B2C" },
                    ]}
                  />
                ),
              },
              {
                key: "payment",
                label: "Payment",
                width: "130px",
                render: (
                  <Select
                    allowClear
                    placeholder="All"
                    value={filters.draft.paymentType}
                    onChange={(val) => filters.setFilter("paymentType", val || undefined)}
                    className="w-full"
                    size="middle"
                    options={[
                      { label: "Prepaid", value: "prepaid" },
                      { label: "COD", value: "cod" },
                    ]}
                  />
                ),
              },
            ]}
            extra={
              <div className="flex items-center gap-2 sm:gap-3">
                {pagination && (
                  <span className="text-xs text-muted whitespace-nowrap">
                    {pagination.total} order{pagination.total !== 1 ? "s" : ""}
                  </span>
                )}
                <Button
                  onClick={handleExportCsv}
                  disabled={!orders.length}
                  variant="outlined"
                  size="small"
                  className="sm:!hidden"
                  icon={<Download size={13} />}
                />
                <Button
                  onClick={handleExportCsv}
                  disabled={!orders.length}
                  variant="outlined"
                  className="!hidden sm:!inline-flex"
                >
                  <Download size={13} />
                  Export CSV
                </Button>
              </div>
            }
          />
        }
      />

      {/* Status tabs */}
      <div className="border-b border-border-light">
        <nav className="flex gap-0 -mb-px overflow-x-auto">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.key}
              onClick={() => handleTabChange(tab.key)}
              className={`flex items-center gap-1.5 px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === tab.key
                  ? "border-secondary text-secondary"
                  : "border-transparent text-muted hover:text-foreground hover:border-border"
              }`}
            >
              {tab.label}
              {tabCounts[tab.key] != null && (
                <span
                  className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-medium tabular-nums ${
                    activeTab === tab.key ? "bg-secondary text-white" : "bg-surface-muted text-muted"
                  }`}
                >
                  {tabCounts[tab.key]}
                </span>
              )}
            </button>
          ))}
        </nav>
      </div>

      <ResponsiveTable
        columns={columns}
        dataSource={orders}
        rowKey="id"
        loading={isLoading}
        size="middle"
        onChange={(_p, _f, sorter) => {
          if (!Array.isArray(sorter) && sorter.order) {
            const fieldMap: Record<string, string> = { charge: "rate.totalCharge", createdAt: "createdAt" };
            setSortField(fieldMap[sorter.columnKey as string] ?? "createdAt");
            setSortOrder(sorter.order === "ascend" ? "asc" : "desc");
          } else {
            setSortField(undefined);
            setSortOrder(undefined);
          }
        }}
        pagination={
          pagination
            ? {
                current: pagination.page,
                pageSize: pagination.limit,
                total: pagination.total,
                onChange: (p, size) => {
                  if (size !== pageSize) {
                    setPageSize(size);
                    setPage(1);
                  } else {
                    setPage(p);
                  }
                },
                showSizeChanger: true,
                pageSizeOptions: [10, 20, 50, 100],
                showTotal: (total, range) => `${range[0]}–${range[1]} of ${total}`,
              }
            : false
        }
        locale={{ emptyText: "No orders found" }}
        scroll={{ x: 1410 }}
        mobileHref={(record) => `/orders/${record.id}`}
        onRow={(record) => ({
          onClick: () => navigate(`/orders/${record.id}`),
          className: "cursor-pointer",
        })}
      />
    </div>
  );
}
