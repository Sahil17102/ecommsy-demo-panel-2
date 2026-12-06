import type { Pagination } from "../service-providers/types";

export interface CourierListItem {
  id: string;
  name: string;
  serviceProvider: string;
  serviceProviderDisplayName: string;
  courierType: "delivery";
  businessType: string[];
  isEnabled: boolean;
  logo: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CourierStats {
  total: number;
  enabled: number;
  disabled: number;
  delivery: number;
}

export interface CreateCourierPayload {
  name: string;
  serviceProvider: string;
  /** Specific service_providers account row id this courier binds to. */
  serviceProviderId?: string;
  courierType: "delivery";
  businessType?: string[];
  isEnabled?: boolean;
  logo?: string | null;
}

export interface ListCouriersResponse {
  couriers: CourierListItem[];
  pagination: Pagination;
  stats: CourierStats;
}
