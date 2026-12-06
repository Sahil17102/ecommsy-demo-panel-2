import type { Request, Response } from "express";
import { and, or, eq, ilike, inArray, isNull, desc, count } from "drizzle-orm";
import { db } from "../config/db.js";
import { users, adminAuditLogs } from "../db/schema.js";
import type { IUser } from "../models/User.js";
import { UserRole } from "../models/User.js";
import { hashPassword, generateAndSetTempPassword } from "../services/auth.js";
import { notifyAsync } from "../services/notificationService.js";
import { recordAudit } from "../utils/auditLog.js";
import { isValidAdminPermission } from "../config/adminPermissions.js";
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";

const TAG = "[AdminStaff]";

interface FormattedStaff {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  designation: string | null;
  roleLabel: string | null;
  isActive: boolean;
  lastLogin: string | null;
  assignedSellerIds: string[];
  permissions: string[];
  createdAt: string;
  updatedAt: string;
}

function formatStaff(user: IUser): FormattedStaff {
  return {
    id: user.id,
    name: user.name ?? null,
    email: user.email ?? null,
    phone: user.phone ?? null,
    designation: user.designation ?? null,
    roleLabel: user.roleLabel ?? null,
    isActive: user.isActive,
    lastLogin: user.lastLogin ? user.lastLogin.toISOString() : null,
    assignedSellerIds: user.assignedSellerIds ?? [],
    permissions: user.permissions ?? [],
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

/** Loads a staff admin by id, throwing 404 if missing or not a staff admin. */
async function loadStaff(id: string): Promise<IUser> {
  const staff = await db.query.users.findFirst({
    where: and(eq(users.id, id), eq(users.role, UserRole.ADMIN)),
  });
  if (!staff) {
    throw new AppError(404, "Team member not found");
  }
  return staff;
}

function validateAndFilterPermissions(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  for (const p of input) {
    if (typeof p === "string" && isValidAdminPermission(p)) seen.add(p);
  }
  return Array.from(seen);
}

/**
 * Confirms every id is a real top-level seller (role:user, no parentUserId).
 * Throws 400 if any id doesn't match.
 */
async function assertValidSellerIds(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const [{ value: matched }] = await db
    .select({ value: count() })
    .from(users)
    .where(and(inArray(users.id, ids), eq(users.role, UserRole.USER), isNull(users.parentUserId)));
  if (matched !== ids.length) {
    throw new AppError(400, "One or more assigned sellers are invalid");
  }
}

async function resolveSellerNames(ids: string[]): Promise<string> {
  if (ids.length === 0) return "";
  const sellers = await db
    .select({ businessName: users.businessName, name: users.name, email: users.email })
    .from(users)
    .where(inArray(users.id, ids));
  const names = sellers.map((s) => s.businessName ?? s.name ?? s.email ?? "Seller");
  return names.slice(0, 5).join(", ") + (names.length > 5 ? `, +${names.length - 5} more` : "");
}

// ── List ──────────────────────────────────────────────────────────────

export async function handleListStaff(req: Request, res: Response) {
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
  const page = Number(req.query.page) || 1;
  const limit = Math.min(100, Number(req.query.limit) || 20);
  const offset = (page - 1) * limit;
  const isActive = req.query.isActive;

  const clauses = [eq(users.role, UserRole.ADMIN)];
  if (search) {
    const term = `%${search}%`;
    clauses.push(
      or(
        ilike(users.name, term),
        ilike(users.email, term),
        ilike(users.phone, term),
        ilike(users.designation, term),
      )!,
    );
  }
  if (isActive === "true") clauses.push(eq(users.isActive, true));
  if (isActive === "false") clauses.push(eq(users.isActive, false));

  const where = and(...clauses);

  const [staff, [{ value: total }]] = await Promise.all([
    db.select().from(users).where(where).orderBy(desc(users.createdAt)).limit(limit).offset(offset),
    db.select({ value: count() }).from(users).where(where),
  ]);

  res.json({
    items: staff.map((s) => formatStaff(s as IUser)),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

// ── Detail ────────────────────────────────────────────────────────────

export async function handleGetStaff(req: Request, res: Response) {
  const staff = await loadStaff(req.params.id);
  const assignedIds = staff.assignedSellerIds ?? [];
  const assignedSellers = assignedIds.length
    ? await db
        .select({
          id: users.id,
          name: users.name,
          businessName: users.businessName,
          email: users.email,
          phone: users.phone,
        })
        .from(users)
        .where(inArray(users.id, assignedIds))
    : [];

  res.json({
    staff: formatStaff(staff),
    assignedSellers: assignedSellers.map((s) => ({
      id: s.id,
      name: s.name ?? null,
      businessName: s.businessName ?? null,
      email: s.email ?? null,
      phone: s.phone ?? null,
    })),
  });
}

// ── Create ────────────────────────────────────────────────────────────

export async function handleCreateStaff(req: Request, res: Response) {
  const {
    name,
    email,
    phone,
    designation,
    password,
    assignedSellerIds = [],
    permissions = [],
    roleLabel,
  } = req.body as {
    name: string;
    email: string;
    phone?: string;
    designation?: string;
    password: string;
    assignedSellerIds?: string[];
    permissions?: string[];
    roleLabel?: string;
  };

  const emailLower = email.toLowerCase().trim();
  const phoneTrimmed = phone?.trim();

  // Reject if email or phone already exists
  const conflict = await db.query.users.findFirst({
    where: phoneTrimmed
      ? or(eq(users.email, emailLower), eq(users.phone, phoneTrimmed))
      : eq(users.email, emailLower),
    columns: { id: true },
  });
  if (conflict) {
    throw new AppError(409, "A user with that email or phone already exists");
  }

  await assertValidSellerIds(assignedSellerIds);

  const passwordHash = await hashPassword(password);
  const filteredPermissions = validateAndFilterPermissions(permissions);

  const [staff] = await db
    .insert(users)
    .values({
      name: name.trim(),
      email: emailLower,
      phone: phoneTrimmed ?? null,
      designation: designation?.trim() ?? null,
      roleLabel: roleLabel?.trim() ?? null,
      passwordHash,
      role: UserRole.ADMIN,
      isActive: true,
      isVerified: true,
      onboardingComplete: true,
      assignedSellerIds,
      permissions: filteredPermissions,
    })
    .returning();

  recordAudit(req, {
    action: "staff.create",
    targetType: "AdminStaff",
    targetId: staff.id,
    metadata: {
      email: staff.email,
      phone: staff.phone,
      assignedSellerCount: assignedSellerIds.length,
      permissionCount: filteredPermissions.length,
      roleLabel: staff.roleLabel,
    },
  });

  // Welcome email with the temp password
  notifyAsync({
    userId: staff.id,
    event: "staff.welcome",
    data: {
      email: staff.email,
      tempPassword: password,
      roleLabel: staff.roleLabel ?? "Team member",
    },
  });

  logger.info(`${TAG} Created staff admin ${staff.email} (${staff.id})`);
  res.status(201).json({ staff: formatStaff(staff) });
}

// ── Update profile (name, phone, designation, isActive) ──────────────

export async function handleUpdateStaff(req: Request, res: Response) {
  const staff = await loadStaff(req.params.id);
  const { name, phone, designation, isActive } = req.body as {
    name?: string;
    phone?: string;
    designation?: string;
    isActive?: boolean;
  };

  const before = {
    name: staff.name,
    phone: staff.phone,
    designation: staff.designation,
    isActive: staff.isActive,
  };

  const patch: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
  if (typeof name === "string") patch.name = name.trim();
  if (typeof phone === "string") patch.phone = phone.trim();
  if (typeof designation === "string") patch.designation = designation.trim();
  if (typeof isActive === "boolean") patch.isActive = isActive;

  const [updated] = await db
    .update(users)
    .set(patch)
    .where(eq(users.id, staff.id))
    .returning();

  recordAudit(req, {
    action: "staff.update",
    targetType: "AdminStaff",
    targetId: updated.id,
    metadata: {
      before,
      after: {
        name: updated.name,
        phone: updated.phone,
        designation: updated.designation,
        isActive: updated.isActive,
      },
    },
  });

  if (before.isActive && !updated.isActive) {
    notifyAsync({ userId: updated.id, event: "staff.deactivated" });
  }

  res.json({ staff: formatStaff(updated) });
}

// ── Replace assigned sellers ──────────────────────────────────────────

export async function handleSetAssignedSellers(req: Request, res: Response) {
  const staff = await loadStaff(req.params.id);
  const { sellerIds } = req.body as { sellerIds: string[] };
  const newIds = Array.from(new Set(sellerIds ?? []));

  await assertValidSellerIds(newIds);

  const oldIds = staff.assignedSellerIds ?? [];
  const oldSet = new Set(oldIds);
  const newSet = new Set(newIds);
  const added = newIds.filter((id) => !oldSet.has(id));
  const removed = oldIds.filter((id) => !newSet.has(id));

  const [updated] = await db
    .update(users)
    .set({ assignedSellerIds: newIds, updatedAt: new Date() })
    .where(eq(users.id, staff.id))
    .returning();

  recordAudit(req, {
    action: "staff.assign-sellers",
    targetType: "AdminStaff",
    targetId: updated.id,
    metadata: { added, removed, total: newIds.length },
  });

  if (added.length > 0) {
    notifyAsync({
      userId: updated.id,
      event: "staff.sellers_assigned",
      data: { count: added.length, sellerList: await resolveSellerNames(added) },
    });
  }
  if (removed.length > 0) {
    notifyAsync({
      userId: updated.id,
      event: "staff.sellers_unassigned",
      data: { count: removed.length, sellerList: await resolveSellerNames(removed) },
    });
  }

  res.json({ staff: formatStaff(updated) });
}

// ── Set permissions ───────────────────────────────────────────────────

export async function handleSetPermissions(req: Request, res: Response) {
  const staff = await loadStaff(req.params.id);
  const { permissions, roleLabel } = req.body as { permissions: string[]; roleLabel?: string };

  const before = {
    permissions: staff.permissions ?? [],
    roleLabel: staff.roleLabel,
  };

  const patch: Partial<typeof users.$inferInsert> = {
    permissions: validateAndFilterPermissions(permissions),
    updatedAt: new Date(),
  };
  if (typeof roleLabel === "string") patch.roleLabel = roleLabel.trim();

  const [updated] = await db
    .update(users)
    .set(patch)
    .where(eq(users.id, staff.id))
    .returning();

  recordAudit(req, {
    action: "staff.set-permissions",
    targetType: "AdminStaff",
    targetId: updated.id,
    metadata: {
      before,
      after: { permissions: updated.permissions ?? [], roleLabel: updated.roleLabel },
    },
  });

  notifyAsync({
    userId: updated.id,
    event: "staff.permissions_changed",
    data: {
      permissionCount: (updated.permissions ?? []).length,
      roleLabel: updated.roleLabel ?? "Team member",
    },
  });

  res.json({ staff: formatStaff(updated) });
}

// ── Reset password ────────────────────────────────────────────────────

export async function handleResetStaffPassword(req: Request, res: Response) {
  // Explicit superadmin guard before the staff loader so we can surface a
  // friendlier message instead of a generic 404.
  const target = await db.query.users.findFirst({
    where: eq(users.id, req.params.id),
    columns: { role: true },
  });
  if (target?.role === UserRole.SUPERADMIN) {
    throw new AppError(
      403,
      "Superadmin passwords cannot be reset from the admin panel. Please contact support.",
    );
  }

  const staff = await loadStaff(req.params.id);
  const tempPassword = await generateAndSetTempPassword(staff.id);

  recordAudit(req, {
    action: "staff.reset-password",
    targetType: "AdminStaff",
    targetId: staff.id,
    metadata: {},
  });

  notifyAsync({
    userId: staff.id,
    event: "staff.password_reset",
    data: { tempPassword },
  });

  res.json({ message: "Password reset. The team member has been emailed.", tempPassword });
}

// ── Activity log for a staff admin ────────────────────────────────────

export async function handleStaffActivity(req: Request, res: Response) {
  const staff = await loadStaff(req.params.id);
  const page = Number(req.query.page) || 1;
  const limit = Math.min(200, Number(req.query.limit) || 50);
  const offset = (page - 1) * limit;

  const clauses = [eq(adminAuditLogs.actorAdminId, staff.id)];
  if (typeof req.query.action === "string" && req.query.action) {
    clauses.push(eq(adminAuditLogs.action, req.query.action));
  }
  if (typeof req.query.sellerId === "string" && req.query.sellerId) {
    clauses.push(eq(adminAuditLogs.sellerId, req.query.sellerId));
  }
  const where = and(...clauses);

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
      createdAt: r.createdAt.toISOString(),
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}
