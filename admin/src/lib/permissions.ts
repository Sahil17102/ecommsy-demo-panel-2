/**
 * Seller-panel team roles — mirror of `server/src/config/permissions.ts`
 * (roles only; the admin panel assigns/reflects a member's role but does not
 * edit the full permission matrix). Keep role names in sync with the server.
 */

export const TEAM_ROLES = ["owner", "manager", "staff", "finance", "viewer"] as const;
export type TeamMemberRole = (typeof TEAM_ROLES)[number];

export const ASSIGNABLE_TEAM_ROLES = TEAM_ROLES.filter((r) => r !== "owner") as Exclude<
  TeamMemberRole,
  "owner"
>[];

export const ROLE_LABELS: Record<TeamMemberRole, string> = {
  owner: "Owner",
  manager: "Manager",
  staff: "Staff",
  finance: "Finance",
  viewer: "Viewer",
};

export const ROLE_COLORS: Record<TeamMemberRole, string> = {
  owner: "gold",
  manager: "geekblue",
  staff: "blue",
  finance: "green",
  viewer: "default",
};
