import { Router, type Request, type Response } from "express";
import { eq, desc } from "drizzle-orm";
import { db } from "../config/db.js";
import { trackingEvents } from "../db/schema.js";
import { requireAuth } from "../middleware/auth.js";
import { requirePermission } from "../middleware/requirePermission.js";
import { requireKyc } from "../middleware/requireKyc.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { parseSortParams } from "../utils/parseQuery.js";
import { createOrderValidation, draftOrderValidation, bulkCreateB2COrdersValidation, bulkCreateB2BOrdersValidation, bulkManifestValidation, bookDraftsValidation, shipDraftsValidation, bulkCancelValidation, riskCheckValidation, riskCheckBulkValidation } from "../validators/order.validator.js";
import {
  handleCreateOrder,
  handleSaveDraftOrder,
  handleUpdateDraftOrder,
  handleBookDraftOrder,
  handleEnqueueDraftBookings,
  handleDraftRates,
  handleShipDrafts,
  handleBulkCancel,
  handleDeleteDraftOrder,
  handleGetOrders,
  handleGetOrderById,
  handleBulkCreateB2COrders,
  handleBulkCreateB2BOrders,
  handleBulkManifest,
  handleBulkTemplate,
  handleRiskCheck,
  handleBulkRiskCheck,
  handleRetryFailedOrders,
  handleGetOrderJobLogs,
  handleGetBatchSummary,
  handleSetOrderTags,
  handleBulkTagOrders,
} from "../controllers/order.controller.js";
import {
  handleGetLabel,
  handleGetInvoice,
  handleGenerateManifest,
  handleBulkLabels,
  handleBulkInvoices,
} from "../controllers/document.controller.js";
import { param, body } from "express-validator";
import { cancelOrder, unassignAwb } from "../services/orderCancellation.js";
import { manifestOrders } from "../services/manifestService.js";
import { listNdrOrders, takeNdrAction } from "../services/ndrService.js";
import { listRtoOrders } from "../services/rtoService.js";
import { assertNotBusy, getActiveJobs } from "../services/orderJobLogs.js";
import logger from "../config/logger.js";

const router = Router();

router.post("/", requireAuth, requirePermission("orders.create"), requireKyc(), createOrderValidation, validate, asyncHandler(handleCreateOrder));
router.get("/", requireAuth, requirePermission("orders.view"), asyncHandler(handleGetOrders));

// ── Drafts ──
// Save a single order as a draft — partial allowed (any step), no KYC gate.
router.post("/draft", requireAuth, requirePermission("orders.create"), draftOrderValidation, validate, asyncHandler(handleSaveDraftOrder));
// Edit an existing draft (overwrite; stays a draft).
router.patch("/:id/draft", requireAuth, requirePermission("orders.create"), [param("id").isUUID().withMessage("Invalid order ID")], draftOrderValidation, validate, asyncHandler(handleUpdateDraftOrder));
// Book many drafts asynchronously via the background queue.
router.post("/book-drafts", requireAuth, requirePermission("orders.create"), requireKyc(), bookDraftsValidation, validate, asyncHandler(handleEnqueueDraftBookings));
// Courier options for drafts — server resolves pickup/destination/weight itself.
router.post("/draft-rates", requireAuth, requirePermission("orders.create"), bookDraftsValidation, validate, asyncHandler(handleDraftRates));
// Ship drafts: attach seller-chosen couriers, then queue booking.
router.post("/ship-drafts", requireAuth, requirePermission("orders.create"), requireKyc(), shipDraftsValidation, validate, asyncHandler(handleShipDrafts));
// Retry orders whose booking failed — same queue, fresh batch.
router.post("/retry-failed", requireAuth, requirePermission("orders.create"), requireKyc(), bookDraftsValidation, validate, asyncHandler(handleRetryFailedOrders));
// How one bulk batch turned out (booked / failed / still running).
router.get("/batches/:batchId", requireAuth, requirePermission("orders.view"), [param("batchId").isUUID().withMessage("Invalid batch ID")], validate, asyncHandler(handleGetBatchSummary));
// Bulk cancel orders (queued).
router.post("/bulk-cancel", requireAuth, requirePermission("orders.manage"), bulkCancelValidation, validate, asyncHandler(handleBulkCancel));
// Book a single draft right now (synchronous).
router.post("/:id/book", requireAuth, requirePermission("orders.create"), requireKyc(), [param("id").isUUID().withMessage("Invalid order ID")], validate, asyncHandler(handleBookDraftOrder));
// Delete an unbooked draft.
router.delete("/:id", requireAuth, requirePermission("orders.create"), [param("id").isUUID().withMessage("Invalid order ID")], validate, asyncHandler(handleDeleteDraftOrder));

// ── Bulk B2C ──
router.get("/bulk-template", requireAuth, requirePermission("orders.create"), (req, res) => handleBulkTemplate(req, res));
router.post(
  "/bulk-create",
  requireAuth,
  requirePermission("orders.create"),
  requireKyc(),
  bulkCreateB2COrdersValidation,
  validate,
  asyncHandler(handleBulkCreateB2COrders),
);
router.post(
  "/bulk-create-b2b",
  requireAuth,
  requirePermission("orders.create"),
  requireKyc(),
  bulkCreateB2BOrdersValidation,
  validate,
  asyncHandler(handleBulkCreateB2BOrders),
);
router.post(
  "/bulk-manifest",
  requireAuth,
  requirePermission("orders.manage"),
  bulkManifestValidation,
  validate,
  asyncHandler(handleBulkManifest),
);

// ── Seller tags ──
// Add/remove tags across a selection; replace one order's tags outright.
router.post(
  "/tags",
  requireAuth,
  requirePermission("orders.create"),
  [body("orderIds").isArray({ min: 1 }).withMessage("orderIds must be a non-empty array")],
  validate,
  asyncHandler(handleBulkTagOrders),
);
router.patch(
  "/:id/tags",
  requireAuth,
  requirePermission("orders.create"),
  [param("id").isUUID().withMessage("Invalid order ID"), body("tags").isArray().withMessage("tags must be an array")],
  validate,
  asyncHandler(handleSetOrderTags),
);

// ── RTO risk advisory (non-blocking) ──
router.post("/risk-check", requireAuth, riskCheckValidation, validate, asyncHandler(handleRiskCheck));
router.post("/risk-check-bulk", requireAuth, riskCheckBulkValidation, validate, asyncHandler(handleBulkRiskCheck));

// Document endpoints
// One manifest per order, batched into a single PDF — used for both the
// single-order download and "Bulk Manifest".
router.post("/manifest", requireAuth, requirePermission("orders.manage"), asyncHandler(handleGenerateManifest));
// Bulk label / invoice: one page per selected order, in one document.
router.post("/documents/labels", requireAuth, requirePermission("orders.view"), asyncHandler(handleBulkLabels));
router.post("/documents/invoices", requireAuth, requirePermission("orders.view"), asyncHandler(handleBulkInvoices));
router.get("/:id/label", requireAuth, requirePermission("orders.view"), [param("id").isUUID().withMessage("Invalid order ID")], validate, asyncHandler(handleGetLabel));
router.get("/:id/invoice", requireAuth, requirePermission("orders.view"), [param("id").isUUID().withMessage("Invalid order ID")], validate, asyncHandler(handleGetInvoice));

// ── Order Lifecycle ──

/** POST /orders/manifest-orders — Manifest selected orders (generate docs + request pickup) */
router.post(
  "/manifest-orders",
  requireAuth,
  requirePermission("orders.manage"),
  [body("orderIds").isArray({ min: 1 }).withMessage("orderIds must be a non-empty array")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const userId = req.userId!;
    const { orderIds } = req.body as { orderIds: string[] };
    // Anything the queue is already working on is left to the queue — running
    // it here as well would request the same pickup from the courier twice.
    const busy = await getActiveJobs(orderIds);
    const free = orderIds.filter((id) => !busy[id]);
    const result = await manifestOrders(free, userId);
    res.json({
      ...result,
      skipped: orderIds.length - free.length,
      errors: [
        ...result.errors,
        ...orderIds
          .filter((id) => busy[id])
          .map((id) => ({ awb: id, error: "Already in progress in the background — not run again" })),
      ],
    });
  }),
);

/** POST /orders/:id/cancel — Cancel an order */
router.post(
  "/:id/cancel",
  requireAuth,
  requirePermission("orders.manage"),
  [param("id").isUUID().withMessage("Invalid order ID")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const userId = req.userId!;
    const { reason } = req.body;
    // Only a cancellation already in flight blocks this — cancelling must stay
    // available while a booking or pickup is stuck, or the order can't be escaped.
    await assertNotBusy(req.params.id, "cancelling it now", { conflictsWith: ["cancel"] });
    const order = await cancelOrder(req.params.id, userId, { reason });
    res.json({ message: "Order cancelled", order });
  }),
);

/**
 * POST /orders/:id/unassign-awb — release the AWB, keep the order.
 *
 * Cancels the booking at the courier, refunds the freight and drops the order
 * back into New Orders so a different courier can be picked. Same busy-guard as
 * cancel: only an in-flight cancellation blocks it.
 */
router.post(
  "/:id/unassign-awb",
  requireAuth,
  requirePermission("orders.manage"),
  [param("id").isUUID().withMessage("Invalid order ID")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const userId = req.userId!;
    const { reason } = req.body;
    await assertNotBusy(req.params.id, "unassigning its AWB", { conflictsWith: ["cancel"] });
    const order = await unassignAwb(req.params.id, userId, { reason });
    res.json({ message: "AWB unassigned — the order is back in New Orders", order });
  }),
);

/**
 * GET /orders/:id/logs — booking journey for an order (every queue attempt,
 * with the courier request/response captured at the time).
 */
router.get(
  "/:id/logs",
  requireAuth,
  requirePermission("orders.view"),
  [param("id").isUUID().withMessage("Invalid order ID")],
  validate,
  asyncHandler(handleGetOrderJobLogs),
);

/** GET /orders/:id/tracking — Get tracking history for an order */
router.get(
  "/:id/tracking",
  requireAuth,
  requirePermission("orders.view"),
  [param("id").isUUID().withMessage("Invalid order ID")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const events = await db
      .select()
      .from(trackingEvents)
      .where(eq(trackingEvents.orderId, req.params.id))
      .orderBy(desc(trackingEvents.createdAt));
    res.json(events);
  }),
);

// ── NDR (customer-facing) ──

/** GET /orders/ndr/list — List NDR orders for the logged-in user */
router.get(
  "/ndr/list",
  requireAuth,
  requirePermission("ndr.view"),
  asyncHandler(async (req: Request, res: Response) => {
    const userId = req.userId!;
    logger.info(`listNdrOrders — userId: ${userId}`);
    const { page, limit, search } = req.query;
    const sort = parseSortParams(req, ["createdAt", "ndrAttemptedAt", "orderAmount"], "ndrAttemptedAt");
    const result = await listNdrOrders({
      userId,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      search: search as string,
      sort,
    });
    res.json(result);
  }),
);

/** POST /orders/:id/ndr-action — Take action on NDR (customer) */
router.post(
  "/:id/ndr-action",
  requireAuth,
  requirePermission("ndr.manage"),
  [
    param("id").isUUID().withMessage("Invalid order ID"),
    body("action").isIn(["reattempt", "rto", "reschedule"]).withMessage("Invalid action"),
  ],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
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

// ── RTO (customer-facing) ──

/** GET /orders/rto/list — List RTO orders for the logged-in user */
router.get(
  "/rto/list",
  requireAuth,
  requirePermission("rto.view"),
  asyncHandler(async (req: Request, res: Response) => {
    const userId = req.userId!;
    const { page, limit, search, rtoPhase } = req.query;
    const sort = parseSortParams(req, ["createdAt", "updatedAt", "orderAmount"], "updatedAt");
    const result = await listRtoOrders({
      userId,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      search: search as string,
      rtoPhase: rtoPhase as any,
      sort,
    });
    res.json(result);
  }),
);

router.get("/:id", requireAuth, requirePermission("orders.view"), [param("id").isUUID().withMessage("Invalid order ID")], validate, asyncHandler(handleGetOrderById));

export default router;
