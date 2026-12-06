import { Router, type Request, type Response } from "express";
import { eq } from "drizzle-orm";
import { body as validateBody } from "express-validator";
import { db } from "../config/db.js";
import { shopifyConnections } from "../db/schema.js";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import {
  connectShopify,
  importShopifyWebhookOrder,
  publicConnection,
  syncShopifyOrders,
  verifyShopifyWebhook,
} from "../services/shopify.js";

const router = Router();

router.get("/connection", requireAuth, asyncHandler(async (req: Request, res: Response) => {
  const connection = await db.query.shopifyConnections.findFirst({ where: eq(shopifyConnections.userId, req.userId!) });
  res.json({ connection: publicConnection(connection) });
}));

router.post(
  "/connection",
  requireAuth,
  [
    validateBody("shopDomain").isString().notEmpty(),
    validateBody("accessToken").isString().notEmpty(),
    validateBody("apiSecret").isString().notEmpty(),
  ],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const connection = await connectShopify(req.userId!, req.body);
    res.json({ success: true, connection });
  }),
);

router.post("/sync", requireAuth, asyncHandler(async (req: Request, res: Response) => {
  const result = await syncShopifyOrders(req.userId!);
  res.json({ success: true, ...result });
}));

router.delete("/connection", requireAuth, asyncHandler(async (req: Request, res: Response) => {
  await db.delete(shopifyConnections).where(eq(shopifyConnections.userId, req.userId!));
  res.json({ success: true });
}));

// Shopify calls this route directly. The signature is checked against the
// per-store custom-app secret before any payload is accepted.
router.post("/webhooks", asyncHandler(async (req: Request, res: Response) => {
  const domain = String(req.headers["x-shopify-shop-domain"] || "");
  const hmac = String(req.headers["x-shopify-hmac-sha256"] || "");
  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  if (!domain || !hmac || !rawBody) {
    res.status(401).json({ error: "Invalid Shopify webhook" });
    return;
  }
  const connection = await verifyShopifyWebhook(domain, hmac, rawBody);
  if (!connection) {
    res.status(401).json({ error: "Invalid Shopify webhook signature" });
    return;
  }
  const topic = String(req.headers["x-shopify-topic"] || "");
  if (topic === "orders/create" || topic === "orders/updated") {
    await importShopifyWebhookOrder(connection, req.body);
  }
  res.status(200).json({ ok: true });
}));

export default router;
