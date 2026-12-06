import { Router } from "express";
import { requireSuperadminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import {
  handleListStaff,
  handleGetStaff,
  handleCreateStaff,
  handleUpdateStaff,
  handleSetAssignedSellers,
  handleSetPermissions,
  handleResetStaffPassword,
  handleStaffActivity,
} from "../controllers/adminStaff.controller.js";
import {
  listStaffValidation,
  staffIdValidation,
  createStaffValidation,
  updateStaffValidation,
  setAssignedSellersValidation,
  setPermissionsValidation,
  staffActivityValidation,
} from "../validators/adminStaff.validator.js";

const router = Router();

router.use(requireSuperadminAuth);
router.use(attachAdminScope);

router.get("/", listStaffValidation, validate, asyncHandler(handleListStaff));
router.post("/", createStaffValidation, validate, asyncHandler(handleCreateStaff));

router.get("/:id", staffIdValidation, validate, asyncHandler(handleGetStaff));
router.patch("/:id", updateStaffValidation, validate, asyncHandler(handleUpdateStaff));

router.put(
  "/:id/assigned-sellers",
  setAssignedSellersValidation,
  validate,
  asyncHandler(handleSetAssignedSellers),
);

router.put(
  "/:id/permissions",
  setPermissionsValidation,
  validate,
  asyncHandler(handleSetPermissions),
);

router.post(
  "/:id/reset-password",
  staffIdValidation,
  validate,
  asyncHandler(handleResetStaffPassword),
);

router.get(
  "/:id/activity",
  staffActivityValidation,
  validate,
  asyncHandler(handleStaffActivity),
);

export default router;
