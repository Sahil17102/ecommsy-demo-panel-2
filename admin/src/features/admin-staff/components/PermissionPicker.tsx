import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, ChevronUp, Check, AlertTriangle } from "lucide-react";
import {
  PERMISSION_GROUP_ORDER,
  permissionsByGroup,
  type PermissionGroup,
} from "../permissions";

/**
 * Grouped permission selector — mirrors the Reports field-selector UI:
 * collapsible categories with tri-state checkbox + chip-style toggles inside.
 * Sensitive permissions get a small warning glyph.
 */
export interface PermissionPickerProps {
  value: string[];
  onChange: (next: string[]) => void;
}

export default function PermissionPicker({ value, onChange }: PermissionPickerProps) {
  const groups = useMemo(() => permissionsByGroup(), []);
  const [expanded, setExpanded] = useState<Set<PermissionGroup>>(
    () => new Set(PERMISSION_GROUP_ORDER),
  );

  const selectedSet = useMemo(() => new Set(value), [value]);

  const toggleGroup = (g: PermissionGroup) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      return next;
    });
  };

  const toggleKey = (key: string) => {
    if (selectedSet.has(key)) onChange(value.filter((v) => v !== key));
    else onChange([...value, key]);
  };

  const toggleAllInGroup = (g: PermissionGroup) => {
    const groupKeys = groups[g].map((p) => p.key);
    const allSelected = groupKeys.every((k) => selectedSet.has(k));
    if (allSelected) {
      onChange(value.filter((v) => !groupKeys.includes(v)));
    } else {
      const next = new Set(value);
      groupKeys.forEach((k) => next.add(k));
      onChange(Array.from(next));
    }
  };

  return (
    <div className="space-y-2">
      {PERMISSION_GROUP_ORDER.map((g) => {
        const groupPerms = groups[g];
        if (!groupPerms || groupPerms.length === 0) return null;
        const groupKeys = groupPerms.map((p) => p.key);
        const selectedInGroup = groupKeys.filter((k) => selectedSet.has(k)).length;
        const allSelected = selectedInGroup === groupKeys.length;
        const isOpen = expanded.has(g);

        return (
          <div
            key={g}
            className="border border-border-light rounded-xl overflow-hidden bg-background"
          >
            <button
              type="button"
              onClick={() => toggleGroup(g)}
              className="w-full flex items-center justify-between px-4 py-3 hover:bg-background-elevated/60 transition-colors"
            >
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleAllInGroup(g);
                  }}
                  className={`w-4 h-4 rounded border-2 flex items-center justify-center transition-colors shrink-0 ${
                    allSelected
                      ? "bg-primary border-primary"
                      : selectedInGroup > 0
                        ? "border-primary/60 bg-primary/10"
                        : "border-border hover:border-primary/40"
                  }`}
                  aria-label={`Toggle all ${g}`}
                >
                  {allSelected && <Check size={10} className="text-white" strokeWidth={3} />}
                  {!allSelected && selectedInGroup > 0 && (
                    <span className="w-1.5 h-1.5 rounded-sm bg-primary" />
                  )}
                </button>
                <span className="text-xs font-semibold text-foreground">{g}</span>
                {selectedInGroup > 0 && (
                  <span className="text-[10px] font-medium text-primary bg-primary/10 px-1.5 py-0.5 rounded-md">
                    {selectedInGroup}/{groupKeys.length}
                  </span>
                )}
              </div>
              {isOpen ? (
                <ChevronUp size={14} className="text-muted shrink-0" />
              ) : (
                <ChevronDown size={14} className="text-muted shrink-0" />
              )}
            </button>

            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="overflow-hidden border-t border-border-light"
                >
                  <ul className="divide-y divide-border-light">
                    {groupPerms.map((p) => {
                      const isSelected = selectedSet.has(p.key);
                      return (
                        <li key={p.key}>
                          <button
                            type="button"
                            onClick={() => toggleKey(p.key)}
                            className={`w-full flex items-start gap-3 px-4 py-2.5 text-left hover:bg-background-elevated/60 transition-colors ${
                              isSelected ? "bg-primary/[0.03]" : ""
                            }`}
                          >
                            <span
                              className={`mt-0.5 w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 ${
                                isSelected
                                  ? "bg-primary border-primary"
                                  : "border-border hover:border-primary/40"
                              }`}
                            >
                              {isSelected && (
                                <Check size={10} className="text-white" strokeWidth={3} />
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-medium text-foreground">
                                  {p.label}
                                </span>
                                {p.sensitive && (
                                  <span
                                    title="Sensitive — financial impact, irreversible, or PII."
                                    className="inline-flex items-center text-amber-600"
                                  >
                                    <AlertTriangle size={11} strokeWidth={2.5} />
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-muted leading-snug mt-0.5">
                                {p.description}
                              </div>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}
