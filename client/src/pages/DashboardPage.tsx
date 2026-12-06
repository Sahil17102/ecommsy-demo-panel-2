import { useState } from "react";
import { motion } from "framer-motion";
import {
  TrendingUp,
  TrendingDown,
  Clock,
  ShieldAlert,
  Package,
  PackageCheck,
  Award,
  RotateCcw,
  Timer,
  BadgeIndianRupee,
} from "lucide-react";
import { DatePicker, Segmented } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { Link } from "react-router-dom";
import {
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { KycBanner } from "@/components/dashboard/KycBanner";
import { useDashboard } from "@/queries/useDashboard";
import { formatCurrency } from "@/lib/utils";
import type {
  CourierScore,
  ZonePerf,
  TrendPoint,
  ShipmentPipeline,
  CityData,
  StateData,
  ProductPerf,
  PaymentBucket,
  DashboardFilters,
} from "@/lib/dashboardApi";

// ── Shared ──
const tooltipStyle = {
  backgroundColor: "var(--color-bg-elevated, #fff)",
  border: "1px solid var(--color-border, #e5e7eb)",
  borderRadius: 8,
  color: "var(--color-text, #0f172a)",
  fontSize: 12,
};

const PIE_COLORS = ["#6C5CE7", "#F97316"];

function trendDelta(current: number, previous: number): { value: string; positive: boolean } {
  if (previous === 0) return { value: current > 0 ? "New" : "—", positive: current > 0 };
  const delta = ((current - previous) / previous) * 100;
  return { value: `${delta > 0 ? "+" : ""}${Math.round(delta * 10) / 10}%`, positive: delta >= 0 };
}

// ── KPI Card — compact with subtle left-accent ──
function KpiCard({
  label,
  value,
  trend,
  invertTrend = false,
  icon,
  accentColor,
  index = 0,
}: {
  label: string;
  value: string;
  trend: { value: string; positive: boolean };
  invertTrend?: boolean;
  icon: React.ReactNode;
  accentColor: string;
  index?: number;
}) {
  const isGood = invertTrend ? !trend.positive : trend.positive;
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, delay: index * 0.04 }}
      className="relative bg-background-elevated rounded-lg border border-border-light overflow-hidden hover:shadow-sm transition-shadow"
    >
      {/* Left accent bar */}
      <div className="absolute left-0 top-0 bottom-0 w-[3px] rounded-l-lg opacity-60" style={{ backgroundColor: accentColor }} />
      <div className="pl-3 pr-3 py-2.5 sm:pl-4 sm:pr-4 sm:py-3">
        <div className="flex items-center justify-between mb-0.5">
          <span className="text-[10px] sm:text-xs font-normal text-muted">{label}</span>
          <span className="text-muted opacity-50">{icon}</span>
        </div>
        <div className="flex items-end gap-1.5">
          <p className="text-base sm:text-lg font-semibold text-foreground leading-none">{value}</p>
          {trend.value !== "—" && (
            <span className={`inline-flex items-center gap-0.5 text-[10px] font-medium mb-px ${isGood ? "text-emerald-600" : "text-red-500"}`}>
              {isGood ? <TrendingUp className="w-2.5 h-2.5" /> : <TrendingDown className="w-2.5 h-2.5" />}
              {trend.value}
            </span>
          )}
        </div>
      </div>
    </motion.div>
  );
}

// ── Section Card ──
function SectionCard({ title, children, headerRight, className = "" }: {
  title: string; children: React.ReactNode; headerRight?: React.ReactNode; className?: string;
}) {
  return (
    <div className={`bg-background-elevated rounded-xl border border-border-light p-3 xl:flex xl:flex-col xl:min-h-0 ${className}`}>
      <div className="flex items-center justify-between mb-2 shrink-0">
        <h3 className="text-xs font-semibold text-foreground">{title}</h3>
        {headerRight}
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}

// ── Pipeline — compact vertical list ──
function PipelineFlow({ pipeline }: { pipeline: ShipmentPipeline }) {
  const stages = [
    { key: "created", label: "New", count: pipeline.created, color: "#6B7280" },
    { key: "processing", label: "Processing", count: pipeline.processing, color: "#3B82F6" },
    { key: "inTransit", label: "In Transit", count: pipeline.inTransit, color: "#0EA5E9" },
    { key: "outForDelivery", label: "Out for Delivery", count: pipeline.outForDelivery, color: "#F59E0B" },
    { key: "ndr", label: "NDR", count: pipeline.ndr, color: "#EF4444" },
    { key: "rto", label: "RTO", count: pipeline.rto, color: "#F97316" },
  ];

  const total = stages.reduce((s, st) => s + st.count, 0);
  if (total === 0) return <p className="text-sm text-muted text-center py-6">No active shipments.</p>;

  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 xl:block xl:space-y-1.5">
      {stages.map((stage) => {
        const pct = total ? (stage.count / total) * 100 : 0;
        return (
          <div key={stage.key} className="flex items-center gap-2">
            <span className="text-[10px] text-muted w-[72px] truncate">{stage.label}</span>
            <div className="flex-1 h-1.5 rounded-full bg-border-light overflow-hidden">
              {stage.count > 0 && (
                <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(pct, 4)}%`, backgroundColor: stage.color }} />
              )}
            </div>
            <span className="text-[10px] font-semibold text-foreground w-5 text-right">{stage.count}</span>
          </div>
        );
      })}
    </div>
  );
}

// ── Trends ──
function TrendsChart({ data }: { data: TrendPoint[] }) {
  if (!data.length) return <p className="text-sm text-muted text-center py-8">No trend data yet.</p>;
  const formatted = data.map((d) => ({
    ...d,
    label: new Date(d.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }),
  }));
  return (
    <ResponsiveContainer width="100%" height="100%" minHeight={150}>
      <BarChart data={formatted} barCategoryGap="20%">
        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-light, #e5e7eb)" vertical={false} />
        <XAxis dataKey="label" stroke="var(--color-muted, #94a3b8)" fontSize={11} tickLine={false} />
        <YAxis stroke="var(--color-muted, #94a3b8)" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
        <Tooltip contentStyle={tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="orders" fill="#6C5CE7" radius={[3, 3, 0, 0]} name="Orders" />
        <Bar dataKey="delivered" fill="#10B981" radius={[3, 3, 0, 0]} name="Delivered" />
        <Bar dataKey="rto" fill="#EF4444" radius={[3, 3, 0, 0]} name="RTO" />
      </BarChart>
    </ResponsiveContainer>
  );
}

// ── Courier Performance Matrix ──
function CourierPerformanceMatrix({ data }: { data: CourierScore[] }) {
  if (!data.length) return <p className="text-sm text-muted text-center py-6">No courier data yet.</p>;

  const ranked = [...data].sort(
    (a, b) => b.successRate - a.successRate || a.rtoRate - b.rtoRate || b.totalOrders - a.totalOrders,
  );
  const withDeliveryTime = data.filter((c) => c.avgDeliveryDays != null);
  const bestSuccess = Math.max(...data.map((c) => c.successRate));
  const lowestRto = Math.min(...data.map((c) => c.rtoRate));
  const fastestDays = withDeliveryTime.length
    ? Math.min(...withDeliveryTime.map((c) => c.avgDeliveryDays!))
    : null;
  const lowestCost = Math.min(...data.map((c) => c.avgCost));

  const leaders = [
    {
      label: "Best success",
      courier: ranked.find((c) => c.successRate === bestSuccess)?.courier ?? "—",
      value: `${bestSuccess}%`,
      icon: Award,
      color: "#10B981",
    },
    {
      label: "Lowest RTO",
      courier: ranked.find((c) => c.rtoRate === lowestRto)?.courier ?? "—",
      value: `${lowestRto}%`,
      icon: RotateCcw,
      color: "#F97316",
    },
    {
      label: "Fastest",
      courier: fastestDays == null
        ? "No delivery data"
        : ranked.find((c) => c.avgDeliveryDays === fastestDays)?.courier ?? "—",
      value: fastestDays == null ? "—" : `${fastestDays}d`,
      icon: Timer,
      color: "#3B82F6",
    },
    {
      label: "Lowest avg cost",
      courier: ranked.find((c) => c.avgCost === lowestCost)?.courier ?? "—",
      value: formatCurrency(lowestCost),
      icon: BadgeIndianRupee,
      color: "#6C5CE7",
    },
  ];

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-2 gap-1.5">
        {leaders.map(({ label, courier, value, icon: Icon, color }) => (
          <div key={label} className="rounded-lg border border-border-light bg-background px-2 py-1.5 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase tracking-wide text-muted truncate">{label}</span>
              <Icon className="w-3.5 h-3.5 shrink-0" style={{ color }} />
            </div>
            <p className="text-[11px] font-semibold text-foreground mt-0.5 truncate" title={courier}>{courier}</p>
            <p className="text-[10px] font-medium" style={{ color }}>{value}</p>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto xl:overflow-visible -mx-3 px-3">
        <table className="w-full min-w-[660px] xl:min-w-0 text-xs">
          <thead>
            <tr className="border-b border-border-light">
              {["Rank / Courier", "Orders", "Success", "RTO", "Avg Days", "Avg Cost"].map((h, i) => (
                <th key={h} className={`text-[9px] font-medium text-muted pb-1.5 ${i === 0 ? "text-left pr-2" : "text-right px-1"}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ranked.map((c, index) => {
              const successLeader = c.successRate === bestSuccess;
              const rtoLeader = c.rtoRate === lowestRto;
              const speedLeader = fastestDays != null && c.avgDeliveryDays === fastestDays;
              const costLeader = c.avgCost === lowestCost;
              return (
                <tr key={c.courier} className="border-b border-border-light/50 last:border-0 hover:bg-background/60 transition-colors">
                  <td className="py-1 pr-2">
                    <div className="flex items-center gap-1.5 min-w-[130px] xl:min-w-0">
                      <span className={`flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold shrink-0 ${index === 0 ? "bg-emerald-500/15 text-emerald-600" : "bg-border-light text-muted"}`}>
                        {index + 1}
                      </span>
                      {/* Already `couriers.name` from the server—keep acronyms intact. */}
                      <span className="font-medium text-foreground truncate" title={c.courier}>{c.courier}</span>
                    </div>
                  </td>
                  <td className="py-1 px-1 text-right text-foreground tabular-nums">{c.totalOrders}</td>
                  <td className="py-1 px-1">
                    <div className="flex items-center justify-end gap-2">
                      <div className="hidden 2xl:block w-8 h-1 rounded-full bg-border-light overflow-hidden">
                        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.max(0, Math.min(100, c.successRate))}%` }} />
                      </div>
                      <span className={`w-11 text-right tabular-nums ${successLeader ? "text-emerald-600 font-semibold" : c.successRate >= 60 ? "text-amber-600" : "text-red-500 font-medium"}`}>
                        {c.successRate}%
                      </span>
                    </div>
                  </td>
                  <td className={`py-1 px-1 text-right tabular-nums ${rtoLeader ? "text-emerald-600 font-semibold" : c.rtoRate > 10 ? "text-red-500 font-medium" : "text-foreground"}`}>
                    {c.rtoRate}%
                  </td>
                  <td className={`py-1 px-1 text-right tabular-nums ${speedLeader ? "text-emerald-600 font-semibold" : "text-foreground"}`}>
                    {c.avgDeliveryDays != null ? `${c.avgDeliveryDays}d` : "—"}
                  </td>
                  <td className={`py-1 pl-1 text-right tabular-nums ${costLeader ? "text-emerald-600 font-semibold" : "text-foreground"}`}>
                    {formatCurrency(c.avgCost)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Zone Performance (with readable names) ──
function ZonePerformanceTable({ data }: { data: ZonePerf[] }) {
  if (!data.length) return <p className="text-sm text-muted text-center py-6">No zone data yet.</p>;
  return (
    <div className="overflow-x-auto xl:overflow-visible -mx-3 px-3">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border-light">
            {["Zone", "Orders", "Success", "RTO", "Avg Days", "Avg Cost"].map((h, i) => (
              <th key={h} className={`text-[9px] font-medium text-muted pb-1.5 ${i === 0 ? "text-left pr-2" : i === 4 ? "text-right px-1 hidden sm:table-cell" : i === 5 ? "text-right pl-1" : "text-right px-1"}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((z) => (
            <tr key={z.zone} className="border-b border-border-light/50 last:border-0">
              <td className="py-1 pr-2">
                <span className="font-medium text-foreground">{z.zoneName}</span>
                {z.zoneName !== z.zone && (
                  <span className="text-[10px] text-muted ml-1.5">({z.zone})</span>
                )}
              </td>
              <td className="py-1 px-1 text-right text-foreground">{z.totalOrders}</td>
              <td className="py-1 px-1 text-right"><span className={z.successRate >= 80 ? "text-emerald-600 font-medium" : z.successRate >= 60 ? "text-amber-600" : "text-red-500 font-medium"}>{z.successRate}%</span></td>
              <td className="py-1 px-1 text-right"><span className={z.rtoRate > 10 ? "text-red-500 font-medium" : "text-foreground"}>{z.rtoRate}%</span></td>
              <td className="py-1 px-1 text-right text-foreground hidden sm:table-cell">{z.avgDeliveryDays != null ? `${z.avgDeliveryDays}d` : "—"}</td>
              <td className="py-1 pl-1 text-right text-foreground">{formatCurrency(z.avgCost)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Payment Donut ──
function PaymentDonut({ prepaid, cod }: { prepaid: PaymentBucket; cod: PaymentBucket }) {
  const total = prepaid.orders + cod.orders;
  if (total === 0) return <p className="text-sm text-muted text-center py-6">No orders yet.</p>;
  const pieData = [
    { name: "Prepaid", value: prepaid.orders },
    { name: "COD", value: cod.orders },
  ];
  return (
    <div className="flex items-center gap-3 h-full">
      <ResponsiveContainer width="48%" height="100%" minHeight={110}>
        <PieChart>
          <Pie data={pieData} cx="50%" cy="50%" innerRadius={38} outerRadius={60} paddingAngle={3} dataKey="value">
            {pieData.map((entry, idx) => <Cell key={entry.name} fill={PIE_COLORS[idx]} />)}
          </Pie>
          <Tooltip contentStyle={tooltipStyle} />
        </PieChart>
      </ResponsiveContainer>
      <div className="space-y-2 flex-1">
        {[
          { name: "Prepaid", data: prepaid, color: PIE_COLORS[0] },
          { name: "COD", data: cod, color: PIE_COLORS[1] },
        ].map((item) => (
          <div key={item.name}>
            <div className="flex items-center gap-2 mb-0.5">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: item.color }} />
              <span className="text-xs text-foreground font-medium">{item.name}</span>
            </div>
            <p className="text-xs text-muted pl-[18px]">{item.data.orders} orders ({total ? Math.round((item.data.orders / total) * 100) : 0}%)</p>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Top Cities ──
function TopCitiesChart({ data }: { data: CityData[] }) {
  if (!data.length) return <p className="text-sm text-muted text-center py-6">No data yet.</p>;
  return (
    <ResponsiveContainer width="100%" height="100%" minHeight={120}>
      <BarChart data={data} layout="vertical" margin={{ left: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-light, #e5e7eb)" horizontal={false} />
        <XAxis type="number" stroke="var(--color-muted, #94a3b8)" fontSize={11} />
        <YAxis dataKey="city" type="category" stroke="var(--color-muted, #94a3b8)" fontSize={11} width={90}
          tickFormatter={(v: string) => v.length > 12 ? v.slice(0, 12) + "..." : v} />
        <Tooltip contentStyle={tooltipStyle} formatter={(value, name) => [Number(value), name === "orders" ? "Orders" : String(name)]} />
        <Bar dataKey="orders" fill="#6C5CE7" radius={[0, 4, 4, 0]} name="orders" />
      </BarChart>
    </ResponsiveContainer>
  );
}

// ── State-wise Performance ──
function StatePerformanceTable({ data }: { data: StateData[] }) {
  if (!data.length) return <p className="text-sm text-muted text-center py-6">No state data yet.</p>;
  return (
    <div className="overflow-x-auto xl:overflow-visible -mx-3 px-3">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border-light">
            {["State", "Orders", "Delivery", "RTO", "Revenue"].map((h, i) => (
              <th key={h} className={`text-[9px] font-medium text-muted pb-1.5 ${i === 0 ? "text-left pr-2" : i === 4 ? "text-right pl-1" : "text-right px-1"}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((s) => (
            <tr key={s.state} className="border-b border-border-light/50 last:border-0">
              <td className="py-1 pr-2 font-medium text-foreground">{s.state}</td>
              <td className="py-1 px-1 text-right text-foreground">{s.orders}</td>
              <td className="py-1 px-1 text-right"><span className={s.deliveryRate >= 80 ? "text-emerald-600 font-medium" : s.deliveryRate >= 60 ? "text-amber-600" : "text-red-500 font-medium"}>{s.deliveryRate}%</span></td>
              <td className="py-1 px-1 text-right"><span className={s.rtoRate > 10 ? "text-red-500 font-medium" : "text-foreground"}>{s.rtoRate}%</span></td>
              <td className="py-1 pl-1 text-right text-foreground">{formatCurrency(s.revenue)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Product-wise Performance ──
function ProductPerformanceTable({ data }: { data: ProductPerf[] }) {
  if (!data.length) return <p className="text-sm text-muted text-center py-6">No product data yet.</p>;
  return (
    <div className="overflow-x-auto xl:overflow-visible -mx-3 px-3">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border-light">
            {["Product", "Orders", "Qty", "Delivery", "Revenue"].map((h, i) => (
              <th key={h} className={`text-[9px] font-medium text-muted pb-1.5 ${i === 0 ? "text-left pr-2" : i === 4 ? "text-right pl-1" : "text-right px-1"}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((p) => (
            <tr key={p.product} className="border-b border-border-light/50 last:border-0">
              <td className="py-1 pr-2 font-medium text-foreground max-w-[180px] truncate" title={p.product}>{p.product}</td>
              <td className="py-1 px-1 text-right text-foreground">{p.orders}</td>
              <td className="py-1 px-1 text-right text-foreground">{p.quantity}</td>
              <td className="py-1 px-1 text-right"><span className={p.deliveryRate >= 80 ? "text-emerald-600 font-medium" : p.deliveryRate >= 60 ? "text-amber-600" : "text-red-500 font-medium"}>{p.deliveryRate}%</span></td>
              <td className="py-1 pl-1 text-right text-foreground">{formatCurrency(p.revenue)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Period presets ──
const PRESETS = [
  { label: "Today", value: "today" },
  { label: "Yesterday", value: "yesterday" },
  { label: "Last 7 Days", value: "7" },
  { label: "Last 30 Days", value: "30" },
  { label: "3 Months", value: "90" },
  { label: "This Year", value: "year" },
  { label: "Custom", value: "custom" },
];

type PeriodPreset = "today" | "yesterday" | "7" | "30" | "90" | "year" | "custom";

// ── Main Dashboard ──
export function DashboardPage() {
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("30");
  const [customRange, setCustomRange] = useState<[Dayjs, Dayjs]>([
    dayjs().subtract(29, "day"),
    dayjs(),
  ]);
  const [orderType, setOrderType] = useState<"" | "B2B" | "B2C">("");

  const selectedRange: DashboardFilters = (() => {
    if (periodPreset === "today") {
      const today = dayjs().format("YYYY-MM-DD");
      return { from: today, to: today };
    }
    if (periodPreset === "yesterday") {
      const yesterday = dayjs().subtract(1, "day").format("YYYY-MM-DD");
      return { from: yesterday, to: yesterday };
    }
    if (periodPreset === "year") {
      return { from: dayjs().startOf("year").format("YYYY-MM-DD"), to: dayjs().format("YYYY-MM-DD") };
    }
    if (periodPreset === "custom") {
      return { from: customRange[0].format("YYYY-MM-DD"), to: customRange[1].format("YYYY-MM-DD") };
    }
    return { days: Number(periodPreset) };
  })();

  const filters: DashboardFilters = {
    ...selectedRange,
    orderType: orderType || undefined,
  };

  const { data: dashboard, isLoading, error } = useDashboard(filters);

  if (isLoading) {
    return (
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Header skeleton */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="h-6 w-28 bg-surface-muted rounded-md animate-pulse" />
              <div className="h-4 w-44 bg-surface-muted rounded-md animate-pulse mt-1.5" />
            </div>
            <div className="flex items-center gap-2">
              <div className="h-8 w-24 bg-surface-muted rounded-lg animate-pulse" />
              <div className="h-8 w-36 bg-surface-muted rounded-lg animate-pulse" />
            </div>
          </div>
        </div>

        {/* KPI cards skeleton */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="relative bg-background-elevated rounded-lg border border-border-light overflow-hidden">
              <div className="absolute left-0 top-0 bottom-0 w-[3px] rounded-l-lg bg-surface-muted" />
              <div className="pl-3 pr-3 py-2.5 sm:pl-4 sm:pr-4 sm:py-3">
                <div className="flex items-center justify-between mb-2">
                  <div className="h-3 w-20 bg-surface-muted rounded animate-pulse" />
                  <div className="h-4 w-4 bg-surface-muted rounded animate-pulse" />
                </div>
                <div className="h-5 w-16 bg-surface-muted rounded animate-pulse" />
              </div>
            </div>
          ))}
        </div>

        {/* Pipeline + Trends skeleton */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="bg-background-elevated rounded-xl border border-border-light p-5">
            <div className="h-4 w-32 bg-surface-muted rounded animate-pulse mb-4" />
            <div className="space-y-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3">
                  <div className="h-3 w-[80px] bg-surface-muted rounded animate-pulse" />
                  <div className="flex-1 h-2 bg-surface-muted rounded-full animate-pulse" />
                  <div className="h-3 w-6 bg-surface-muted rounded animate-pulse" />
                </div>
              ))}
            </div>
          </div>
          <div className="bg-background-elevated rounded-xl border border-border-light p-5 xl:col-span-2">
            <div className="h-4 w-28 bg-surface-muted rounded animate-pulse mb-4" />
            <div className="h-[280px] bg-surface-muted/50 rounded-lg animate-pulse" />
          </div>
        </div>

        {/* Courier + Zone skeleton */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="bg-background-elevated rounded-xl border border-border-light p-5">
              <div className="h-4 w-36 bg-surface-muted rounded animate-pulse mb-4" />
              <div className="space-y-3">
                {Array.from({ length: 4 }).map((_, j) => (
                  <div key={j} className="h-8 bg-surface-muted/50 rounded animate-pulse" />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error || !dashboard) {
    return (
      <div className="max-w-7xl mx-auto">
        <div className="bg-error-bg border border-error/20 rounded-xl p-6 text-center">
          <p className="text-sm text-error">Failed to load dashboard. Please try refreshing.</p>
        </div>
      </div>
    );
  }

  const { kpis, pipeline, trends, courierScorecard, zonePerformance, paymentSplit, codPending, topCities, topStates, productPerformance } = dashboard;

  const deliveryTrend = trendDelta(kpis.deliveryRate.current, kpis.deliveryRate.previous);
  const ordersTrend = trendDelta(kpis.totalOrders.current, kpis.totalOrders.previous);
  const rtoTrend = trendDelta(kpis.rtoRate.current, kpis.rtoRate.previous);
  const deliveryDaysTrend = kpis.avgDeliveryDays.current != null && kpis.avgDeliveryDays.previous != null
    ? trendDelta(kpis.avgDeliveryDays.current, kpis.avgDeliveryDays.previous)
    : { value: "—", positive: true };

  const hasData = kpis.totalOrders.current > 0 || kpis.totalOrders.previous > 0;
  const periodLabel = periodPreset === "today"
    ? "Today"
    : periodPreset === "yesterday"
      ? "Yesterday"
      : periodPreset === "7"
        ? "Last 7 Days"
        : periodPreset === "30"
          ? "Last 30 Days"
          : periodPreset === "90"
            ? "3 Months"
            : periodPreset === "year"
              ? "This Year"
              : `${customRange[0].format("DD MMM")} – ${customRange[1].format("DD MMM")}`;

  return (
    <div className="max-w-[1800px] mx-auto space-y-3 xl:h-full xl:flex xl:flex-col xl:space-y-2">
      <KycBanner />

      {/* ── Header + Filters ── */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="shrink-0"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-foreground">Analytics</h2>
            <p className="text-xs text-muted">Shipping performance &middot; {periodLabel}</p>
          </div>

          {/* Filters row */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Order type */}
            <select
              value={orderType}
              onChange={(e) => setOrderType(e.target.value as "" | "B2B" | "B2C")}
              className="px-2.5 py-1.5 rounded-lg border border-border-light bg-background text-xs text-foreground outline-none focus:border-primary/40"
            >
              <option value="">All Orders</option>
              <option value="B2C">B2C</option>
              <option value="B2B">B2B</option>
            </select>

            {/* Period presets */}
            <Segmented
              value={periodPreset}
              onChange={(value) => setPeriodPreset(value as PeriodPreset)}
              options={PRESETS}
              size="small"
            />

            {periodPreset === "custom" && (
              <DatePicker.RangePicker
                value={customRange}
                onChange={(dates) => {
                  if (dates?.[0] && dates[1]) setCustomRange([dates[0], dates[1]]);
                }}
                allowClear={false}
                placeholder={["From date", "To date"]}
                format="DD MMM YYYY"
                size="small"
                className="w-[225px]"
              />
            )}
          </div>
        </div>
      </motion.div>

      {/* ── KPI Cards ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 shrink-0">
        <KpiCard label="Delivery Rate" value={`${kpis.deliveryRate.current}%`} trend={deliveryTrend}
          icon={<PackageCheck className="w-4 h-4" />} accentColor="#10B981" index={0} />
        <KpiCard label="Avg Delivery Time" value={kpis.avgDeliveryDays.current != null ? `${kpis.avgDeliveryDays.current}d` : "—"}
          trend={deliveryDaysTrend} invertTrend icon={<Clock className="w-4 h-4" />} accentColor="#3B82F6" index={1} />
        <KpiCard label="RTO Rate" value={`${kpis.rtoRate.current}%`} trend={rtoTrend} invertTrend
          icon={<ShieldAlert className="w-4 h-4" />} accentColor="#EF4444" index={2} />
        <KpiCard label={`Orders (${periodLabel})`} value={kpis.totalOrders.current.toLocaleString()} trend={ordersTrend}
          icon={<Package className="w-4 h-4" />} accentColor="#6C5CE7" index={3} />
      </div>

      {hasData ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 xl:grid-rows-[minmax(0,1.45fr)_minmax(0,1fr)_minmax(0,1fr)] gap-3 xl:gap-2 xl:flex-1 xl:min-h-0">
            <SectionCard title="Shipment Pipeline" className="xl:col-span-3"
              headerRight={<span className="text-[11px] text-muted">{Object.values(pipeline).reduce((a, b) => a + b, 0)} active</span>}
            >
              <PipelineFlow pipeline={pipeline} />
            </SectionCard>

            <SectionCard title="Order Trends" className="xl:col-span-5"
              headerRight={<span className="text-[11px] text-muted">{periodLabel}</span>}
            >
              <TrendsChart data={trends} />
            </SectionCard>
            <SectionCard
              title="Courier Performance Matrix"
              className="xl:col-span-4"
              headerRight={<span className="text-[11px] text-muted">Best values highlighted · {periodLabel}</span>}
            >
              <CourierPerformanceMatrix data={courierScorecard} />
            </SectionCard>

            <SectionCard title="Zone Performance" className="xl:col-span-5" headerRight={<span className="text-[11px] text-muted">{periodLabel}</span>}>
              <ZonePerformanceTable data={zonePerformance} />
            </SectionCard>
            <SectionCard title="Payment Split" className="xl:col-span-3">
              <PaymentDonut prepaid={paymentSplit.prepaid} cod={paymentSplit.cod} />
              {codPending.count > 0 && (
                <div className="mt-1 p-1.5 rounded-lg border border-border-light bg-background">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-[10px] font-medium text-muted">COD Pending</p>
                      <p className="text-sm font-bold text-foreground">{formatCurrency(codPending.amount)}</p>
                    </div>
                    <Link to="/cod-remittance" className="text-xs font-medium text-primary no-underline hover:underline">
                      {codPending.count} pending &rarr;
                    </Link>
                  </div>
                </div>
              )}
            </SectionCard>
            <SectionCard title="Top Delivery Cities" className="xl:col-span-4">
              <TopCitiesChart data={topCities} />
            </SectionCard>

            <SectionCard title="State Performance" className="xl:col-span-6" headerRight={<span className="text-[11px] text-muted">{periodLabel}</span>}>
              <StatePerformanceTable data={topStates} />
            </SectionCard>
            <SectionCard title="Product Performance" className="xl:col-span-6" headerRight={<span className="text-[11px] text-muted">{periodLabel}</span>}>
              <ProductPerformanceTable data={productPerformance} />
            </SectionCard>
        </div>
      ) : (
        <motion.div
          initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: 0.2 }}
          className="bg-background-elevated rounded-xl border border-border-light p-10 text-center"
        >
          <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-4">
            <Package className="w-7 h-7 text-primary" />
          </div>
          <h3 className="text-lg font-semibold text-foreground mb-2">No shipment data yet</h3>
          <p className="text-sm text-muted max-w-md mx-auto mb-6">
            Create your first order to see delivery analytics, courier performance, zone insights, and more.
          </p>
          <Link to="/orders/create"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary-hover transition-colors no-underline">
            Create First Order
          </Link>
        </motion.div>
      )}
    </div>
  );
}
