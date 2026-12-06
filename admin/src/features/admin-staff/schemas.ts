import { z } from "zod";

const PHONE_REGEX = /^[6-9]\d{9}$/;

export const DESIGNATION_OPTIONS = [
  "Account Manager",
  "Operations Manager",
  "Customer Support",
  "Finance / Accounting",
  "KYC Reviewer",
  "Logistics Coordinator",
  "Sales / Onboarding",
] as const;

export const createStaffSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  phone: z
    .string()
    .trim()
    .regex(PHONE_REGEX, "Phone must be a valid 10-digit number")
    .or(z.literal("")),
  designation: z.string().trim().max(80).or(z.literal("")),
  password: z.string().min(8, "Password must be at least 8 characters"),
  roleLabel: z.string().trim().max(80).or(z.literal("")),
  assignedSellerIds: z.array(z.string()),
  permissions: z.array(z.string()),
});

export type CreateStaffFormValues = z.infer<typeof createStaffSchema>;

export const updateStaffSchema = z.object({
  name: z.string().trim().min(1).max(100),
  phone: z
    .string()
    .trim()
    .regex(PHONE_REGEX, "Phone must be a valid 10-digit number")
    .or(z.literal("")),
  designation: z.string().trim().max(80).or(z.literal("")),
});

export type UpdateStaffFormValues = z.infer<typeof updateStaffSchema>;

export function getCreateStaffDefaults(): CreateStaffFormValues {
  return {
    name: "",
    email: "",
    phone: "",
    designation: "",
    password: "",
    roleLabel: "",
    assignedSellerIds: [],
    permissions: [],
  };
}

/** 12-char URL-safe random password — used by the "Generate" button. */
export function generateTempPassword(): string {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  let out = "";
  const arr = new Uint32Array(12);
  crypto.getRandomValues(arr);
  for (const n of arr) out += chars[n % chars.length];
  return out;
}

export const presetSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  description: z.string().trim().max(300).or(z.literal("")),
  permissions: z.array(z.string()),
});

export type PresetFormValues = z.infer<typeof presetSchema>;
