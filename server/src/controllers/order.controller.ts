import type { Request, Response } from "express";
import { and, asc, count, desc, eq, gte, ilike, inArray, lt, lte, or, sql } from "drizzle-orm";
import { db } from "../config/db.js";
import { orders, couriers, pickupAddresses, users } from "../db/schema.js";
import { fetchAvailableCouriersBulk } from "../services/courierAvailability.js";
import { createOrder, saveDraftOrder, updateDraftOrder, bookDraftOrder, type CreateOrderInput, type DraftOrderInput } from "../services/orderCreation.js";
import { bulkCreateB2COrders, bulkCreateB2BOrders, assignAndBookDrafts, type ShipDraftItem } from "../services/bulkOrderCreation.js";
import { enqueueDraftBookings, enqueueManifests, enqueueCancels, kickBookingQueue, newBatchId } from "../services/bookingQueue.js";
import { computeRtoRisk, computeRtoRiskBatch, type RtoRiskInput } from "../services/rtoRisk.service.js";
import { assertNotBusy, getActiveJobs, getBatchSummary, getOrderJobLogs, inQueueCondition } from "../services/orderJobLogs.js";
import { AppError } from "../utils/AppError.js";
import { normalizeDate } from "../utils/normalizeDate.js";
import { dateEndExclusive, dateStart } from "../utils/dateRange.js";
import { parseQuery, parseSortParams, QType } from "../utils/parseQuery.js";
import { serializeOrder } from "../utils/orderSerializer.js";
import { getSellerCourierLabel, getSellerCourierNames } from "../utils/sellerRates.js";
import logger from "../config/logger.js";

const TAG = "[OrderController]";
const ORDER_SORT_FIELDS = ["createdAt", "orderAmount", "rate.totalCharge", "status", "weight", "item"];

// Build a CreateOrderInput from a single-order request body (numbers coerced).
function reqToCreateOrderInput(userId: string, body: Record<string, unknown>): CreateOrderInput {
  return {
    userId,
    orderId: body.orderId as string,
    orderDate: body.orderDate as string,
    orderType: body.orderType as "B2B" | "B2C",
    paymentType: body.paymentType as "prepaid" | "cod",
    buyerName: body.buyerName as string,
    buyerPhone: body.buyerPhone as string,
    buyerEmail: body.buyerEmail as string | undefined,
    address: body.address as string,
    address2: body.address2 as string | undefined,
    city: body.city as string,
    state: body.state as string,
    pincode: body.pincode as string,
    weight: Number(body.weight),
    length: Number(body.length),
    breadth: Number(body.breadth),
    height: Number(body.height),
    chargeableWeight: Number(body.chargeableWeight),
    products: body.products as CreateOrderInput["products"],
    orderAmount: Number(body.orderAmount),
    codAmount: Number(body.codAmount),
    courierId: body.courierId as string,
    pickupAddressId: body.pickupAddressId as string,
    preferredPickupDate: body.preferredPickupDate as string,
    preferredPickupTime: body.preferredPickupTime as string,
    rate: body.rate as CreateOrderInput["rate"],

    // B2B-specific fields
    ...(body.orderType === "B2B" && {
      companyName: body.companyName as string | undefined,
      companyGst: body.companyGst as string | undefined,
      packages: body.packages as CreateOrderInput["packages"],
      invoices: body.invoices as CreateOrderInput["invoices"],
      chargesBreakdown: body.chargesBreakdown as CreateOrderInput["chargesBreakdown"],
    }),
  };
}

export async function handleCreateOrder(req: Request, res: Response) {
  const order = await createOrder(reqToCreateOrderInput(req.userId!, req.body));
  logger.info(`${TAG} Order created — ${order.id} (AWB: ${order.awb})`);
  res.status(201).json({
    success: true,
    order: serializeOrder(order, { courierName: await getSellerCourierLabel(order) }),
  });
}

// Build a DraftOrderInput from a (possibly partial) request body — a draft may be
// saved mid-flow, so absent fields are dropped rather than coerced to NaN/"".
function reqToDraftInput(userId: string, body: Record<string, unknown>): DraftOrderInput {
  const num = (v: unknown) => (v == null || v === "" ? undefined : Number(v));
  const str = (v: unknown) => (v == null || v === "" ? undefined : String(v));
  return {
    userId,
    orderId: String(body.orderId),
    orderType: body.orderType as "B2B" | "B2C",
    paymentType: (body.paymentType as "prepaid" | "cod" | undefined) || undefined,
    orderDate: str(body.orderDate),
    buyerName: str(body.buyerName),
    buyerPhone: str(body.buyerPhone),
    buyerEmail: str(body.buyerEmail),
    address: str(body.address),
    address2: str(body.address2),
    city: str(body.city),
    state: str(body.state),
    pincode: str(body.pincode),
    weight: num(body.weight),
    length: num(body.length),
    breadth: num(body.breadth),
    height: num(body.height),
    chargeableWeight: num(body.chargeableWeight),
    products: (body.products as CreateOrderInput["products"] | undefined) || undefined,
    orderAmount: num(body.orderAmount),
    codAmount: num(body.codAmount),
    discount: num(body.discount),
    courierId: str(body.courierId),
    pickupAddressId: str(body.pickupAddressId),
    preferredPickupDate: str(body.preferredPickupDate),
    preferredPickupTime: str(body.preferredPickupTime),
    rate: (body.rate as CreateOrderInput["rate"] | undefined) || undefined,
    ...(body.orderType === "B2B" && {
      companyName: str(body.companyName),
      companyGst: str(body.companyGst),
      packages: body.packages as CreateOrderInput["packages"] | undefined,
      invoices: body.invoices as CreateOrderInput["invoices"] | undefined,
      chargesBreakdown: body.chargesBreakdown as CreateOrderInput["chargesBreakdown"] | undefined,
    }),
  };
}

/** POST /orders/draft — persist a single order as a draft (not booked). Partial OK. */
export async function handleSaveDraftOrder(req: Request, res: Response) {
  const draft = await saveDraftOrder(reqToDraftInput(req.userId!, req.body));
  logger.info(`${TAG} Draft saved — ${draft.id} (${draft.orderId})`);
  res.status(201).json({
    success: true,
    order: serializeOrder(draft, { courierName: await getSellerCourierLabel(draft) }),
  });
}

/** PATCH /orders/:id/draft — edit an existing draft (re-validate, overwrite). */
export async function handleUpdateDraftOrder(req: Request, res: Response) {
  const draft = await updateDraftOrder(req.params.id, reqToDraftInput(req.userId!, req.body));
  logger.info(`${TAG} Draft updated — ${draft.id} (${draft.orderId})`);
  res.json({
    success: true,
    order: serializeOrder(draft, { courierName: await getSellerCourierLabel(draft) }),
  });
}

/** POST /orders/:id/book — book an existing draft now (synchronous). */
export async function handleBookDraftOrder(req: Request, res: Response) {
  const userId = req.userId!;
  const order = await db.query.orders.findFirst({
    where: and(eq(orders.id, req.params.id), eq(orders.userId, userId)),
  });
  if (!order) throw new AppError(404, "Order not found");
  // The queue may already be booking this exact draft (bulk ship, or a retry).
  await assertNotBusy(order.id, "booking it now");
  const booked = await bookDraftOrder(order);
  logger.info(`${TAG} Draft booked — ${booked.id} (AWB: ${booked.awb})`);
  res.json({
    success: true,
    order: serializeOrder(booked, { courierName: await getSellerCourierLabel(booked) }),
  });
}

/** POST /orders/book-drafts — enqueue many drafts for async booking. */
export async function handleEnqueueDraftBookings(req: Request, res: Response) {
  const userId = req.userId!;
  const orderIds = (req.body.orderIds as string[]) ?? [];
  const batchId = newBatchId();
  const result = await enqueueDraftBookings(orderIds, userId, batchId);
  kickBookingQueue();
  logger.info(`${TAG} Enqueued ${result.queued} draft(s) for booking (userId=${userId})`);
  res.json({ success: true, batchId, ...result });
}

/**
 * POST /orders/retry-failed — re-queue orders whose booking failed.
 *
 * Same machinery as book-drafts (a failed order keeps its courier + rate), but
 * as its own endpoint so the retry is explicit in logs and the client can word
 * the result properly. Each retry gets a fresh batch id.
 */
export async function handleRetryFailedOrders(req: Request, res: Response) {
  const userId = req.userId!;
  const orderIds = (req.body.orderIds as string[]) ?? [];
  const batchId = newBatchId();
  const result = await enqueueDraftBookings(orderIds, userId, batchId);
  kickBookingQueue();
  logger.info(`${TAG} Retrying ${result.queued} failed order(s) as batch ${batchId} (userId=${userId})`);
  res.json({ success: true, batchId, ...result });
}

/**
 * GET /orders/:id/logs — the full booking journey for one order.
 *
 * Every attempt the queue made, with the provider requests/responses captured at
 * the time (secrets redacted). This is what turns "it went back to draft" into
 * an answerable question.
 */
export async function handleGetOrderJobLogs(req: Request, res: Response) {
  const result = await getOrderJobLogs(req.params.id, req.userId!);
  res.json({ success: true, ...result });
}

/** GET /orders/batches/:batchId — how one bulk action turned out. */
export async function handleGetBatchSummary(req: Request, res: Response) {
  const summary = await getBatchSummary(req.params.batchId, req.userId!);
  res.json({ success: true, batch: summary });
}

/**
 * POST /orders/ship-drafts — the seller chose a courier per draft; attach it and
 * queue booking. Body: { items: [{ orderId, courierId, chargeableWeight, rate }] }.
 */
export async function handleShipDrafts(req: Request, res: Response) {
  const userId = req.userId!;
  const items = (req.body.items as ShipDraftItem[]) ?? [];
  const result = await assignAndBookDrafts(items, userId);
  logger.info(`${TAG} Ship drafts — ${result.queued} queued (userId=${userId})`);
  res.json({ success: result.failedCount === 0, ...result });
}

/**
 * POST /orders/draft-rates — courier options for the given drafts.
 *
 * The client sends ONLY order ids. The server resolves pickup pincode,
 * destination, weight and dimensions from the order itself, so the browser can
 * never send an empty/stale origin (which previously poisoned the whole batch
 * whenever the pickup-address query hadn't resolved yet).
 */
export async function handleDraftRates(req: Request, res: Response) {
  const userId = req.userId!;
  const orderIds = (req.body.orderIds as string[]) ?? [];
  if (orderIds.length === 0) {
    res.json({ success: true, results: [] });
    return;
  }

  const [seller, rows] = await Promise.all([
    db.query.users.findFirst({ where: eq(users.id, userId), columns: { plan: true } }),
    db
      .select({
        id: orders.id,
        orderType: orders.orderType,
        paymentMode: orders.paymentMode,
        weight: orders.weight,
        dimensions: orders.dimensions,
        declaredValue: orders.declaredValue,
        deliveryAddress: orders.deliveryAddress,
        pickupPincode: pickupAddresses.pincode,
      })
      .from(orders)
      .leftJoin(pickupAddresses, eq(pickupAddresses.id, orders.pickupAddressId))
      .where(and(inArray(orders.id, orderIds), eq(orders.userId, userId))),
  ]);
  const plan = seller?.plan ?? "basic";

  const byId = new Map(rows.map((r) => [r.id, r]));
  const results: Array<{ orderId: string; couriers: unknown[]; error?: string }> = [];
  const priceable: Array<{ orderId: string; params: Parameters<typeof fetchAvailableCouriersBulk>[0][number] }> = [];

  for (const orderId of orderIds) {
    const o = byId.get(orderId);
    if (!o) {
      results.push({ orderId, couriers: [], error: "Order not found" });
      continue;
    }
    const origin = (o.pickupPincode ?? "").trim();
    const destination = String((o.deliveryAddress as { pincode?: string } | null)?.pincode ?? "").trim();
    const dims = (o.dimensions ?? {}) as { length?: number; breadth?: number; height?: number };
    const weight = Number(o.weight);

    if (!/^\d{6}$/.test(origin)) {
      results.push({ orderId, couriers: [], error: "No valid pickup address on this order — set one from Drafts" });
      continue;
    }
    if (!/^\d{6}$/.test(destination)) {
      results.push({ orderId, couriers: [], error: `Delivery pincode "${destination || "(empty)"}" is not a valid 6-digit pincode` });
      continue;
    }
    if (!Number.isFinite(weight) || weight < 1) {
      results.push({ orderId, couriers: [], error: `Weight must be at least 1 gram (got "${o.weight ?? ""}")` });
      continue;
    }

    priceable.push({
      orderId,
      params: {
        origin,
        destination,
        weight,
        length: dims.length != null ? Number(dims.length) : undefined,
        breadth: dims.breadth != null ? Number(dims.breadth) : undefined,
        height: dims.height != null ? Number(dims.height) : undefined,
        paymentType: (o.paymentMode === "cod" ? "cod" : "prepaid") as "prepaid" | "cod",
        orderAmount: Number(o.declaredValue) || 0,
        orderType: (String(o.orderType || "b2c").toUpperCase() as "B2B" | "B2C"),
        plan,
      },
    });
  }

  const priced = await fetchAvailableCouriersBulk(priceable.map((p) => p.params));
  priceable.forEach((p, i) => {
    results.push({ orderId: p.orderId, couriers: priced[i]?.couriers ?? [], error: priced[i]?.error });
  });

  logger.info(`${TAG} Draft rates — ${orderIds.length} requested, ${priceable.length} priced, ${results.filter((r) => r.error).length} with issues`);
  res.json({ success: true, results });
}

/** POST /orders/bulk-cancel — queue many orders for cancellation. */
export async function handleBulkCancel(req: Request, res: Response) {
  const userId = req.userId!;
  const orderIds = (req.body.orderIds as string[]) ?? [];
  const batchId = newBatchId();
  const result = await enqueueCancels(orderIds, userId, batchId);
  kickBookingQueue();
  logger.info(`${TAG} Queued ${result.queued} order(s) for cancellation (userId=${userId})`);
  res.json({ success: true, ...result });
}

/**
 * DELETE /orders/:id — delete a draft order. Only unbooked rows are deletable:
 * drafts, and failed bookings (which never got an AWB either).
 */
export async function handleDeleteDraftOrder(req: Request, res: Response) {
  const userId = req.userId!;
  const [deleted] = await db
    .delete(orders)
    .where(and(eq(orders.id, req.params.id), eq(orders.userId, userId), inArray(orders.status, ["draft", "failed"])))
    .returning({ id: orders.id });
  if (!deleted) throw new AppError(404, "Draft not found (only unbooked drafts can be deleted)");
  logger.info(`${TAG} Draft deleted — ${deleted.id}`);
  res.json({ success: true });
}

// Normalise a raw request-body row into CreateOrderInput (numbers coerced).
// Bulk rows skip express-validator (so one bad row can't 400 the whole batch),
// so date normalization that the single-order validator does via a sanitizer is
// applied here instead — any recognizable format → YYYY-MM-DD.
function toCreateOrderInput(row: Record<string, unknown>): Omit<CreateOrderInput, "userId"> {
  return {
    orderId: row.orderId as string,
    orderDate: (normalizeDate(row.orderDate) ?? row.orderDate) as string,
    orderType: row.orderType as "B2B" | "B2C",
    paymentType: row.paymentType as "prepaid" | "cod",
    buyerName: row.buyerName as string,
    buyerPhone: row.buyerPhone as string,
    buyerEmail: row.buyerEmail as string | undefined,
    address: row.address as string,
    address2: row.address2 as string | undefined,
    city: row.city as string,
    state: row.state as string,
    pincode: row.pincode as string,
    weight: Number(row.weight),
    length: Number(row.length),
    breadth: Number(row.breadth),
    height: Number(row.height),
    chargeableWeight: Number(row.chargeableWeight),
    products: row.products as CreateOrderInput["products"],
    orderAmount: Number(row.orderAmount),
    codAmount: Number(row.codAmount),
    courierId: row.courierId as string,
    pickupAddressId: row.pickupAddressId as string,
    preferredPickupDate: (normalizeDate(row.preferredPickupDate) ?? row.preferredPickupDate) as string,
    preferredPickupTime: row.preferredPickupTime as string,
    rate: row.rate as CreateOrderInput["rate"],
  };
}

export async function handleBulkCreateB2COrders(req: Request, res: Response) {
  const userId = req.userId!;
  const rows = (req.body.orders as Array<Record<string, unknown>>).map(toCreateOrderInput);
  logger.info(`${TAG} Bulk B2C create — userId=${userId}, rows=${rows.length}`);
  const result = await bulkCreateB2COrders(rows, userId);
  res.status(200).json({ success: result.failedCount === 0, ...result });
}

export async function handleBulkCreateB2BOrders(req: Request, res: Response) {
  const userId = req.userId!;
  const rows = (req.body.orders as Array<Record<string, unknown>>).map((row) => {
    const base = toCreateOrderInput(row);
    // Pull B2B-only fields that toCreateOrderInput doesn't carry.
    const invoices = (row.invoices as CreateOrderInput["invoices"] | undefined)?.map((inv) => ({
      ...inv,
      invoiceDate: (normalizeDate(inv.invoiceDate) ?? inv.invoiceDate) as string,
      ebnExpiry: inv.ebnExpiry ? normalizeDate(inv.ebnExpiry) ?? inv.ebnExpiry : inv.ebnExpiry,
    }));
    return {
      ...base,
      companyName: row.companyName as string | undefined,
      companyGst: row.companyGst as string | undefined,
      packages: row.packages as CreateOrderInput["packages"],
      invoices,
      chargesBreakdown: row.chargesBreakdown as CreateOrderInput["chargesBreakdown"],
    };
  });
  logger.info(`${TAG} Bulk B2B create — userId=${userId}, rows=${rows.length}`);
  const result = await bulkCreateB2BOrders(rows, userId);
  res.status(200).json({ success: result.failedCount === 0, ...result });
}

/**
 * POST /orders/risk-check — RTO-risk snapshot for a single customer.
 * Non-blocking advisory used by the create-order flow to warn about buyers
 * this seller has previously had RTO'd. Scoped to the logged-in seller.
 */
export async function handleRiskCheck(req: Request, res: Response) {
  const userId = req.userId!;
  const risk = await computeRtoRisk(userId, {
    phone: req.body.phone,
    pincode: req.body.pincode,
    email: req.body.email,
  });
  res.json({ success: true, risk });
}

/**
 * POST /orders/risk-check-bulk — RTO-risk per customer for the bulk review step.
 * Body: { customers: [{ phone?, pincode?, email? }] }. results[i] ↔ customers[i].
 */
export async function handleBulkRiskCheck(req: Request, res: Response) {
  const userId = req.userId!;
  const customers = (req.body.customers as RtoRiskInput[]) ?? [];
  const results = await computeRtoRiskBatch(userId, customers);
  res.json({ success: true, results });
}

/** POST /orders/bulk-manifest — queue orders to be shipped (manifested) async. */
export async function handleBulkManifest(req: Request, res: Response) {
  const userId = req.userId!;
  const orderIds = req.body.orderIds as string[];
  const result = await enqueueManifests(orderIds, userId);
  kickBookingQueue();
  logger.info(`${TAG} Queued ${result.queued} order(s) for shipping (userId=${userId})`);
  res.json({ success: true, ...result });
}

const BULK_TEMPLATE_HEADERS = [
  "orderId",
  "orderDate",
  "paymentType",
  "buyerName",
  "buyerPhone",
  "buyerEmail",
  "address",
  "address2",
  "city",
  "state",
  "pincode",
  "weight_grams",
  "length_cm",
  "breadth_cm",
  "height_cm",
  "productName",
  "productSku",
  "productUnitPrice",
  "productQuantity",
  "productHsn",
  "productTaxRate",
  "orderAmount",
  "codAmount",
  "pickupAddressId",
  "courierId",
  "preferredPickupDate",
  "preferredPickupTime",
];

const BULK_TEMPLATE_EXAMPLE = [
  "ORD-1001",
  new Date().toISOString().slice(0, 10),
  "prepaid",
  "Jane Customer",
  "9876543210",
  "jane@example.com",
  "221B Baker Street",
  "",
  "Mumbai",
  "Maharashtra",
  "400001",
  "500",
  "20",
  "15",
  "10",
  "T-Shirt",
  "TSHIRT-BLK-M",
  "499",
  "1",
  "61091000",
  "5",
  "499",
  "0",
  "<pickupAddressId>",
  "<courierId>",
  new Date(Date.now() + 86400000).toISOString().slice(0, 10),
  "10:00",
];

export function handleBulkTemplate(_req: Request, res: Response) {
  const csv = [BULK_TEMPLATE_HEADERS.join(","), BULK_TEMPLATE_EXAMPLE.join(",")].join("\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="b2c-bulk-upload-template.csv"');
  res.send(csv);
}

export async function handleGetOrders(req: Request, res: Response) {
  const userId = req.userId!;
  const { search, orderType, paymentType } = req.query;
  // `status` is multi-value so the UI's status tabs can span a group of
  // statuses (e.g. In Transit = shipped + in_transit + out_for_delivery).
  // `inQueue` is the Processing tab: not a status, but "has work in flight" —
  // booking, retrying, requesting pickup or cancelling.
  const { status, inQueue, courierId, tag, item, dateFrom, dateTo, weightMin, weightMax } = parseQuery(req, {
    status: QType.STRING_ARRAY,
    inQueue: QType.BOOLEAN,
    /** Courier filter — real `couriers.id`s, so it survives renames. */
    courierId: QType.STRING_ARRAY,
    /** Seller's own labels; an order matches if it carries ANY of them. */
    tag: QType.STRING_ARRAY,
    /** Substring match against the names of the order's line items. */
    item: QType.STRING,
    /** Order-date window (inclusive), as YYYY-MM-DD. */
    dateFrom: QType.STRING,
    dateTo: QType.STRING,
    /** Weight window in GRAMS — the unit weights are stored in. */
    weightMin: QType.NUMBER,
    weightMax: QType.NUMBER,
  });
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

  // Build filter conditions (list — userId-scoped)
  const listConditions = [eq(orders.userId, userId)];
  if (inQueue) listConditions.push(inQueueCondition());
  if (status?.length) listConditions.push(inArray(orders.status, status));
  if (orderType && typeof orderType === "string") {
    listConditions.push(eq(orders.orderType, orderType.toLowerCase()));
  }
  if (paymentType && typeof paymentType === "string") {
    listConditions.push(eq(orders.paymentMode, paymentType));
  }
  if (courierId?.length) listConditions.push(inArray(orders.courierId, courierId));
  if (tag?.length) {
    // `?|` is "jsonb contains ANY of these keys" — picking two tags widens the
    // list rather than requiring an order to carry both.
    listConditions.push(sql`${orders.tags} ?| ${tag}::text[]` as never);
  }
  if (item) {
    // `items` is a jsonb array of product objects, so the match has to walk it.
    const q = `%${item.trim()}%`;
    listConditions.push(
      sql`EXISTS (
        SELECT 1 FROM jsonb_array_elements(COALESCE(${orders.items}, '[]'::jsonb)) AS product
        WHERE product->>'name' ILIKE ${q} OR product->>'sku' ILIKE ${q} OR product->>'hsn' ILIKE ${q}
      )` as never,
    );
  }
  // The window is a day on the seller's IST calendar — the same calendar the
  // order dates on screen are printed in. Anchoring it to UTC midnight instead
  // silently dropped every order placed between 00:00 and 05:30 IST, so "from
  // today" could return nothing while today's orders sat in the list.
  if (dateFrom) listConditions.push(gte(orders.createdAt, dateStart(dateFrom)));
  // Inclusive of the whole end day — a seller picking "today" means all of it.
  if (dateTo) listConditions.push(lt(orders.createdAt, dateEndExclusive(dateTo)));
  if (weightMin != null) listConditions.push(gte(orders.weight, weightMin));
  if (weightMax != null) listConditions.push(lte(orders.weight, weightMax));
  if (search && typeof search === "string") {
    const q = `%${search.trim()}%`;
    const searchClause = or(
      ilike(orders.orderId, q),
      ilike(orders.awb, q),
      sql`(${orders.deliveryAddress}->>'contactName') ILIKE ${q}`,
      sql`(${orders.deliveryAddress}->>'city') ILIKE ${q}`,
      sql`(${orders.deliveryAddress}->>'email') ILIKE ${q}`,
      sql`(${orders.deliveryAddress}->>'phone') ILIKE ${q}`,
    );
    if (searchClause) listConditions.push(searchClause as unknown as ReturnType<typeof eq>);
  }
  const listWhere = and(...listConditions);

  // Stats use the same filter set excluding `status` and `search`
  // (mirrors original behaviour — stats spans all statuses for the user).
  const statsConditions = [eq(orders.userId, userId)];
  if (orderType && typeof orderType === "string") {
    statsConditions.push(eq(orders.orderType, orderType.toLowerCase()));
  }
  if (paymentType && typeof paymentType === "string") {
    statsConditions.push(eq(orders.paymentMode, paymentType));
  }
  // Date-filtered list summaries must describe the same date window as the
  // visible rows; otherwise the cards and tab badges appear not to filter.
  if (dateFrom) statsConditions.push(gte(orders.createdAt, dateStart(dateFrom)));
  if (dateTo) statsConditions.push(lt(orders.createdAt, dateEndExclusive(dateTo)));
  const statsWhere = and(...statsConditions);

  // Determine sort
  const sort = parseSortParams(req, ORDER_SORT_FIELDS);
  const [sortField, sortDir] = Object.entries(sort)[0] ?? ["createdAt", -1];
  const sortCol =
    sortField === "status"
      ? orders.status
      : sortField === "orderAmount"
        ? orders.declaredValue
        : sortField === "rate.totalCharge"
          ? sql`(${orders.rateSnapshot}->>'totalCharge')::numeric`
          : sortField === "weight"
            ? orders.weight
            : // "Item wise" sorts on the first line item's name, which is what
              // the column shows and therefore what a seller expects to sort by.
              sortField === "item"
              ? sql`lower(${orders.items}->0->>'name')`
              : orders.createdAt;
  const sortFn = sortDir === 1 ? asc : desc;

  // Status group-by aggregation
  const [statusRows, revenueRow, totalRow, rows, inQueueRow] = await Promise.all([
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
    db.select({ value: count() }).from(orders).where(listWhere),
    db
      .select()
      .from(orders)
      .where(listWhere)
      .orderBy(sortFn(sortCol))
      .offset((page - 1) * limit)
      .limit(limit),
    // The Processing tab's badge: anything with work in flight, of any kind.
    db.select({ value: count() }).from(orders).where(and(statsWhere, inQueueCondition())),
  ]);

  const statsByStatus: Record<string, number> = {};
  let totalCount = 0;
  for (const r of statusRows) {
    statsByStatus[r.status] = Number(r.count);
    totalCount += Number(r.count);
  }

  const stats = {
    total: totalCount,
    draft: statsByStatus["draft"] ?? 0,
    queued: statsByStatus["queued"] ?? 0,
    // Drives the Processing tab count — spans booking, retry, pickup and cancel
    // jobs, so it is NOT the same as the "queued" status count.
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
  };

  const total = totalRow[0]?.value ?? 0;

  // Attach the actual courier name (e.g. "Blue Dart Surface") to each row. The
  // order only stores courierId + the aggregator slug (serviceProvider), but
  // sellers care about the courier they're shipping with, not the aggregator.
  const courierNameById = await getSellerCourierNames(rows.map((r) => r.courierId));

  // What each visible row is currently doing, if anything — the UI turns this
  // into "Booking…", "Retrying…", "Requesting pickup…", "Cancelling…".
  const activeJobs = await getActiveJobs(rows.map((r) => r.id));

  // Filter dropdowns are built from EVERY order the seller has, not just the
  // page on screen — otherwise picking a courier hides the rows that would have
  // told you the courier existed.
  const filterOptions = await getOrderFilterOptions(userId);

  res.json({
    success: true,
    orders: rows.map((r) => ({
      ...serializeOrder(r, {
        courierName: r.courierId ? courierNameById.get(r.courierId) ?? null : null,
      }),
      activeJob: activeJobs[r.id] ?? null,
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    stats,
    filters: filterOptions,
  });
}

/**
 * The choices behind the Courier and Tag filters: every courier this seller has
 * ever shipped with, and every tag they have used.
 */
async function getOrderFilterOptions(
  userId: string,
): Promise<{ couriers: Array<{ id: string; name: string }>; tags: string[] }> {
  const [courierRows, tagRows] = await Promise.all([
    db
      .selectDistinct({ id: couriers.id, name: couriers.name })
      .from(orders)
      .innerJoin(couriers, eq(couriers.id, orders.courierId))
      .where(eq(orders.userId, userId)),
    db.execute<{ tag: string }>(sql`
      SELECT DISTINCT jsonb_array_elements_text(COALESCE(${orders.tags}, '[]'::jsonb)) AS tag
      FROM ${orders}
      WHERE ${orders.userId} = ${userId}
      ORDER BY tag
    `),
  ]);

  const tagList = (Array.isArray(tagRows) ? tagRows : (tagRows as { rows?: Array<{ tag: string }> }).rows ?? [])
    .map((r) => r.tag)
    .filter(Boolean);

  return {
    couriers: courierRows.sort((a, b) => a.name.localeCompare(b.name)),
    tags: tagList,
  };
}

/**
 * PATCH /orders/:id/tags — replace one order's tags.
 * Body: { tags: string[] }
 */
export async function handleSetOrderTags(req: Request, res: Response) {
  const tags = normaliseTags(req.body.tags);
  const [updated] = await db
    .update(orders)
    .set({ tags, updatedAt: new Date() })
    .where(and(eq(orders.id, req.params.id), eq(orders.userId, req.userId!)))
    .returning();

  if (!updated) throw new AppError(404, "Order not found");
  res.json({ success: true, tags: updated.tags });
}

/**
 * POST /orders/tags — add and/or remove tags across many orders at once.
 * Body: { orderIds: string[], add?: string[], remove?: string[] }
 *
 * Applied per order rather than as one SQL statement so an order keeps the tags
 * it already had — a bulk "add" must never clobber another tag someone set.
 */
export async function handleBulkTagOrders(req: Request, res: Response) {
  const userId = req.userId!;
  const orderIds = (req.body.orderIds as string[]) ?? [];
  const add = normaliseTags(req.body.add);
  const remove = normaliseTags(req.body.remove);

  if (orderIds.length === 0) throw new AppError(400, "orderIds must be a non-empty array");
  if (add.length === 0 && remove.length === 0) throw new AppError(400, "Nothing to add or remove");

  const rows = await db
    .select({ id: orders.id, tags: orders.tags })
    .from(orders)
    .where(and(inArray(orders.id, orderIds), eq(orders.userId, userId)));

  const removeSet = new Set(remove.map((t) => t.toLowerCase()));
  await Promise.all(
    rows.map((row) => {
      const kept = (row.tags ?? []).filter((t) => !removeSet.has(t.toLowerCase()));
      const existing = new Set(kept.map((t) => t.toLowerCase()));
      const next = [...kept, ...add.filter((t) => !existing.has(t.toLowerCase()))];
      return db.update(orders).set({ tags: next, updatedAt: new Date() }).where(eq(orders.id, row.id));
    }),
  );

  logger.info(`${TAG} Tagged ${rows.length} order(s) (+${add.length} / -${remove.length}) userId=${userId}`);
  res.json({ success: true, updated: rows.length });
}

/** Trim, drop blanks, cap length and de-duplicate case-insensitively. */
function normaliseTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of value) {
    const tag = String(raw ?? "").trim().slice(0, 40);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 20) break;
  }
  return out;
}

export async function handleGetOrderById(req: Request, res: Response) {
  const order = await db.query.orders.findFirst({
    where: and(eq(orders.id, req.params.id), eq(orders.userId, req.userId!)),
  });

  if (!order) {
    res.status(404).json({ success: false, error: "Order not found" });
    return;
  }

  const activeJobs = await getActiveJobs([order.id]);
  res.json({
    success: true,
    order: {
      ...serializeOrder(order, { courierName: await getSellerCourierLabel(order) }),
      activeJob: activeJobs[order.id] ?? null,
    },
  });
}
