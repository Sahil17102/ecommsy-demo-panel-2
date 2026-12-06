import type { Permission } from "@/lib/permissions";

export type TeamRole = "owner" | "manager" | "staff" | "finance" | "viewer";

export interface TeamMember {
  id: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  teamRole: TeamRole;
  /** Per-member override list, or null when the role default applies. */
  permissions: string[] | null;
  /** Resolved permissions the member actually has. */
  effectivePermissions: Permission[];
  parentUserId: string | null;
  isActive: boolean;
  lastLogin: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListTeamMembersResponse {
  members: TeamMember[];
}

export interface TeamMemberResponse {
  member: TeamMember;
}

export interface ResetPasswordResponse {
  message: string;
  tempPassword: string;
  resetBy: "owner" | "admin";
}

export interface CreateTeamMemberPayload {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  password: string;
  role: Exclude<TeamRole, "owner">;
  /** Optional override list; omit/null to use the role's default set. */
  permissions?: string[] | null;
}

export interface UpdateTeamMemberPayload {
  firstName?: string;
  lastName?: string;
  phone?: string;
  role?: Exclude<TeamRole, "owner">;
  permissions?: string[] | null;
}
