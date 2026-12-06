import { Router, type Request, type Response } from "express";
import { and, desc, eq } from "drizzle-orm";
import { db } from "../config/db.js";
import { orders, trackingEvents } from "../db/schema.js";
import { requireApiKey } from "../middleware/auth.js";
import { requireKyc } from "../middleware/requireKyc.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { param } from "express-validator";
import { createOrderValidation } from "../validators/order.validator.js";
import { availableCouriersValidation } from "../validators/courierAvailability.validator.js";
import { createAddressValidation } from "../validators/pickupAddress.validator.js";
import { handleCreateOrder, handleGetOrderById } from "../controllers/order.controller.js";
import { handleFetchAvailableCouriers } from "../controllers/courierAvailability.controller.js";
import {
  handleCreateAddress,
  handleListAddresses,
} from "../controllers/pickupAddress.controller.js";
import { cancelOrder } from "../services/orderCancellation.js";
import { hideProviderIdentity } from "../utils/providerPrivacy.js";

/**
 * Public, versioned API (v1) authenticated with issued API keys.
 * Reuses the same controllers/services the seller panel uses — API-key auth
 * simply resolves req.userId the same way JWT auth does.
 */
const router = Router();
router.use(hideProviderIdentity);

/** GET /api/v1 — Simple info / connectivity check (still key-guarded). */
router.get(
  "/",
  requireApiKey,
  (req: Request, res: Response) => {
    res.json({
      success: true,
      service: "searchcraft-public-api",
      version: "v1",
      authenticatedUserId: req.userId,
      endpoints: [
        "POST   /api/v1/pickup-addresses",
        "GET    /api/v1/pickup-addresses",
        "POST   /api/v1/orders",
        "GET    /api/v1/orders/:id",
        "POST   /api/v1/orders/:id/cancel",
        "GET    /api/v1/track/:awb",
        "POST   /api/v1/serviceability",
      ],
    });
  },
);

/** POST /api/v1/pickup-addresses — Create a pickup (warehouse) address. */
router.post(
  "/pickup-addresses",
  requireApiKey,
  createAddressValidation,
  validate,
  asyncHandler(handleCreateAddress),
);

/** GET /api/v1/pickup-addresses — List pickup addresses (for pickupAddressId). */
router.get(
  "/pickup-addresses",
  requireApiKey,
  asyncHandler(handleListAddresses),
);

/** POST /api/v1/orders — Create an order. */
router.post(
  "/orders",
  requireApiKey,
  requireKyc(),
  createOrderValidation,
  validate,
  asyncHandler(handleCreateOrder),
);

/** GET /api/v1/orders/:id — Fetch a single order by its Searchcraft order UUID. */
router.get(
  "/orders/:id",
  requireApiKey,
  [param("id").isUUID().withMessage("Invalid order ID")],
  validate,
  asyncHandler(handleGetOrderById),
);

/** POST /api/v1/orders/:id/cancel — Cancel an order. */
router.post(
  "/orders/:id/cancel",
  requireApiKey,
  [param("id").isUUID().withMessage("Invalid order ID")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const order = await cancelOrder(req.params.id, req.userId!, { reason: req.body?.reason });
    res.json({ success: true, message: "Order cancelled", order });
  }),
);

/** GET /api/v1/track/:awb — Track a shipment by its AWB / tracking number. */
router.get(
  "/track/:awb",
  requireApiKey,
  asyncHandler(async (req: Request, res: Response) => {
    const order = await db.query.orders.findFirst({
      where: and(eq(orders.awb, req.params.awb), eq(orders.userId, req.userId!)),
      columns: {
        id: true,
        orderId: true,
        awb: true,
        status: true,
        courierStatus: true,
        pickedUpAt: true,
        deliveredAt: true,
      },
    });

    if (!order) {
      res.status(404).json({ success: false, error: "No shipment found for that AWB" });
      return;
    }

    const events = await db
      .select({
        statusCode: trackingEvents.statusCode,
        statusText: trackingEvents.statusText,
        location: trackingEvents.location,
        remarks: trackingEvents.remarks,
        eventTimestamp: trackingEvents.eventTimestamp,
        createdAt: trackingEvents.createdAt,
      })
      .from(trackingEvents)
      .where(eq(trackingEvents.orderId, order.id))
      .orderBy(desc(trackingEvents.createdAt));

    res.json({ success: true, shipment: order, tracking: events });
  }),
);

/** POST /api/v1/serviceability — Rate / serviceability check for a lane. */
router.post(
  "/serviceability",
  requireApiKey,
  availableCouriersValidation,
  validate,
  asyncHandler(handleFetchAvailableCouriers),
);

export default router;
