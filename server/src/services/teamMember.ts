import { desc, eq, or } from "drizzle-orm";
import { db } from "../config/db.js";
import { users } from "../db/schema.js";
import type { IUser } from "../models/User.js";
import { UserRole } from "../models/User.js";
import {
  ASSIGNABLE_TEAM_ROLES,
  isAssignableTeamRole,
  isValidPermission,
  resolveEffectivePermissions,
  type Permission,
  type TeamMemberRole,
} from "../config/permissions.js";
import { AppError } from "../utils/AppError.js";
import { hashPassword } from "./auth.js";
import logger from "../config/logger.js";

export class TeamMemberError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "TeamMemberError";
  }
}

/** Default role for a newly created member when none is supplied. */
const DEFAULT_TEAM_ROLE: Exclude<TeamMemberRole, "owner"> = "staff";

export interface TeamMemberDto {
  id: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  teamRole: string;
  /** Explicit per-member override list, or null when the role default applies. */
  permissions: string[] | null;
  /** Resolved permissions the member actually has (role default or override). */
  effectivePermissions: Permission[];
  parentUserId: string | null;
  isActive: boolean;
  lastLogin: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function toDto(doc: IUser): TeamMemberDto {
  const role = doc.teamRole ?? DEFAULT_TEAM_ROLE;
  return {
    id: doc.id,
    name: doc.name ?? null,
    firstName: doc.firstName ?? null,
    lastName: doc.lastName ?? null,
    email: doc.email ?? null,
    phone: doc.phone ?? null,
    teamRole: role,
    permissions: doc.permissions ?? null,
    effectivePermissions: resolveEffectivePermissions({
      isOwner: !doc.parentUserId,
      role: doc.teamRole,
      overrides: doc.permissions,
    }),
    parentUserId: doc.parentUserId ?? null,
    isActive: doc.isActive ?? true,
    lastLogin: doc.lastLogin ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/**
 * Normalises an optional permission-override list. Returns:
 *  - `undefined` → caller passed nothing (leave the column untouched on update /
 *    fall back to the role default on create);
 *  - `null` → caller explicitly cleared overrides (use the role default);
 *  - `string[]` → validated, de-duplicated override list.
 */
function normalizePermissions(
  input: string[] | null | undefined,
): string[] | null | undefined {
  if (input === undefined) return undefined;
  if (input === null) return null;
  const cleaned = Array.from(new Set(input.filter(isValidPermission)));
  return cleaned;
}

function assertValidRole(role: string): asserts role is Exclude<TeamMemberRole, "owner"> {
  if (!isAssignableTeamRole(role)) {
    throw new TeamMemberError(
      400,
      `Invalid role. Allowed roles: ${ASSIGNABLE_TEAM_ROLES.join(", ")}`,
    );
  }
}

export interface CreateTeamMemberInput {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  password: string;
  role?: string;
  permissions?: string[] | null;
}

export interface UpdateTeamMemberInput {
  firstName?: string;
  lastName?: string;
  phone?: string | null;
  role?: string;
  permissions?: string[] | null;
}

/**
 * Lists all team members under the given owner. The owner is *not* included
 * in the result — only sub-accounts.
 */
export async function listTeamMembers(ownerId: string): Promise<TeamMemberDto[]> {
  const docs = await db
    .select()
    .from(users)
    .where(eq(users.parentUserId, ownerId))
    .orderBy(desc(users.createdAt));
  return docs.map(toDto);
}

/**
 * Creates a new team member under `ownerId`. The new user inherits role:user
 * and gets `parentUserId = ownerId`, `teamRole = "member"`.
 *
 * Throws 409 if the email/phone already belongs to another user.
 */
export async function createTeamMember(
  ownerId: string,
  input: CreateTeamMemberInput,
): Promise<TeamMemberDto> {
  // Verify the owner exists and is itself an owner (not a member)
  const owner = await db.query.users.findFirst({ where: eq(users.id, ownerId) });
  if (!owner) throw new TeamMemberError(404, "Owner account not found");
  if (owner.parentUserId) {
    throw new TeamMemberError(403, "Team members cannot create other team members");
  }

  const role = input.role ?? DEFAULT_TEAM_ROLE;
  assertValidRole(role);
  const permissions = normalizePermissions(input.permissions) ?? null;

  const email = input.email.toLowerCase().trim();
  const phone = input.phone?.trim();

  const conflictClause = phone
    ? or(eq(users.email, email), eq(users.phone, phone))
    : eq(users.email, email);

  const conflict = await db.query.users.findFirst({ where: conflictClause });
  if (conflict) {
    throw new TeamMemberError(409, "A user with that email or phone already exists");
  }

  const passwordHash = await hashPassword(input.password);

  const [member] = await db
    .insert(users)
    .values({
      email,
      phone: phone ?? null,
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      name: `${input.firstName.trim()} ${input.lastName.trim()}`.trim(),
      role: UserRole.USER,
      parentUserId: ownerId,
      teamRole: role,
      permissions,
      passwordHash,
      isVerified: true,
      onboardingComplete: true,
      isActive: true,
    })
    .returning();

  logger.info(`[TeamMember] Created member ${member.id} (role=${role}) under owner ${ownerId}`);
  return toDto(member);
}

/**
 * Updates a team member's profile fields, role, and/or permission overrides.
 * Caller must be the parent owner (or an admin acting on their behalf).
 */
export async function updateTeamMember(
  ownerId: string,
  memberId: string,
  input: UpdateTeamMemberInput,
): Promise<TeamMemberDto> {
  const member = await db.query.users.findFirst({ where: eq(users.id, memberId) });
  if (!member) throw new TeamMemberError(404, "Team member not found");
  if (!member.parentUserId || member.parentUserId !== ownerId) {
    throw new TeamMemberError(403, "This user is not a member of the specified team");
  }

  const patch: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };

  if (input.role !== undefined) {
    assertValidRole(input.role);
    patch.teamRole = input.role;
  }

  const permissions = normalizePermissions(input.permissions);
  if (permissions !== undefined) {
    patch.permissions = permissions;
  }

  if (input.firstName !== undefined) patch.firstName = input.firstName.trim();
  if (input.lastName !== undefined) patch.lastName = input.lastName.trim();
  if (input.firstName !== undefined || input.lastName !== undefined) {
    const first = input.firstName?.trim() ?? member.firstName ?? "";
    const last = input.lastName?.trim() ?? member.lastName ?? "";
    patch.name = `${first} ${last}`.trim() || member.name;
  }
  if (input.phone !== undefined) patch.phone = input.phone?.trim() || null;

  const [updated] = await db
    .update(users)
    .set(patch)
    .where(eq(users.id, member.id))
    .returning();

  logger.info(
    `[TeamMember] Updated member ${memberId} (role=${updated.teamRole}) for owner ${ownerId}`,
  );
  return toDto(updated);
}

/**
 * Removes a team member. Caller must be the parent owner (or an admin acting
 * on behalf of the owner).
 */
export async function deleteTeamMember(
  ownerId: string,
  memberId: string,
): Promise<void> {
  const member = await db.query.users.findFirst({ where: eq(users.id, memberId) });
  if (!member) throw new TeamMemberError(404, "Team member not found");

  if (!member.parentUserId || member.parentUserId !== ownerId) {
    throw new TeamMemberError(403, "This user is not a member of the specified team");
  }

  await db.delete(users).where(eq(users.id, member.id));
  logger.info(`[TeamMember] Deleted member ${memberId} from owner ${ownerId}`);
}

/**
 * Toggles the isActive flag on a team member. Returns the updated DTO.
 */
export async function toggleTeamMemberActive(
  ownerId: string,
  memberId: string,
): Promise<TeamMemberDto> {
  const member = await db.query.users.findFirst({ where: eq(users.id, memberId) });
  if (!member) throw new TeamMemberError(404, "Team member not found");

  if (!member.parentUserId || member.parentUserId !== ownerId) {
    throw new TeamMemberError(403, "This user is not a member of the specified team");
  }

  const newActive = !member.isActive;
  const [updated] = await db
    .update(users)
    .set({ isActive: newActive, updatedAt: new Date() })
    .where(eq(users.id, member.id))
    .returning();

  logger.info(
    `[TeamMember] Toggled member ${memberId} isActive → ${updated.isActive} (owner ${ownerId})`,
  );
  return toDto(updated);
}
