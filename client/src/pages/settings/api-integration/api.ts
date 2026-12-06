import { api } from "@/lib/api";
import type {
  ListWebhooksResponse,
  WebhookResponse,
  CreateWebhookPayload,
  UpdateWebhookPayload,
  ListDeliveriesResponse,
  MyApiKeyResponse,
  ShopifyConnectionResponse,
} from "./types";

export const webhookApi = {
  list: async (): Promise<ListWebhooksResponse> => {
    const { data } = await api.get("/webhooks");
    return data;
  },

  create: async (payload: CreateWebhookPayload): Promise<WebhookResponse> => {
    const { data } = await api.post("/webhooks", payload);
    return data;
  },

  update: async (id: string, payload: UpdateWebhookPayload): Promise<WebhookResponse> => {
    const { data } = await api.patch(`/webhooks/${id}`, payload);
    return data;
  },

  remove: async (id: string): Promise<void> => {
    await api.delete(`/webhooks/${id}`);
  },

  deliveries: async (id: string): Promise<ListDeliveriesResponse> => {
    const { data } = await api.get(`/webhooks/${id}/deliveries`);
    return data;
  },
};

export const shopifyApi = {
  get: async (): Promise<ShopifyConnectionResponse> => (await api.get("/shopify/connection")).data,
  connect: async (payload: { shopDomain: string; accessToken: string; apiSecret: string }): Promise<ShopifyConnectionResponse> =>
    (await api.post("/shopify/connection", payload)).data,
  sync: async (): Promise<{ success: boolean; imported: number; skipped: number }> =>
    (await api.post("/shopify/sync")).data,
  disconnect: async (): Promise<void> => { await api.delete("/shopify/connection"); },
};

export const apiKeyApi = {
  // View-only — the account's single key is issued by Searchcraft (admin).
  get: async (): Promise<MyApiKeyResponse> => {
    const { data } = await api.get("/api-keys");
    return data;
  },
};
