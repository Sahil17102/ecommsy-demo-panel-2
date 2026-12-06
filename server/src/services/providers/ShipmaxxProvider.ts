import { createHash } from "node:crypto";
import { BaseProvider, AxiosError } from "./BaseProvider.js";
import type {
  OrderCreationParams,
  OrderCreationResult,
  ServiceabilityParams,
  ServiceabilityResult,
} from "../../types/provider.js";
import { externalUrls } from "../../config/externalUrls.js";
import { HTTP_TIMEOUT_EXTRA_LONG, HTTP_TIMEOUT_MEDIUM, HTTP_TIMEOUT_SHORT } from "../../config/constants.js";
import { resolveSku } from "../../utils/sku.js";
import { SHIPMAXX_COURIER_NAME_BY_ID } from "./shipmaxxCouriers.js";

const TOKEN_TTL_MS = 23 * 60 * 60 * 1000;

export class ShipmaxxProvider extends BaseProvider {
  get displayName(): string {
    return `ShipMaxx:${this.accountName}`;
  }

  private async getToken(): Promise<string | null> {
    const cached = this.getCachedToken();
    if (cached) return cached;

    const credentials = await this.getCredentials();
    const email = credentials?.email || credentials?.username;
    if (!email || !credentials?.password) {
      this.log("warn", "[login] ShipMaxx email/password are not configured");
      return null;
    }

    try {
      const data = await this.tracedRequest<Record<string, unknown>>("login", {
        method: "POST",
        url: externalUrls.shipmaxx.login,
        data: { email_id: email, password: credentials.password },
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        timeout: HTTP_TIMEOUT_SHORT,
      });
      const token = typeof data.access_token === "string" ? data.access_token : null;
      if (!token) {
        this.log("warn", `[login] ShipMaxx returned no access_token: ${String(data.message ?? "unknown error")}`);
        return null;
      }
      this.setCachedToken(token, TOKEN_TTL_MS);
      return token;
    } catch (error) {
      this.log("error", `[login] ${this.formatError(error)}`);
      return null;
    }
  }

  private headers(token: string): Record<string, string> {
    return {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    };
  }

  private async findOrder(token: string, orderNumber: string): Promise<Record<string, unknown> | null> {
    const response = await this.tracedRequest<unknown>("findOrder", {
      method: "GET",
      url: externalUrls.shipmaxx.orders,
      params: { q: orderNumber, limit: 20, page: 1 },
      headers: this.headers(token),
      timeout: HTTP_TIMEOUT_SHORT,
    });
    const root = response as { data?: unknown };
    const rows = (Array.isArray(response) ? response : Array.isArray(root?.data) ? root.data : []) as Array<Record<string, unknown>>;
    const normalized = orderNumber.trim().toLowerCase();
    return rows.find((row) => String(row.order_number ?? "").trim().toLowerCase() === normalized)
      ?? (rows.length === 1 ? rows[0] : null);
  }

  private shipmentFromOrder(order: Record<string, unknown>): { awb?: string; labelUrl?: string } {
    const shipments = Array.isArray(order.shipments) ? order.shipments as Array<Record<string, unknown>> : [];
    const first = shipments.find((shipment) => shipment.tracking_number || shipment.awb);
    const awb = String(order.awb ?? first?.tracking_number ?? first?.awb ?? "").trim();
    return {
      awb: awb && awb.toLowerCase() !== "na" ? awb : undefined,
      labelUrl: typeof first?.label_url === "string" ? first.label_url : undefined,
    };
  }

  private async recoverShipment(token: string, upstreamOrderId: string): Promise<{ awb?: string; labelUrl?: string }> {
    try {
      const response = await this.tracedRequest<Record<string, unknown>>("getOrder", {
        method: "GET",
        url: `${externalUrls.shipmaxx.orders}/${encodeURIComponent(upstreamOrderId)}`,
        headers: this.headers(token),
        timeout: HTTP_TIMEOUT_SHORT,
      });
      const data = response.data as Record<string, unknown> | undefined;
      const order = (data?.order as Record<string, unknown> | undefined) ?? data ?? response;
      return this.shipmentFromOrder(order);
    } catch (error) {
      this.log("warn", `[getOrder] Could not recover ShipMaxx order ${upstreamOrderId}: ${this.formatError(error)}`);
      return {};
    }
  }

  async checkServiceability(params: ServiceabilityParams): Promise<ServiceabilityResult> {
    try {
      const token = await this.getToken();
      if (!token) return this.serviceabilityResult(false);

      const data = await this.tracedRequest<unknown>("serviceability", {
        method: "POST",
        url: externalUrls.shipmaxx.serviceability,
        data: {
          source_pincode: params.origin,
          destination_pincode: params.destination,
          weight_kg: params.weight / 1000,
          payment_type: params.paymentType,
          shipment_type: "forward",
          shipment_value: params.orderAmount ?? 0,
          filter_type: "all",
          sort_by: "recommended",
        },
        headers: this.headers(token),
        timeout: HTTP_TIMEOUT_SHORT,
      });

      const root = data as { data?: unknown };
      const rows = Array.isArray(data) ? data : Array.isArray(root?.data) ? root.data : [];
      const serviceableRows = (rows as Array<Record<string, unknown>>)
        .filter((row) => row.is_serviceable !== false);
      const names = [...new Set(serviceableRows
        .map((row) => SHIPMAXX_COURIER_NAME_BY_ID.get(Number(row.carrier_id)))
        .filter((name): name is string => Boolean(name)))];
      const quotes = serviceableRows
        .map((row) => {
          const carrierId = Number(row.carrier_id);
          const courierName = SHIPMAXX_COURIER_NAME_BY_ID.get(carrierId);
          const rate = Number(row.rate);
          return courierName && Number.isFinite(rate) && rate > 0
            ? { courierName, rate, carrierId }
            : null;
        })
        .filter((quote): quote is { courierName: string; rate: number; carrierId: number } => Boolean(quote));
      return this.serviceabilityResult(names.length > 0, {
        serviceableCouriers: names,
        quotes,
      });
    } catch (error) {
      if (this.isUnauthorized(error)) this.clearCachedToken();
      this.log("error", `[serviceability] ${this.formatError(error)}`);
      return this.serviceabilityResult(false);
    }
  }

  private async resolveWarehouseId(
    token: string,
    params: OrderCreationParams,
    configuredWarehouseId?: string,
  ): Promise<{ warehouseId?: number; error?: string }> {
    const explicitId = Number(params.metaData?.warehouseId ?? params.metaData?.pickupAddressId);
    if (Number.isInteger(explicitId) && explicitId > 0) return { warehouseId: explicitId };

    const normalize = (value: unknown) => String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
    try {
      const response = await this.tracedRequest<unknown>("warehouses", {
        method: "GET",
        url: externalUrls.shipmaxx.warehouses,
        params: { status: 1 },
        headers: this.headers(token),
        timeout: HTTP_TIMEOUT_SHORT,
      });
      const root = response as { data?: unknown };
      const warehouses = (Array.isArray(response) ? response : Array.isArray(root?.data) ? root.data : []) as Array<Record<string, unknown>>;
      const samePincode = warehouses.filter((warehouse) => String(warehouse.pincode ?? "") === params.pickup.pincode);
      const exact = samePincode.find(
        (warehouse) =>
          normalize(warehouse.address) === normalize([params.pickup.addressLine1, params.pickup.addressLine2].filter(Boolean).join(", ")) &&
          normalize(warehouse.city) === normalize(params.pickup.city) &&
          normalize(warehouse.state) === normalize(params.pickup.state),
      );
      const matched = exact ?? (samePincode.length === 1 ? samePincode[0] : undefined);
      const matchedId = Number(matched?.id);
      if (Number.isInteger(matchedId) && matchedId > 0) return { warehouseId: matchedId };

      const address = [params.pickup.addressLine1, params.pickup.addressLine2].filter(Boolean).join(", ");
      const locationHash = createHash("sha256")
        .update(`${normalize(address)}|${params.pickup.pincode}|${normalize(params.pickup.city)}|${normalize(params.pickup.state)}`)
        .digest("hex")
        .slice(0, 10);
      try {
        const created = await this.tracedRequest<Record<string, unknown>>("createWarehouse", {
          method: "POST",
          url: externalUrls.shipmaxx.createWarehouse,
          data: {
            name: `Searchcraft-${params.pickup.pincode}-${locationHash}`,
            address,
            city: params.pickup.city,
            state: params.pickup.state,
            pincode: params.pickup.pincode,
            contact_person: params.pickup.contactName,
            contact_number: params.pickup.phone,
            is_default: false,
          },
          headers: this.headers(token),
          timeout: HTTP_TIMEOUT_MEDIUM,
        });
        const createdRoot = (created.data as Record<string, unknown> | undefined) ?? created;
        const createdId = Number(createdRoot.id ?? createdRoot.warehouse_id);
        return Number.isInteger(createdId) && createdId > 0
          ? { warehouseId: createdId }
          : { error: "ShipMaxx warehouse creation returned no warehouse ID" };
      } catch (error) {
        if (error instanceof AxiosError) {
          const body = error.response?.data as Record<string, unknown> | undefined;
          const duplicateId = Number(body?.warehouse_id);
          if (Number.isInteger(duplicateId) && duplicateId > 0) return { warehouseId: duplicateId };
        }
        throw error;
      }
    } catch (error) {
      const fallbackId = Number(configuredWarehouseId);
      if (Number.isInteger(fallbackId) && fallbackId > 0) {
        this.log("warn", `[warehouses] Dynamic resolution failed; using configured warehouse ${fallbackId}`);
        return { warehouseId: fallbackId };
      }
      return { error: `Unable to resolve ShipMaxx pickup warehouse: ${this.formatError(error)}` };
    }
  }

  async createOrder(params: OrderCreationParams): Promise<OrderCreationResult> {
    try {
      const token = await this.getToken();
      if (!token) return this.orderResult({ success: false, error: "ShipMaxx credentials are not configured" });

      const credentials = await this.getCredentials();
      const channelId = Number(params.metaData?.channelId ?? credentials?.channelId);
      const carrierVariantId = Number(params.metaData?.carrierVariantId);

      if (!Number.isInteger(channelId) || channelId <= 0) {
        return this.orderResult({ success: false, error: "ShipMaxx channel ID is not configured" });
      }
      if (!SHIPMAXX_COURIER_NAME_BY_ID.has(carrierVariantId)) {
        return this.orderResult({ success: false, error: "Invalid ShipMaxx carrier variant" });
      }

      const resolvedWarehouse = await this.resolveWarehouseId(token, params, credentials?.warehouseId);
      if (!resolvedWarehouse.warehouseId) {
        return this.orderResult({ success: false, error: resolvedWarehouse.error ?? "ShipMaxx warehouse is unavailable" });
      }
      const warehouseId = resolvedWarehouse.warehouseId;

      const existingOrder = await this.findOrder(token, params.orderId);
      const existingOrderId = existingOrder?.order_id;
      const existingShipment = existingOrder ? this.shipmentFromOrder(existingOrder) : {};
      if (existingOrderId != null && existingShipment.awb) {
        return this.orderResult({
          success: true,
          awb: existingShipment.awb,
          providerOrderId: String(existingOrderId),
          providerLabelUrl: existingShipment.labelUrl,
          rawResponse: existingOrder,
        });
      }

      const orderData: Record<string, unknown> = existingOrderId != null && existingOrder ? existingOrder : await this.tracedRequest<Record<string, unknown>>("createOrder", {
        method: "POST",
        url: externalUrls.shipmaxx.createOrder,
        data: {
          pickup_address_id: warehouseId,
          channel_id: channelId,
          payment_method: params.paymentType,
          order_number: params.orderId,
          customer: {
            name: params.delivery.name,
            phone: params.delivery.phone,
            email: params.delivery.email ?? "",
            address: [params.delivery.addressLine1, params.delivery.addressLine2].filter(Boolean).join(", "),
            landmark: "",
            pincode: params.delivery.pincode,
            city: params.delivery.city,
            state: params.delivery.state,
          },
          products: params.products.map((product, index) => ({
            name: product.name,
            sku: resolveSku(product, index, 100),
            quantity: product.quantity,
            price: product.unitPrice,
            hsn: product.hsn ?? "",
          })),
          package: {
            weight: params.weight / 1000,
            length: params.length,
            width: params.breadth,
            height: params.height,
          },
          total_discount: params.discount ?? 0,
          other_charges: 0,
        },
        headers: this.headers(token),
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      const upstreamOrderId = orderData.order_id ?? (orderData.data as Record<string, unknown> | undefined)?.order_id;
      if (upstreamOrderId == null) {
        return this.orderResult({ success: false, error: String(orderData.message ?? "ShipMaxx did not return order_id"), rawResponse: orderData });
      }

      let shipmentData: Record<string, unknown>;
      try {
        shipmentData = await this.tracedRequest<Record<string, unknown>>("createShipment", {
          method: "POST",
          url: externalUrls.shipmaxx.createShipment,
          data: {
            order_id: String(upstreamOrderId),
            warehouse_id: warehouseId,
            carrier_variant_id: carrierVariantId,
          },
          headers: this.headers(token),
          timeout: HTTP_TIMEOUT_EXTRA_LONG,
        });
      } catch (error) {
        const recovered = await this.recoverShipment(token, String(upstreamOrderId));
        if (recovered.awb) {
          return this.orderResult({
            success: true,
            awb: recovered.awb,
            providerOrderId: String(upstreamOrderId),
            providerLabelUrl: recovered.labelUrl,
          });
        }
        throw error;
      }
      const shipmentRoot = (shipmentData.data as Record<string, unknown> | undefined) ?? shipmentData;
      const awb = typeof shipmentRoot.awb === "string" ? shipmentRoot.awb : "";
      if (!awb || shipmentRoot.success === false) {
        return this.orderResult({ success: false, error: String(shipmentRoot.message ?? "ShipMaxx did not return AWB"), providerOrderId: String(upstreamOrderId), rawResponse: shipmentData });
      }

      return this.orderResult({
        success: true,
        awb,
        providerOrderId: String(upstreamOrderId),
        providerLabelUrl: typeof shipmentRoot.label_url === "string" ? shipmentRoot.label_url : undefined,
        rawResponse: shipmentData,
      });
    } catch (error) {
      if (this.isUnauthorized(error)) this.clearCachedToken();
      return this.orderResult({ success: false, error: this.formatError(error) });
    }
  }

  async trackOrder(awb: string): Promise<Record<string, unknown> | null> {
    try {
      const token = await this.getToken();
      if (!token) return null;
      return await this.tracedRequest<Record<string, unknown>>("trackShipment", {
        method: "GET",
        url: externalUrls.shipmaxx.tracking,
        params: { awb },
        headers: this.headers(token),
        timeout: HTTP_TIMEOUT_SHORT,
      });
    } catch (error) {
      if (this.isUnauthorized(error)) this.clearCachedToken();
      this.log("error", `[trackShipment] ${this.formatError(error)}`);
      return null;
    }
  }

  /**
   * Manifest the booked shipment in ShipMaxx before Searchcraft marks pickup as
   * initiated. ShipMaxx exposes this as an HTML manifest endpoint rather than
   * a separate pickup-scheduling endpoint. A successful response creates the
   * upstream manifest required by ShipMaxx's handover workflow; an error must
   * leave the local order in its previous status so the seller can retry.
   */
  async requestPickup(awb: string): Promise<{ success: boolean; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "ShipMaxx credentials are not configured" };

      const manifest = await this.tracedRequest<ArrayBuffer>("manifestShipment", {
        method: "GET",
        url: `${externalUrls.shipmaxx.manifest}/${encodeURIComponent(awb)}`,
        headers: this.headers(token),
        timeout: HTTP_TIMEOUT_MEDIUM,
        responseType: "arraybuffer",
      });

      if (Buffer.from(manifest).subarray(0, 5).toString() !== "%PDF-") {
        return { success: false, error: "ShipMaxx returned an invalid manifest response" };
      }
      return { success: true };
    } catch (error) {
      if (this.isUnauthorized(error)) this.clearCachedToken();
      return { success: false, error: this.formatError(error) };
    }
  }

  async cancelOrder(awb: string): Promise<{ success: boolean; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "ShipMaxx credentials are not configured" };
      const data = await this.tracedRequest<Record<string, unknown>>("cancelShipment", {
        method: "POST",
        url: externalUrls.shipmaxx.cancelShipment,
        data: { awb, cancellation_reason: "Cancelled by seller" },
        headers: this.headers(token),
        timeout: HTTP_TIMEOUT_SHORT,
      });
      const root = (data.data as Record<string, unknown> | undefined) ?? data;
      return root.success === false
        ? { success: false, error: String(root.message ?? "ShipMaxx cancellation failed") }
        : { success: true };
    } catch (error) {
      if (this.isUnauthorized(error)) this.clearCachedToken();
      return { success: false, error: this.formatError(error) };
    }
  }

  async fetchLabelPdf(awb: string): Promise<Buffer | null> {
    try {
      const token = await this.getToken();
      if (!token) return null;
      const bytes = await this.tracedRequest<ArrayBuffer>("downloadLabel", {
        method: "GET",
        url: externalUrls.shipmaxx.downloadLabel,
        params: { awb },
        headers: this.headers(token),
        timeout: HTTP_TIMEOUT_MEDIUM,
        responseType: "arraybuffer",
      });
      const pdf = Buffer.from(bytes);
      return pdf.subarray(0, 5).toString() === "%PDF-" ? pdf : null;
    } catch (error) {
      if (this.isUnauthorized(error)) this.clearCachedToken();
      this.log("error", `[downloadLabel] ${this.formatError(error)}`);
      return null;
    }
  }
}
