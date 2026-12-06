import { count, desc, eq, sql } from "drizzle-orm";
import { db } from "../config/db.js";
import { orders, b2cZones } from "../db/schema.js";
import { buildOrderWhere, type ReportFilters } from "./reports.service.js";

/**
 * Reusable aggregation ("summary") service shared by the dashboard controllers
 * and the aggregated report exports. Every function is read-only and scoped by
 * `userId` (a seller) or `null` (admin / platform-wide).
 *
 * Five dimensions are supported: daily, state, product, courier, zone.
 */

export const SUMMARY_DIMENSIONS = ["daily", "state", "product", "courier", "zone"] as const;
export type SummaryDimension = (typeof SUMMARY_DIMENSIONS)[number];

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

function titleCase(s: string): string {
  if (!s) return s;
  return s
    .toLowerCase()
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

const RTO_STATUSES = ["rto_initiated", "rto_in_transit", "rto_delivered"];

// ── Shared SQL helpers (mirror the dashboard controllers) ──
const deliveredExpr = sql<number>`sum(case when ${orders.status} = 'delivered' then 1 else 0 end)`;
const rtoExpr = sql<number>`sum(case when ${orders.status} in ('rto_initiated','rto_in_transit','rto_delivered') then 1 else 0 end)`;
const revenueExpr = sql<number>`coalesce(sum((${orders.rateSnapshot}->>'totalCharge')::numeric), 0)`;
const avgCostExpr = sql<number>`coalesce(avg((${orders.rateSnapshot}->>'totalCharge')::numeric), 0)`;
const avgDeliveryDaysExpr = sql<number>`avg(
  case
    when ${orders.deliveredAt} is not null and ${orders.pickedUpAt} is not null
    then extract(epoch from (${orders.deliveredAt} - ${orders.pickedUpAt})) / 86400.0
    else null
  end
)`;

// ── Row shapes ──
export interface DailySummaryRow {
  date: string;
  orders: number;
  delivered: number;
  rto: number;
  deliveryRate: number;
  revenue: number;
}

export interface StateSummaryRow {
  state: string;
  orders: number;
  delivered: number;
  rto: number;
  deliveryRate: number;
  rtoRate: number;
  revenue: number;
}

export interface CourierSummaryRow {
  courier: string;
  orders: number;
  delivered: number;
  rto: number;
  successRate: number;
  rtoRate: number;
  avgDeliveryDays: number | null;
  avgCost: number;
  revenue: number;
}

export interface ZoneSummaryRow {
  zone: string;
  zoneName: string;
  orders: number;
  delivered: number;
  rto: number;
  successRate: number;
  rtoRate: number;
  avgCost: number;
  revenue: number;
}

export interface ProductSummaryRow {
  product: string;
  orders: number;
  quantity: number;
  delivered: number;
  rto: number;
  deliveryRate: number;
  revenue: number;
}

// ── Daily ──
export async function getDailySummary(
  userId: string | null,
  filters: ReportFilters,
): Promise<DailySummaryRow[]> {
  const where = buildOrderWhere(userId, filters);
  const rows = await db
    .select({
      day: sql<string>`to_char(${orders.createdAt} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`.as("day"),
      orders: count(),
      delivered: deliveredExpr,
      rto: rtoExpr,
      revenue: revenueExpr,
    })
    .from(orders)
    .where(where)
    .groupBy(sql`to_char(${orders.createdAt} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`)
    .orderBy(sql`to_char(${orders.createdAt} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`);

  return rows.map((r) => {
    const o = Number(r.orders);
    const d = Number(r.delivered);
    return {
      date: r.day,
      orders: o,
      delivered: d,
      rto: Number(r.rto),
      deliveryRate: round1(o ? (d / o) * 100 : 0),
      revenue: round2(Number(r.revenue ?? 0)),
    };
  });
}

// ── State ──
export async function getStateSummary(
  userId: string | null,
  filters: ReportFilters,
): Promise<StateSummaryRow[]> {
  const where = buildOrderWhere(userId, filters);
  const stateExpr = sql<string>`lower(trim(coalesce(${orders.deliveryAddress}->>'state', '')))`;
  const rows = await db
    .select({
      state: stateExpr.as("state"),
      orders: count(),
      delivered: deliveredExpr,
      rto: rtoExpr,
      revenue: revenueExpr,
    })
    .from(orders)
    .where(where)
    .groupBy(stateExpr)
    .having(sql`lower(trim(coalesce(${orders.deliveryAddress}->>'state', ''))) <> ''`)
    .orderBy(desc(count()));

  return rows.map((r) => {
    const o = Number(r.orders);
    const d = Number(r.delivered);
    const rt = Number(r.rto);
    return {
      state: titleCase(r.state ?? ""),
      orders: o,
      delivered: d,
      rto: rt,
      deliveryRate: round1(o ? (d / o) * 100 : 0),
      rtoRate: round1(o ? (rt / o) * 100 : 0),
      revenue: round2(Number(r.revenue ?? 0)),
    };
  });
}

// ── Courier ──
export async function getCourierSummary(
  userId: string | null,
  filters: ReportFilters,
): Promise<CourierSummaryRow[]> {
  const where = buildOrderWhere(userId, filters);
  const rows = await db
    .select({
      courier: orders.serviceProvider,
      orders: count(),
      delivered: deliveredExpr,
      rto: rtoExpr,
      avgDeliveryDays: avgDeliveryDaysExpr,
      avgCost: avgCostExpr,
      revenue: revenueExpr,
    })
    .from(orders)
    .where(where)
    .groupBy(orders.serviceProvider)
    .orderBy(desc(count()));

  return rows.map((r) => {
    const o = Number(r.orders);
    const d = Number(r.delivered);
    const rt = Number(r.rto);
    const avg = r.avgDeliveryDays !== null && r.avgDeliveryDays !== undefined ? Number(r.avgDeliveryDays) : null;
    return {
      courier: (r.courier as string) ?? "unknown",
      orders: o,
      delivered: d,
      rto: rt,
      successRate: round1(o ? (d / o) * 100 : 0),
      rtoRate: round1(o ? (rt / o) * 100 : 0),
      avgDeliveryDays: avg ? round1(avg) : null,
      avgCost: round2(Number(r.avgCost ?? 0)),
      revenue: round2(Number(r.revenue ?? 0)),
    };
  });
}

// ── Zone (with readable names) ──
export async function getZoneSummary(
  userId: string | null,
  filters: ReportFilters,
): Promise<ZoneSummaryRow[]> {
  const where = buildOrderWhere(userId, filters);
  const zoneExpr = sql<string>`${orders.rateSnapshot}->>'zone'`;
  const [zoneList, rows] = await Promise.all([
    db.select({ code: b2cZones.code, name: b2cZones.name }).from(b2cZones).where(eq(b2cZones.isActive, true)),
    db
      .select({
        zone: zoneExpr.as("zone"),
        orders: count(),
        delivered: deliveredExpr,
        rto: rtoExpr,
        avgCost: avgCostExpr,
        revenue: revenueExpr,
      })
      .from(orders)
      .where(where)
      .groupBy(zoneExpr)
      .orderBy(desc(count())),
  ]);

  const zoneNameMap: Record<string, string> = {};
  zoneList.forEach((z) => { zoneNameMap[z.code] = z.name; });

  return rows
    .filter((r) => r.zone)
    .map((r) => {
      const o = Number(r.orders);
      const d = Number(r.delivered);
      const rt = Number(r.rto);
      const zone = r.zone as string;
      return {
        zone,
        zoneName: zoneNameMap[zone] ?? zone,
        orders: o,
        delivered: d,
        rto: rt,
        successRate: round1(o ? (d / o) * 100 : 0),
        rtoRate: round1(o ? (rt / o) * 100 : 0),
        avgCost: round2(Number(r.avgCost ?? 0)),
        revenue: round2(Number(r.revenue ?? 0)),
      };
    });
}

// ── Product (aggregated over the `items` jsonb, iterated in JS) ──
interface RawItem {
  name?: string;
  unitPrice?: number | string;
  quantity?: number | string;
}

export async function getProductSummary(
  userId: string | null,
  filters: ReportFilters,
): Promise<ProductSummaryRow[]> {
  const where = buildOrderWhere(userId, filters);
  const rows = await db
    .select({ items: orders.items, status: orders.status })
    .from(orders)
    .where(where);

  const map = new Map<string, { product: string; orders: number; quantity: number; delivered: number; rto: number; revenue: number }>();

  for (const r of rows) {
    const items: RawItem[] = Array.isArray(r.items) ? (r.items as RawItem[]) : [];
    const status = r.status as string;
    const isDelivered = status === "delivered";
    const isRto = RTO_STATUSES.includes(status);
    // A product is counted once per order for order/delivered/rto tallies.
    const seen = new Set<string>();
    for (const it of items) {
      const name = (it?.name ?? "").toString().trim() || "Unknown";
      const qty = Number(it?.quantity ?? 0) || 0;
      const price = Number(it?.unitPrice ?? 0) || 0;
      const entry =
        map.get(name) ?? { product: name, orders: 0, quantity: 0, delivered: 0, rto: 0, revenue: 0 };
      entry.quantity += qty;
      entry.revenue += price * qty;
      if (!seen.has(name)) {
        entry.orders += 1;
        if (isDelivered) entry.delivered += 1;
        if (isRto) entry.rto += 1;
        seen.add(name);
      }
      map.set(name, entry);
    }
  }

  return [...map.values()]
    .map((e) => ({
      product: e.product,
      orders: e.orders,
      quantity: e.quantity,
      delivered: e.delivered,
      rto: e.rto,
      deliveryRate: round1(e.orders ? (e.delivered / e.orders) * 100 : 0),
      revenue: round2(e.revenue),
    }))
    .sort((a, b) => b.orders - a.orders);
}

// ── CSV report builder (aggregated data is small — build in memory) ──
export interface SummaryColumn {
  key: string;
  label: string;
}

export interface SummaryReport {
  dimension: SummaryDimension;
  columns: SummaryColumn[];
  rows: Record<string, string | number>[];
}

const SUMMARY_COLUMNS: Record<SummaryDimension, SummaryColumn[]> = {
  daily: [
    { key: "date", label: "Date" },
    { key: "orders", label: "Orders" },
    { key: "delivered", label: "Delivered" },
    { key: "rto", label: "RTO" },
    { key: "deliveryRate", label: "Delivery %" },
    { key: "revenue", label: "Revenue" },
  ],
  state: [
    { key: "state", label: "State" },
    { key: "orders", label: "Orders" },
    { key: "delivered", label: "Delivered" },
    { key: "rto", label: "RTO" },
    { key: "deliveryRate", label: "Delivery %" },
    { key: "rtoRate", label: "RTO %" },
    { key: "revenue", label: "Revenue" },
  ],
  product: [
    { key: "product", label: "Product" },
    { key: "orders", label: "Orders" },
    { key: "quantity", label: "Quantity" },
    { key: "delivered", label: "Delivered" },
    { key: "rto", label: "RTO" },
    { key: "deliveryRate", label: "Delivery %" },
    { key: "revenue", label: "Revenue" },
  ],
  courier: [
    { key: "courier", label: "Courier" },
    { key: "orders", label: "Orders" },
    { key: "delivered", label: "Delivered" },
    { key: "rto", label: "RTO" },
    { key: "successRate", label: "Success %" },
    { key: "rtoRate", label: "RTO %" },
    { key: "avgDeliveryDays", label: "Avg Delivery Days" },
    { key: "avgCost", label: "Avg Cost" },
    { key: "revenue", label: "Revenue" },
  ],
  zone: [
    { key: "zone", label: "Zone" },
    { key: "zoneName", label: "Zone Name" },
    { key: "orders", label: "Orders" },
    { key: "delivered", label: "Delivered" },
    { key: "rto", label: "RTO" },
    { key: "successRate", label: "Success %" },
    { key: "rtoRate", label: "RTO %" },
    { key: "avgCost", label: "Avg Cost" },
    { key: "revenue", label: "Revenue" },
  ],
};

/** Build an aggregated summary (columns + rows) for the given dimension. */
export async function buildSummaryReport(
  userId: string | null,
  dimension: SummaryDimension,
  filters: ReportFilters,
): Promise<SummaryReport> {
  const columns = SUMMARY_COLUMNS[dimension];
  let rows: Record<string, string | number>[];

  switch (dimension) {
    case "daily":
      rows = (await getDailySummary(userId, filters)) as unknown as Record<string, string | number>[];
      break;
    case "state":
      rows = (await getStateSummary(userId, filters)) as unknown as Record<string, string | number>[];
      break;
    case "product":
      rows = (await getProductSummary(userId, filters)) as unknown as Record<string, string | number>[];
      break;
    case "courier":
      rows = (await getCourierSummary(userId, filters)) as unknown as Record<string, string | number>[];
      break;
    case "zone":
      rows = (await getZoneSummary(userId, filters)) as unknown as Record<string, string | number>[];
      break;
  }

  return { dimension, columns, rows };
}

function escapeCsv(val: string): string {
  if (val.includes(",") || val.includes('"') || val.includes("\n")) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

/** Serialise a summary report to a CSV string (with BOM for Excel). */
export function summaryReportToCsv(report: SummaryReport): string {
  const header = report.columns.map((c) => escapeCsv(c.label)).join(",");
  const body = report.rows
    .map((row) =>
      report.columns
        .map((c) => {
          const raw = row[c.key];
          if (raw === undefined || raw === null) return "";
          return escapeCsv(String(raw));
        })
        .join(","),
    )
    .join("\n");
  return "﻿" + header + "\n" + body + "\n";
}
