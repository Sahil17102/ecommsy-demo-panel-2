import { useState } from "react";
import { Drawer, Tag, Select, DatePicker } from "antd";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { useWalletTransactions } from "../queries";
import type { WalletTransaction } from "../types";
import dayjs from "dayjs";

interface Props {
  open: boolean;
  onClose: () => void;
  userId: string | null;
  userName: string | null;
}

export default function TransactionsDrawer({
  open,
  onClose,
  userId,
  userName,
}: Props) {
  const [page, setPage] = useState(1);
  const [type, setType] = useState<"credit" | "debit" | undefined>();
  const [dateRange, setDateRange] = useState<[string?, string?]>([]);

  const { data, isLoading } = useWalletTransactions({
    userId: userId ?? "",
    type,
    dateFrom: dateRange[0],
    dateTo: dateRange[1],
    page,
    limit: 15,
  });

  const columns: ResponsiveColumnsType<WalletTransaction> = [
    {
      title: "Date",
      dataIndex: "createdAt",
      key: "createdAt",
      width: 160,
      render: (val: string) => (
        <span className="text-xs text-muted">
          {dayjs(val).format("DD MMM YYYY, hh:mm A")}
        </span>
      ),
    },
    {
      title: "Type",
      dataIndex: "type",
      key: "type",
      width: 80,
      render: (t: string) => (
        <Tag color={t === "credit" ? "green" : "red"}>
          {t === "credit" ? "+ Credit" : "− Debit"}
        </Tag>
      ),
    },
    {
      title: "Amount",
      dataIndex: "amount",
      key: "amount",
      width: 120,
      align: "right",
      render: (amt: number, record) => (
        <span
          className={`text-sm font-medium ${record.type === "credit" ? "text-green-600" : "text-red-600"}`}
        >
          {record.type === "credit" ? "+" : "−"}₹
          {amt.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
        </span>
      ),
    },
    {
      title: "Reason",
      dataIndex: "reason",
      key: "reason",
      render: (reason: string) => (
        <span className="text-sm text-foreground">{reason}</span>
      ),
    },
    {
      // Order-linked rows are keyed on the AWB — the number a seller quotes
      // when querying a shipping charge, and the one that matches the
      // courier's own statement. `ref` carries it too, but only `meta.awb`
      // distinguishes it from a Razorpay/adjustment reference.
      title: "AWB",
      key: "awb",
      width: 150,
      render: (_: unknown, record: WalletTransaction) => {
        const meta = (record.meta ?? {}) as Record<string, unknown>;
        const awb = typeof meta.awb === "string" ? meta.awb.trim() : "";
        const orderNumber = [meta.order_number, meta.orderId].find(
          (v): v is string => typeof v === "string" && !!v.trim(),
        );
        if (!awb && !orderNumber) return <span className="text-xs text-muted">—</span>;
        return (
          <div className="min-w-0">
            {awb ? (
              <span className="text-xs text-foreground font-mono">{awb}</span>
            ) : (
              <span className="text-xs text-muted">No AWB</span>
            )}
            {orderNumber && (
              <div className="text-[11px] text-muted truncate">{orderNumber}</div>
            )}
          </div>
        );
      },
    },
    {
      title: "Ref",
      dataIndex: "ref",
      key: "ref",
      width: 140,
      render: (ref: string) =>
        ref ? (
          <span className="text-xs text-muted font-mono">{ref}</span>
        ) : (
          <span className="text-xs text-muted">—</span>
        ),
    },
  ];

  return (
    <Drawer
      title={`Transactions — ${userName ?? "User"}`}
      open={open}
      onClose={onClose}
      width={800}
      destroyOnClose
    >
      <div className="flex items-center gap-3 mb-4">
        <Select
          placeholder="All types"
          allowClear
          style={{ width: 140 }}
          value={type}
          onChange={(val) => {
            setType(val);
            setPage(1);
          }}
          options={[
            { label: "Credit", value: "credit" },
            { label: "Debit", value: "debit" },
          ]}
        />
        <DatePicker.RangePicker
          value={dateRange[0] && dateRange[1] ? [dayjs(dateRange[0]), dayjs(dateRange[1])] : null}
          onChange={(dates) => {
            setDateRange([
              dates?.[0]?.format("YYYY-MM-DD"),
              dates?.[1]?.format("YYYY-MM-DD"),
            ]);
            setPage(1);
          }}
        />
      </div>

      <ResponsiveTable
        columns={columns}
        dataSource={data?.transactions ?? []}
        rowKey="id"
        loading={isLoading}
        size="small"
        pagination={{
          current: page,
          pageSize: 15,
          total: data?.pagination.total ?? 0,
          showTotal: (t: number) => `${t} transactions`,
          onChange: setPage,
          showSizeChanger: false,
        }}
        scroll={{ x: 700 }}
      />
    </Drawer>
  );
}
