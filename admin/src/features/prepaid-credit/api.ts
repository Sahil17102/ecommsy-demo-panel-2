import { api } from "@/lib/api";
import type { CreditAccount, CreditAccountPayload, CreditAccountsResponse } from "./types";

export const prepaidCreditApi = {
  list: async (params?: { search?: string; page?: number; limit?: number }) => {
    const { data } = await api.get<CreditAccountsResponse>("/prepaid-credit", { params });
    return data;
  },
  getByUser: async (userId: string) => {
    const { data } = await api.get<{ account: CreditAccount | null }>(`/prepaid-credit/users/${userId}`);
    return data;
  },
  save: async (userId: string, payload: CreditAccountPayload) => {
    const { data } = await api.put<{ message: string; account: CreditAccount }>(
      `/prepaid-credit/users/${userId}`,
      payload,
    );
    return data;
  },
};

