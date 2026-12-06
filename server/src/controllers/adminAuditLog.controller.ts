import type { Request, Response } from "express";
import { and, eq, gte, lte, desc, count, type SQL } from "drizzle-orm";
import { db } from "../config/db.js";
import { adminAuditLogs } from "../db/schema.js";

/**
 * Global admin audit log. Same `admin_audit_logs` table that powers the
 * per-staff activity tab, but unscoped — every admin action across the
 * platform, newest first. Superadmin-only (enforced at the route layer).
 *
 * Supported query filters: actorAdminId, sellerId, action, targetType,
 * from/to (ISO dates on createdAt), plus page/limit pagination.
 */
export async function handleListAuditLogs(req: Request, res: Response) {
  const page = Number(req.query.page) || 1;
  const limit = Math.min(200, Number(req.query.limit) || 50);
  const offset = (page - 1) * limit;

  const clauses: SQL[] = [];
  const q = req.query;
  if (typeof q.actorAdminId === "string" && q.actorAdminId) {
    clauses.push(eq(adminAuditLogs.actorAdminId, q.actorAdminId));
  }
  if (typeof q.sellerId === "string" && q.sellerId) {
    clauses.push(eq(adminAuditLogs.sellerId, q.sellerId));
  }
  if (typeof q.action === "string" && q.action) {
    clauses.push(eq(adminAuditLogs.action, q.action));
  }
  if (typeof q.targetType === "string" && q.targetType) {
    clauses.push(eq(adminAuditLogs.targetType, q.targetType));
  }
  if (typeof q.from === "string" && q.from) {
    const from = new Date(q.from);
    if (!Number.isNaN(from.getTime())) clauses.push(gte(adminAuditLogs.createdAt, from));
  }
  if (typeof q.to === "string" && q.to) {
    const to = new Date(q.to);
    if (!Number.isNaN(to.getTime())) clauses.push(lte(adminAuditLogs.createdAt, to));
  }

  const where = clauses.length ? and(...clauses) : undefined;

  const [rows, [{ value: total }]] = await Promise.all([
    db
      .select()
      .from(adminAuditLogs)
      .where(where)
      .orderBy(desc(adminAuditLogs.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(adminAuditLogs).where(where),
  ]);

  res.json({
    items: rows.map((r) => ({
      id: r.id,
      actorAdminId: r.actorAdminId,
      actorRole: r.actorRole,
      actorName: r.actorName,
      action: r.action,
      targetType: r.targetType,
      targetId: r.targetId,
      sellerId: r.sellerId,
      sellerName: r.sellerName,
      metadata: r.metadata ?? {},
      ipAddress: r.ipAddress ?? undefined,
      userAgent: r.userAgent ?? undefined,
      createdAt: r.createdAt.toISOString(),
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

/** Audit log filtered to actions taken against a single seller. */
export async function handleListSellerAuditLogs(req: Request, res: Response) {
  req.query.sellerId = req.params.sellerId;
  return handleListAuditLogs(req, res);
}
