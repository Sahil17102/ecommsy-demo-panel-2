import { eq } from "drizzle-orm";
import { db } from "../config/db.js";
import { users } from "../db/schema.js";
import { UserRole } from "../models/User.js";
import { hashPassword } from "../services/auth.js";
import logger from "../config/logger.js";

const ADMIN_EMAIL = process.env.BOOTSTRAP_ADMIN_EMAIL ?? "admin@searchcraftdigital.com";
const ADMIN_PASSWORD = process.env.BOOTSTRAP_ADMIN_PASSWORD ?? "Admin1511$";

/** Ensures the bootstrap superadmin exists and carries current branding. */
export async function seedAdminUser(): Promise<void> {
  try {
    const existing = await db.query.users.findFirst({
      where: eq(users.email, ADMIN_EMAIL),
    });

    if (existing) {
      await db.update(users)
        .set({
          role: existing.role === UserRole.ADMIN ? UserRole.SUPERADMIN : existing.role,
          firstName: "Searchcraft",
          lastName: "Admin",
          name: "Searchcraft Admin",
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.id));
      logger.info(`[Seed] Bootstrap admin branding synchronized: ${ADMIN_EMAIL}`);
      return;
    }

    const passwordHash = await hashPassword(ADMIN_PASSWORD);
    await db.insert(users).values({
      email: ADMIN_EMAIL,
      passwordHash,
      role: UserRole.SUPERADMIN,
      firstName: "Searchcraft",
      lastName: "Admin",
      name: "Searchcraft Admin",
      isVerified: true,
      isActive: true,
      onboardingComplete: true,
    });
    logger.info(`[Seed] Bootstrap superadmin created: ${ADMIN_EMAIL}`);
  } catch (err) {
    logger.error("[Seed] Failed to create bootstrap superadmin", err);
  }
}
