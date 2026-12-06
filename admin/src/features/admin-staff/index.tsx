import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { Input, Select, Empty } from "antd";
import {
  UserCog,
  Plus,
  CheckCircle2,
  CircleDot,
  Mail,
  Phone,
  ShieldCheck,
  Search as SearchIcon,
  Users,
  KeyRound,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import { useStaffList } from "./queries";
import type { StaffAdmin } from "./types";

function formatRelative(iso: string | null): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  const diffMs = Date.now() - d.getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hr${hr > 1 ? "s" : ""} ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day} day${day > 1 ? "s" : ""} ago`;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function initialsOf(name: string | null, email: string | null): string {
  const source = (name || email || "?").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function StaffCard({ staff }: { staff: StaffAdmin }) {
  const initials = initialsOf(staff.name, staff.email);
  return (
    <Link
      to={`/team-members/${staff.id}`}
      className="group block bg-background-elevated rounded-2xl border border-border-light p-5 hover:border-primary/30 hover:shadow-sm transition-all"
    >
      <div className="flex items-start gap-3 mb-4">
        <div className="w-11 h-11 rounded-full bg-gradient-to-br from-primary to-accent text-white font-semibold flex items-center justify-center shrink-0">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-0.5">
            <h3 className="text-sm font-semibold text-foreground truncate">
              {staff.name ?? "Unnamed"}
            </h3>
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                staff.isActive
                  ? "bg-success/10 text-success"
                  : "bg-muted/10 text-muted"
              }`}
            >
              {staff.isActive ? (
                <CheckCircle2 size={10} strokeWidth={3} />
              ) : (
                <CircleDot size={10} strokeWidth={3} />
              )}
              {staff.isActive ? "Active" : "Inactive"}
            </span>
          </div>
          {staff.designation && (
            <p className="text-[11px] text-muted truncate">{staff.designation}</p>
          )}
        </div>
      </div>

      <div className="space-y-1.5 mb-4">
        {staff.email && (
          <div className="flex items-center gap-2 text-[11px] text-muted">
            <Mail size={11} className="shrink-0" />
            <span className="truncate">{staff.email}</span>
          </div>
        )}
        {staff.phone && (
          <div className="flex items-center gap-2 text-[11px] text-muted">
            <Phone size={11} className="shrink-0" />
            <span>{staff.phone}</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 mb-3">
        <div className="rounded-xl bg-background border border-border-light px-3 py-2">
          <div className="flex items-center gap-1 text-[10px] font-medium text-muted mb-0.5">
            <Users size={10} /> Sellers
          </div>
          <div className="text-base font-semibold tabular-nums text-foreground">
            {staff.assignedSellerIds.length}
          </div>
        </div>
        <div className="rounded-xl bg-background border border-border-light px-3 py-2">
          <div className="flex items-center gap-1 text-[10px] font-medium text-muted mb-0.5">
            <KeyRound size={10} /> Permissions
          </div>
          <div className="text-base font-semibold tabular-nums text-foreground">
            {staff.permissions.length}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between text-[10px] text-muted pt-2 border-t border-border-light">
        <span className="inline-flex items-center gap-1">
          <ShieldCheck size={10} />
          {staff.roleLabel ?? "Custom"}
        </span>
        <span>Last active {formatRelative(staff.lastLogin)}</span>
      </div>
    </Link>
  );
}

export default function TeamMembersPage() {
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState<"all" | "true" | "false">("all");

  const filters = useMemo(
    () => ({
      search: search.trim() || undefined,
      isActive: activeFilter === "all" ? undefined : (activeFilter as "true" | "false"),
      limit: 100,
    }),
    [search, activeFilter],
  );

  const { data, isLoading } = useStaffList(filters);
  const items = data?.items ?? [];
  const total = data?.pagination.total ?? 0;
  const activeCount = items.filter((s) => s.isActive).length;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="space-y-5"
    >
      <PageHeader
        icon={UserCog}
        title="Team Members"
        subtitle="Create staff accounts, assign sellers, and decide what each person can do."
        stats={[
          { icon: Users, iconColor: "text-primary", value: total, label: "total" },
          { icon: CheckCircle2, iconColor: "text-success", value: activeCount, label: "active" },
        ]}
        titleExtra={
          <Link
            to="/team-members/new"
            className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-brand-gradient text-white text-sm font-semibold shadow-sm hover:shadow-md transition-shadow"
          >
            <Plus size={15} />
            Add team member
          </Link>
        }
        filters={
          <div className="flex flex-wrap items-center gap-2">
            <Input
              size="middle"
              prefix={<SearchIcon size={14} className="text-muted" />}
              placeholder="Search by name, email, phone, designation"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              allowClear
              className="max-w-md"
            />
            <Select
              size="middle"
              value={activeFilter}
              onChange={(v) => setActiveFilter(v)}
              style={{ width: 160 }}
              options={[
                { value: "all", label: "All statuses" },
                { value: "true", label: "Active only" },
                { value: "false", label: "Inactive only" },
              ]}
            />
          </div>
        }
      />

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="bg-background-elevated rounded-2xl border border-border-light p-5 h-[220px] animate-pulse"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-background-elevated rounded-2xl border border-border-light p-16 flex flex-col items-center justify-center">
          <Empty
            description={
              <div className="text-center">
                <p className="text-sm text-foreground font-medium mb-1">No team members yet</p>
                <p className="text-xs text-muted">
                  Create your first staff account to delegate seller management.
                </p>
              </div>
            }
          />
          <Link
            to="/team-members/new"
            className="mt-5 inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary/90 transition-colors"
          >
            <Plus size={16} />
            Add team member
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((staff) => (
            <StaffCard key={staff.id} staff={staff} />
          ))}
        </div>
      )}
    </motion.div>
  );
}
