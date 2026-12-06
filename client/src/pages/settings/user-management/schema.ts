import { z } from "zod";
import { regex } from "@/lib/constants";
import { ASSIGNABLE_TEAM_ROLES } from "@/lib/permissions";

export const createTeamMemberSchema = z.object({
  firstName: z.string().min(1, "First name is required").trim(),
  lastName: z.string().min(1, "Last name is required").trim(),
  email: z.string().email("Valid email is required").trim().toLowerCase(),
  phone: z
    .string()
    .trim()
    .optional()
    .or(z.literal(""))
    .refine((v) => !v || regex.phone.test(v), "Enter a valid 10-digit phone"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  role: z.enum(ASSIGNABLE_TEAM_ROLES as unknown as [string, ...string[]]),
  /** null = use the role's default permission set; array = explicit override. */
  permissions: z.array(z.string()).nullable(),
});

export type CreateTeamMemberFormValues = z.infer<typeof createTeamMemberSchema>;

export const defaultCreateTeamMemberValues: CreateTeamMemberFormValues = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  password: "",
  role: "staff",
  permissions: null,
};
