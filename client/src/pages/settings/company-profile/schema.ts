import { z } from "zod";
import { regex } from "@/lib/constants";
import type { CompanyProfile } from "./types";

export const companyProfileSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required").max(80),
  lastName: z.string().trim().min(1, "Last name is required").max(80),
  businessName: z.string().trim().min(1, "Business name is required").max(160),
  website: z.string().url("Enter a valid URL").or(z.literal("")).optional(),
  supportEmail: z.string().email("Enter a valid email").or(z.literal("")),
  contactNumber: z.string().regex(regex.phone, "Enter a valid 10-digit phone number").or(z.literal("")),
  address: z.string().max(1000, "Address is too long"),
  pincode: z.string().regex(regex.pincode, "Enter a valid 6-digit pincode").or(z.literal("")),
  city: z.string().max(120, "City is too long"),
  state: z.string().max(120, "State is too long"),
});

export type CompanyProfileFormValues = z.infer<typeof companyProfileSchema>;

export function getDefaultValues(profile?: CompanyProfile): CompanyProfileFormValues {
  return {
    firstName: profile?.firstName ?? "",
    lastName: profile?.lastName ?? "",
    businessName: profile?.businessName ?? "",
    website: profile?.website ?? "",
    supportEmail: profile?.supportEmail ?? "",
    contactNumber: profile?.contactNumber ?? "",
    address: profile?.address ?? "",
    pincode: profile?.pincode ?? "",
    city: profile?.city ?? "",
    state: profile?.state ?? "",
  };
}
