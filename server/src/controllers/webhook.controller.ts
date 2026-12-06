import crypto from "crypto";
import type { Request, Response } from "express";
import { and, desc, eq, count } from "drizzle-orm";
import { db } from "../config/db.js";
import { webhooks, webhookDeliveries } from "../db/schema.js";
import { WEBHOOK_EVENTS } from "../services/webhook.js";

/**
 * GET /webhooks — List user's webhooks
 */
export async function handleListWebhooks(req: Request, res: Response) {
  const list = await db
    .select()
    .from(webhooks)
    .where(eq(webhooks.userId, req.userId!))
    .orderBy(desc(webhooks.createdAt));

  res.json({ success: true, webhooks: list });
}

/**
 * POST /webhooks — Register a new webhook
 * Body: { url, events, description? }
 */
export async function handleCreateWebhook(req: Request, res: Response) {
  const { url, events, description } = req.body;

  if (!url || !Array.isArray(events) || events.length === 0) {
    res.status(400).json({ success: false, error: "url and events[] are required" });
    return;
  }

  const invalidEvents = events.filter((e: string) => !(WEBHOOK_EVENTS as readonly string[]).includes(e));
  if (invalidEvents.length > 0) {
    res.status(400).json({
      success: false,
      error: `Invalid events: ${invalidEvents.join(", ")}. Valid: ${WEBHOOK_EVENTS.join(", ")}`,
    });
    return;
  }

  // Generate a secret for HMAC signing
  const secret = crypto.randomBytes(32).toString("hex");

  const [webhook] = await db
    .insert(webhooks)
    .values({
      userId: req.userId!,
      url,
      secret,
      events,
      description,
    })
    .returning();

  res.status(201).json({ success: true, webhook });
}

/**
 * PATCH /webhooks/:id — Update a webhook
 * Body: { url?, events?, isActive?, description? }
 */
export async function handleUpdateWebhook(req: Request, res: Response) {
  const existing = await db.query.webhooks.findFirst({
    where: and(eq(webhooks.id, req.params.id), eq(webhooks.userId, req.userId!)),
  });
  if (!existing) {
    res.status(404).json({ success: false, error: "Webhook not found" });
    return;
  }

  const { url, events, isActive, description } = req.body;

  const patch: Record<string, unknown> = {};
  if (url !== undefined) patch.url = url;
  if (description !== undefined) patch.description = description;
  if (isActive !== undefined) patch.isActive = isActive;
  if (events !== undefined) {
    const invalidEvents = events.filter((e: string) => !(WEBHOOK_EVENTS as readonly string[]).includes(e));
    if (invalidEvents.length > 0) {
      res.status(400).json({ success: false, error: `Invalid events: ${invalidEvents.join(", ")}` });
      return;
    }
    patch.events = events;
  }
  patch.updatedAt = new Date();

  const [webhook] = await db
    .update(webhooks)
    .set(patch)
    .where(and(eq(webhooks.id, req.params.id), eq(webhooks.userId, req.userId!)))
    .returning();
  res.json({ success: true, webhook });
}

/**
 * DELETE /webhooks/:id — Delete a webhook
 */
export async function handleDeleteWebhook(req: Request, res: Response) {
  const result = await db
    .delete(webhooks)
    .where(and(eq(webhooks.id, req.params.id), eq(webhooks.userId, req.userId!)))
    .returning();
  if (result.length === 0) {
    res.status(404).json({ success: false, error: "Webhook not found" });
    return;
  }
  res.json({ success: true });
}

/**
 * GET /webhooks/:id/deliveries — List delivery logs for a webhook
 */
export async function handleListDeliveries(req: Request, res: Response) {
  const page = parseInt(req.query.page as string) || 1;
  const limit = parseInt(req.query.limit as string) || 20;
  const skip = (page - 1) * limit;

  const whereClause = and(
    eq(webhookDeliveries.webhookId, req.params.id),
    eq(webhookDeliveries.userId, req.userId!),
  );

  const [totalRow, deliveries] = await Promise.all([
    db.select({ value: count() }).from(webhookDeliveries).where(whereClause),
    db
      .select()
      .from(webhookDeliveries)
      .where(whereClause)
      .orderBy(desc(webhookDeliveries.createdAt))
      .offset(skip)
      .limit(limit),
  ]);

  const total = totalRow[0]?.value ?? 0;

  res.json({
    success: true,
    deliveries,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}
