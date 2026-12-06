import { useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useDebounce } from "@/hooks/useDebounce";
import { useRtoRiskCheck } from "@/queries/useOrders";

interface Props {
  phone?: string;
  pincode?: string;
  email?: string;
}

/**
 * Inline, dismissible RTO-risk banner shown once the seller has entered a buyer
 * phone. Advisory only — it never blocks submission. Renders nothing unless the
 * customer's history scores medium/high for this seller.
 */
export function RtoRiskWarning({ phone, pincode, email }: Props) {
  const debouncedPhone = useDebounce((phone ?? "").trim(), 500);
  const normalized = debouncedPhone.replace(/\D/g, "").slice(-10);
  const enabled = normalized.length === 10;

  const { data: risk } = useRtoRiskCheck(
    { phone: normalized, pincode: pincode?.trim() || undefined, email: email?.trim() || undefined },
    enabled,
  );

  // Dismissal is keyed on the phone so a different customer re-surfaces the warning.
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  const isFlagged = risk?.riskLevel === "medium" || risk?.riskLevel === "high";
  const show = enabled && isFlagged && dismissedKey !== normalized;
  const isHigh = risk?.riskLevel === "high";

  return (
    <AnimatePresence>
      {show && risk && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.2 }}
          className="overflow-hidden"
        >
          <div
            className={`flex items-start gap-3 rounded-xl border p-3 ${
              isHigh
                ? "border-red-500/30 bg-red-500/[0.06]"
                : "border-amber-500/30 bg-amber-500/[0.06]"
            }`}
          >
            <AlertTriangle
              className={`w-4.5 h-4.5 shrink-0 mt-0.5 ${isHigh ? "text-red-500" : "text-amber-500"}`}
            />
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-semibold ${isHigh ? "text-red-600" : "text-amber-600"}`}>
                {isHigh ? "High RTO risk" : "Elevated RTO risk"}
              </p>
              <p className="text-xs text-muted mt-0.5 leading-snug">{risk.reasons.join(" · ")}</p>
              <p className="text-[11px] text-muted/80 mt-1">
                You can still ship — this is a heads-up, not a block.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDismissedKey(normalized)}
              className="shrink-0 p-1 rounded-lg text-muted hover:text-foreground hover:bg-foreground/[0.06] transition-colors"
              aria-label="Dismiss RTO risk warning"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
