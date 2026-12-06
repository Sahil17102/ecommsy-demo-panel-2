import { Router } from "express";
import {
  handleCreateCourier,
  handleDeleteCourier,
  handleListCouriers,
  handleToggleCourier,
} from "../controllers/courier.controller.js";
import { requireSuperadminAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  courierIdValidation,
  createCourierValidation,
  listCouriersValidation,
} from "../validators/courier.validator.js";

const router = Router();

router.use(requireSuperadminAuth);

router.get("/", listCouriersValidation, validate, asyncHandler(handleListCouriers));
router.post("/", createCourierValidation, validate, asyncHandler(handleCreateCourier));
router.delete("/:id", courierIdValidation, validate, asyncHandler(handleDeleteCourier));
router.patch("/:id/toggle", courierIdValidation, validate, asyncHandler(handleToggleCourier));

export default router;
