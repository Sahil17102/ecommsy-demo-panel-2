/**
 * Seller-panel RBAC model — mirror of the server's
 * `server/src/config/permissions.ts`. Keep the two in sync when adding or
 * removing permissions/roles.
 *
 * Used to render the team-member permission matrix and to gate seller-panel
 * UI (nav + actions) for the currently signed-in member.
 */

export interface PermissionDef {
  key: string;
  resource: string;
  label: string;
}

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

/** Permissions grouped by resource, preserving declaration order — for the matrix UI. */
export const PERMISSIONS_BY_RESOURCE: { resource: string; permissions: PermissionDef[] }[] =
  PERMISSIONS.reduce<{ resource: string; permissions: PermissionDef[] }[]>((groups, perm) => {
    const existing = groups.find((g) => g.resource === perm.resource);
    if (existing) existing.permissions.push(perm);
    else groups.push({ resource: perm.resource, permissions: [perm] });
    return groups;
  }, []);

/* ──────────────────────────── Roles ───────────────────────────── */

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

export const ROLE_DESCRIPTIONS: Record<Exclude<TeamMemberRole, "owner">, string> = {
  manager: "Full operational access; cannot manage the team roster.",
  staff: "Day-to-day fulfilment: orders, pickups, and operations.",
  finance: "Wallet, remittance, billing, and reports.",
  viewer: "Read-only access across the panel.",
};

const VIEW_ONLY: Permission[] = ALL_PERMISSIONS.filter((p) => p.endsWith(".view"));

export const ROLE_PERMISSIONS: Record<TeamMemberRole, Permission[]> = {
  owner: ALL_PERMISSIONS,
  manager: ALL_PERMISSIONS.filter((p) => p !== "team.manage"),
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
  finance: [
    "orders.view",
    "wallet.view",
    "wallet.recharge",
    "remittance.view",
    "billing.view",
    "reports.view",
    "support.view",
  ],
  viewer: VIEW_ONLY,
};

export interface EffectivePermissionInput {
  isOwner: boolean;
  role?: string | null;
  overrides?: string[] | null;
}

export function resolveEffectivePermissions(input: EffectivePermissionInput): Permission[] {
  if (input.isOwner) return ALL_PERMISSIONS;
  if (Array.isArray(input.overrides)) return input.overrides.filter(isValidPermission);
  const role = (input.role ?? "") as TeamMemberRole;
  return ROLE_PERMISSIONS[role] ?? ROLE_PERMISSIONS.viewer;
}

export function hasPermission(
  granted: readonly string[] | undefined | null,
  required: Permission,
): boolean {
  if (!granted) return false;
  return granted.includes(required);
}
