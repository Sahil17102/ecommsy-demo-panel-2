import { eq } from "drizzle-orm";
import { db } from "../config/db.js";
import { users } from "../db/schema.js";
import {
  resolveEffectivePermissions,
  type Permission,
} from "../config/permissions.js";

/**
 * Loads the acting user (owner or team member) and computes their effective
 * seller-panel permissions.
 *
 * Owners (`parentUserId === null`) get every permission. Team members get their
 * override list if present, otherwise the default set for their `teamRole`.
 *
 * Returns `null` if the user row can't be found.
 */
export async function getEffectivePermissionsForUser(
  actorId: string,
): Promise<Permission[] | null> {
  const actor = await db.query.users.findFirst({
    where: eq(users.id, actorId),
    columns: { id: true, parentUserId: true, teamRole: true, permissions: true },
  });
  if (!actor) return null;

  return resolveEffectivePermissions({
    isOwner: !actor.parentUserId,
    role: actor.teamRole,
    overrides: actor.permissions,
  });
}
