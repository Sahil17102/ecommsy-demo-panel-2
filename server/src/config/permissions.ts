/**
 * RBAC single source of truth for the SELLER panel.
 *
 * A team member (a `users` row with `parentUserId` set) operates *within* the
 * owner's account. What they may do is governed by:
 *   1. a predefined `teamRole` (manager/staff/finance/viewer), which maps to a
 *      default permission set, and
 *   2. an optional per-member `permissions` override array on the user row.
 *      When the override is present it fully replaces the role's default set.
 *
 * The account owner (`parentUserId === null`) always has every permission and
 * is never gated by this module.
 *
 * A mirror of this file lives at `client/src/lib/permissions.ts` — keep the two
 * in sync when adding/removing permissions or roles.
 */

/* ────────────────────────── Permissions ───────────────────────── */

export interface PermissionDef {
  key: string;
  /** Resource group used to lay out the permission matrix in the UI. */
  resource: string;
  /** Human label for a single action within the resource. */
  label: string;
}

/**
 * Canonical, granular permission list grouped by resource/action.
 * Derived from the seller navigation + routes (orders, pickup, operations,
 * finance, reports, settings, team).
 */
export const PERMISSIONS = [
  // Orders
  { key: "orders.view", resource: "Orders", label: "View orders" },
  { key: "orders.create", resource: "Orders", label: "Create orders" },
  { key: "orders.manage", resource: "Orders", label: "Cancel / manifest orders" },

  // Pickup addresses
  { key: "pickup.view", resource: "Pickup Addresses", label: "View pickup addresses" },
  { key: "pickup.manage", resource: "Pickup Addresses", label: "Manage pickup addresses" },

  // Operations
  { key: "ndr.view", resource: "Operations", label: "View NDR" },
  { key: "ndr.manage", resource: "Operations", label: "Take NDR action" },
  { key: "rto.view", resource: "Operations", label: "View RTO" },

  // Finance
  { key: "wallet.view", resource: "Finance", label: "View wallet" },
  { key: "wallet.recharge", resource: "Finance", label: "Recharge wallet" },
  { key: "remittance.view", resource: "Finance", label: "View COD remittance" },
  { key: "billing.view", resource: "Finance", label: "View billing & invoices" },

  // Reports
  { key: "reports.view", resource: "Reports", label: "View & generate reports" },

  // Settings
  { key: "kyc.manage", resource: "Settings", label: "Manage KYC & bank details" },
  { key: "settings.manage", resource: "Settings", label: "Manage account settings" },
  { key: "support.view", resource: "Support", label: "View support tickets" },
  { key: "support.manage", resource: "Support", label: "Raise & reply to tickets" },

  // Team
  { key: "team.manage", resource: "Team", label: "Manage team members" },
] as const satisfies readonly PermissionDef[];

export type Permission = (typeof PERMISSIONS)[number]["key"];

export const ALL_PERMISSIONS: Permission[] = PERMISSIONS.map((p) => p.key);

const PERMISSION_SET = new Set<string>(ALL_PERMISSIONS);

export function isValidPermission(key: string): key is Permission {
  return PERMISSION_SET.has(key);
}

/* ──────────────────────────── Roles ───────────────────────────── */

/**
 * `owner` is the account holder (never stored on members). The remaining roles
 * are assignable to team members.
 */
export const TEAM_ROLES = ["owner", "manager", "staff", "finance", "viewer"] as const;
export type TeamMemberRole = (typeof TEAM_ROLES)[number];

/** Roles that can actually be assigned to a team member (owner excluded). */
export const ASSIGNABLE_TEAM_ROLES = TEAM_ROLES.filter((r) => r !== "owner") as Exclude<
  TeamMemberRole,
  "owner"
>[];

export function isAssignableTeamRole(role: string): role is Exclude<TeamMemberRole, "owner"> {
  return (ASSIGNABLE_TEAM_ROLES as string[]).includes(role);
}

const VIEW_ONLY: Permission[] = ALL_PERMISSIONS.filter((p) => p.endsWith(".view"));

/** Default permission set for each predefined role. */
export const ROLE_PERMISSIONS: Record<TeamMemberRole, Permission[]> = {
  owner: ALL_PERMISSIONS,
  // Manager: full operational control but cannot manage the team roster.
  manager: ALL_PERMISSIONS.filter((p) => p !== "team.manage"),
  // Staff: day-to-day fulfilment work, no finance/settings/team.
  staff: [
    "orders.view",
    "orders.create",
    "orders.manage",
    "pickup.view",
    "pickup.manage",
    "ndr.view",
    "ndr.manage",
    "rto.view",
    "reports.view",
    "support.view",
    "support.manage",
  ],
  // Finance: money-facing surfaces only.
  finance: [
    "orders.view",
    "wallet.view",
    "wallet.recharge",
    "remittance.view",
    "billing.view",
    "reports.view",
    "support.view",
  ],
  // Viewer: read-only across the board.
  viewer: VIEW_ONLY,
};

/* ─────────────────────── Effective resolution ─────────────────── */

export interface EffectivePermissionInput {
  /** True when the acting user is the account owner (no parentUserId). */
  isOwner: boolean;
  /** The member's stored teamRole (ignored for owners). */
  role?: string | null;
  /** Optional per-member override list (ignored for owners). */
  overrides?: string[] | null;
}

/**
 * Resolves the effective permission list for a user.
 * - Owner → every permission.
 * - Member with an override array → the (validated) override list.
 * - Member without override → the role's default set (falls back to viewer).
 */
export function resolveEffectivePermissions(input: EffectivePermissionInput): Permission[] {
  if (input.isOwner) return ALL_PERMISSIONS;

  if (Array.isArray(input.overrides)) {
    return input.overrides.filter(isValidPermission);
  }

  const role = (input.role ?? "") as TeamMemberRole;
  return ROLE_PERMISSIONS[role] ?? ROLE_PERMISSIONS.viewer;
}

export function hasPermission(
  granted: readonly string[] | Set<string>,
  required: Permission,
): boolean {
  const set = granted instanceof Set ? granted : new Set(granted);
  return set.has(required);
}
