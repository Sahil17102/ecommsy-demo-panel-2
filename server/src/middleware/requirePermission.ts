import type { Request, Response, NextFunction } from "express";
import { getEffectivePermissionsForUser } from "../services/rbac.js";
import type { Permission } from "../config/permissions.js";
import logger from "../config/logger.js";

/**
 * Route guard that enforces one or more seller-panel permissions on the acting
 * user. Must run *after* `requireAuth` (relies on `req.actorId`/`req.userId`).
 *
 * - Account owners (actor === scope owner) always pass; they have every
 *   permission and are resolved without a per-request role lookup where
 *   possible.
 * - Team members must have *all* of the listed permissions.
 *
 * Data scoping is unchanged: controllers keep using `req.userId` (the owner id)
 * so a member operates within the owner's account.
 */
export function requirePermission(...required: Permission[]) {
  const label = required.join(",");
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const ownerId = req.userId;
    const actorId = req.actorId ?? req.userId;

    if (!ownerId || !actorId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    // Owner acting on their own account — full access, skip the lookup.
    if (actorId === ownerId) {
      next();
      return;
    }

    const permissions = await getEffectivePermissionsForUser(actorId);
    if (!permissions) {
      logger.warn(`[RBAC] actor ${actorId} not found while checking [${label}]`);
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    const granted = new Set<string>(permissions);
    const missing = required.filter((p) => !granted.has(p));
    if (missing.length > 0) {
      logger.warn(
        `[RBAC] actor ${actorId} denied ${req.method} ${req.path} — missing [${missing.join(",")}]`,
      );
      res.status(403).json({
        error: "You don't have permission to perform this action",
        missing,
      });
      return;
    }

    next();
  };
}
