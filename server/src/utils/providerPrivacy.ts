import type { NextFunction, Request, Response } from "express";

/** Internal integration details that must never cross a seller/public API boundary. */
const PRIVATE_PROVIDER_KEYS = new Set([
  "serviceProvider",
  "serviceProviderId",
  "serviceProviderDisplayName",
  "service_provider",
  "service_provider_id",
  "service_provider_display_name",
  "providerOrderId",
  "provider_order_id",
  "providerName",
  "provider_name",
  "courierPartner",
  "courier_partner",
]);

export function stripProviderIdentity<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => stripProviderIdentity(item)) as T;
  if (!value || typeof value !== "object" || value instanceof Date) return value;

  const output: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (PRIVATE_PROVIDER_KEYS.has(key)) continue;
    output[key] = stripProviderIdentity(nested);
  }
  return output as T;
}

/** Defence-in-depth for every response served through the versioned Open API. */
export function hideProviderIdentity(_req: Request, res: Response, next: NextFunction): void {
  const sendJson = res.json.bind(res);
  res.json = ((body: unknown) => sendJson(stripProviderIdentity(body))) as Response["json"];
  next();
}
