import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { requirePermission } from "../middleware/requirePermission.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  createAddressValidation,
  updateAddressValidation,
  addressIdValidation,
} from "../validators/pickupAddress.validator.js";
import {
  handleListAddresses,
  handleGetAddress,
  handleCreateAddress,
  handleUpdateAddress,
  handleDeleteAddress,
  handleSetPrimary,
} from "../controllers/pickupAddress.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/", requirePermission("pickup.view"), asyncHandler(handleListAddresses));
router.get("/:id", requirePermission("pickup.view"), addressIdValidation, validate, asyncHandler(handleGetAddress));
router.post("/", requirePermission("pickup.manage"), createAddressValidation, validate, asyncHandler(handleCreateAddress));
router.put("/:id", requirePermission("pickup.manage"), updateAddressValidation, validate, asyncHandler(handleUpdateAddress));
router.delete("/:id", requirePermission("pickup.manage"), addressIdValidation, validate, asyncHandler(handleDeleteAddress));
router.patch("/:id/primary", requirePermission("pickup.manage"), addressIdValidation, validate, asyncHandler(handleSetPrimary));

export default router;
