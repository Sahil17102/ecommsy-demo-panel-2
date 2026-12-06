import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Tag as TagIcon, Plus, X, Loader2 } from "lucide-react";
import { useTagOrders } from "@/queries/useOrders";

/**
 * Apply or strip the seller's own labels across a selection.
 *
 * Tags are added and removed rather than replaced, so tagging a batch never
 * wipes a label someone put on one of those orders for a different reason.
 * Existing tags are offered as suggestions so a seller's vocabulary stays
 * small enough for the Tag filter to be useful.
 */
export default function TagOrdersPopover({
  orderIds,
  existingTags,
  onDone,
}: {
  orderIds: string[];
  /** Tags this seller already uses, for one-tap re-use. */
  existingTags: string[];
  onDone?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const tagOrders = useTagOrders();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  // A comma-separated box lets a seller add several at once without a chip editor.
  const typed = useMemo(
    () => value.split(",").map((t) => t.trim()).filter(Boolean),
    [value],
  );

  const suggestions = useMemo(
    () => existingTags.filter((t) => !typed.some((x) => x.toLowerCase() === t.toLowerCase())).slice(0, 8),
    [existingTags, typed],
  );

  async function apply(change: { add?: string[]; remove?: string[] }) {
    await tagOrders.mutateAsync({ orderIds, ...change });
    setValue("");
    setOpen(false);
    onDone?.();
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((p) => !p)}
        className="px-3 py-1.5 rounded-md text-xs font-semibold text-foreground border border-border-light hover:bg-surface-muted transition-colors inline-flex items-center gap-1.5"
      >
        <TagIcon size={13} />
        Tag
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.97 }}
            animate={{ opacity: 1, y: 4, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.97 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 top-full z-30 w-64 p-3 rounded-xl bg-background-elevated border border-border-light shadow-lg shadow-black/10"
          >
            <p className="text-[11px] font-semibold text-foreground mb-2">
              Tag {orderIds.length} order{orderIds.length !== 1 ? "s" : ""}
            </p>

            <input
              autoFocus
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && typed.length > 0) apply({ add: typed });
              }}
              placeholder="e.g. Diwali Sale, Fragile"
              className="w-full h-[32px] px-2.5 rounded-lg border border-border-light bg-background text-xs text-foreground placeholder:text-tertiary focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40"
            />

            {suggestions.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2">
                {suggestions.map((tag) => (
                  <button
                    key={tag}
                    onClick={() => setValue((v) => (v.trim() ? `${v.replace(/,\s*$/, "")}, ${tag}` : tag))}
                    className="px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-surface-muted text-muted hover:text-primary hover:bg-primary/[0.06] transition-colors"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-1.5 mt-3">
              <button
                onClick={() => apply({ add: typed })}
                disabled={typed.length === 0 || tagOrders.isPending}
                className="flex-1 px-2 py-1.5 rounded-md text-[11px] font-semibold bg-primary text-white hover:bg-primary/90 disabled:opacity-40 transition-colors inline-flex items-center justify-center gap-1"
              >
                {tagOrders.isPending ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
                Add
              </button>
              <button
                onClick={() => apply({ remove: typed })}
                disabled={typed.length === 0 || tagOrders.isPending}
                className="flex-1 px-2 py-1.5 rounded-md text-[11px] font-semibold text-muted border border-border-light hover:text-foreground hover:bg-surface-muted disabled:opacity-40 transition-colors inline-flex items-center justify-center gap-1"
              >
                <X size={12} />
                Remove
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
