// ── Webhooks ──

export interface Webhook {
  id: string;
  userId: string;
  url: string;
  secret: string | null;
  events: string[];
  isActive: boolean;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListWebhooksResponse {
  success: boolean;
  webhooks: Webhook[];
}

export interface WebhookResponse {
  success: boolean;
  webhook: Webhook;
}

export interface CreateWebhookPayload {
  url: string;
  events: string[];
  description?: string;
}

export interface UpdateWebhookPayload {
  url?: string;
  events?: string[];
  isActive?: boolean;
  description?: string;
}

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  event: string;
  url: string;
  responseStatus: number | null;
  status: string;
  attempts: number;
  error: string | null;
  createdAt: string;
}

export interface ListDeliveriesResponse {
  success: boolean;
  deliveries: WebhookDelivery[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

// ── API key ──
// One key per account, issued by Searchcraft (admin). The seller can only view it.

export interface ApiKey {
  id: string;
  prefix: string;
  /** Full plaintext key so the seller can copy it. */
  key: string | null;
  maskedKey: string;
  isActive: boolean;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface MyApiKeyResponse {
  success: boolean;
  apiKey: ApiKey | null;
}

export interface ShopifyConnection {
  id: string;
  shopDomain: string;
  shopName: string | null;
  tokenLast4: string;
  scopes: string[];
  isActive: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface ShopifyConnectionResponse {
  success?: boolean;
  connection: ShopifyConnection | null;
}
