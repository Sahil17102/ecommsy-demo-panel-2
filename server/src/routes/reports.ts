import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { requirePermission } from "../middleware/requirePermission.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  handleGetReportFields,
  handleGenerateReport,
  handleGenerateSummaryReport,
  handleGetReportPreview,
} from "../controllers/reports.controller.js";
import {
  generateReportValidation,
  generateSummaryReportValidation,
  previewReportValidation,
} from "../validators/reports.validator.js";

const router = Router();

router.use(requireAuth, requirePermission("reports.view"));

router.get("/fields", asyncHandler(handleGetReportFields));

router.post(
  "/generate",
  generateReportValidation,
  validate,
  asyncHandler(handleGenerateReport),
);

router.post(
  "/summary",
  requireAuth,
  generateSummaryReportValidation,
  validate,
  asyncHandler(handleGenerateSummaryReport),
);

router.get(
  "/preview",
  previewReportValidation,
  validate,
  asyncHandler(handleGetReportPreview),
);

export default router;
