import { Router } from "express";
import { requireSuperadminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import {
  handleListRolePresets,
  handleCreateRolePreset,
  handleUpdateRolePreset,
  handleDeleteRolePreset,
} from "../controllers/adminRolePreset.controller.js";
import {
  presetIdValidation,
  createPresetValidation,
  updatePresetValidation,
} from "../validators/adminRolePreset.validator.js";

const router = Router();

router.use(requireSuperadminAuth);
router.use(attachAdminScope);

router.get("/", asyncHandler(handleListRolePresets));
router.post("/", createPresetValidation, validate, asyncHandler(handleCreateRolePreset));
router.patch("/:id", updatePresetValidation, validate, asyncHandler(handleUpdateRolePreset));
router.delete("/:id", presetIdValidation, validate, asyncHandler(handleDeleteRolePreset));

export default router;
