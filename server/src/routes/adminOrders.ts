import { Router, type Request, type Response } from "express";
import { param, body } from "express-validator";
import { desc, eq } from "drizzle-orm";
import { db } from "../config/db.js";
import { orders, trackingEvents, ndrEvents, rtoEvents } from "../db/schema.js";
import { handleAdminListOrders, handleAdminGetOrderById } from "../controllers/adminOrder.controller.js";
import { requireAdminAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import { parseSortParams } from "../utils/parseQuery.js";
import { listNdrOrders, recordNdr, takeNdrAction } from "../services/ndrService.js";
import { listRtoOrders } from "../services/rtoService.js";
import { cancelOrder } from "../services/orderCancellation.js";
import { getOrderJobLogs } from "../services/orderJobLogs.js";
import { serializeOrder } from "../utils/orderSerializer.js";
import { getSellerCourierNames } from "../utils/sellerRates.js";

const router = Router();

router.use(requireAdminAuth);

// ── Orders CRUD ──
router.get("/", asyncHandler(handleAdminListOrders));
router.get(
  "/:id",
  [param("id").isUUID().withMessage("Invalid order ID")],
  validate,
  asyncHandler(handleAdminGetOrderById),
);

/**
 * GET /admin/orders/:id/logs — booking journey for any seller's order.
 * Same payload as the seller endpoint, without the ownership scope, so support
 * can answer "why did this one fail?" without impersonating the seller.
 */
router.get(
  "/:id/logs",
  [param("id").isUUID().withMessage("Invalid order ID")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const result = await getOrderJobLogs(req.params.id);
    res.json({ success: true, ...result });
  }),
);

/** POST /admin/orders/:id/cancel — Cancel order (admin) */
router.post(
  "/:id/cancel",
  [param("id").isUUID().withMessage("Invalid order ID")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const order = await db.query.orders.findFirst({
      where: eq(orders.id, req.params.id),
      columns: { userId: true },
    });
    if (!order) { res.status(404).json({ message: "Order not found" }); return; }
    const cancelled = await cancelOrder(req.params.id, order.userId, { reason: req.body.reason });
    res.json({ message: "Order cancelled", order: cancelled });
  }),
);

// ── Tracking ──

/** GET /admin/orders/:id/tracking — Get tracking history */
router.get(
  "/:id/tracking",
  [param("id").isUUID().withMessage("Invalid order ID")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const order = await db.query.orders.findFirst({
      where: eq(orders.id, req.params.id),
      columns: { userId: true },
    });
    if (!order) { res.status(404).json({ message: "Order not found" }); return; }
    const events = await db
      .select()
      .from(trackingEvents)
      .where(eq(trackingEvents.orderId, req.params.id))
      .orderBy(desc(trackingEvents.createdAt));
    res.json(events);
  }),
);

// ── NDR Management ──

/** GET /admin/orders/ndr/list — List all NDR orders */
router.get(
  "/ndr/list",
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, search } = req.query;
    const sort = parseSortParams(req, ["createdAt", "ndrAttemptedAt", "orderAmount"], "ndrAttemptedAt");
    const result = await listNdrOrders({
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      search: search as string,
      sort,
    });
    const courierNames = await getSellerCourierNames(result.orders.map((order) => order.courierId));
    res.json({
      ...result,
      orders: result.orders.map((order) => serializeOrder(order, {
        courierName: order.courierId ? courierNames.get(order.courierId) ?? null : null,
      })),
    });
  }),
);

/** GET /admin/orders/:id/ndr-events — Get NDR events for an order */
router.get(
  "/:id/ndr-events",
  [param("id").isUUID().withMessage("Invalid order ID")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const order = await db.query.orders.findFirst({
      where: eq(orders.id, req.params.id),
      columns: { userId: true },
    });
    if (!order) { res.status(404).json({ message: "Order not found" }); return; }
    const events = await db
      .select()
      .from(ndrEvents)
      .where(eq(ndrEvents.orderId, req.params.id))
      .orderBy(desc(ndrEvents.createdAt));
    res.json(events);
  }),
);

/** POST /admin/orders/:id/ndr — Record NDR event */
router.post(
  "/:id/ndr",
  [
    param("id").isUUID().withMessage("Invalid order ID"),
    body("reason").isString().notEmpty().withMessage("Reason is required"),
  ],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const order = await db.query.orders.findFirst({
      where: eq(orders.id, req.params.id),
      columns: { userId: true },
    });
    if (!order) { res.status(404).json({ message: "Order not found" }); return; }
    await recordNdr({
      orderId: req.params.id,
      userId: order.userId,
      reason: req.body.reason,
      remarks: req.body.remarks,
      location: req.body.location,
      attemptDate: req.body.attemptDate,
      nextAction: req.body.nextAction,
      source: "admin",
    });
    res.json({ message: "NDR recorded" });
  }),
);

/** POST /admin/orders/:id/ndr-action — Take action on NDR */
router.post(
  "/:id/ndr-action",
  [
    param("id").isUUID().withMessage("Invalid order ID"),
    body("action").isIn(["reattempt", "rto", "reschedule"]).withMessage("Invalid action"),
  ],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const order = await db.query.orders.findFirst({
      where: eq(orders.id, req.params.id),
      columns: { userId: true },
    });
    if (!order) { res.status(404).json({ message: "Order not found" }); return; }
    await takeNdrAction({
      orderId: req.params.id,
      action: req.body.action,
      remarks: req.body.remarks,
      rescheduledDate: req.body.rescheduledDate,
      updatedPhone: req.body.updatedPhone,
      updatedAddress: req.body.updatedAddress,
    });
    res.json({ message: `NDR action "${req.body.action}" taken` });
  }),
);

// ── RTO Management ──

/** GET /admin/orders/rto/list — List all RTO orders */
router.get(
  "/rto/list",
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, search, rtoPhase } = req.query;
    const sort = parseSortParams(req, ["createdAt", "updatedAt", "orderAmount"], "updatedAt");
    const result = await listRtoOrders({
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      search: search as string,
      rtoPhase: rtoPhase as any,
      sort,
    });
    const courierNames = await getSellerCourierNames(result.orders.map((order) => order.courierId));
    res.json({
      ...result,
      orders: result.orders.map((order) => serializeOrder(order, {
        courierName: order.courierId ? courierNames.get(order.courierId) ?? null : null,
      })),
    });
  }),
);

/** GET /admin/orders/:id/rto-events — Get RTO events for an order */
router.get(
  "/:id/rto-events",
  [param("id").isUUID().withMessage("Invalid order ID")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const order = await db.query.orders.findFirst({
      where: eq(orders.id, req.params.id),
      columns: { userId: true },
    });
    if (!order) { res.status(404).json({ message: "Order not found" }); return; }
    const events = await db
      .select()
      .from(rtoEvents)
      .where(eq(rtoEvents.orderId, req.params.id))
      .orderBy(desc(rtoEvents.createdAt));
    res.json(events);
  }),
);

export default router;
