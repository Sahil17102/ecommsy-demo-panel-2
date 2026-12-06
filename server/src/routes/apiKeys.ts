import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { handleGetMyApiKey } from "../controllers/apiKey.controller.js";

const router = Router();

// The seller can only VIEW their key — issuing/revoking is admin-only.
router.get("/", requireAuth, asyncHandler(handleGetMyApiKey));

export default router;
