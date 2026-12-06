import { useMemo } from "react";
import { History, AlertTriangle } from "lucide-react";
import { Empty } from "antd";
import { getPermissionDef } from "../permissions";
import { useStaffActivity } from "../queries";
import type { AuditLogEntry } from "../types";

const STAFF_ACTION_LABELS: Record<string, string> = {
  "staff.create": "created a team member",
  "staff.update": "updated profile of",
  "staff.assign-sellers": "changed seller assignments for",
  "staff.set-permissions": "updated permissions for",
  "staff.reset-password": "reset the password for",
  "presets.create": "created role preset",
  "presets.update": "updated role preset",
  "presets.delete": "deleted role preset",
};

function actionVerb(action: string): string {
  if (STAFF_ACTION_LABELS[action]) return STAFF_ACTION_LABELS[action];
  const def = getPermissionDef(action);
  if (!def) return action;
  // "Approve KYC" → "approved KYC"
  return def.label
    .replace(/^Approve/i, "approved")
    .replace(/^Reject/i, "rejected")
    .replace(/^Update/i, "updated")
    .replace(/^Cancel/i, "cancelled")
    .replace(/^Generate/i, "generated")
    .replace(/^Void/i, "voided")
    .replace(/^Reply/i, "replied to")
    .replace(/^Activate/i, "toggled active state of")
    .replace(/^Add or deduct/i, "adjusted")
    .replace(/^Credit/i, "credited")
    .replace(/^Confirm/i, "confirmed")
    .replace(/^Change/i, "changed")
    .replace(/^Reset/i, "reset")
    .replace(/^Manage/i, "managed")
    .toLowerCase();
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
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function ActivityRow({ entry }: { entry: AuditLogEntry }) {
  const verb = actionVerb(entry.action);
  const isStaffOp = entry.action.startsWith("staff.") || entry.action.startsWith("presets.");
  const def = getPermissionDef(entry.action);

  return (
    <li className="flex items-start gap-3 py-3 px-1">
      <div className="mt-0.5 w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
        {def?.sensitive ? (
          <AlertTriangle size={13} className="text-amber-600" strokeWidth={2.5} />
        ) : (
          <History size={13} strokeWidth={2.5} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-foreground leading-snug">
          <span className="font-semibold">{entry.actorName}</span>{" "}
          <span className="text-muted">{verb}</span>{" "}
          {entry.sellerName && !isStaffOp && (
            <span className="font-medium text-foreground">{entry.sellerName}</span>
          )}
          {isStaffOp && entry.metadata?.email !== undefined && (
            <span className="font-medium text-foreground">
              {String(entry.metadata.email)}
            </span>
          )}
        </p>
        <p className="text-[10px] text-muted mt-0.5">
          {timeAgo(entry.createdAt)} ·{" "}
          <span className="font-mono">{entry.action}</span>
        </p>
      </div>
    </li>
  );
}

export default function ActivityFeed({ staffId }: { staffId: string }) {
  const { data, isLoading } = useStaffActivity(staffId, { limit: 100 });
  const items = useMemo(() => data?.items ?? [], [data]);

  if (isLoading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-14 rounded-lg bg-background-elevated animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="py-12">
        <Empty
          description={
            <p className="text-xs text-muted">
              No activity yet. Their actions will show up here.
            </p>
          }
        />
      </div>
    );
  }

  return (
    <ul className="divide-y divide-border-light">
      {items.map((entry) => (
        <ActivityRow key={entry.id} entry={entry} />
      ))}
    </ul>
  );
}
