import type { Request, Response } from "express";
import { and, eq, ne, asc, desc } from "drizzle-orm";
import { db } from "../config/db.js";
import { adminRolePresets } from "../db/schema.js";
import { isValidAdminPermission } from "../config/adminPermissions.js";
import { recordAudit } from "../utils/auditLog.js";
import { AppError } from "../utils/AppError.js";

type PresetRow = typeof adminRolePresets.$inferSelect;

function formatPreset(p: PresetRow) {
  return {
    id: p.id,
    name: p.name,
    description: p.description ?? null,
    permissions: p.permissions ?? [],
    isBuiltIn: p.isBuiltIn,
    createdBy: p.createdBy ?? null,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

function filterValidPermissions(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  for (const p of input) {
    if (typeof p === "string" && isValidAdminPermission(p)) seen.add(p);
  }
  return Array.from(seen);
}

// ── List ──────────────────────────────────────────────────────────────

export async function handleListRolePresets(_req: Request, res: Response) {
  // Built-ins first, then custom — alphabetical within each group
  const presets = await db
    .select()
    .from(adminRolePresets)
    .orderBy(desc(adminRolePresets.isBuiltIn), asc(adminRolePresets.name));
  res.json({ items: presets.map(formatPreset) });
}

// ── Create custom ─────────────────────────────────────────────────────

export async function handleCreateRolePreset(req: Request, res: Response) {
  const { name, description, permissions } = req.body as {
    name: string;
    description?: string;
    permissions: string[];
  };

  const trimmedName = name.trim();
  const conflict = await db.query.adminRolePresets.findFirst({
    where: eq(adminRolePresets.name, trimmedName),
    columns: { id: true },
  });
  if (conflict) throw new AppError(409, "A preset with that name already exists");

  const [preset] = await db
    .insert(adminRolePresets)
    .values({
      name: trimmedName,
      description: description?.trim() ?? null,
      permissions: filterValidPermissions(permissions),
      isBuiltIn: false,
      createdBy: req.userId ?? null,
    })
    .returning();

  recordAudit(req, {
    action: "presets.create",
    targetType: "RolePreset",
    targetId: preset.id,
    metadata: { name: preset.name, permissionCount: (preset.permissions ?? []).length },
  });

  res.status(201).json({ preset: formatPreset(preset) });
}

// ── Update custom ─────────────────────────────────────────────────────

export async function handleUpdateRolePreset(req: Request, res: Response) {
  const preset = await db.query.adminRolePresets.findFirst({
    where: eq(adminRolePresets.id, req.params.id),
  });
  if (!preset) throw new AppError(404, "Preset not found");
  if (preset.isBuiltIn) {
    throw new AppError(400, "Built-in presets cannot be edited");
  }

  const { name, description, permissions } = req.body as {
    name?: string;
    description?: string;
    permissions?: string[];
  };

  const before = {
    name: preset.name,
    description: preset.description,
    permissions: preset.permissions ?? [],
  };

  const patch: Partial<typeof adminRolePresets.$inferInsert> = { updatedAt: new Date() };

  if (typeof name === "string") {
    const trimmedName = name.trim();
    if (trimmedName !== preset.name) {
      const conflict = await db.query.adminRolePresets.findFirst({
        where: and(eq(adminRolePresets.name, trimmedName), ne(adminRolePresets.id, preset.id)),
        columns: { id: true },
      });
      if (conflict) throw new AppError(409, "A preset with that name already exists");
      patch.name = trimmedName;
    }
  }
  if (typeof description === "string") patch.description = description.trim();
  if (Array.isArray(permissions)) patch.permissions = filterValidPermissions(permissions);

  const [updated] = await db
    .update(adminRolePresets)
    .set(patch)
    .where(eq(adminRolePresets.id, preset.id))
    .returning();

  recordAudit(req, {
    action: "presets.update",
    targetType: "RolePreset",
    targetId: updated.id,
    metadata: {
      before,
      after: {
        name: updated.name,
        description: updated.description,
        permissions: updated.permissions ?? [],
      },
    },
  });

  res.json({ preset: formatPreset(updated) });
}

// ── Delete custom ─────────────────────────────────────────────────────

export async function handleDeleteRolePreset(req: Request, res: Response) {
  const preset = await db.query.adminRolePresets.findFirst({
    where: eq(adminRolePresets.id, req.params.id),
  });
  if (!preset) throw new AppError(404, "Preset not found");
  if (preset.isBuiltIn) {
    throw new AppError(400, "Built-in presets cannot be deleted");
  }

  await db.delete(adminRolePresets).where(eq(adminRolePresets.id, preset.id));

  recordAudit(req, {
    action: "presets.delete",
    targetType: "RolePreset",
    targetId: preset.id,
    metadata: { name: preset.name },
  });

  res.json({ message: "Preset deleted" });
}
