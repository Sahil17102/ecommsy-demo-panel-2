import { useMemo, useState } from "react";
import { Input, Modal, Segmented, message } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { codRemittanceApi } from "../api";
import type { CodRemittanceItem } from "../types";
import { useCreditAccount } from "@/features/prepaid-credit/queries";
import { formatCurrency } from "@/lib/utils";
import { COD_REMITTANCE_KEY } from "../queries";

export default function BulkSettlementModal({
  open,
  onClose,
  remittances,
}: {
  open: boolean;
  onClose: () => void;
  remittances: CodRemittanceItem[];
}) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"manual_payout" | "credit_adjustment">("credit_adjustment");
  const [utrNumber, setUtrNumber] = useState("");
  const [notes, setNotes] = useState("");
  const userId = remittances[0]?.userId;
  const { data: creditData } = useCreditAccount(userId);
  const account = creditData?.account;
  const total = useMemo(
    () => Math.round(remittances.reduce((sum, row) => sum + Number(row.remittableAmount), 0) * 100) / 100,
    [remittances],
  );
  const creditAdjusted = mode === "credit_adjustment" ? Math.min(total, account?.usedCredit ?? 0) : 0;
  const bankPayout = Math.round((total - creditAdjusted) * 100) / 100;
  const usedAfter = Math.max(0, (account?.usedCredit ?? 0) - creditAdjusted);
  const availableAfter = Math.max(0, (account?.creditLimit ?? 0) - usedAfter);

  const settle = useMutation({
    mutationFn: () => codRemittanceApi.bulkSettle({
      remittanceIds: remittances.map((row) => row.id),
      mode,
      utrNumber,
      notes: notes || undefined,
    }),
    onSuccess: (result) => {
      message.success(result.message);
      queryClient.invalidateQueries({ queryKey: COD_REMITTANCE_KEY });
      queryClient.invalidateQueries({ queryKey: ["prepaid-credit"] });
      setUtrNumber("");
      setNotes("");
      onClose();
    },
    onError: (error) => message.error(error instanceof Error ? error.message : "Settlement failed"),
  });

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title="Bulk settle COD remittances"
      okText={settle.isPending ? "Settling…" : "Mark as Settled"}
      okButtonProps={{ disabled: !remittances.length || !utrNumber.trim() || settle.isPending }}
      onOk={() => settle.mutate()}
      destroyOnClose
    >
      <div className="space-y-4 pt-2">
        <Segmented
          block
          value={mode}
          onChange={(value) => setMode(value as typeof mode)}
          options={[
            { label: "Manual payout", value: "manual_payout" },
            { label: "Credit adjustment", value: "credit_adjustment", disabled: !account?.isActive },
          ]}
        />
        <div className="rounded-xl border border-border-light bg-background p-3 space-y-2 text-sm">
          <div className="flex justify-between"><span className="text-muted">Selected orders</span><strong>{remittances.length}</strong></div>
          <div className="flex justify-between"><span className="text-muted">Total remittable</span><strong className="text-emerald-600">{formatCurrency(total)}</strong></div>
        </div>
        {mode === "credit_adjustment" && account ? (
          <div className="rounded-xl border border-border-light p-3 space-y-1.5 text-sm">
            <div className="font-semibold mb-2">{remittances[0]?.user?.businessName || remittances[0]?.user?.name || remittances[0]?.user?.email}</div>
            <div className="flex justify-between"><span className="text-muted">Assigned limit</span><strong>{formatCurrency(account.creditLimit)}</strong></div>
            <div className="flex justify-between"><span className="text-muted">Used credit</span><strong>{formatCurrency(account.usedCredit)}</strong></div>
            <div className="flex justify-between"><span className="text-muted">Available credit</span><strong className="text-emerald-600">{formatCurrency(account.availableCredit)}</strong></div>
            <div className="flex justify-between"><span className="text-muted">Total remittance</span><strong>{formatCurrency(total)}</strong></div>
            <div className="flex justify-between"><span className="text-muted">Adjusted against credit</span><strong className="text-emerald-600">{formatCurrency(creditAdjusted)}</strong></div>
            <div className="flex justify-between border-t border-border-light pt-1.5 mt-1.5"><span className="text-muted">Credit limit after settlement</span><strong>{formatCurrency(account.creditLimit)}</strong></div>
            <div className="flex justify-between"><span className="text-muted">Used credit after settlement</span><strong>{formatCurrency(usedAfter)}</strong></div>
            <div className="flex justify-between"><span className="text-muted">Available credit after settlement</span><strong className="text-emerald-600">{formatCurrency(availableAfter)}</strong></div>
            <div className="flex justify-between"><span className="text-muted">Bank payout</span><strong>{formatCurrency(bankPayout)}</strong></div>
          </div>
        ) : mode === "credit_adjustment" ? (
          <div className="rounded-lg bg-amber-50 text-amber-700 px-3 py-2 text-xs">
            This seller does not have an active credit limit. Use manual payout or assign credit first.
          </div>
        ) : (
          <div className="rounded-xl border border-border-light p-3 flex justify-between text-sm">
            <span className="text-muted">Bank payout</span><strong>{formatCurrency(total)}</strong>
          </div>
        )}
        <div>
          <label className="block text-xs font-medium text-muted mb-1.5">UTR / bank reference</label>
          <Input value={utrNumber} onChange={(event) => setUtrNumber(event.target.value)} placeholder="Enter payout reference" />
        </div>
        <div>
          <label className="block text-xs font-medium text-muted mb-1.5">Notes (optional)</label>
          <Input.TextArea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} placeholder="Settlement notes" />
        </div>
      </div>
    </Modal>
  );
}
