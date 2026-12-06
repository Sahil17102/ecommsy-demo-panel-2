import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { adminStaffApi, rolePresetsApi, auditLogsApi } from "./api";
import type {
  ListStaffResponse,
  StaffDetailResponse,
  CreateStaffPayload,
  UpdateStaffPayload,
  ListPresetsResponse,
  CreatePresetPayload,
  UpdatePresetPayload,
  ListAuditLogsResponse,
} from "./types";

export const STAFF_KEY = ["admin-staff"] as const;
export const PRESETS_KEY = ["admin-role-presets"] as const;
export const AUDIT_KEY = ["admin-audit-logs"] as const;

// ── Staff list / detail ────────────────────────────────────────────────

export function useStaffList(filters?: {
  search?: string;
  isActive?: "true" | "false";
  page?: number;
  limit?: number;
}) {
  return useQuery<ListStaffResponse>({
    queryKey: [...STAFF_KEY, filters],
    queryFn: () => adminStaffApi.list(filters),
  });
}

export function useStaffDetail(id: string) {
  return useQuery<StaffDetailResponse>({
    queryKey: [...STAFF_KEY, id],
    queryFn: () => adminStaffApi.getById(id),
    enabled: !!id,
  });
}

export function useCreateStaff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateStaffPayload) => adminStaffApi.create(payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: STAFF_KEY }),
  });
}

export function useUpdateStaff(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: UpdateStaffPayload) => adminStaffApi.update(id, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: STAFF_KEY });
    },
  });
}

export function useSetAssignedSellers(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sellerIds: string[]) => adminStaffApi.setAssignedSellers(id, sellerIds),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: STAFF_KEY });
    },
  });
}

export function useSetPermissions(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ permissions, roleLabel }: { permissions: string[]; roleLabel?: string }) =>
      adminStaffApi.setPermissions(id, permissions, roleLabel),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: STAFF_KEY });
    },
  });
}

export function useResetStaffPassword(id: string) {
  return useMutation({
    mutationFn: () => adminStaffApi.resetPassword(id),
  });
}

export function useStaffActivity(
  id: string,
  params?: { page?: number; limit?: number; action?: string; sellerId?: string },
) {
  return useQuery<ListAuditLogsResponse>({
    queryKey: [...STAFF_KEY, id, "activity", params],
    queryFn: () => adminStaffApi.activity(id, params),
    enabled: !!id,
  });
}

// ── Role presets ───────────────────────────────────────────────────────

export function useRolePresets() {
  return useQuery<ListPresetsResponse>({
    queryKey: PRESETS_KEY,
    queryFn: rolePresetsApi.list,
  });
}

export function useCreatePreset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreatePresetPayload) => rolePresetsApi.create(payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: PRESETS_KEY }),
  });
}

export function useUpdatePreset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdatePresetPayload }) =>
      rolePresetsApi.update(id, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: PRESETS_KEY }),
  });
}

export function useDeletePreset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => rolePresetsApi.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: PRESETS_KEY }),
  });
}

// ── Audit log (global) ─────────────────────────────────────────────────

export function useAuditLogs(filters?: {
  actorAdminId?: string;
  sellerId?: string;
  action?: string;
  targetType?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}) {
  return useQuery<ListAuditLogsResponse>({
    queryKey: [...AUDIT_KEY, filters],
    queryFn: () => auditLogsApi.list(filters),
  });
}
