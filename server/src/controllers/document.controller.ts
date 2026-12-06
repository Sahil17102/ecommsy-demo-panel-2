import type { Request, Response } from "express";
import { and, eq } from "drizzle-orm";
import { db } from "../config/db.js";
import { orders } from "../db/schema.js";
import {
  getOrderLabel,
  getOrderInvoice,
  generateManifest,
  generateBulkLabels,
  generateBulkInvoices,
  labelsOnA4,
} from "../services/documents/index.js";

/**
 * GET /orders/:id/label — Download the shipping label for an order
 */
export async function handleGetLabel(req: Request, res: Response) {
  const order = await db.query.orders.findFirst({
    where: and(eq(orders.id, req.params.id), eq(orders.userId, req.userId!)),
  });
  if (!order) {
    res.status(404).json({ success: false, error: "Order not found" });
    return;
  }

  // ?force=1 bypasses cached label and regenerates fresh
  const orderForDocs = req.query.force === "1" && order.labelUrl
    ? { ...order, labelUrl: null }
    : order;

  const label = await getOrderLabel(orderForDocs as never);
  const format = req.query.format === "a4" ? "a4" : "thermal";
  const buffer = format === "a4" ? await labelsOnA4(label.buffer) : label.buffer;
  const contentType = label.contentType;

  res.set({
    "Content-Type": contentType,
    "Content-Disposition": `inline; filename="label-${order.awb}-${format}.pdf"`,
    "Content-Length": String(buffer.length),
  });
  res.send(buffer);
}

/**
 * GET /orders/:id/invoice — Download the invoice for an order
 *
 * NOTE: the Drizzle `orders` schema does not currently have an `invoiceUrl`
 * column (only `labelUrl` and `manifestUrl`). We pass the order through to
 * the document service which generates the invoice on the fly.
 */
export async function handleGetInvoice(req: Request, res: Response) {
  const order = await db.query.orders.findFirst({
    where: and(eq(orders.id, req.params.id), eq(orders.userId, req.userId!)),
  });
  if (!order) {
    res.status(404).json({ success: false, error: "Order not found" });
    return;
  }

  // ?force=1 bypasses the cached invoice (stashed under metadata.invoiceUrl) and regenerates fresh
  let orderForDocs = order;
  if (req.query.force === "1") {
    const { invoiceUrl: _omit, ...restMeta } = (order.metadata as Record<string, unknown> | null) ?? {};
    orderForDocs = { ...order, metadata: restMeta };
  }

  const { buffer, contentType } = await getOrderInvoice(orderForDocs as never);

  res.set({
    "Content-Type": contentType,
    "Content-Disposition": `inline; filename="invoice-${order.orderId}.pdf"`,
    "Content-Length": String(buffer.length),
  });
  res.send(buffer);
}

/** The `orderIds` array every bulk document endpoint takes. */
function readOrderIds(req: Request, res: Response): string[] | null {
  const { orderIds } = req.body;
  if (!Array.isArray(orderIds) || orderIds.length === 0) {
    res.status(400).json({ success: false, error: "orderIds array is required" });
    return null;
  }
  return orderIds as string[];
}

/**
 * POST /orders/manifest — Manifest PDF for the selected orders.
 *
 * One sheet per COURIER (each with its own manifest number, shipment table and
 * sign-off block), all of them in a single document — so this endpoint serves
 * both the single-order download and the bulk one. Downloading never marks the
 * orders as manifested; only the ship action does (see manifestService).
 */
export async function handleGenerateManifest(req: Request, res: Response) {
  const orderIds = readOrderIds(req, res);
  if (!orderIds) return;

  const { buffer, contentType } = await generateManifest(orderIds, req.userId!);

  res.set({
    "Content-Type": contentType,
    "Content-Disposition": `inline; filename="manifest-${Date.now()}.pdf"`,
    "Content-Length": String(buffer.length),
  });
  res.send(buffer);
}

/**
 * POST /orders/documents/labels — every selected order's label, one page each.
 *
 * Unbooked orders have no AWB and are skipped; their order numbers come back in
 * the `X-Skipped-Orders` header so the client can say so rather than silently
 * handing over a shorter stack.
 */
export async function handleBulkLabels(req: Request, res: Response) {
  const orderIds = readOrderIds(req, res);
  if (!orderIds) return;

  const labels = await generateBulkLabels(orderIds, req.userId!);
  const format = req.body.format === "a4" ? "a4" : "thermal";
  const buffer = format === "a4" ? await labelsOnA4(labels.buffer) : labels.buffer;
  const { contentType, count, skipped } = labels;

  res.set({
    "Content-Type": contentType,
    "Content-Disposition": `inline; filename="labels-${format}-${count}-${Date.now()}.pdf"`,
    "Content-Length": String(buffer.length),
    "X-Label-Count": String(count),
    "X-Skipped-Orders": skipped.join(","),
    // Both are custom headers — without this the browser can't read them.
    "Access-Control-Expose-Headers": "X-Label-Count, X-Skipped-Orders",
  });
  res.send(buffer);
}

/** POST /orders/documents/invoices — every selected order's invoice, one page each. */
export async function handleBulkInvoices(req: Request, res: Response) {
  const orderIds = readOrderIds(req, res);
  if (!orderIds) return;

  const { buffer, contentType, count } = await generateBulkInvoices(orderIds, req.userId!);

  res.set({
    "Content-Type": contentType,
    "Content-Disposition": `inline; filename="invoices-${count}-${Date.now()}.pdf"`,
    "Content-Length": String(buffer.length),
    "X-Invoice-Count": String(count),
    "Access-Control-Expose-Headers": "X-Invoice-Count",
  });
  res.send(buffer);
}
