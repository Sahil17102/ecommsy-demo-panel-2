import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAdminAuth, requireAuth } from "../middleware/auth.js";
import {
  handleGetCreditAccount,
  handleGetCreditTransactions,
  handleGetMyCredit,
  handleGetMyCreditTransactions,
  handleListCreditAccounts,
  handleSaveCreditAccount,
} from "../controllers/prepaidCredit.controller.js";

export const adminPrepaidCreditRouter = Router();
adminPrepaidCreditRouter.use(requireAdminAuth);
adminPrepaidCreditRouter.get("/", asyncHandler(handleListCreditAccounts));
adminPrepaidCreditRouter.get("/users/:userId", asyncHandler(handleGetCreditAccount));
adminPrepaidCreditRouter.put("/users/:userId", asyncHandler(handleSaveCreditAccount));
adminPrepaidCreditRouter.get("/users/:userId/transactions", asyncHandler(handleGetCreditTransactions));

export const customerPrepaidCreditRouter = Router();
customerPrepaidCreditRouter.use(requireAuth);
customerPrepaidCreditRouter.get("/me", asyncHandler(handleGetMyCredit));
customerPrepaidCreditRouter.get("/transactions", asyncHandler(handleGetMyCreditTransactions));

