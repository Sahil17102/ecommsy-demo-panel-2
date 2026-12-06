import { api } from "@/lib/api";
import type {
  ListStaffResponse,
  StaffDetailResponse,
  StaffAdmin,
  CreateStaffPayload,
  UpdateStaffPayload,
  ListPresetsResponse,
  RolePreset,
  CreatePresetPayload,
  UpdatePresetPayload,
  ListAuditLogsResponse,
} from "./types";

export const adminStaffApi = {
  list: async (params?: {
    search?: string;
    isActive?: "true" | "false";
    page?: number;
    limit?: number;
  }): Promise<ListStaffResponse> => {
    const { data } = await api.get("/staff", { params });
    return data as ListStaffResponse;
  },

  getById: async (id: string): Promise<StaffDetailResponse> => {
    const { data } = await api.get(`/staff/${id}`);
    return data as StaffDetailResponse;
  },

  create: async (payload: CreateStaffPayload): Promise<{ staff: StaffAdmin }> => {
    const { data } = await api.post("/staff", payload);
    return data as { staff: StaffAdmin };
  },

  update: async (id: string, payload: UpdateStaffPayload): Promise<{ staff: StaffAdmin }> => {
    const { data } = await api.patch(`/staff/${id}`, payload);
    return data as { staff: StaffAdmin };
  },

  setAssignedSellers: async (
    id: string,
    sellerIds: string[],
  ): Promise<{ staff: StaffAdmin }> => {
    const { data } = await api.put(`/staff/${id}/assigned-sellers`, { sellerIds });
    return data as { staff: StaffAdmin };
  },

  setPermissions: async (
    id: string,
    permissions: string[],
    roleLabel?: string,
  ): Promise<{ staff: StaffAdmin }> => {
    const { data } = await api.put(`/staff/${id}/permissions`, { permissions, roleLabel });
    return data as { staff: StaffAdmin };
  },

  resetPassword: async (id: string): Promise<{ message: string; tempPassword: string }> => {
    const { data } = await api.post(`/staff/${id}/reset-password`);
    return data as { message: string; tempPassword: string };
  },

  activity: async (
    id: string,
    params?: { page?: number; limit?: number; action?: string; sellerId?: string },
  ): Promise<ListAuditLogsResponse> => {
    const { data } = await api.get(`/staff/${id}/activity`, { params });
    return data as ListAuditLogsResponse;
  },
};

export const rolePresetsApi = {
  list: async (): Promise<ListPresetsResponse> => {
    const { data } = await api.get("/role-presets");
    return data as ListPresetsResponse;
  },
  create: async (payload: CreatePresetPayload): Promise<{ preset: RolePreset }> => {
    const { data } = await api.post("/role-presets", payload);
    return data as { preset: RolePreset };
  },
  update: async (id: string, payload: UpdatePresetPayload): Promise<{ preset: RolePreset }> => {
    const { data } = await api.patch(`/role-presets/${id}`, payload);
    return data as { preset: RolePreset };
  },
  remove: async (id: string): Promise<{ message: string }> => {
    const { data } = await api.delete(`/role-presets/${id}`);
    return data as { message: string };
  },
};

export const auditLogsApi = {
  list: async (params?: {
    actorAdminId?: string;
    sellerId?: string;
    action?: string;
    targetType?: string;
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
  }): Promise<ListAuditLogsResponse> => {
    const { data } = await api.get("/audit-logs", { params });
    return data as ListAuditLogsResponse;
  },
  forSeller: async (
    sellerId: string,
    params?: { action?: string; page?: number; limit?: number },
  ): Promise<ListAuditLogsResponse> => {
    const { data } = await api.get(`/audit-logs/seller/${sellerId}`, { params });
    return data as ListAuditLogsResponse;
  },
};
