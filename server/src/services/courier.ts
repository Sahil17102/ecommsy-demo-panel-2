import { and, asc, count, eq, sql } from "drizzle-orm";
import { db } from "../config/db.js";
import { couriers, serviceProviders } from "../db/schema.js";
import type { Pagination } from "../types/index.js";
import { brandFor } from "../config/courierBrands.js";
import { AppError } from "../utils/AppError.js";

export class CourierError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "CourierError";
  }
}

type CourierRow = typeof couriers.$inferSelect;

export interface CourierListItem {
  id: string;
  name: string;
  serviceProvider: string;
  serviceProviderId: string | null;
  serviceProviderDisplayName: string;
  courierType: "delivery";
  businessType: string[];
  isEnabled: boolean;
  logo: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function toListItem(doc: CourierRow, accounts: Map<string, string>): CourierListItem {
  const brand = brandFor(doc.serviceProvider);
  const meta = (doc.metaData ?? {}) as Record<string, unknown>;
  const serviceProviderId = typeof meta.serviceProviderId === "string" ? meta.serviceProviderId : null;
  return {
    id: doc.id,
    name: doc.name,
    serviceProvider: doc.serviceProvider,
    serviceProviderId,
    serviceProviderDisplayName: (serviceProviderId && accounts.get(serviceProviderId)) || brand.name,
    // courierType isn't a column on the new schema; default to "delivery".
    courierType: (doc.courierType as "delivery" | null) ?? "delivery",
    businessType: doc.businessType ?? [],
    isEnabled: doc.isEnabled,
    logo: doc.logo || brand.logoUrl || null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export interface CourierStats {
  total: number;
  enabled: number;
  disabled: number;
  delivery: number;
}

export interface ListCouriersResult {
  couriers: CourierListItem[];
  pagination: Pagination;
  stats: CourierStats;
}

export async function listCouriers(opts?: {
  serviceProvider?: string;
  businessType?: string;
  isEnabled?: boolean;
  page?: number;
  limit?: number;
}): Promise<ListCouriersResult> {
  const page = opts?.page ?? 1;
  const limit = opts?.limit ?? 50;
  const skip = (page - 1) * limit;

  const conditions = [] as ReturnType<typeof eq>[];
  if (opts?.serviceProvider) conditions.push(eq(couriers.serviceProvider, opts.serviceProvider));
  if (opts?.businessType) {
    // businessType is jsonb<string[]> — use `?` containment operator.
    conditions.push(sql`${couriers.businessType} ? ${opts.businessType}` as unknown as ReturnType<typeof eq>);
  }
  if (opts?.isEnabled !== undefined) conditions.push(eq(couriers.isEnabled, opts.isEnabled));

  const whereClause = conditions.length ? and(...conditions) : undefined;
  const enabledWhere = conditions.length
    ? and(...conditions, eq(couriers.isEnabled, true))
    : eq(couriers.isEnabled, true);

  const [totalRow, docs, enabledCountRow, accountRows] = await Promise.all([
    db.select({ value: count() }).from(couriers).where(whereClause).then((r) => r[0]?.value ?? 0),
    db
      .select()
      .from(couriers)
      .where(whereClause)
      .orderBy(asc(couriers.serviceProvider), asc(couriers.name))
      .offset(skip)
      .limit(limit),
    db.select({ value: count() }).from(couriers).where(enabledWhere).then((r) => r[0]?.value ?? 0),
    db.select({ id: serviceProviders.id, name: serviceProviders.name }).from(serviceProviders),
  ]);

  const total = totalRow;
  const enabledCount = enabledCountRow;

  return {
    couriers: docs.map((doc) => toListItem(doc, new Map(accountRows.map((row) => [row.id, row.name])))),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
    stats: {
      total,
      enabled: enabledCount,
      disabled: total - enabledCount,
      delivery: total,
    },
  };
}

export async function createCourier(data: {
  name: string;
  serviceProvider: string;
  /** Specific service_providers account row this courier is bound to. */
  serviceProviderId?: string;
  businessType?: string[];
  isEnabled?: boolean;
  logo?: string | null;
}): Promise<CourierRow> {
  // Resolve the service-provider account this courier belongs to. When the caller
  // passes an explicit account id we use it (and take the slug from that row so the
  // two can never disagree — important for multi-account slugs like DTDC). Otherwise
  // fall back to the first active account of the slug.
  const sp = data.serviceProviderId
    ? await db.query.serviceProviders.findFirst({
        where: eq(serviceProviders.id, data.serviceProviderId),
      })
    : await db.query.serviceProviders.findFirst({
        where: eq(serviceProviders.slug, data.serviceProvider),
      });
  if (!sp) {
    throw new CourierError(
      400,
      data.serviceProviderId
        ? `Service provider account "${data.serviceProviderId}" does not exist`
        : `Service provider "${data.serviceProvider}" does not exist`,
    );
  }

  const [doc] = await db
    .insert(couriers)
    .values({
      name: data.name,
      serviceProvider: sp.slug,
      courierType: "delivery",
      businessType: data.businessType ?? ["b2c"],
      isEnabled: data.isEnabled ?? true,
      logo: data.logo ?? null,
      // Bind the courier to the specific account so resolveAccountForCourier
      // picks the right credentials (and never has to guess / warn).
      metaData: { serviceProviderId: sp.id },
    })
    .returning();

  return doc;
}

export async function deleteCourier(id: string): Promise<void> {
  const [doc] = await db.delete(couriers).where(eq(couriers.id, id)).returning();
  if (!doc) throw new CourierError(404, "Courier not found");
}

export async function toggleCourier(id: string): Promise<CourierRow> {
  const doc = await db.query.couriers.findFirst({ where: eq(couriers.id, id) });
  if (!doc) throw new CourierError(404, "Courier not found");

  const [updated] = await db
    .update(couriers)
    .set({ isEnabled: !doc.isEnabled, updatedAt: new Date() })
    .where(eq(couriers.id, id))
    .returning();
  return updated;
}
