import crypto from "crypto";
import type { Request, Response } from "express";
import { and, desc, eq } from "drizzle-orm";
import { db } from "../config/db.js";
import { apiKeys } from "../db/schema.js";
import { API_KEY_PREFIX, hashApiKey } from "../middleware/auth.js";
import { encryptApiKey, decryptApiKey } from "../utils/apiKeyCrypto.js";

type ApiKeyRow = typeof apiKeys.$inferSelect;

/** Masked representation for display, e.g. "sk_live_a1b2c3d4••••••••". */
function maskedKey(row: ApiKeyRow): string {
  return `${row.prefix}${"•".repeat(8)}`;
}

/** The single active key for a user, if any. */
async function findActiveKey(userId: string): Promise<ApiKeyRow | undefined> {
  return db.query.apiKeys.findFirst({
    where: and(eq(apiKeys.userId, userId), eq(apiKeys.isActive, true)),
    orderBy: desc(apiKeys.createdAt),
  });
}

/**
 * Issue a fresh API key for a user. Deactivates any existing active key first
 * (one key per account), then generates + stores a new key (hash for lookups,
 * ciphertext for later recovery). Returns the plaintext once for the caller.
 */
export async function issueKeyForUser(
  userId: string,
  name?: string,
): Promise<{ plaintext: string; row: ApiKeyRow }> {
  // Deactivate any currently active key — one key per account.
  await db
    .update(apiKeys)
    .set({ isActive: false, revokedAt: new Date() })
    .where(and(eq(apiKeys.userId, userId), eq(apiKeys.isActive, true)));

  // sk_live_<48 hex chars>. The prefix (sk_live_ + first 8 chars) is stored for display.
  const random = crypto.randomBytes(24).toString("hex");
  const plaintext = `${API_KEY_PREFIX}${random}`;
  const prefix = plaintext.slice(0, API_KEY_PREFIX.length + 8);

  const [row] = await db
    .insert(apiKeys)
    .values({
      userId,
      name: name?.trim() || "Account API key",
      keyHash: hashApiKey(plaintext),
      keyEnc: encryptApiKey(plaintext),
      prefix,
    })
    .returning();

  return { plaintext, row };
}

/* ───────────────────────── Seller (view-only) ───────────────────────── */

/**
 * GET /api-keys — Return the seller's single active API key (full plaintext so
 * they can copy it), or null. The seller cannot create or revoke keys — keys
 * are issued by Searchcraft (admin).
 */
export async function handleGetMyApiKey(req: Request, res: Response) {
  const row = await findActiveKey(req.userId!);
  if (!row) {
    res.json({ success: true, apiKey: null });
    return;
  }

  res.json({
    success: true,
    apiKey: {
      id: row.id,
      prefix: row.prefix,
      key: decryptApiKey(row.keyEnc),
      maskedKey: maskedKey(row),
      isActive: row.isActive,
      lastUsedAt: row.lastUsedAt,
      createdAt: row.createdAt,
    },
  });
}

/* ───────────────────────── Admin (per-user) ───────────────────────── */

/**
 * GET /admin/users/:id/api-key — The target seller's single active key,
 * masked plus the recoverable full key, or null.
 */
export async function handleAdminGetUserApiKey(req: Request, res: Response) {
  const row = await findActiveKey(req.params.id);
  if (!row) {
    res.json({ success: true, apiKey: null });
    return;
  }

  res.json({
    success: true,
    apiKey: {
      id: row.id,
      prefix: row.prefix,
      key: decryptApiKey(row.keyEnc),
      maskedKey: maskedKey(row),
      isActive: row.isActive,
      lastUsedAt: row.lastUsedAt,
      createdAt: row.createdAt,
    },
  });
}

/**
 * POST /admin/users/:id/api-key — Issue (or regenerate) the seller's key.
 * Returns the plaintext once.
 */
export async function handleAdminIssueUserApiKey(req: Request, res: Response) {
  const { plaintext, row } = await issueKeyForUser(req.params.id, req.body?.name);

  res.status(201).json({
    success: true,
    apiKey: {
      id: row.id,
      prefix: row.prefix,
      // Plaintext returned once — the admin must copy/share it now.
      key: plaintext,
      maskedKey: maskedKey(row),
      isActive: row.isActive,
      lastUsedAt: row.lastUsedAt,
      createdAt: row.createdAt,
    },
  });
}

/**
 * DELETE /admin/users/:id/api-key — Revoke the seller's active key.
 */
export async function handleAdminRevokeUserApiKey(req: Request, res: Response) {
  const row = await findActiveKey(req.params.id);
  if (!row) {
    res.status(404).json({ success: false, error: "No active API key for this user" });
    return;
  }

  await db
    .update(apiKeys)
    .set({ isActive: false, revokedAt: new Date() })
    .where(eq(apiKeys.id, row.id));

  res.json({ success: true });
}
