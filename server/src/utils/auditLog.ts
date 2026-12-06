import type { Request } from "express";
import { eq } from "drizzle-orm";
import { db } from "../config/db.js";
import { adminAuditLogs, users } from "../db/schema.js";
import logger from "../config/logger.js";

export const AUDIT_TARGET_TYPES = [
  "Order",
  "User",
  "Wallet",
  "WalletTransaction",
  "Kyc",
  "BankAccount",
  "Invoice",
  "CodRemittance",
  "SupportTicket",
  "AdminStaff",
  "RolePreset",
] as const;

export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

export interface RecordAuditInput {
  action: string; // permission key (e.g. "wallet.adjust") or "staff.*" / "presets.*"
  targetType: AuditTargetType;
  targetId: string;
  sellerId?: string | null;
  /** Optional override — defaults to looking up the seller name by `sellerId`. */
  sellerName?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Append a row to the admin audit log. Fire-and-forget — failures are logged
 * but never block the caller's response.
 *
 * Pass the request so the helper can pull actor info and IP/UA off it.
 * Routes must run `attachAdminScope` before calling this (it relies on
 * `req.adminScope`).
 */
export function recordAudit(req: Request, input: RecordAuditInput): void {
  const scope = req.adminScope;
  if (!scope) {
    logger.warn("[Audit] recordAudit called without req.adminScope — skipping");
    return;
  }

  const sellerId = input.sellerId ?? null;
  const explicitSellerName = input.sellerName;

  void (async () => {
    let sellerName = explicitSellerName ?? null;
    if (sellerId && explicitSellerName === undefined) {
      const seller = await db.query.users
        .findFirst({
          where: eq(users.id, sellerId),
          columns: { businessName: true, name: true, email: true },
        })
        .catch(() => null);
      sellerName = seller?.businessName ?? seller?.name ?? seller?.email ?? null;
    }

    try {
      await db.insert(adminAuditLogs).values({
        actorAdminId: scope.adminId,
        actorRole: scope.role,
        actorName: scope.adminName,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        sellerId,
        sellerName,
        metadata: input.metadata ?? {},
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"],
      });
    } catch (err) {
      logger.error(
        `[Audit] Failed to record ${input.action} target=${input.targetType}:${input.targetId}`,
        err,
      );
    }
  })();
}
