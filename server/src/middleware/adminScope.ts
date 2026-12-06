import type { Request, Response, NextFunction } from "express";
import { eq, inArray } from "drizzle-orm";
import { db } from "../config/db.js";
import { users } from "../db/schema.js";
import { UserRole } from "../models/User.js";
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";

/**
 * Scoping context for admin/superadmin requests.
 *
 * Mounted by `attachAdminScope` after `requireAdminAuth`/`requireSuperadminAuth`.
 * Admin controllers that list or mutate seller-scoped data should consult this
 * object — `scopedSellerIds` for queries (use with Drizzle `inArray`),
 * `assertCanAccessSeller()` for detail mutations, `requirePermission()` for
 * action gates.
 *
 * Superadmins bypass every check (`isSuperadmin === true`, `scopedSellerIds`
 * is empty, every `has()` returns `true`).
 */
export interface AdminScope {
  adminId: string;
  adminName: string;
  role: "admin" | "superadmin";
  isSuperadmin: boolean;
  /** Raw assignment list (owner sellers only) — empty for superadmin. */
  assignedSellerIds: string[];
  /**
   * Expanded list including team members of assigned sellers. This is what
   * seller-scoped queries should filter against, so resources stamped with a
   * team-member userId stay visible. Empty for superadmin (use `isSuperadmin`
   * to skip filtering).
   */
  scopedSellerIds: string[];
  permissions: Set<string>;
  /** Permission check — always true for superadmin. */
  has(permission: string): boolean;
  /** Throws 403 if the staff admin lacks the permission. No-op for superadmin. */
  requirePermission(permission: string): void;
  /**
   * Returns the list of seller ids a staff admin may see, or `null` for a
   * superadmin (meaning "no filter"). Callers use it with `inArray`:
   *   const ids = req.adminScope.scopeIds();
   *   if (ids) query.where(inArray(orders.userId, ids.length ? ids : [""]));
   */
  scopeIds(): string[] | null;
  /** Throws 403 if the seller (or its owner) is outside scope. No-op for superadmin. */
  assertCanAccessSeller(sellerId: string): void;
}

function buildScope(opts: {
  adminId: string;
  adminName: string;
  role: "admin" | "superadmin";
  assignedSellerIds: string[];
  scopedSellerIds: string[];
  permissions: string[];
}): AdminScope {
  const isSuperadmin = opts.role === "superadmin";
  const permissions = new Set(opts.permissions);
  const scopedIdSet = new Set(opts.scopedSellerIds);

  return {
    adminId: opts.adminId,
    adminName: opts.adminName,
    role: opts.role,
    isSuperadmin,
    assignedSellerIds: opts.assignedSellerIds,
    scopedSellerIds: opts.scopedSellerIds,
    permissions,
    has(permission) {
      return isSuperadmin || permissions.has(permission);
    },
    requirePermission(permission) {
      if (isSuperadmin) return;
      if (!permissions.has(permission)) {
        throw new AppError(
          403,
          "You don't have permission to do this. Ask your administrator.",
        );
      }
    },
    scopeIds() {
      return isSuperadmin ? null : opts.scopedSellerIds;
    },
    assertCanAccessSeller(sellerId) {
      if (isSuperadmin) return;
      if (!scopedIdSet.has(sellerId)) {
        throw new AppError(403, "You don't have access to this seller's data.");
      }
    },
  };
}

/**
 * Loads the admin user and attaches `req.adminScope`. Must run AFTER an admin
 * auth guard. For staff admins, expands assigned sellers to include their team
 * members (sub-accounts) so resources stamped with a team-member userId remain
 * visible.
 */
export async function attachAdminScope(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const adminId = req.userId;
  if (!adminId) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  try {
    const admin = await db.query.users.findFirst({
      where: eq(users.id, adminId),
      columns: {
        id: true,
        role: true,
        name: true,
        firstName: true,
        lastName: true,
        email: true,
        assignedSellerIds: true,
        permissions: true,
        isActive: true,
      },
    });

    if (!admin) {
      logger.warn(`[AdminScope] Admin not found: ${adminId}`);
      res.status(401).json({ error: "Admin user not found" });
      return;
    }

    if (!admin.isActive) {
      logger.warn(`[AdminScope] Inactive admin attempted access: ${adminId}`);
      res.status(403).json({ error: "Your account has been deactivated." });
      return;
    }

    if (admin.role !== UserRole.ADMIN && admin.role !== UserRole.SUPERADMIN) {
      logger.warn(`[AdminScope] Non-admin role ${admin.role} on admin route for userId=${adminId}`);
      res.status(403).json({ error: "Access denied" });
      return;
    }

    const adminName =
      admin.name?.trim() ||
      [admin.firstName, admin.lastName].filter(Boolean).join(" ").trim() ||
      admin.email ||
      "Admin";

    const assignedSellerIds = admin.assignedSellerIds ?? [];
    let scopedSellerIds: string[] = [];

    if (admin.role === UserRole.ADMIN) {
      // Expand assigned owners → owners ∪ their team members
      if (assignedSellerIds.length > 0) {
        const teamMembers = await db.query.users.findMany({
          where: inArray(users.parentUserId, assignedSellerIds),
          columns: { id: true },
        });
        const merged = new Set<string>(assignedSellerIds);
        for (const tm of teamMembers) merged.add(tm.id);
        scopedSellerIds = Array.from(merged);
      }
    }

    req.adminScope = buildScope({
      adminId,
      adminName,
      role: admin.role as "admin" | "superadmin",
      assignedSellerIds,
      scopedSellerIds,
      permissions: admin.permissions ?? [],
    });

    next();
  } catch (err) {
    logger.error(`[AdminScope] Unexpected error for adminId=${adminId}`, err);
    res.status(500).json({ error: "Failed to load admin scope" });
  }
}
