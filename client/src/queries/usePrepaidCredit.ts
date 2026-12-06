import { useQuery } from "@tanstack/react-query";
import { prepaidCreditApi } from "@/lib/prepaidCreditApi";
import { STALE_TIME_5M } from "@/lib/constants";

export function usePrepaidCredit() {
  return useQuery({
    queryKey: ["prepaid-credit", "me"],
    queryFn: prepaidCreditApi.getMine,
    staleTime: STALE_TIME_5M,
  });
}

