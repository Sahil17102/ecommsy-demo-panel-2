/**
 * Admin staff (team member) types — must match server response shapes from
 * `server/src/controllers/adminStaff.controller.ts` and
 * `server/src/controllers/adminRolePreset.controller.ts`.
 */

export interface StaffAdmin {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  designation: string | null;
  roleLabel: string | null;
  isActive: boolean;
  lastLogin: string | null;
  assignedSellerIds: string[];
  permissions: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AssignedSellerSummary {
  id: string;
  name: string | null;
  businessName: string | null;
  email: string | null;
  phone: string | null;
}

export interface ListStaffResponse {
  items: StaffAdmin[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface StaffDetailResponse {
  staff: StaffAdmin;
  assignedSellers: AssignedSellerSummary[];
}

export interface CreateStaffPayload {
  name: string;
  email: string;
  phone?: string;
  designation?: string;
  password: string;
  roleLabel?: string;
  assignedSellerIds?: string[];
  permissions?: string[];
}

export interface UpdateStaffPayload {
  name?: string;
  phone?: string;
  designation?: string;
  isActive?: boolean;
}

export interface RolePreset {
  id: string;
  name: string;
  description: string | null;
  permissions: string[];
  isBuiltIn: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListPresetsResponse {
  items: RolePreset[];
}

export interface CreatePresetPayload {
  name: string;
  description?: string;
  permissions: string[];
}

export interface UpdatePresetPayload {
  name?: string;
  description?: string;
  permissions?: string[];
}

// ── Audit log ──────────────────────────────────────────────────────────

export interface AuditLogEntry {
  id: string;
  actorAdminId: string;
  actorRole: "admin" | "superadmin";
  actorName: string;
  action: string;
  targetType: string;
  targetId: string;
  sellerId: string | null;
  sellerName: string | null;
  metadata: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
  createdAt: string;
}

export interface ListAuditLogsResponse {
  items: AuditLogEntry[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}
