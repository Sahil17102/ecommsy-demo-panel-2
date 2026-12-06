import { db } from "../config/db.js";
import { adminRolePresets } from "../db/schema.js";
import { BUILT_IN_ADMIN_PRESETS } from "../config/adminPermissions.js";
import logger from "../config/logger.js";

/**
 * Seeds the 4 built-in admin role presets (View only / Customer Support /
 * Operations / Manager). Idempotent — upserts by name. Built-in presets are
 * always re-synced from the catalogue so changes to the permission set ship
 * automatically on the next deploy.
 */
export async function seedAdminRolePresets(): Promise<void> {
  try {
    for (const preset of BUILT_IN_ADMIN_PRESETS) {
      await db
        .insert(adminRolePresets)
        .values({
          name: preset.name,
          description: preset.description,
          permissions: preset.permissions,
          isBuiltIn: true,
          createdBy: null,
        })
        .onConflictDoUpdate({
          target: adminRolePresets.name,
          set: {
            description: preset.description,
            permissions: preset.permissions,
            isBuiltIn: true,
            updatedAt: new Date(),
          },
        });
    }
    logger.info(`[Seed] Synced ${BUILT_IN_ADMIN_PRESETS.length} built-in role presets`);
  } catch (err) {
    logger.error("[Seed] Failed to seed admin role presets", err);
  }
}
