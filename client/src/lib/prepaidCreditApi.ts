import { api } from "./api";

export interface PrepaidCreditAccount {
  id: string;
  creditLimit: number;
  usedCredit: number;
  availableCredit: number;
  usagePercent: number;
  dueDate: string | null;
  statementFrequency: "weekly" | "monthly";
  statementDay: number;
  usageAlertPercent: number;
  isActive: boolean;
}

export const prepaidCreditApi = {
  getMine: async () => {
    const { data } = await api.get<{ account: PrepaidCreditAccount | null }>("/prepaid-credit/me");
    return data;
  },
};

