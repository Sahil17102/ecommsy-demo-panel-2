import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { param } from "express-validator";
import { validate } from "../middleware/validate.js";
import {
  handleListWebhooks,
  handleCreateWebhook,
  handleUpdateWebhook,
  handleDeleteWebhook,
  handleListDeliveries,
} from "../controllers/webhook.controller.js";

const router = Router();

router.get("/", requireAuth, asyncHandler(handleListWebhooks));
router.post("/", requireAuth, asyncHandler(handleCreateWebhook));

router.patch(
  "/:id",
  requireAuth,
  [param("id").isUUID().withMessage("Invalid webhook ID")],
  validate,
  asyncHandler(handleUpdateWebhook),
);

router.delete(
  "/:id",
  requireAuth,
  [param("id").isUUID().withMessage("Invalid webhook ID")],
  validate,
  asyncHandler(handleDeleteWebhook),
);

router.get(
  "/:id/deliveries",
  requireAuth,
  [param("id").isUUID().withMessage("Invalid webhook ID")],
  validate,
  asyncHandler(handleListDeliveries),
);

export default router;
