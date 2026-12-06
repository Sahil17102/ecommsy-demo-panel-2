import { Router } from "express";
import { requireSuperadminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  handleListAuditLogs,
  handleListSellerAuditLogs,
} from "../controllers/adminAuditLog.controller.js";

const router = Router();

// Audit log is a superadmin-only oversight surface.
router.use(requireSuperadminAuth);
router.use(attachAdminScope);

router.get("/", asyncHandler(handleListAuditLogs));
router.get("/seller/:sellerId", asyncHandler(handleListSellerAuditLogs));

export default router;
