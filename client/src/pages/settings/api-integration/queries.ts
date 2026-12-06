import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { STALE_TIME_5M } from "@/lib/constants";
import { webhookApi, apiKeyApi, shopifyApi } from "./api";
import type {
  CreateWebhookPayload,
  UpdateWebhookPayload,
} from "./types";

const WEBHOOKS_KEY = ["webhooks"] as const;
const API_KEYS_KEY = ["api-keys"] as const;
const SHOPIFY_KEY = ["shopify-connection"] as const;

// ── Webhooks ──

export function useWebhooks() {
  return useQuery({
    queryKey: WEBHOOKS_KEY,
    queryFn: webhookApi.list,
    staleTime: STALE_TIME_5M,
    select: (data) => data.webhooks,
  });
}

export function useCreateWebhook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateWebhookPayload) => webhookApi.create(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [...WEBHOOKS_KEY] });
    },
  });
}

export function useUpdateWebhook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateWebhookPayload }) =>
      webhookApi.update(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [...WEBHOOKS_KEY] });
    },
  });
}

export function useDeleteWebhook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => webhookApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [...WEBHOOKS_KEY] });
    },
  });
}

export function useWebhookDeliveries(id: string | null) {
  return useQuery({
    queryKey: [...WEBHOOKS_KEY, id, "deliveries"],
    queryFn: () => webhookApi.deliveries(id!),
    enabled: !!id,
    select: (data) => data.deliveries,
  });
}

// ── API key (view-only) ──

export function useMyApiKey() {
  return useQuery({
    queryKey: API_KEYS_KEY,
    queryFn: apiKeyApi.get,
    staleTime: STALE_TIME_5M,
    select: (data) => data.apiKey,
  });
}

export function useShopifyConnection() {
  return useQuery({ queryKey: SHOPIFY_KEY, queryFn: shopifyApi.get, select: (data) => data.connection });
}

export function useConnectShopify() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: shopifyApi.connect,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...SHOPIFY_KEY] }),
  });
}

export function useSyncShopify() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: shopifyApi.sync,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...SHOPIFY_KEY] }),
  });
}

export function useDisconnectShopify() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: shopifyApi.disconnect,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...SHOPIFY_KEY] }),
  });
}

/** The canonical list of webhook events the API can emit. */
export const WEBHOOK_EVENTS = [
  "order.created",
  "order.booked",
  "order.pickup_initiated",
  "order.shipped",
  "order.in_transit",
  "order.out_for_delivery",
  "order.delivered",
  "order.ndr",
  "order.rto_initiated",
  "order.rto_in_transit",
  "order.rto_delivered",
  "order.cancelled",
  "order.lost",
] as const;
