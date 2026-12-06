import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Bell,
  CheckCheck,
  Settings as SettingsIcon,
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import {
  useNotifications,
  useUnreadCount,
  useMarkAllRead,
  useMarkRead,
} from "@/queries/useNotifications";
import { formatKeyword, timeAgo } from "@/lib/utils";

const CATEGORY_COLORS: Record<string, string> = {
  orders: "text-primary bg-primary/10",
  payments: "text-accent bg-accent/10",
  account: "text-emerald-600 bg-emerald-500/10",
  support: "text-sky-600 bg-sky-500/10",
  system: "text-muted bg-muted/10",
};

export function NotificationsPage() {
  const { data, isLoading } = useNotifications({ limit: 100 });
  const { data: unreadCount = 0 } = useUnreadCount();
  const markAllRead = useMarkAllRead();
  const markRead = useMarkRead();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [expandedId, setExpandedId] = useState<string | null>(() => searchParams.get("notification"));

  const items = data?.items ?? [];

  useEffect(() => {
    const highlighted = searchParams.get("notification");
    if (highlighted) setExpandedId(highlighted);
  }, [searchParams]);

  const handleClick = (id: string, event: string, readAt: string | null, link?: string) => {
    if (!readAt) markRead.mutate(id);
    if (event === "order.bulk_upload_completed") {
      const next = expandedId === id ? null : id;
      setExpandedId(next);
      setSearchParams(next ? { notification: next } : {});
    } else if (link) navigate(link);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-foreground">Notifications</h1>
          <p className="text-xs text-muted mt-1">
            {unreadCount > 0 ? `${unreadCount} unread` : "You're all caught up"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <button
              onClick={() => markAllRead.mutate()}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-foreground bg-background-elevated border border-border-light rounded-lg hover:border-primary/40 transition-colors"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark all read
            </button>
          )}
          <Link
            to="/settings/notifications"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-foreground bg-background-elevated border border-border-light rounded-lg hover:border-primary/40 transition-colors no-underline"
          >
            <SettingsIcon className="w-3.5 h-3.5" />
            Preferences
          </Link>
        </div>
      </div>

      {/* List */}
      <div className="bg-background-elevated border border-border-light rounded-xl overflow-hidden">
        {isLoading ? (
          <div className="py-20 text-center text-xs text-muted">Loading…</div>
        ) : items.length === 0 ? (
          <div className="py-20 text-center">
            <Bell className="w-10 h-10 text-muted mx-auto mb-3 opacity-40" />
            <p className="text-sm text-foreground font-medium">No notifications yet</p>
            <p className="text-xs text-muted mt-1">
              Updates about your orders, wallet and account will appear here.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border-light">
            {items.map((n) => {
              const isBulkUpload = n.event === "order.bulk_upload_completed";
              const isExpanded = isBulkUpload && expandedId === n.id;
              const rawResults = isBulkUpload && Array.isArray(n.data?.results) ? n.data.results : [];
              const results = rawResults.filter(
                (row): row is Record<string, unknown> => !!row && typeof row === "object",
              );

              return (
                <li
                  key={n.id}
                  onClick={() => handleClick(n.id, n.event, n.readAt, n.link)}
                  className={`px-4 sm:px-5 py-4 cursor-pointer transition-colors hover:bg-primary/[0.03] ${
                    !n.readAt ? "bg-primary/[0.02]" : ""
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                        !n.readAt ? "bg-accent" : "bg-transparent"
                      }`}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded ${
                              CATEGORY_COLORS[n.category] ?? CATEGORY_COLORS.system
                            }`}
                          >
                            {formatKeyword(n.category)}
                          </span>
                          <p className="text-sm font-semibold text-foreground">{n.title}</p>
                        </div>
                        <span className="text-[11px] text-muted shrink-0">{timeAgo(n.createdAt)}</span>
                      </div>
                      <p className="text-xs text-muted mt-1">{n.body}</p>

                      {isBulkUpload && (
                        <div className="mt-3 flex items-center gap-3 text-xs">
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-600">
                            <CheckCircle2 className="w-3.5 h-3.5" /> {Number(n.data?.succeeded ?? 0)} successful
                          </span>
                          <span className="inline-flex items-center gap-1 font-medium text-red-600">
                            <XCircle className="w-3.5 h-3.5" /> {Number(n.data?.failed ?? 0)} failed
                          </span>
                          <span className="ml-auto inline-flex items-center gap-1 text-primary font-medium">
                            {isExpanded ? "Hide details" : "View all orders"}
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </span>
                        </div>
                      )}

                      {isExpanded && (
                        <div
                          className="mt-4 border border-border-light rounded-lg overflow-hidden"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <div className="px-3 py-2 bg-background text-[11px] text-muted font-medium">
                            {String(n.data?.flow ?? "Bulk")} upload · {results.length} order{results.length === 1 ? "" : "s"}
                          </div>
                          <div className="max-h-[420px] overflow-y-auto divide-y divide-border-light">
                            {results.map((row, index) => {
                              const success = row.success === true;
                              return (
                                <div
                                  key={`${String(row.orderId ?? "order")}-${index}`}
                                  className="flex items-start gap-2.5 px-3 py-2.5 bg-background-elevated"
                                >
                                  {success ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                  ) : (
                                    <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-xs font-semibold text-foreground break-all">
                                        {String(row.orderId ?? `Row ${index + 1}`)}
                                      </span>
                                      <span
                                        className={`text-[10px] font-semibold shrink-0 ${
                                          success ? "text-emerald-600" : "text-red-600"
                                        }`}
                                      >
                                        {success ? "SUCCESSFUL" : "FAILED"}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-muted mt-0.5">
                                      {success
                                        ? "Draft saved successfully"
                                        : String(row.error ?? "Order could not be uploaded")}
                                    </p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
