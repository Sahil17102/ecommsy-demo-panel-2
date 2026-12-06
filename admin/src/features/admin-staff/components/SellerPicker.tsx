import { useMemo, useState } from "react";
import { Input } from "antd";
import { Search as SearchIcon, X, Check, Building2, Loader2 } from "lucide-react";
import { useUsers } from "@/features/users/queries";
import type { UserListItem } from "@/features/users/types";

/**
 * Multi-select seller picker. Mirrors the Reports field-selector vibe:
 * collapsible category-style header with a search box, then a scrollable list
 * with checkbox rows. Selected sellers also appear as removable chips above.
 */
export interface SellerPickerProps {
  value: string[];
  onChange: (next: string[]) => void;
  /** Compact summary chip + collapsed list. Defaults to false. */
  compact?: boolean;
}

function displayName(u: UserListItem): string {
  return u.businessName || u.name || u.email || u.phone || u.id;
}

export default function SellerPicker({ value, onChange, compact = false }: SellerPickerProps) {
  const [search, setSearch] = useState("");
  const { data, isLoading } = useUsers({ limit: 500 });
  const allSellers = data?.users ?? [];

  const selectedSet = useMemo(() => new Set(value), [value]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allSellers;
    return allSellers.filter((u) => {
      const haystack = [u.businessName, u.name, u.email, u.phone, u.city, u.state]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [search, allSellers]);

  const selectedSellers = useMemo(
    () => allSellers.filter((u) => selectedSet.has(u.id)),
    [allSellers, selectedSet],
  );

  const toggle = (id: string) => {
    if (selectedSet.has(id)) onChange(value.filter((v) => v !== id));
    else onChange([...value, id]);
  };

  const selectAllVisible = () => {
    const visibleIds = filtered.map((u) => u.id);
    const next = new Set([...value, ...visibleIds]);
    onChange(Array.from(next));
  };

  const clearAll = () => onChange([]);

  return (
    <div className="space-y-3">
      {/* Selected chips */}
      {selectedSellers.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selectedSellers.map((u) => (
            <span
              key={u.id}
              className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-md bg-primary/10 text-primary text-[11px] font-medium border border-primary/20"
            >
              {displayName(u)}
              <button
                type="button"
                onClick={() => toggle(u.id)}
                className="w-4 h-4 rounded hover:bg-primary/20 flex items-center justify-center"
                aria-label="Remove"
              >
                <X size={10} strokeWidth={3} />
              </button>
            </span>
          ))}
          {selectedSellers.length > 1 && (
            <button
              type="button"
              onClick={clearAll}
              className="text-[11px] font-medium text-muted hover:text-danger px-2 py-1 transition-colors"
            >
              Clear all
            </button>
          )}
        </div>
      )}

      <div className="rounded-xl border border-border-light bg-background overflow-hidden">
        <div className="p-3 border-b border-border-light bg-background-elevated">
          <Input
            size="middle"
            prefix={<SearchIcon size={14} className="text-muted" />}
            placeholder="Search sellers by name, email, phone…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            allowClear
          />
          <div className="flex items-center justify-between mt-2 text-[11px]">
            <span className="text-muted">
              {selectedSellers.length} selected · {filtered.length} shown
            </span>
            <button
              type="button"
              onClick={selectAllVisible}
              disabled={filtered.length === 0}
              className="font-medium text-primary hover:text-primary/80 disabled:text-muted disabled:cursor-not-allowed transition-colors"
            >
              Select all matching
            </button>
          </div>
        </div>

        <div className={`overflow-y-auto ${compact ? "max-h-60" : "max-h-80"}`}>
          {isLoading ? (
            <div className="p-8 flex items-center justify-center text-muted">
              <Loader2 size={16} className="animate-spin mr-2" />
              <span className="text-xs">Loading sellers…</span>
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted">
              No sellers match your search.
            </div>
          ) : (
            <ul className="divide-y divide-border-light">
              {filtered.map((u) => {
                const isSelected = selectedSet.has(u.id);
                return (
                  <li key={u.id}>
                    <button
                      type="button"
                      onClick={() => toggle(u.id)}
                      className={`w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-background-elevated transition-colors ${
                        isSelected ? "bg-primary/[0.04]" : ""
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 ${
                          isSelected
                            ? "bg-primary border-primary"
                            : "border-border hover:border-primary/40"
                        }`}
                      >
                        {isSelected && <Check size={10} className="text-white" strokeWidth={3} />}
                      </span>
                      <Building2 size={14} className="text-muted shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-foreground truncate">
                          {displayName(u)}
                        </div>
                        <div className="text-[10px] text-muted truncate">
                          {[u.email, u.phone].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                      {!u.isActive && (
                        <span className="text-[9px] font-semibold uppercase text-muted bg-muted/10 px-1.5 py-0.5 rounded">
                          Inactive
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
