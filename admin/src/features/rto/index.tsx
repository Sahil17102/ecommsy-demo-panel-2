import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Tag, Input, Select, Modal, Button } from "antd";
import { RotateCcw, Search, ArrowRight } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { useRtoOrders, useUpdateRtoPhase } from "@/features/orders/queries";
import { formatCurrency } from "@/lib/utils";
import { useDebounce } from "@/hooks/useDebounce";
import type { OrderListItem } from "@/features/orders/types";

const RTO_PHASE_OPTIONS = [
  { value: "", label: "All Phases" },
  { value: "initiated", label: "Initiated" },
  { value: "in_transit", label: "In Transit" },
  { value: "delivered", label: "Delivered" },
];

const PHASE_COLORS: Record<string, string> = {
  initiated: "orange",
  in_transit: "purple",
  delivered: "red",
};

export default function RtoPage() {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [rtoPhase, setRtoPhase] = useState("");
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();
  const debouncedSearch = useDebounce(search);
  const { data, isLoading } = useRtoOrders({ page, limit: 20, search: debouncedSearch, rtoPhase: rtoPhase || undefined, sortField, sortOrder });

  const [phaseTarget, setPhaseTarget] = useState<{ order: OrderListItem; nextPhase: string } | null>(null);
  const [phaseRemarks, setPhaseRemarks] = useState("");
  const [rtoCharges, setRtoCharges] = useState<number | null>(null);
  const updatePhase = useUpdateRtoPhase();

  const handlePhaseUpdate = () => {
    if (!phaseTarget) return;
    updatePhase.mutate(
      {
        id: phaseTarget.order.id,
        phase: phaseTarget.nextPhase as "initiated" | "in_transit" | "delivered",
        remarks: phaseRemarks,
        rtoCharges: rtoCharges ?? undefined,
      },
      { onSuccess: () => { setPhaseTarget(null); setPhaseRemarks(""); setRtoCharges(null); } },
    );
  };

  const getNextPhase = (order: OrderListItem): string | null => {
    const status = order.status;
    if (status === "rto_initiated") return "in_transit";
    if (status === "rto_in_transit") return "delivered";
    return null;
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
      title: "RTO Phase",
      key: "rtoPhase",
      width: 130,
      render: (_: unknown, r: any) => {
        const phase = r.rtoStatus || "initiated";
        return <Tag color={PHASE_COLORS[phase]}>{phase === "initiated" ? "Initiated" : phase === "in_transit" ? "In Transit" : "Delivered"}</Tag>;
      },
    },
    {
      title: "Customer",
      key: "customer",
      width: 160,
      render: (_: unknown, r: OrderListItem) => r.deliveryAddress?.contactName || "—",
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
      title: "Actions",
      key: "actions",
      align: "right" as const,
      width: 150,
      mobileActions: true,
      render: (_: unknown, record: OrderListItem) => {
        const next = getNextPhase(record);
        if (!next) return <Tag color="default">Completed</Tag>;
        return (
          <Button
            size="small"
            type="primary"
            icon={<ArrowRight size={14} />}
            onClick={(e: React.MouseEvent) => { e.stopPropagation(); setPhaseTarget({ order: record, nextPhase: next }); }}
          >
            Move to {next === "in_transit" ? "In Transit" : "Delivered"}
          </Button>
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        icon={RotateCcw}
        title="RTO Management"
        subtitle="Return to origin — track and manage returned shipments"
        stats={[
          { label: "Total RTO", value: data?.total ?? 0, icon: RotateCcw, iconColor: "text-orange-500" },
        ]}
      />

      <div className="flex items-center gap-3 px-1">
        <Input
          placeholder="Search by order ID, AWB, customer..."
          prefix={<Search size={16} className="text-muted-foreground" />}
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          className="max-w-xs"
          allowClear
        />
        <Select
          value={rtoPhase}
          onChange={(val) => { setRtoPhase(val); setPage(1); }}
          options={RTO_PHASE_OPTIONS}
          className="w-40"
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

      {/* Phase Update Modal */}
      <Modal
        title={`Update RTO Phase → ${phaseTarget?.nextPhase === "in_transit" ? "In Transit" : "Delivered"}`}
        open={!!phaseTarget}
        onCancel={() => { setPhaseTarget(null); setPhaseRemarks(""); setRtoCharges(null); }}
        onOk={handlePhaseUpdate}
        confirmLoading={updatePhase.isPending}
        okText="Update Phase"
      >
        <div className="space-y-3 py-2">
          <div className="text-sm text-muted-foreground">
            Order: <span className="font-mono font-semibold">{phaseTarget?.order?.orderId}</span> — AWB: <span className="font-mono">{phaseTarget?.order?.awb}</span>
          </div>
          <Input.TextArea
            placeholder="Remarks (optional)"
            value={phaseRemarks}
            onChange={(e) => setPhaseRemarks(e.target.value)}
            rows={2}
          />
          {phaseTarget?.nextPhase === "delivered" && (
            <div className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-700">
              Package will be marked as returned to origin.
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
