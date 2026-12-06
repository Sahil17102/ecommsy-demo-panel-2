import { useMemo, useState } from "react";
import { Modal, Input, Empty } from "antd";
import {
  Search as SearchIcon,
  Building2,
  MapPin,
  BadgeCheck,
  Package,
  Loader2,
} from "lucide-react";
import { useUsers } from "@/features/users/queries";
import type { UserListItem } from "@/features/users/types";

/**
 * Read-only viewer for the sellers a staff admin is assigned to. Lazily
 * fetches the seller list only while open (mounted via Modal `destroyOnClose`)
 * and filters it down to the admin's `assignedSellerIds`.
 */
export interface AssignedSellersModalProps {
  open: boolean;
  onClose: () => void;
  assignedSellerIds: string[];
}

function displayName(u: UserListItem): string {
  return u.businessName || u.name || u.email || u.phone || u.id;
}

function initials(u: UserListItem): string {
  return (u.businessName || u.name || u.email || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

const KYC_STYLES: Record<string, string> = {
  approved: "bg-success-bg text-success",
  pending: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  rejected: "bg-danger-bg text-danger",
  not_submitted: "bg-surface-muted text-muted",
};

function SellerList({ assignedSellerIds }: { assignedSellerIds: string[] }) {
  const [search, setSearch] = useState("");
  const { data, isLoading } = useUsers({ limit: 500 });

  const assignedSet = useMemo(() => new Set(assignedSellerIds), [assignedSellerIds]);
  const sellers = useMemo(
    () => (data?.users ?? []).filter((u) => assignedSet.has(u.id)),
    [data?.users, assignedSet],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sellers;
    return sellers.filter((u) =>
      [u.businessName, u.name, u.email, u.phone, u.city, u.state]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [search, sellers]);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-14 text-muted">
        <Loader2 size={22} className="animate-spin text-primary" />
        <span className="text-xs">Loading your sellers…</span>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {sellers.length > 4 && (
        <Input
          size="middle"
          allowClear
          placeholder="Search sellers by name, email, or city"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          prefix={<SearchIcon size={14} className="text-muted" />}
        />
      )}

      {filtered.length === 0 ? (
        <div className="py-10">
          <Empty
            description={
              <span className="text-xs text-muted">
                {sellers.length === 0
                  ? "No sellers are assigned to you yet."
                  : "No sellers match your search."}
              </span>
            }
          />
        </div>
      ) : (
        <ul className="space-y-2 max-h-[52vh] overflow-y-auto pr-1">
          {filtered.map((u) => (
            <li
              key={u.id}
              className="flex items-center gap-3 rounded-xl border border-border-light bg-background-elevated px-3 py-2.5 transition-colors hover:border-primary/40"
            >
              <div className="w-9 h-9 shrink-0 rounded-lg bg-gradient-to-br from-primary to-accent text-white text-xs font-bold flex items-center justify-center">
                {initials(u)}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <Building2 size={12} className="text-muted shrink-0" />
                  <span className="text-sm font-semibold text-foreground truncate">
                    {displayName(u)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5 text-[11px] text-muted">
                  {u.email && <span className="truncate">{u.email}</span>}
                  {(u.city || u.state) && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={10} />
                      {[u.city, u.state].filter(Boolean).join(", ")}
                    </span>
                  )}
                  {u.plan && (
                    <span className="inline-flex items-center gap-1 capitalize">
                      <Package size={10} />
                      {u.plan}
                    </span>
                  )}
                </div>
              </div>

              <span
                className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize ${
                  KYC_STYLES[u.kycStatus] ?? KYC_STYLES.not_submitted
                }`}
              >
                {u.kycStatus === "approved" && <BadgeCheck size={10} />}
                {u.kycStatus.replace(/_/g, " ")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function AssignedSellersModal({
  open,
  onClose,
  assignedSellerIds,
}: AssignedSellersModalProps) {
  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      destroyOnHidden
      width={560}
      title={
        <div className="flex items-center gap-2">
          <Building2 size={16} className="text-primary" />
          <span className="text-sm font-semibold text-foreground">
            Sellers you manage
          </span>
          <span className="ml-1 px-1.5 py-0.5 rounded-md bg-primary/10 text-primary text-[10px] font-bold">
            {assignedSellerIds.length}
          </span>
        </div>
      }
    >
      <p className="text-[11px] text-muted -mt-1 mb-3">
        You have visibility into orders, wallets, and data for these sellers.
        Assignments are managed by a superadmin.
      </p>
      <SellerList assignedSellerIds={assignedSellerIds} />
    </Modal>
  );
}
