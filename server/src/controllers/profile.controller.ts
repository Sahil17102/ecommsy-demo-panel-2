import type { Request, Response } from "express";
import { eq } from "drizzle-orm";
import { db } from "../config/db.js";
import { users } from "../db/schema.js";
import logger from "../config/logger.js";

const TAG = "[ProfileController]";

const PROFILE_COLUMNS = {
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  businessName: true,
  website: true,
  supportEmail: true,
  contactNumber: true,
  address: true,
  pincode: true,
  city: true,
  state: true,
  plan: true,
} as const;

/**
 * GET /profile — Return the current user's company profile fields.
 */
export async function handleGetProfile(req: Request, res: Response) {
  const user = await db.query.users.findFirst({
    where: eq(users.id, req.userId!),
    columns: PROFILE_COLUMNS,
  });
  if (!user) {
    res.status(404).json({ success: false, error: "User not found" });
    return;
  }
  res.json({ success: true, profile: user });
}

/** Profile fields the owner may correct after registration/onboarding. */
const UPDATABLE_FIELDS = [
  "firstName",
  "lastName",
  "businessName",
  "website",
  "supportEmail",
  "contactNumber",
  "address",
  "pincode",
  "city",
  "state",
] as const;

const REQUIRED_TEXT_FIELDS = new Set(["firstName", "lastName", "businessName"]);
const MAX_LENGTHS: Record<(typeof UPDATABLE_FIELDS)[number], number> = {
  firstName: 80,
  lastName: 80,
  businessName: 160,
  website: 500,
  supportEmail: 255,
  contactNumber: 32,
  address: 1000,
  pincode: 16,
  city: 120,
  state: 120,
};

/**
 * PUT /profile — Update the current user's company profile.
 * Login email/phone and plan remain read-only; changing those requires their
 * dedicated verified flows. Team members cannot alter the owner's identity.
 */
export async function handleUpdateProfile(req: Request, res: Response) {
  if (req.actorId && req.actorId !== req.userId) {
    res.status(403).json({ success: false, error: "Only the account owner can edit the company profile" });
    return;
  }

  const updates: Record<string, string | Date> = {};

  for (const field of UPDATABLE_FIELDS) {
    if (req.body[field] !== undefined) {
      if (typeof req.body[field] !== "string") {
        res.status(400).json({ success: false, error: `${field} must be text` });
        return;
      }
      const value = req.body[field].trim();
      if (REQUIRED_TEXT_FIELDS.has(field) && !value) {
        res.status(400).json({ success: false, error: `${field} is required` });
        return;
      }
      if (value.length > MAX_LENGTHS[field]) {
        res.status(400).json({ success: false, error: `${field} is too long` });
        return;
      }
      updates[field] = value;
    }
  }

  if (typeof updates.supportEmail === "string" && updates.supportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(updates.supportEmail)) {
    res.status(400).json({ success: false, error: "Enter a valid support email" });
    return;
  }
  if (typeof updates.contactNumber === "string" && updates.contactNumber && !/^\d{10}$/.test(updates.contactNumber)) {
    res.status(400).json({ success: false, error: "Enter a valid 10-digit contact number" });
    return;
  }
  if (typeof updates.pincode === "string" && updates.pincode && !/^\d{6}$/.test(updates.pincode)) {
    res.status(400).json({ success: false, error: "Enter a valid 6-digit pincode" });
    return;
  }

  if (Object.keys(updates).length === 0) {
    res.status(400).json({ success: false, error: "No valid fields to update" });
    return;
  }

  if (updates.firstName !== undefined || updates.lastName !== undefined) {
    const current = await db.query.users.findFirst({
      where: eq(users.id, req.userId!),
      columns: { firstName: true, lastName: true },
    });
    const firstName = String(updates.firstName ?? current?.firstName ?? "").trim();
    const lastName = String(updates.lastName ?? current?.lastName ?? "").trim();
    updates.name = `${firstName} ${lastName}`.trim();
  }

  const [updated] = await db
    .update(users)
    .set({ ...updates, updatedAt: new Date() })
    .where(eq(users.id, req.userId!))
    .returning();

  if (!updated) {
    res.status(404).json({ success: false, error: "User not found" });
    return;
  }

  const profile = await db.query.users.findFirst({
    where: eq(users.id, req.userId!),
    columns: PROFILE_COLUMNS,
  });

  logger.info(`${TAG} Profile updated — userId=${req.userId}`);
  res.json({ success: true, profile });
}
