import type { Request, Response } from "express";
import { and, asc, count, desc, eq, gte, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { db } from "../config/db.js";
import { orders, pickupAddresses, users } from "../db/schema.js";
import { parseQuery, QType, parseSortParams } from "../utils/parseQuery.js";
import { serializeOrder } from "../utils/orderSerializer.js";
import { getActiveJobs, inQueueCondition } from "../services/orderJobLogs.js";
import { getSellerCourierLabel, getSellerCourierNames } from "../utils/sellerRates.js";
import { dateEndExclusive, dateStart } from "../utils/dateRange.js";

const ORDER_SORT_FIELDS = ["createdAt", "orderAmount", "rate.totalCharge", "status"];

export async function handleAdminListOrders(req: Request, res: Response) {
  // `status` is multi-value so the UI's status tabs can span a group of
  // statuses (e.g. In Transit = shipped + in_transit + out_for_delivery).
  const { search, status, orderType, paymentType, serviceProvider, userId, dateFrom, dateTo, page, limit, inQueue } = parseQuery(req, {
    search: QType.STRING,
    status: QType.STRING_ARRAY,
    // Processing tab: has work in flight (book / retry / pickup / cancel),
    // which is not the same as any single status.
    inQueue: QType.BOOLEAN,
    orderType: QType.STRING,
    paymentType: QType.STRING,
    serviceProvider: QType.STRING,
    userId: QType.STRING,
    dateFrom: QType.STRING,
    dateTo: QType.STRING,
    page: QType.NUMBER,
    limit: QType.NUMBER,
  });

  const currentPage = page ?? 1;
  const perPage = limit ?? 20;

  // Filters that apply to BOTH the list and the stats.
  const baseConditions: Array<ReturnType<typeof eq>> = [];
  if (userId) baseConditions.push(eq(orders.userId, userId));
  if (orderType) baseConditions.push(eq(orders.orderType, orderType.toLowerCase()));
  if (paymentType) baseConditions.push(eq(orders.paymentMode, paymentType));
  if (serviceProvider) baseConditions.push(eq(orders.serviceProvider, serviceProvider));
  // Inclusive IST calendar days, matching the dates rendered in both panels.
  if (dateFrom) baseConditions.push(gte(orders.createdAt, dateStart(dateFrom)));
  if (dateTo) baseConditions.push(lt(orders.createdAt, dateEndExclusive(dateTo)));

  // `status` and `search` narrow the list only — stats must span every status so
  // the status tabs can show a count for each. Mirrors handleGetOrders.
  const conditions = [...baseConditions];
  if (inQueue) conditions.push(inQueueCondition());
  if (status?.length) conditions.push(inArray(orders.status, status));
  if (search) {
    const q = `%${search}%`;
    const searchClause = or(
      ilike(orders.orderId, q),
      ilike(orders.awb, q),
      sql`(${orders.deliveryAddress}->>'contactName') ILIKE ${q}`,
      sql`(${orders.deliveryAddress}->>'city') ILIKE ${q}`,
      sql`(${orders.deliveryAddress}->>'email') ILIKE ${q}`,
      sql`(${orders.deliveryAddress}->>'phone') ILIKE ${q}`,
    );
    if (searchClause) conditions.push(searchClause as unknown as ReturnType<typeof eq>);
  }

  const whereClause = conditions.length ? and(...conditions) : undefined;
  const statsWhere = baseConditions.length ? and(...baseConditions) : undefined;

  // Sort resolution
  const sort = parseSortParams(req, ORDER_SORT_FIELDS);
  const [sortField, sortDir] = Object.entries(sort)[0] ?? ["createdAt", -1];
  const sortCol =
    sortField === "status"
      ? orders.status
      : sortField === "orderAmount"
        ? orders.declaredValue
        : sortField === "rate.totalCharge"
          ? sql`(${orders.rateSnapshot}->>'totalCharge')::numeric`
          : orders.createdAt;
  const sortFn = sortDir === 1 ? asc : desc;

  // Group-by status counts + total revenue
  const [rows, totalRow, statusRows, revenueRow, inQueueRow] = await Promise.all([
    db
      .select({
        order: orders,
        user: {
          id: users.id,
          name: users.name,
          email: users.email,
          phone: users.phone,
          businessName: users.businessName,
        },
      })
      .from(orders)
      .leftJoin(users, eq(users.id, orders.userId))
      .where(whereClause)
      .orderBy(sortFn(sortCol))
      .offset((currentPage - 1) * perPage)
      .limit(perPage),
    db.select({ value: count() }).from(orders).where(whereClause),
    db
      .select({ status: orders.status, count: count() })
      .from(orders)
      .where(statsWhere)
      .groupBy(orders.status),
    db
      .select({
        totalRevenue: sql<number>`coalesce(sum((${orders.rateSnapshot}->>'totalCharge')::numeric), 0)`,
      })
      .from(orders)
      .where(statsWhere),
    db
      .select({ value: count() })
      .from(orders)
      .where(statsWhere ? and(statsWhere, inQueueCondition()) : inQueueCondition()),
  ]);

  // Reshape rows so the user is nested on the order (mirror old populate behaviour).
  const activeJobs = await getActiveJobs(rows.map((r) => r.order.id));
  const courierNames = await getSellerCourierNames(rows.map((r) => r.order.courierId));
  const shapedOrders = rows.map((r) => ({
    ...serializeOrder(r.order, {
      courierName: r.order.courierId ? courierNames.get(r.order.courierId) ?? null : null,
    }),
    user: r.user,
    activeJob: activeJobs[r.order.id] ?? null,
  }));

  const statsByStatus: Record<string, number> = {};
  let totalCount = 0;
  for (const r of statusRows) {
    statsByStatus[r.status] = Number(r.count);
    totalCount += Number(r.count);
  }

  res.json({
    orders: shapedOrders,
    pagination: {
      page: currentPage,
      limit: perPage,
      total: totalRow[0]?.value ?? 0,
      totalPages: Math.ceil((totalRow[0]?.value ?? 0) / perPage),
    },
    stats: {
      total: totalCount,
      draft: statsByStatus["draft"] ?? 0,
      queued: statsByStatus["queued"] ?? 0,
      in_queue: Number(inQueueRow[0]?.value ?? 0),
      failed: statsByStatus["failed"] ?? 0,
      created: statsByStatus["created"] ?? 0,
      processing: statsByStatus["processing"] ?? 0,
      booked: statsByStatus["booked"] ?? 0,
      pickup_initiated: statsByStatus["pickup_initiated"] ?? 0,
      shipped: statsByStatus["shipped"] ?? 0,
      in_transit: statsByStatus["in_transit"] ?? 0,
      out_for_delivery: statsByStatus["out_for_delivery"] ?? 0,
      delivered: statsByStatus["delivered"] ?? 0,
      ndr: statsByStatus["ndr"] ?? 0,
      rto_initiated: statsByStatus["rto_initiated"] ?? 0,
      rto_in_transit: statsByStatus["rto_in_transit"] ?? 0,
      rto_delivered: statsByStatus["rto_delivered"] ?? 0,
      cancelled: statsByStatus["cancelled"] ?? 0,
      lost: statsByStatus["lost"] ?? 0,
      totalRevenue: Number(revenueRow[0]?.totalRevenue ?? 0),
    },
  });
}

export async function handleAdminGetOrderById(req: Request, res: Response) {
  const rows = await db
    .select({
      order: orders,
      user: {
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        businessName: users.businessName,
      },
    })
    .from(orders)
    .leftJoin(users, eq(users.id, orders.userId))
    .where(eq(orders.id, req.params.id))
    .limit(1);

  if (rows.length === 0) {
    res.status(404).json({ error: "Order not found" });
    return;
  }

  const order = {
    ...serializeOrder(rows[0].order, {
      courierName: await getSellerCourierLabel(rows[0].order),
    }),
    user: rows[0].user,
  };

  // Fetch pickup address
  const pickupAddress = order.pickupAddressId
    ? await db
        .select({
          id: pickupAddresses.id,
          nickname: pickupAddresses.nickname,
          contactName: pickupAddresses.contactName,
          phone: pickupAddresses.phone,
          addressLine1: pickupAddresses.addressLine1,
          addressLine2: pickupAddresses.addressLine2,
          city: pickupAddresses.city,
          state: pickupAddresses.state,
          pincode: pickupAddresses.pincode,
        })
        .from(pickupAddresses)
        .where(eq(pickupAddresses.id, order.pickupAddressId))
        .limit(1)
        .then((r) => r[0] ?? null)
    : null;

  res.json({ order, pickupAddress });
}
