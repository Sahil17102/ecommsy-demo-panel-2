import { useMemo, useState } from "react";
import { DatePicker, Input, Tag, Tooltip } from "antd";
import dayjs from "dayjs";
import { ScrollText, History, AlertTriangle, Search, RotateCcw } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import ResponsiveTable, {
  type ResponsiveColumnsType,
} from "@/components/common/ResponsiveTable";
import { useAuditLogs } from "@/features/admin-staff/queries";
import { getPermissionDef } from "@/features/admin-staff/permissions";
import type { AuditLogEntry } from "@/features/admin-staff/types";

const { RangePicker } = DatePicker;

/** Staff/preset operations aren't in the permission catalogue — label them directly. */
const STAFF_ACTION_LABELS: Record<string, string> = {
  "staff.create": "Created team member",
  "staff.update": "Updated team member",
  "staff.assign-sellers": "Changed seller assignments",
  "staff.set-permissions": "Updated permissions",
  "staff.reset-password": "Reset password",
  "presets.create": "Created role preset",
  "presets.update": "Updated role preset",
  "presets.delete": "Deleted role preset",
};

function actionLabel(action: string): string {
  return STAFF_ACTION_LABELS[action] ?? getPermissionDef(action)?.label ?? action;
}

function isSensitive(action: string): boolean {
  return getPermissionDef(action)?.sensitive === true;
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day} day${day > 1 ? "s" : ""} ago`;
  return dayjs(iso).format("DD MMM YYYY");
}

export default function ActivityLogPage() {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [action, setAction] = useState("");
  const [range, setRange] = useState<[string, string] | null>(null);

  const filters = useMemo(
    () => ({
      page,
      limit,
      action: action.trim() || undefined,
      from: range?.[0],
      to: range?.[1],
    }),
    [page, limit, action, range],
  );

  const { data, isLoading } = useAuditLogs(filters);
  const items = data?.items ?? [];
  const total = data?.pagination.total ?? 0;

  const resetFilters = () => {
    setAction("");
    setRange(null);
    setPage(1);
  };

  const columns: ResponsiveColumnsType<AuditLogEntry> = [
    {
      title: "Admin",
      key: "actor",
      mobileTitle: true,
      render: (_v, r) => (
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0 text-[11px] font-semibold">
            {(r.actorName || "?").slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-foreground truncate">{r.actorName}</p>
            <Tag
              color={r.actorRole === "superadmin" ? "gold" : "default"}
              className="!mr-0 !text-[10px] !leading-4 !px-1.5"
            >
              {r.actorRole}
            </Tag>
          </div>
        </div>
      ),
    },
    {
      title: "Action",
      key: "action",
      render: (_v, r) => (
        <div className="flex items-start gap-2 min-w-0">
          <div className="mt-0.5 w-6 h-6 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0">
            {isSensitive(r.action) ? (
              <AlertTriangle size={12} className="text-amber-600" strokeWidth={2.5} />
            ) : (
              <History size={12} strokeWidth={2.5} />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-foreground leading-snug">{actionLabel(r.action)}</p>
            <p className="text-[10px] text-muted font-mono truncate">{r.action}</p>
          </div>
        </div>
      ),
    },
    {
      title: "Target",
      key: "target",
      render: (_v, r) =>
        r.sellerName ? (
          <span className="text-xs text-foreground">{r.sellerName}</span>
        ) : (
          <span className="text-xs text-muted capitalize">{r.targetType.replace(/[_-]/g, " ")}</span>
        ),
    },
    {
      title: "When",
      key: "when",
      render: (_v, r) => (
        <Tooltip title={dayjs(r.createdAt).format("DD MMM YYYY, hh:mm A")}>
          <span className="text-xs text-muted whitespace-nowrap">{timeAgo(r.createdAt)}</span>
        </Tooltip>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        icon={ScrollText}
        title="Activity Log"
        subtitle="Every action taken by admins and team members across the platform."
        stats={[{ icon: History, iconColor: "text-primary", value: total, label: "events" }]}
        filters={
          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              allowClear
              prefix={<Search size={14} className="text-muted" />}
              placeholder="Filter by action key (e.g. kyc.approve)"
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setPage(1);
              }}
              className="sm:w-72"
            />
            <RangePicker
              value={range ? [dayjs(range[0]), dayjs(range[1])] : null}
              onChange={(vals) => {
                if (vals && vals[0] && vals[1]) {
                  setRange([vals[0].startOf("day").toISOString(), vals[1].endOf("day").toISOString()]);
                } else {
                  setRange(null);
                }
                setPage(1);
              }}
            />
          </div>
        }
        filtersExtra={
          (action || range) && (
            <button
              onClick={resetFilters}
              className="flex items-center gap-1.5 text-xs font-medium text-muted hover:text-foreground transition-colors"
            >
              <RotateCcw size={13} />
              Reset
            </button>
          )
        }
      />

      <ResponsiveTable<AuditLogEntry>
        rowKey="id"
        columns={columns}
        dataSource={items}
        loading={isLoading}
        locale={{ emptyText: "No activity matches these filters yet." }}
        pagination={{
          current: page,
          pageSize: limit,
          total,
          showSizeChanger: true,
          pageSizeOptions: [25, 50, 100],
          onChange: (p, ps) => {
            setPage(p);
            setLimit(ps);
          },
        }}
      />
    </div>
  );
}
