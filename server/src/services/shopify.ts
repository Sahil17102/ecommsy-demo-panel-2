import crypto from "crypto";
import axios from "axios";
import { and, eq } from "drizzle-orm";
import { db } from "../config/db.js";
import { orders, pickupAddresses, shopifyConnections, shopifyOrderLinks } from "../db/schema.js";
import { saveDraftOrder, type DraftOrderInput } from "./orderCreation.js";
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";

const TAG = "[Shopify]";
export const SHOPIFY_API_VERSION = process.env.SHOPIFY_API_VERSION || "2026-10";
const REQUIRED_READ_SCOPE = "read_orders";
const FULFILLMENT_SCOPES = new Set([
  "write_fulfillments",
  "write_assigned_fulfillment_orders",
  "write_merchant_managed_fulfillment_orders",
  "write_third_party_fulfillment_orders",
]);

type Connection = typeof shopifyConnections.$inferSelect;
type Json = Record<string, any>;

export function normalizeShopDomain(value: string): string {
  const raw = value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const domain = raw.endsWith(".myshopify.com") ? raw : `${raw}.myshopify.com`;
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(domain)) {
    throw new AppError(400, "Enter a valid Shopify store domain (for example, your-store.myshopify.com)");
  }
  return domain;
}

function encryptionKey(): Buffer {
  const secret = process.env.SHOPIFY_CREDENTIALS_KEY || process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new AppError(500, "SHOPIFY_CREDENTIALS_KEY must be configured with at least 32 characters");
  }
  return crypto.createHash("sha256").update(secret).digest();
}

export function encryptCredential(value: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptCredential(value: string): string {
  const [version, iv, tag, encrypted] = value.split(".");
  if (version !== "v1" || !iv || !tag || !encrypted) throw new Error("Unsupported encrypted credential");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
}

async function graphql<T = Json>(domain: string, token: string, query: string, variables: Json = {}): Promise<T> {
  try {
    const { data } = await axios.post(
      `https://${domain}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
      { query, variables },
      { headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" }, timeout: 20_000 },
    );
    if (data.errors?.length) throw new Error(data.errors.map((e: Json) => e.message).join("; "));
    return data.data as T;
  } catch (error) {
    if (axios.isAxiosError(error)) {
      const detail = error.response?.data?.errors || error.response?.data?.error || error.message;
      throw new AppError(error.response?.status === 401 ? 401 : 502, `Shopify API error: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
    }
    throw error;
  }
}

const CONNECTION_QUERY = `query ConnectionCheck {
  shop { name myshopifyDomain }
  currentAppInstallation { accessScopes { handle } }
}`;

const SUBSCRIPTIONS_QUERY = `query ExistingWebhooks {
  webhookSubscriptions(first: 50) { nodes { id topic endpoint { ... on WebhookHttpEndpoint { callbackUrl } } } }
}`;

const CREATE_SUBSCRIPTION = `mutation CreateWebhook($topic: WebhookSubscriptionTopic!, $callbackUrl: URL!) {
  webhookSubscriptionCreate(topic: $topic, webhookSubscription: { callbackUrl: $callbackUrl, format: JSON }) {
    webhookSubscription { id topic }
    userErrors { field message }
  }
}`;

function webhookCallbackUrl(): string {
  return (process.env.SHOPIFY_WEBHOOK_URL || "https://searchcraft.tech/api/shopify/webhooks").replace(/\/$/, "");
}

async function ensureWebhooks(domain: string, token: string): Promise<Record<string, string>> {
  const topics = ["ORDERS_CREATE", "ORDERS_UPDATED", "ORDERS_CANCELLED"];
  const callbackUrl = webhookCallbackUrl();
  const existing = await graphql<{ webhookSubscriptions: { nodes: Array<{ id: string; topic: string; endpoint?: { callbackUrl?: string } }> } }>(
    domain, token, SUBSCRIPTIONS_QUERY,
  );
  const result: Record<string, string> = {};
  for (const topic of topics) {
    const found = existing.webhookSubscriptions.nodes.find((w) => w.topic === topic && w.endpoint?.callbackUrl === callbackUrl);
    if (found) {
      result[topic] = found.id;
      continue;
    }
    const created = await graphql<Json>(domain, token, CREATE_SUBSCRIPTION, { topic, callbackUrl });
    const payload = created.webhookSubscriptionCreate;
    if (payload.userErrors?.length) throw new AppError(400, `Could not register ${topic}: ${payload.userErrors.map((e: Json) => e.message).join("; ")}`);
    result[topic] = payload.webhookSubscription.id;
  }
  return result;
}

export function publicConnection(connection: Connection | undefined | null) {
  if (!connection) return null;
  return {
    id: connection.id,
    shopDomain: connection.shopDomain,
    shopName: connection.shopName,
    tokenLast4: connection.tokenLast4,
    scopes: connection.scopes,
    isActive: connection.isActive,
    lastSyncAt: connection.lastSyncAt,
    lastError: connection.lastError,
    createdAt: connection.createdAt,
  };
}

export async function connectShopify(userId: string, input: { shopDomain: string; accessToken: string; apiSecret: string }) {
  const domain = normalizeShopDomain(input.shopDomain);
  const token = input.accessToken.trim();
  const apiSecret = input.apiSecret.trim();
  if (!token || !apiSecret) throw new AppError(400, "Admin API access token and API secret key are required");

  const check = await graphql<{ shop: { name: string; myshopifyDomain: string }; currentAppInstallation: { accessScopes: Array<{ handle: string }> } }>(domain, token, CONNECTION_QUERY);
  const scopes = check.currentAppInstallation.accessScopes.map((s) => s.handle);
  const missing: string[] = [];
  if (!scopes.includes(REQUIRED_READ_SCOPE)) missing.push(REQUIRED_READ_SCOPE);
  if (!scopes.some((s) => FULFILLMENT_SCOPES.has(s))) missing.push("write_merchant_managed_fulfillment_orders");
  if (missing.length) throw new AppError(400, `The Shopify custom app is missing required scope(s): ${missing.join(", ")}`);

  const webhookIds = await ensureWebhooks(domain, token);
  const values = {
    shopDomain: domain,
    shopName: check.shop.name,
    accessTokenEncrypted: encryptCredential(token),
    apiSecretEncrypted: encryptCredential(apiSecret),
    tokenLast4: token.slice(-4),
    scopes,
    webhookIds,
    isActive: true,
    lastError: null,
    updatedAt: new Date(),
  };
  const existing = await db.query.shopifyConnections.findFirst({ where: eq(shopifyConnections.userId, userId) });
  const [connection] = existing
    ? await db.update(shopifyConnections).set(values).where(eq(shopifyConnections.id, existing.id)).returning()
    : await db.insert(shopifyConnections).values({ userId, ...values }).returning();
  return publicConnection(connection);
}

const ORDERS_QUERY = `query ImportOrders($after: String) {
  orders(first: 50, after: $after, query: "status:open fulfillment_status:unfulfilled", sortKey: CREATED_AT, reverse: true) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id name createdAt displayFinancialStatus email phone
      totalPriceSet { shopMoney { amount currencyCode } }
      customer { firstName lastName email phone }
      shippingAddress { name firstName lastName company address1 address2 city province country zip phone }
      lineItems(first: 100) { nodes { name sku quantity originalUnitPriceSet { shopMoney { amount } } } }
    }
  }
}`;

function draftFromShopify(userId: string, order: Json, pickupAddressId: string | undefined): DraftOrderInput {
  const address = order.shippingAddress || {};
  const customer = order.customer || {};
  const name = address.name || [customer.firstName, customer.lastName].filter(Boolean).join(" ") || "Shopify customer";
  const amount = Number(order.totalPriceSet?.shopMoney?.amount || 0);
  const isCod = String(order.displayFinancialStatus || "").toUpperCase() === "PENDING";
  return {
    userId,
    orderId: String(order.name || order.id).replace(/^#/, ""),
    orderType: "B2C",
    orderDate: order.createdAt,
    paymentType: isCod ? "cod" : "prepaid",
    buyerName: name,
    buyerPhone: address.phone || customer.phone || order.phone || "",
    buyerEmail: customer.email || order.email || undefined,
    address: address.address1 || "",
    address2: address.address2 || undefined,
    city: address.city || "",
    state: address.province || "",
    pincode: address.zip || "",
    weight: 500,
    length: 10,
    breadth: 10,
    height: 10,
    products: (order.lineItems?.nodes || []).map((item: Json) => ({
      name: item.name,
      sku: item.sku || undefined,
      quantity: Number(item.quantity || 1),
      unitPrice: Number(item.originalUnitPriceSet?.shopMoney?.amount || 0),
    })),
    orderAmount: amount,
    codAmount: isCod ? amount : 0,
    pickupAddressId,
  };
}

async function importOne(connection: Connection, order: Json, pickupAddressId?: string): Promise<"imported" | "skipped"> {
  const linked = await db.query.shopifyOrderLinks.findFirst({
    where: and(eq(shopifyOrderLinks.connectionId, connection.id), eq(shopifyOrderLinks.shopifyOrderGid, order.id)),
  });
  if (linked) return "skipped";
  const draft = await saveDraftOrder(draftFromShopify(connection.userId, order, pickupAddressId));
  await db.insert(shopifyOrderLinks).values({ connectionId: connection.id, orderId: draft.id, shopifyOrderGid: order.id });
  return "imported";
}

export async function syncShopifyOrders(userId: string) {
  const connection = await db.query.shopifyConnections.findFirst({ where: eq(shopifyConnections.userId, userId) });
  if (!connection?.isActive) throw new AppError(404, "No active Shopify connection");
  const token = decryptCredential(connection.accessTokenEncrypted);
  const pickup = await db.query.pickupAddresses.findFirst({
    where: and(eq(pickupAddresses.userId, userId), eq(pickupAddresses.isActive, true)),
    orderBy: (p, { desc }) => [desc(p.isPrimary), desc(p.createdAt)],
  });
  let after: string | null = null;
  let imported = 0;
  let skipped = 0;
  try {
    do {
      const result: { orders: { nodes: Json[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await graphql(connection.shopDomain, token, ORDERS_QUERY, { after });
      for (const order of result.orders.nodes) {
        try {
          (await importOne(connection, order, pickup?.id)) === "imported" ? imported++ : skipped++;
        } catch (error) {
          if ((error as Error).message.includes("already exists")) skipped++;
          else throw error;
        }
      }
      after = result.orders.pageInfo.hasNextPage ? result.orders.pageInfo.endCursor : null;
    } while (after);
    await db.update(shopifyConnections).set({ lastSyncAt: new Date(), lastError: null, updatedAt: new Date() }).where(eq(shopifyConnections.id, connection.id));
    return { imported, skipped };
  } catch (error) {
    await db.update(shopifyConnections).set({ lastError: (error as Error).message.slice(0, 1000), updatedAt: new Date() }).where(eq(shopifyConnections.id, connection.id));
    throw error;
  }
}

const FULFILLMENT_ORDERS_QUERY = `query FulfillmentOrders($id: ID!) {
  order(id: $id) { fulfillmentOrders(first: 20) { nodes { id status } } fulfillments { id status } }
}`;
const CREATE_FULFILLMENT = `mutation CreateFulfillment($fulfillment: FulfillmentInput!) {
  fulfillmentCreate(fulfillment: $fulfillment) { fulfillment { id } userErrors { field message } }
}`;
const UPDATE_TRACKING = `mutation UpdateTracking($id: ID!, $tracking: FulfillmentTrackingInput!) {
  fulfillmentTrackingInfoUpdate(fulfillmentId: $id, trackingInfoInput: $tracking, notifyCustomer: true) {
    fulfillment { id } userErrors { field message }
  }
}`;

export async function pushShopifyTracking(orderRowId: string): Promise<void> {
  const link = await db.query.shopifyOrderLinks.findFirst({ where: eq(shopifyOrderLinks.orderId, orderRowId) });
  if (!link) return;
  const [connection, order] = await Promise.all([
    db.query.shopifyConnections.findFirst({ where: eq(shopifyConnections.id, link.connectionId) }),
    db.query.orders.findFirst({ where: eq(orders.id, orderRowId) }),
  ]);
  if (!connection?.isActive || !order?.awb || link.lastPushedAwb === order.awb) return;
  const token = decryptCredential(connection.accessTokenEncrypted);
  const tracking = {
    number: order.awb,
    company: (order.metadata as Json | null)?.courierName || "Other",
    url: `${(process.env.PUBLIC_TRACKING_URL || "https://searchcraft.tech/track").replace(/\/$/, "")}/${encodeURIComponent(order.awb)}`,
  };
  let fulfillmentId = link.shopifyFulfillmentGid;
  if (fulfillmentId) {
    const updated = await graphql<Json>(connection.shopDomain, token, UPDATE_TRACKING, { id: fulfillmentId, tracking });
    const errors = updated.fulfillmentTrackingInfoUpdate.userErrors;
    if (errors?.length) throw new Error(errors.map((e: Json) => e.message).join("; "));
  } else {
    const result = await graphql<Json>(connection.shopDomain, token, FULFILLMENT_ORDERS_QUERY, { id: link.shopifyOrderGid });
    const open = result.order?.fulfillmentOrders?.nodes?.filter((f: Json) => ["OPEN", "IN_PROGRESS"].includes(f.status)) || [];
    if (!open.length) return;
    const created = await graphql<Json>(connection.shopDomain, token, CREATE_FULFILLMENT, {
      fulfillment: { lineItemsByFulfillmentOrder: open.map((f: Json) => ({ fulfillmentOrderId: f.id })), notifyCustomer: true, trackingInfo: tracking },
    });
    const payload = created.fulfillmentCreate;
    if (payload.userErrors?.length) throw new Error(payload.userErrors.map((e: Json) => e.message).join("; "));
    fulfillmentId = payload.fulfillment.id;
  }
  await db.update(shopifyOrderLinks).set({ shopifyFulfillmentGid: fulfillmentId, lastPushedAwb: order.awb, updatedAt: new Date() }).where(eq(shopifyOrderLinks.id, link.id));
  logger.info(`${TAG} Pushed AWB ${order.awb} to ${connection.shopDomain}`);
}

export function queueShopifyTrackingPush(orderRowId: string): void {
  pushShopifyTracking(orderRowId).catch((error) => logger.error(`${TAG} Tracking push failed for ${orderRowId}: ${(error as Error).message}`));
}

export async function verifyShopifyWebhook(domain: string, hmac: string, rawBody: Buffer): Promise<Connection | null> {
  const connection = await db.query.shopifyConnections.findFirst({ where: eq(shopifyConnections.shopDomain, normalizeShopDomain(domain)) });
  if (!connection?.isActive) return null;
  const expected = crypto.createHmac("sha256", decryptCredential(connection.apiSecretEncrypted)).update(rawBody).digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(hmac || "");
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? connection : null;
}

export async function importShopifyWebhookOrder(connection: Connection, payload: Json): Promise<void> {
  const gid = payload.admin_graphql_api_id || `gid://shopify/Order/${payload.id}`;
  const shaped = {
    id: gid,
    name: payload.name,
    createdAt: payload.created_at,
    displayFinancialStatus: String(payload.financial_status || "").toUpperCase(),
    email: payload.email,
    phone: payload.phone,
    totalPriceSet: { shopMoney: { amount: payload.total_price, currencyCode: payload.currency } },
    customer: payload.customer ? { firstName: payload.customer.first_name, lastName: payload.customer.last_name, email: payload.customer.email, phone: payload.customer.phone } : null,
    shippingAddress: payload.shipping_address ? {
      name: payload.shipping_address.name, address1: payload.shipping_address.address1, address2: payload.shipping_address.address2,
      city: payload.shipping_address.city, province: payload.shipping_address.province, country: payload.shipping_address.country,
      zip: payload.shipping_address.zip, phone: payload.shipping_address.phone,
    } : null,
    lineItems: { nodes: (payload.line_items || []).map((i: Json) => ({ name: i.name, sku: i.sku, quantity: i.quantity, originalUnitPriceSet: { shopMoney: { amount: i.price } } })) },
  };
  const pickup = await db.query.pickupAddresses.findFirst({ where: and(eq(pickupAddresses.userId, connection.userId), eq(pickupAddresses.isActive, true)) });
  await importOne(connection, shaped, pickup?.id);
}
