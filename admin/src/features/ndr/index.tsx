import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Input, Modal, Button } from "antd";
import { AlertTriangle, Search, RotateCcw, ArrowRightLeft } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { useNdrOrders, useNdrAction } from "@/features/orders/queries";
import { formatAddressParts } from "@/features/orders/config";
import { formatCurrency, formatDate } from "@/lib/utils";
import { useDebounce } from "@/hooks/useDebounce";
import type { OrderListItem } from "@/features/orders/types";

const NDR_ACTION_OPTIONS = [
  { value: "reattempt", label: "Reattempt Delivery", icon: <RotateCcw size={14} /> },
  { value: "rto", label: "Return to Origin", icon: <ArrowRightLeft size={14} /> },
  { value: "reschedule", label: "Reschedule", icon: <RotateCcw size={14} /> },
];

export default function NdrPage() {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();
  const debouncedSearch = useDebounce(search);
  const { data, isLoading } = useNdrOrders({ page, limit: 20, search: debouncedSearch, sortField, sortOrder });

  const [actionTarget, setActionTarget] = useState<{ order: OrderListItem; action?: string } | null>(null);
  const [actionRemarks, setActionRemarks] = useState("");
  const ndrAction = useNdrAction();

  const handleAction = () => {
    if (!actionTarget?.action || !actionTarget.order) return;
    ndrAction.mutate(
      { id: actionTarget.order.id, action: actionTarget.action as "reattempt" | "rto" | "reschedule", remarks: actionRemarks },
      { onSuccess: () => { setActionTarget(null); setActionRemarks(""); } },
    );
  };

  const columns: ResponsiveColumnsType<OrderListItem> = [
    {
      title: "Order ID",
      dataIndex: "orderId",
      key: "orderId",
      width: 140,
      mobileTitle: true,
      render: (val: string) => <span className="font-mono text-xs font-semibold">{val}</span>,
    },
    { title: "AWB", dataIndex: "awb", key: "awb", width: 160, render: (val: string) => <span className="font-mono text-xs">{val}</span> },
    {
      title: "Customer",
      key: "customer",
      width: 160,
      render: (_: unknown, r: OrderListItem) => r.deliveryAddress?.contactName || "—",
    },
    {
      title: "Destination",
      key: "dest",
      width: 140,
      render: (_: unknown, r: OrderListItem) => formatAddressParts(r.deliveryAddress, ["city", "pincode"]),
    },
    { title: "Courier", dataIndex: "courierName", key: "courier", width: 160, render: (val: string | null) => val || "Unassigned Courier" },
    {
      title: "Amount",
      dataIndex: "orderAmount",
      key: "amount",
      width: 100,
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      render: (val: number) => formatCurrency(val),
    },
    {
      title: "NDR Date",
      key: "ndrDate",
      width: 120,
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      render: (_: unknown, r: any) => r.ndrAttemptedAt ? formatDate(r.ndrAttemptedAt) : "—",
    },
    {
      title: "Actions",
      key: "actions",
      align: "right" as const,
      width: 200,
      mobileActions: true,
      render: (_: unknown, record: OrderListItem) => (
        <div className="flex gap-1.5">
          {NDR_ACTION_OPTIONS.map((opt) => (
            <Button
              key={opt.value}
              size="small"
              type={opt.value === "rto" ? "default" : "primary"}
              danger={opt.value === "rto"}
              icon={opt.icon}
              onClick={(e: React.MouseEvent) => { e.stopPropagation(); setActionTarget({ order: record, action: opt.value }); }}
            >
              {opt.value === "reattempt" ? "Retry" : opt.value === "rto" ? "RTO" : "Reschedule"}
            </Button>
          ))}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        icon={AlertTriangle}
        title="NDR Management"
        subtitle="Non-delivery reports — take action on failed deliveries"
        stats={[
          { label: "Total NDR", value: data?.total ?? 0, icon: AlertTriangle, iconColor: "text-rose-500" },
        ]}
      />

      <div className="flex items-center gap-3 px-1">
        <Input
          placeholder="Search by order ID, AWB, customer..."
          prefix={<Search size={16} className="text-muted-foreground" />}
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          className="max-w-sm"
          allowClear
        />
      </div>

      <ResponsiveTable
        columns={columns}
        dataSource={data?.orders ?? []}
        rowKey="id"
        loading={isLoading}
        onChange={(_p, _f, sorter) => {
          if (!Array.isArray(sorter) && sorter.order) {
            setSortField(sorter.columnKey as string);
            setSortOrder(sorter.order === "ascend" ? "asc" : "desc");
          } else {
            setSortField(undefined);
            setSortOrder(undefined);
          }
        }}
        pagination={{
          current: page,
          pageSize: 20,
          total: data?.total ?? 0,
          onChange: setPage,
          showSizeChanger: false,
        }}
        onRow={(record) => ({
          onClick: () => navigate(`/orders/${record.id}`),
          className: "cursor-pointer",
        })}
      />

      {/* NDR Action Modal */}
      <Modal
        title={`NDR Action: ${actionTarget?.action === "reattempt" ? "Reattempt Delivery" : actionTarget?.action === "rto" ? "Return to Origin" : "Reschedule"}`}
        open={!!actionTarget}
        onCancel={() => { setActionTarget(null); setActionRemarks(""); }}
        onOk={handleAction}
        confirmLoading={ndrAction.isPending}
        okText={`Confirm ${actionTarget?.action}`}
        okButtonProps={{ danger: actionTarget?.action === "rto" }}
      >
        <div className="space-y-3 py-2">
          <div className="text-sm text-muted-foreground">
            Order: <span className="font-mono font-semibold">{actionTarget?.order?.orderId}</span> — AWB: <span className="font-mono">{actionTarget?.order?.awb}</span>
          </div>
          <Input.TextArea
            placeholder="Remarks (optional)"
            value={actionRemarks}
            onChange={(e) => setActionRemarks(e.target.value)}
            rows={3}
          />
          {actionTarget?.action === "rto" && (
            <div className="rounded-md border border-orange-200 bg-orange-50 p-3 text-sm text-orange-700">
              RTO charges will be debited from the merchant's wallet.
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
