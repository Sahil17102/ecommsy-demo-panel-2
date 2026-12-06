import { useEffect, useMemo, useState } from "react";
import { DatePicker, InputNumber, Select, Switch, message } from "antd";
import dayjs from "dayjs";
import { CreditCard, IndianRupee, ShieldCheck, Users } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import { useUsers } from "@/features/users/queries";
import { formatCurrency, formatDate } from "@/lib/utils";
import { useCreditAccount, useCreditAccounts, useSaveCreditAccount } from "./queries";

const settlementOptions = [
  { label: "COD adjustment", value: "cod_adjustment" },
  { label: "Manual payout", value: "manual_payout" },
];

export default function PrepaidCreditPage() {
  const [selectedUserId, setSelectedUserId] = useState<string>();
  const [search, setSearch] = useState("");
  const [form, setForm] = useState({
    creditLimit: 0,
    dueDate: null as string | null,
    statementFrequency: "monthly" as "weekly" | "monthly",
    statementDay: 1,
    usageAlertPercent: 80,
    allowedSettlementModes: ["cod_adjustment", "manual_payout"],
    isActive: true,
  });

  const { data: usersData, isLoading: usersLoading } = useUsers({ search: search || undefined, page: 1, limit: 100 });
  const { data: listData } = useCreditAccounts({ page: 1, limit: 50 });
  const { data: accountData } = useCreditAccount(selectedUserId);
  const saveCredit = useSaveCreditAccount();

  useEffect(() => {
    const account = accountData?.account;
    if (!selectedUserId) return;
    setForm(account ? {
      creditLimit: account.creditLimit,
      dueDate: account.dueDate,
      statementFrequency: account.statementFrequency,
      statementDay: account.statementDay,
      usageAlertPercent: account.usageAlertPercent,
      allowedSettlementModes: account.allowedSettlementModes,
      isActive: account.isActive,
    } : {
      creditLimit: 0,
      dueDate: null,
      statementFrequency: "monthly",
      statementDay: 1,
      usageAlertPercent: 80,
      allowedSettlementModes: ["cod_adjustment", "manual_payout"],
      isActive: true,
    });
  }, [accountData?.account, selectedUserId]);

  const userOptions = useMemo(() => (usersData?.users ?? []).map((user) => ({
    value: user.id,
    label: user.businessName || user.name || user.email || user.phone || user.id,
    description: user.email,
  })), [usersData?.users]);

  const stats = listData?.stats;
  const selectedAccount = accountData?.account;

  function save() {
    if (!selectedUserId) return message.error("Select a seller");
    saveCredit.mutate({ userId: selectedUserId, payload: form }, {
      onSuccess: (result) => message.success(result.message),
      onError: (error) => message.error(error instanceof Error ? error.message : "Unable to save credit"),
    });
  }

  return (
    <div className="space-y-4">
      <PageHeader
        icon={CreditCard}
        title="Prepaid Credit"
        subtitle="Assign seller credit limits and track used and available credit"
        stats={[
          { icon: Users, iconColor: "text-blue-500", value: stats?.assigned ?? 0, label: "assigned sellers" },
          { icon: IndianRupee, iconColor: "text-violet-500", value: stats?.totalLimit ?? 0, label: "total limit (₹)" },
          { icon: ShieldCheck, iconColor: "text-orange-500", value: stats?.totalUsed ?? 0, label: "used credit (₹)" },
          { icon: IndianRupee, iconColor: "text-emerald-500", value: stats?.totalAvailable ?? 0, label: "available (₹)" },
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <section className="xl:col-span-3 rounded-xl border border-border-light bg-background-elevated p-4">
          <h2 className="text-sm font-semibold text-foreground mb-4">Assign seller credit</h2>
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-muted mb-1.5">Seller</label>
              <Select
                showSearch
                filterOption={false}
                onSearch={setSearch}
                loading={usersLoading}
                value={selectedUserId}
                onChange={setSelectedUserId}
                placeholder="Search and select seller"
                className="w-full"
                options={userOptions}
                optionRender={(option) => (
                  <div>
                    <div className="text-sm">{option.label}</div>
                    <div className="text-xs text-muted">{option.data.description}</div>
                  </div>
                )}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">Credit limit</label>
                <InputNumber min={0} precision={2} value={form.creditLimit} onChange={(v) => setForm((f) => ({ ...f, creditLimit: Number(v ?? 0) }))} prefix="₹" className="w-full" />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">Credit due date</label>
                <DatePicker value={form.dueDate ? dayjs(form.dueDate) : null} onChange={(d) => setForm((f) => ({ ...f, dueDate: d?.toISOString() ?? null }))} className="w-full" format="DD MMM YYYY" />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">Statement frequency</label>
                <Select value={form.statementFrequency} onChange={(v) => setForm((f) => ({ ...f, statementFrequency: v }))} className="w-full" options={[{ label: "Monthly", value: "monthly" }, { label: "Weekly", value: "weekly" }]} />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">Statement day</label>
                <InputNumber min={1} max={28} value={form.statementDay} onChange={(v) => setForm((f) => ({ ...f, statementDay: Number(v ?? 1) }))} className="w-full" />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">Usage alert %</label>
                <InputNumber min={1} max={100} value={form.usageAlertPercent} onChange={(v) => setForm((f) => ({ ...f, usageAlertPercent: Number(v ?? 80) }))} suffix="%" className="w-full" />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">Allowed settlement modes</label>
                <Select mode="multiple" value={form.allowedSettlementModes} onChange={(v) => setForm((f) => ({ ...f, allowedSettlementModes: v }))} className="w-full" options={settlementOptions} />
              </div>
            </div>
            <div className="flex items-center justify-between border-t border-border-light pt-4">
              <div className="flex items-center gap-2 text-sm text-foreground">
                <Switch checked={form.isActive} onChange={(v) => setForm((f) => ({ ...f, isActive: v }))} />
                Credit facility active
              </div>
              <button disabled={!selectedUserId || saveCredit.isPending} onClick={save} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50">
                {saveCredit.isPending ? "Saving…" : selectedAccount ? "Update Credit" : "Save Credit"}
              </button>
            </div>
          </div>
        </section>

        <section className="xl:col-span-2 rounded-xl border border-border-light bg-background-elevated p-4">
          <h2 className="text-sm font-semibold text-foreground mb-3">Credit snapshot</h2>
          <div className="space-y-2 max-h-[510px] overflow-auto">
            {(listData?.accounts ?? []).map((account) => (
              <button key={account.id} onClick={() => setSelectedUserId(account.userId)} className="w-full text-left rounded-lg border border-border-light p-3 hover:border-primary/40 transition-colors">
                <div className="flex justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-foreground truncate">{account.user?.businessName || account.user?.name || "Seller"}</div>
                    <div className="text-xs text-muted truncate">{account.user?.email}</div>
                  </div>
                  <span className={`text-[11px] font-semibold ${account.isActive ? "text-emerald-600" : "text-red-500"}`}>{account.isActive ? "Active" : "Paused"}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 mt-3">
                  <div><div className="text-[10px] uppercase text-muted">Limit</div><div className="text-xs font-semibold">{formatCurrency(account.creditLimit)}</div></div>
                  <div><div className="text-[10px] uppercase text-muted">Used</div><div className="text-xs font-semibold text-orange-600">{formatCurrency(account.usedCredit)}</div></div>
                  <div><div className="text-[10px] uppercase text-muted">Available</div><div className="text-xs font-semibold text-emerald-600">{formatCurrency(account.availableCredit)}</div></div>
                </div>
                {account.dueDate && <div className="text-[11px] text-muted mt-2">Due {formatDate(account.dueDate)}</div>}
              </button>
            ))}
            {!listData?.accounts.length && <div className="text-sm text-muted text-center py-10">No credit limits assigned yet</div>}
          </div>
        </section>
      </div>
    </div>
  );
}
