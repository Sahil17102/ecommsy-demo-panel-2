export interface CreditAccount {
  id: string;
  userId: string;
  creditLimit: number;
  usedCredit: number;
  availableCredit: number;
  usagePercent: number;
  dueDate: string | null;
  statementFrequency: "weekly" | "monthly";
  statementDay: number;
  usageAlertPercent: number;
  allowedSettlementModes: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  user?: {
    id: string;
    email: string | null;
    name: string | null;
    businessName: string | null;
  };
}

export interface CreditAccountPayload {
  creditLimit: number;
  dueDate?: string | null;
  statementFrequency: "weekly" | "monthly";
  statementDay: number;
  usageAlertPercent: number;
  allowedSettlementModes: string[];
  isActive: boolean;
}

export interface CreditAccountsResponse {
  accounts: CreditAccount[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  stats: { assigned: number; totalLimit: number; totalUsed: number; totalAvailable: number };
}

