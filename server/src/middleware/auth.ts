import crypto from "crypto";
import type { Request, Response, NextFunction } from "express";
import { eq } from "drizzle-orm";
import { verifyAccessToken, AuthError } from "../services/auth.js";
import { UserRole } from "../models/User.js";
import { db } from "../config/db.js";
import { apiKeys } from "../db/schema.js";
import logger from "../config/logger.js";

/** Prefix that all issued public API keys carry. */
export const API_KEY_PREFIX = "sk_live_";

/** Hash a plaintext API key for constant-time lookup (never store plaintext). */
export function hashApiKey(plaintext: string): string {
  return crypto.createHash("sha256").update(plaintext).digest("hex");
}

/**
 * Extract a public API key from either the `X-API-KEY` header or a
 * `Authorization: Bearer sk_...` header.
 */
function extractApiKey(req: Request): string | undefined {
  const headerKey = req.headers["x-api-key"];
  if (typeof headerKey === "string" && headerKey.length > 0) return headerKey.trim();

  const auth = req.headers.authorization;
  if (auth?.startsWith("Bearer ")) {
    const token = auth.slice(7).trim();
    if (token.startsWith(API_KEY_PREFIX)) return token;
  }
  return undefined;
}

/**
 * Guard for the public (versioned) API. Authenticates via an issued API key
 * instead of a JWT. On success attaches req.userId / req.actorId and behaves
 * like a "user" role so existing controllers work unchanged.
 */
export async function requireApiKey(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const key = extractApiKey(req);
  if (!key) {
    res.status(401).json({
      success: false,
      error: "API key required. Send it via the X-API-KEY header or Authorization: Bearer sk_...",
    });
    return;
  }

  try {
    const keyHash = hashApiKey(key);
    const record = await db.query.apiKeys.findFirst({
      where: eq(apiKeys.keyHash, keyHash),
    });

    if (!record || !record.isActive || record.revokedAt) {
      logger.warn(`[ApiKeyAuth] Rejected key ${key.slice(0, 12)}… for ${req.method} ${req.path} ip=${req.ip}`);
      res.status(401).json({ success: false, error: "Invalid or revoked API key" });
      return;
    }

    req.userId = record.userId;
    req.actorId = record.userId;
    req.userRole = UserRole.USER;

    // Best-effort last-used stamp — never blocks the request.
    db.update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiKeys.id, record.id))
      .catch((err) => logger.warn(`[ApiKeyAuth] Failed to update lastUsedAt: ${(err as Error).message}`));

    next();
  } catch (err) {
    logger.error(`[ApiKeyAuth] Unexpected error verifying API key for ${req.path}`, err);
    res.status(500).json({ success: false, error: "Internal server error" });
  }
}

function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7);
  return undefined;
}

/**
 * Creates Express middleware that verifies the Bearer access token
 * and enforces one or more allowed roles. Attaches req.userId on success.
 */
function requireRoles(...allowed: UserRole[]) {
  const allowedSet = new Set<UserRole>(allowed);
  const label = allowed.join("|");
  return (req: Request, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);

    if (!token) {
      logger.warn(`[AuthMiddleware] No bearer token for ${req.method} ${req.path} (required role=${label}) ip=${req.ip}`);
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    try {
      const decoded = verifyAccessToken(token);

      if (!allowedSet.has(decoded.role)) {
        logger.warn(`[AuthMiddleware] Role mismatch: required=${label} got=${decoded.role} userId=${decoded.userId} path=${req.path}`);
        res.status(403).json({ error: "Insufficient permissions" });
        return;
      }

      req.userId = decoded.userId;
      req.actorId = decoded.actorId ?? decoded.userId;
      req.userRole = decoded.role;
      next();
    } catch (err) {
      if (err instanceof AuthError) {
        logger.warn(`[AuthMiddleware] Token auth failed for ${req.method} ${req.path}: ${err.message}`);
        res.status(err.status).json({ error: err.message });
        return;
      }
      logger.error(`[AuthMiddleware] Unexpected error verifying token for ${req.path}`, err);
      res.status(401).json({ error: "Invalid or expired token" });
    }
  };
}

/** Protects customer routes — requires role: "user" */
export const requireAuth = requireRoles(UserRole.USER);

/** Protects admin routes — accepts both admin and superadmin */
export const requireAdminAuth = requireRoles(UserRole.ADMIN, UserRole.SUPERADMIN);

/** Protects superadmin-only routes (staff management, role presets, global audit log) */
export const requireSuperadminAuth = requireRoles(UserRole.SUPERADMIN);

/**
 * Allows user, admin, or superadmin (e.g. rate calculator used by all panels).
 */
export const requireAnyAuth = requireRoles(
  UserRole.USER,
  UserRole.ADMIN,
  UserRole.SUPERADMIN,
);
