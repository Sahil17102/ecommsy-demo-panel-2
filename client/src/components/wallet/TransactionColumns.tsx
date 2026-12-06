import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import type { ResponsiveColumnsType } from "@/components/common";
import type { WalletTransaction } from "@/lib/walletApi";
import { formatCurrency, formatDate, formatTime, humanize } from "@/lib/utils";

// ── Shared sub-components ──

export function TxnTypeIcon({ type }: { type: "credit" | "debit" }) {
  const isCredit = type === "credit";
  return (
    <div
      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
        isCredit ? "bg-emerald-500/10 text-emerald-600" : "bg-red-500/10 text-red-500"
      }`}
    >
      {isCredit ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
    </div>
  );
}

export function TxnTypeBadge({ type, size = "md" }: { type: "credit" | "debit"; size?: "sm" | "md" }) {
  const isCredit = type === "credit";
  const sizeClasses = size === "sm"
    ? "px-1.5 py-0.5 text-[9px] gap-1"
    : "px-2 py-0.5 text-[10px] gap-1";
  const dotSize = size === "sm" ? "w-1 h-1" : "w-1.5 h-1.5";

  return (
    <span
      className={`inline-flex items-center font-bold rounded-full border ${sizeClasses} ${
        isCredit
          ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
          : "bg-red-500/10 text-red-500 border-red-500/20"
      }`}
    >
      <span className={`${dotSize} rounded-full bg-current opacity-70`} />
      {isCredit ? "Credit" : "Debit"}
    </span>
  );
}

export function TxnAmount({ type, amount }: { type: "credit" | "debit"; amount: number }) {
  const isCredit = type === "credit";
  return (
    <p className={`text-sm font-bold tabular-nums ${isCredit ? "text-emerald-600" : "text-red-500"}`}>
      {isCredit ? "+" : "-"}
      {formatCurrency(amount)}
    </p>
  );
}

/**
 * The AWB this ledger row belongs to.
 *
 * Every order-linked writer stamps `meta.awb` and also keys `ref` on the AWB,
 * so the meta field is the source of truth and `ref` is the fallback for rows
 * written before it existed. Recharges and admin adjustments have neither —
 * their `ref` is a Razorpay/adjustment id, which is not an AWB, so it is only
 * used when the row carries courier metadata.
 */
export function txnAwb(record: WalletTransaction): string | null {
  const fromMeta = record.meta?.awb;
  if (typeof fromMeta === "string" && fromMeta.trim()) return fromMeta.trim();
  const isOrderRow = Boolean(record.meta?.courier_name || record.meta?.order_number || record.meta?.orderId);
  return isOrderRow && record.ref ? record.ref : null;
}

/** Order number this row belongs to, under either of the two keys in use. */
export function txnOrderNumber(record: WalletTransaction): string | null {
  const n = record.meta?.order_number ?? record.meta?.orderId;
  return typeof n === "string" && n.trim() ? n.trim() : null;
}

export function TxnAwb({ record }: { record: WalletTransaction }) {
  const awb = txnAwb(record);
  const orderNumber = txnOrderNumber(record);

  if (!awb && !orderNumber) return <span className="text-xs text-muted">—</span>;

  return (
    <div className="min-w-0">
      {awb ? (
        <p className="text-xs font-semibold font-mono text-foreground truncate">{awb}</p>
      ) : (
        <p className="text-xs text-muted">No AWB</p>
      )}
      {orderNumber && <p className="text-[11px] text-muted truncate mt-0.5">{orderNumber}</p>}
    </div>
  );
}

// ── Column definitions ──

export const transactionColumns: ResponsiveColumnsType<WalletTransaction> = [
  {
    title: "Transaction",
    key: "reason",
    dataIndex: "reason",
    mobileTitle: true,
    render: (_: unknown, record: WalletTransaction) => (
      <div className="flex items-center gap-2.5">
        <TxnTypeIcon type={record.type} />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground truncate">
            {humanize(record.reason)}
          </p>
          <p className="text-[11px] text-muted mt-0.5">
            {/* The courier, never the aggregator that booked it — the ledger
                only ever stores `couriers.name` here. Rows with no courier
                (recharge, admin adjustment) fall back to their own short id. */}
            {record.meta?.courier_name || record.id.slice(-8).toUpperCase()}
          </p>
        </div>
      </div>
    ),
  },
  {
    title: "AWB",
    key: "awb",
    width: 160,
    render: (_: unknown, record: WalletTransaction) => <TxnAwb record={record} />,
  },
  {
    title: "Date",
    key: "createdAt",
    dataIndex: "createdAt",
    width: 140,
    sorter: true,
    sortDirections: ["descend", "ascend"] as const,
    render: (val: string) => (
      <div>
        <p className="text-xs font-medium text-foreground">{formatDate(val)}</p>
        <p className="text-[11px] text-muted">{formatTime(val)}</p>
      </div>
    ),
  },
  {
    title: "Type",
    key: "type",
    dataIndex: "type",
    width: 100,
    render: (val: string) => <TxnTypeBadge type={val as "credit" | "debit"} />,
  },
  {
    title: "Amount",
    key: "amount",
    dataIndex: "amount",
    width: 130,
    align: "right" as const,
    mobileActions: true,
    sorter: true,
    sortDirections: ["descend", "ascend"] as const,
    render: (_: unknown, record: WalletTransaction) => (
      <TxnAmount type={record.type} amount={record.amount} />
    ),
  },
];
