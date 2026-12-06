import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { prepaidCreditApi } from "./api";

export const PREPAID_CREDIT_KEY = ["prepaid-credit"] as const;

export function useCreditAccounts(params?: { search?: string; page?: number; limit?: number }) {
  return useQuery({
    queryKey: [...PREPAID_CREDIT_KEY, params],
    queryFn: () => prepaidCreditApi.list(params),
    placeholderData: keepPreviousData,
  });
}

export function useCreditAccount(userId?: string) {
  return useQuery({
    queryKey: [...PREPAID_CREDIT_KEY, "user", userId],
    queryFn: () => prepaidCreditApi.getByUser(userId!),
    enabled: !!userId,
  });
}

export function useSaveCreditAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, payload }: { userId: string; payload: Parameters<typeof prepaidCreditApi.save>[1] }) =>
      prepaidCreditApi.save(userId, payload),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: PREPAID_CREDIT_KEY });
      queryClient.invalidateQueries({ queryKey: [...PREPAID_CREDIT_KEY, "user", variables.userId] });
    },
  });
}

