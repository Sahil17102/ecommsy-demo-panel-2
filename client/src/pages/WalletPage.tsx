import { useState, useMemo, useCallback } from "react";
import { motion } from "framer-motion";
import { Select, DatePicker } from "antd";
import dayjs from "dayjs";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import {
  useWalletBalance,
  useWalletTransactions,
  useCreateRechargeOrder,
  useVerifyRecharge,
} from "@/queries/useWallet";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import { ResponsiveTable, CollapsibleFilters } from "@/components/common";
import {
  BalanceCard,
  RechargeCard,
  WalletStatCards,
  transactionColumns,
  MobileTransactionCard,
} from "@/components/wallet";
import type { WalletTransaction } from "@/lib/walletApi";
import { formatCurrency } from "@/lib/utils";
import { loadRazorpayScript, openRazorpayCheckout } from "@/lib/razorpay";
import { usePrepaidCredit } from "@/queries/usePrepaidCredit";
import { CreditCard, CalendarClock } from "lucide-react";

// ── Constants ──

const PAGE_SIZE = 10;

type Filters = {
  [key: string]: unknown;
  type: "credit" | "debit" | undefined;
  serviceProvider: string | undefined;
  dateFrom: string | undefined;
  dateTo: string | undefined;
};

const INITIAL_FILTERS: Filters = {
  type: undefined,
  serviceProvider: undefined,
  dateFrom: undefined,
  dateTo: undefined,
};

// ── Page ──

export function WalletPage() {
  const { user } = useAuth();
  const [page, setPage] = useState(1);
  const [amount, setAmount] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();

  const { draft, applied, setFilter, apply, clearAll } = useDeferredFilters<Filters>(
    INITIAL_FILTERS,
    () => setPage(1),
  );

  const { data: walletData, isLoading: balanceLoading } = useWalletBalance();
  const { data: creditData } = usePrepaidCredit();
  const { data: txnData, isLoading: txnLoading } = useWalletTransactions({
    type: applied.type,
    serviceProvider: applied.serviceProvider,
    dateFrom: applied.dateFrom,
    dateTo: applied.dateTo,
    page,
    limit: PAGE_SIZE,
    sortField,
    sortOrder,
  });

  const createOrder = useCreateRechargeOrder();
  const verifyRecharge = useVerifyRecharge();

  const transactions = txnData?.transactions ?? [];
  const pagination = txnData?.pagination;

  // These are `couriers.name` values straight from the ledger ("DTDC Surface",
  // "Xpressbees 0.5 K"), not slugs — rendered as stored, since title-casing
  // them would turn DTDC into "Dtdc".
  const courierOptions = useMemo(() => {
    return (txnData?.courierOptions ?? []).map((sp) => ({ label: sp, value: sp }));
  }, [txnData?.courierOptions]);

  const activeCount = useMemo(() => {
    let count = 0;
    if (applied.type) count++;
    if (applied.serviceProvider) count++;
    if (applied.dateFrom) count++;
    if (applied.dateTo) count++;
    return count;
  }, [applied]);

  // ── Recharge handler ──

  const handleRecharge = useCallback(async () => {
    const numAmount = Number(amount);
    if (!numAmount || numAmount < 100) {
      toast.error("Minimum recharge amount is ₹100");
      return;
    }
    if (numAmount > 500000) {
      toast.error("Maximum recharge amount is ₹5,00,000");
      return;
    }

    setIsProcessing(true);

    try {
      await loadRazorpayScript();
      const order = await createOrder.mutateAsync(numAmount);

      openRazorpayCheckout({
        key: order.keyId,
        amount: order.amount * 100,
        currency: order.currency,
        order_id: order.orderId,
        name: "Searchcraft",
        description: `Wallet Recharge - ${formatCurrency(order.amount)}`,
        prefill: {
          name: user?.name ?? "",
          email: user?.email ?? "",
          contact: user?.phone ?? "",
        },
        theme: { color: "#EF5C20" },
        handler: async (response) => {
          try {
            const result = await verifyRecharge.mutateAsync({
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });
            toast.success(`${formatCurrency(result.creditedAmount)} added to wallet`, {
              description: `New balance: ${formatCurrency(result.balance)}`,
            });
            setAmount("");
          } catch {
            toast.error("Payment verification failed. Contact support if amount was deducted.");
          } finally {
            setIsProcessing(false);
          }
        },
        modal: {
          ondismiss: () => setIsProcessing(false),
        },
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to initiate payment");
      setIsProcessing(false);
    }
  }, [amount, user, createOrder, verifyRecharge]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="max-w-5xl mx-auto"
    >
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-lg font-bold text-foreground">Wallet</h1>
        <p className="text-xs text-muted mt-0.5">
          Manage your wallet balance and view transaction history
        </p>
      </div>

      {creditData?.account?.isActive && (
        <div className="mb-5 rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/5 to-emerald-500/5 p-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                <CreditCard size={18} />
              </div>
              <div>
                <h2 className="text-sm font-bold text-foreground">Assigned Credit</h2>
                <p className="text-xs text-muted">Used automatically when wallet balance is insufficient</p>
              </div>
            </div>
            {creditData.account.dueDate && (
              <div className="inline-flex items-center gap-1.5 text-xs text-muted">
                <CalendarClock size={14} />
                Due {new Date(creditData.account.dueDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-background-elevated border border-border-light p-3">
              <div className="text-[11px] uppercase tracking-wide text-muted">Credit limit</div>
              <div className="text-lg font-bold text-foreground mt-1">{formatCurrency(creditData.account.creditLimit)}</div>
            </div>
            <div className="rounded-xl bg-background-elevated border border-border-light p-3">
              <div className="text-[11px] uppercase tracking-wide text-muted">Used credit</div>
              <div className="text-lg font-bold text-orange-600 mt-1">{formatCurrency(creditData.account.usedCredit)}</div>
            </div>
            <div className="rounded-xl bg-background-elevated border border-border-light p-3">
              <div className="text-[11px] uppercase tracking-wide text-muted">Available credit</div>
              <div className="text-lg font-bold text-emerald-600 mt-1">{formatCurrency(creditData.account.availableCredit)}</div>
            </div>
          </div>
          <div className="mt-3 h-2 rounded-full bg-border-light overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${creditData.account.usagePercent >= creditData.account.usageAlertPercent ? "bg-orange-500" : "bg-primary"}`}
              style={{ width: `${Math.min(100, creditData.account.usagePercent)}%` }}
            />
          </div>
          <div className="flex justify-between mt-1.5 text-[11px] text-muted">
            <span>{creditData.account.usagePercent.toFixed(1)}% used</span>
            <span>Alert at {creditData.account.usageAlertPercent}%</span>
          </div>
        </div>
      )}

      {/* Balance + Recharge */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 mb-6">
        <BalanceCard balance={walletData?.balance} isLoading={balanceLoading} />
        <RechargeCard
          amount={amount}
          onAmountChange={setAmount}
          onRecharge={handleRecharge}
          isProcessing={isProcessing}
        />
      </div>

      {/* Stats */}
      <WalletStatCards
        balance={walletData?.balance}
        balanceLoading={balanceLoading}
        stats={txnData?.stats}
      />

      {/* Filters */}
      <div className="mb-4">
        <CollapsibleFilters
          primary={[
            {
              key: "type",
              label: "Type",
              width: "160px",
              render: (
                <Select
                  value={draft.type}
                  onChange={(val) => setFilter("type", val)}
                  placeholder="All types"
                  allowClear
                  className="w-full"
                  options={[
                    { label: "Credit", value: "credit" },
                    { label: "Debit", value: "debit" },
                  ]}
                />
              ),
            },
            {
              key: "serviceProvider",
              label: "Courier",
              width: "180px",
              render: (
                <Select
                  value={draft.serviceProvider}
                  onChange={(val) => setFilter("serviceProvider", val)}
                  placeholder="All couriers"
                  allowClear
                  className="w-full"
                  options={courierOptions}
                />
              ),
            },
            {
              key: "dateFrom",
              label: "From Date",
              width: "160px",
              render: (
                <DatePicker
                  value={draft.dateFrom ? dayjs(draft.dateFrom) : null}
                  onChange={(d) =>
                    setFilter("dateFrom", d ? d.format("YYYY-MM-DD") : undefined)
                  }
                  disabledDate={(d) => !!d && !!draft.dateTo && d.isAfter(dayjs(draft.dateTo), "day")}
                  placeholder="Start date"
                  className="w-full"
                  format="DD MMM YYYY"
                  allowClear
                />
              ),
            },
            {
              key: "dateTo",
              label: "To Date",
              width: "160px",
              render: (
                <DatePicker
                  value={draft.dateTo ? dayjs(draft.dateTo) : null}
                  onChange={(d) =>
                    setFilter("dateTo", d ? d.format("YYYY-MM-DD") : undefined)
                  }
                  disabledDate={(d) => !!d && !!draft.dateFrom && d.isBefore(dayjs(draft.dateFrom), "day")}
                  placeholder="End date"
                  className="w-full"
                  format="DD MMM YYYY"
                  allowClear
                />
              ),
            },
          ]}
          activeCount={activeCount}
          onApply={apply}
          onClearAll={clearAll}
          extra={
            pagination && (
              <span className="text-[11px] font-medium text-muted">
                {pagination.total} transaction{pagination.total !== 1 ? "s" : ""}
              </span>
            )
          }
        />
      </div>

      {/* Transaction Table */}
      <ResponsiveTable<WalletTransaction>
        columns={transactionColumns}
        dataSource={transactions}
        loading={txnLoading}
        rowKey="id"
        onChange={(_p, _f, sorter) => {
          if (!Array.isArray(sorter) && sorter.order) {
            setSortField(sorter.columnKey as string);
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
                onChange: (p: number) => setPage(p),
                showSizeChanger: false,
              }
            : false
        }
        locale={{ emptyText: "No transactions yet" }}
        mobileCard={(record, index) => (
          <MobileTransactionCard record={record} index={index} />
        )}
      />
    </motion.div>
  );
}
