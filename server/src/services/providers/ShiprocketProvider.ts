import { BaseProvider } from "./BaseProvider.js";
import type {
  ServiceabilityParams,
  ServiceabilityResult,
  OrderCreationParams,
  OrderCreationResult,
} from "../../types/provider.js";
import { externalUrls } from "../../config/externalUrls.js";
import { HTTP_TIMEOUT_SHORT, HTTP_TIMEOUT_MEDIUM } from "../../config/constants.js";
import { sanitizeHsn } from "../../utils/hsn.js";
import { resolveSku } from "../../utils/sku.js";

/**
 * Shiprocket aggregator integration.
 *
 * API reference: https://apidocs.shiprocket.in/
 *
 * Auth is email/password → JWT (Bearer). The token is valid for ~240h (10 days);
 * we cache it for 9 days and refresh on expiry / 401.
 *
 * Order creation is a two-step flow:
 *   1. POST /orders/create/adhoc  → returns { order_id, shipment_id }
 *   2. POST /courier/assign/awb   → assigns a courier + AWB to the shipment
 * Pickup is then requested via /courier/generate/pickup.
 *
 * Note: Shiprocket bills against a *registered pickup location nickname*, not an
 * inline pickup address. The nickname is read from `metaData.pickupLocation`
 * (falling back to the pickup contact name); it must already exist in the
 * Shiprocket dashboard / be created via /settings/company/addpickup.
 *
 * Every outbound call goes through `BaseProvider.tracedRequest`, which logs the
 * API URL, headers, query params, the full request payload, the HTTP status,
 * the elapsed time and the complete response body (secrets masked) — so a failed
 * booking can be diagnosed straight from the logs without re-running it.
 */
const TOKEN_TTL_MS = 9 * 24 * 60 * 60 * 1000;

export class ShiprocketProvider extends BaseProvider {
  get displayName(): string {
    return `Shiprocket:${this.accountName}`;
  }

  /** Login and cache the JWT. Returns null if creds missing or login fails. */
  private async getToken(): Promise<string | null> {
    const cached = this.getCachedToken();
    if (cached) {
      this.log("debug", `[login] reusing cached JWT (${this.maskSecret(cached)})`);
      return cached;
    }

    const creds = await this.getCredentials();
    // The admin UI may store the login id under either `email` or `username`
    // (the field key depends on how the credential field was created), so
    // accept both — Shiprocket's login API expects it as `email`.
    const email = creds?.email || creds?.username;
    if (!email || !creds?.password) {
      this.log("warn", "[login] No email/password configured — cannot authenticate");
      return null;
    }

    try {
      this.log("info", `[login] authenticating as ${email}`);
      const data = await this.tracedRequest<any>("login", {
        method: "POST",
        url: externalUrls.shiprocket.login,
        data: { email, password: creds.password },
        headers: { "Content-Type": "application/json" },
        timeout: HTTP_TIMEOUT_SHORT,
      });

      const token = data?.token as string | undefined;
      if (!token) {
        this.log("warn", `[login] Login failed: ${data?.message || "no token in response"}`);
        return null;
      }

      this.setCachedToken(token, TOKEN_TTL_MS);
      this.log(
        "info",
        `[login] JWT obtained and cached for ${Math.round(TOKEN_TTL_MS / 3600000)}h (${this.maskSecret(token)})`,
      );
      return token;
    } catch (err) {
      this.log("error", `[login] Login request failed — ${this.formatError(err)}`);
      return null;
    }
  }

  private authHeaders(token: string) {
    return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  }

  async checkServiceability(params: ServiceabilityParams): Promise<ServiceabilityResult> {
    const start = Date.now();
    try {
      const token = await this.getToken();
      if (!token) {
        this.log("warn", "[serviceability] No token available — marking not serviceable");
        return this.serviceabilityResult(false);
      }

      const isCod = params.paymentType === "cod";
      this.log(
        "info",
        `[serviceability] Checking ${params.origin} → ${params.destination} (${params.paymentType}, ${params.weight}g)`,
      );

      const data = await this.tracedRequest<any>("serviceability", {
        method: "GET",
        url: externalUrls.shiprocket.serviceability,
        headers: this.authHeaders(token),
        params: {
          pickup_postcode: params.origin,
          delivery_postcode: params.destination,
          // Shiprocket expects weight in KG.
          weight: (params.weight / 1000).toFixed(2),
          cod: isCod ? 1 : 0,
          declared_value: params.orderAmount ?? 0,
        },
        timeout: HTTP_TIMEOUT_SHORT,
      });

      const couriers =
        (data?.data?.available_courier_companies as Array<Record<string, unknown>> | undefined) ?? [];
      const serviceable = couriers.length > 0;

      this.log(
        "info",
        `[serviceability] ${params.origin} → ${params.destination} → ${serviceable ? `SERVICEABLE (${couriers.length} couriers)` : "NOT SERVICEABLE"} (${Date.now() - start}ms)`,
      );
      if (serviceable) {
        // id↔name pairs at info: the only way to spot our seeded courier
        // catalogue drifting from what the account can actually rate.
        this.log(
          "info",
          `[serviceability] rateable couriers: ${couriers
            .map((c) => `${c.courier_name}(id=${c.courier_company_id}, ₹${c.rate})`)
            .join(", ")}`,
        );
      }

      return this.serviceabilityResult(serviceable, {
        serviceableCouriers: couriers
          .map((c) => c.courier_name as string)
          .filter(Boolean),
      });
    } catch (err) {
      if (this.isUnauthorized(err)) {
        this.clearCachedToken();
        this.log("warn", `[serviceability] Token expired (401) — cleared cache (${Date.now() - start}ms)`);
      } else {
        this.log(
          "error",
          `[serviceability] Serviceability check FAILED — ${this.formatError(err)} (${Date.now() - start}ms)`,
        );
      }
      return this.serviceabilityResult(false);
    }
  }

  async createOrder(params: OrderCreationParams): Promise<OrderCreationResult> {
    const start = Date.now();
    try {
      const token = await this.getToken();
      if (!token) {
        this.log("error", "[createOrder] No token available — aborting");
        return this.orderResult({ success: false, error: "No token available" });
      }

      this.log("info", "[createOrder] ========== START ==========");
      this.log(
        "info",
        `[createOrder] orderId: ${params.orderId} | ${params.paymentType} | ${params.weight}g | ${params.pickup.pincode} → ${params.delivery.pincode}`,
      );

      const isCod = params.paymentType === "cod";
      const pickupLocation =
        (typeof params.metaData?.pickupLocation === "string" && params.metaData.pickupLocation) ||
        params.pickup.contactName;

      this.log("info", `[createOrder] pickup_location: "${pickupLocation}"`);

      // ── Step 1: create the order ──────────────────────────────
      const payload = {
        order_id: params.orderId,
        order_date: params.orderDate,
        pickup_location: pickupLocation,
        billing_customer_name: params.delivery.name,
        billing_last_name: "",
        billing_address: params.delivery.addressLine1,
        billing_address_2: params.delivery.addressLine2 || "",
        billing_city: params.delivery.city,
        billing_pincode: params.delivery.pincode,
        billing_state: params.delivery.state,
        billing_country: params.delivery.country || "India",
        billing_email: params.delivery.email || "",
        billing_phone: params.delivery.phone,
        shipping_is_billing: true,
        order_items: params.products.map((p, i) => {
          // Shiprocket 422s the whole order if `hsn` is present but empty or
          // non-numeric ("HSN should be numeric" / "length between 1 to 15").
          // Bulk sheets often leave HSN blank, so omit the key entirely rather
          // than sending "".
          const hsn = sanitizeHsn(p.hsn);
          return {
            name: p.name,
            sku: resolveSku(p, i, 100),
            units: p.quantity,
            selling_price: p.unitPrice,
            ...(hsn ? { hsn } : {}),
            tax: p.taxRate ?? "",
          };
        }),
        payment_method: isCod ? "COD" : "Prepaid",
        shipping_charges: params.shippingCharges ?? 0,
        total_discount: params.discount ?? 0,
        sub_total: params.orderAmount,
        length: params.length,
        breadth: params.breadth,
        height: params.height,
        // Shiprocket expects package weight in KG.
        weight: params.weight / 1000,
      };

      const submitOrder = () => this.tracedRequest<any>("createOrder:step1", {
        method: "POST",
        url: externalUrls.shiprocket.createOrder,
        data: payload,
        headers: this.authHeaders(token),
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      const pickupLocationError = /wrong pickup location|pickup[_ ]location.*(invalid|not found)/i;
      const registerMissingPickup = () => this.registerPickupAddress({
        nickname: pickupLocation,
        contactName: params.pickup.contactName,
        email: String(params.metaData?.pickupEmail ?? params.delivery.email ?? ""),
        phone: params.pickup.phone,
        addressLine1: params.pickup.addressLine1,
        addressLine2: params.pickup.addressLine2,
        city: params.pickup.city,
        state: params.pickup.state,
        country: params.pickup.country,
        pincode: params.pickup.pincode,
      });

      let orderData: any;
      try {
        orderData = await submitOrder();
      } catch (error) {
        const body = (error as { response?: { data?: unknown } })?.response?.data;
        const message = this.extractError(body) ?? this.formatError(error);
        // Old seller addresses may pre-date provider activation and therefore
        // never have been synced to Shiprocket. Repair that exact condition at
        // booking time, then retry once. Other validation errors are never
        // retried, avoiding duplicate provider orders.
        if (!pickupLocationError.test(message)) throw error;

        this.log("warn", `[createOrder] Pickup location "${pickupLocation}" is missing; registering and retrying once`);
        const registered = await registerMissingPickup();
        if (!registered.success) {
          return this.orderResult({
            success: false,
            error: `Pickup address could not be registered: ${registered.error ?? message}`,
            rawResponse: body,
          });
        }
        orderData = await submitOrder();
      }

      // Shiprocket sometimes reports validation failures with HTTP 200. Treat
      // the response-body variant exactly like the thrown 4xx variant above.
      const responseMessage = this.extractError(orderData);
      if (!orderData?.shipment_id && responseMessage && pickupLocationError.test(responseMessage)) {
        this.log("warn", `[createOrder] Pickup location "${pickupLocation}" is missing; registering and retrying once`);
        const registered = await registerMissingPickup();
        if (!registered.success) {
          return this.orderResult({
            success: false,
            error: `Pickup address could not be registered: ${registered.error ?? responseMessage}`,
            rawResponse: orderData,
          });
        }
        orderData = await submitOrder();
      }

      const shipmentId = orderData?.shipment_id;
      const providerOrderId = orderData?.order_id;
      if (!shipmentId) {
        const errorMsg = this.extractError(orderData) || "Order creation failed (no shipment_id)";
        this.log(
          "warn",
          `[createOrder] Order creation FAILED for ${params.orderId} — ${errorMsg} (${Date.now() - start}ms)`,
        );
        this.log("info", "[createOrder] ========== END (failed) ==========");
        return this.orderResult({ success: false, error: errorMsg, rawResponse: orderData });
      }

      this.log(
        "info",
        `[createOrder] step 1 OK — order_id: ${providerOrderId ?? "?"} shipment_id: ${shipmentId}`,
      );

      // ── Step 2: assign courier + AWB ──────────────────────────
      const awbBody: Record<string, unknown> = { shipment_id: shipmentId };
      // Optional explicit courier selection from the Courier document metadata.
      if (params.metaData?.courierId != null) awbBody.courier_id = params.metaData.courierId;

      const awbData = await this.tracedRequest<any>("createOrder:step2-assignAwb", {
        method: "POST",
        url: externalUrls.shiprocket.assignAwb,
        data: awbBody,
        headers: this.authHeaders(token),
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      const awb =
        awbData?.response?.data?.awb_code ||
        awbData?.awb_code ||
        awbData?.data?.awb_code;

      if (!awb) {
        const errorMsg =
          this.extractError(awbData) ||
          awbData?.response?.data?.message ||
          "AWB assignment failed";
        this.log(
          "warn",
          `[createOrder] AWB assignment FAILED for ${params.orderId} (shipment_id=${shipmentId}) — ${errorMsg} (${Date.now() - start}ms)`,
        );
        this.log("info", "[createOrder] ========== END (failed) ==========");
        // Order exists on Shiprocket but has no AWB — surface so it can be retried/cancelled.
        return this.orderResult({
          success: false,
          providerOrderId: providerOrderId ? String(providerOrderId) : undefined,
          providerShipmentId: String(shipmentId),
          error: errorMsg,
          rawResponse: { orderData, awbData },
        });
      }

      const assigned = awbData?.response?.data ?? {};
      this.log(
        "info",
        `[createOrder] Order ${params.orderId} created — AWB: ${awb} | courier: ${assigned.courier_name ?? "?"} (id=${assigned.courier_company_id ?? "?"}) | shipment_id: ${shipmentId} (${Date.now() - start}ms)`,
      );
      this.log("info", "[createOrder] ========== END (success) ==========");
      return this.orderResult({
        success: true,
        awb: String(awb),
        providerOrderId: String(providerOrderId ?? shipmentId),
        // Kept separate from providerOrderId on purpose: /courier/generate/pickup
        // and /courier/generate/label only accept the shipment id.
        providerShipmentId: String(shipmentId),
        rawResponse: { orderData, awbData },
      });
    } catch (err) {
      if (this.isUnauthorized(err)) {
        this.clearCachedToken();
        this.log("warn", "[createOrder] Token expired (401) — cleared cache");
      }
      this.log(
        "error",
        `[createOrder] FAILED for ${params.orderId} — ${this.formatError(err)} (${Date.now() - start}ms)`,
      );
      this.log("info", "[createOrder] ========== END (error) ==========");
      return this.orderResult({ success: false, error: this.formatError(err) });
    }
  }

  async trackOrder(awb: string): Promise<Record<string, unknown> | null> {
    const start = Date.now();
    try {
      const token = await this.getToken();
      if (!token) {
        this.log("warn", `[trackOrder] No token available — skipping AWB=${awb}`);
        return null;
      }

      const data = await this.tracedRequest<any>("trackOrder", {
        method: "GET",
        url: `${externalUrls.shiprocket.trackAwb}/${awb}`,
        headers: this.authHeaders(token),
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      const activities = data?.tracking_data?.shipment_track_activities;
      this.log(
        "info",
        `[trackOrder] AWB=${awb} → status "${data?.tracking_data?.shipment_track?.[0]?.current_status ?? "?"}" with ${
          Array.isArray(activities) ? activities.length : 0
        } activities (${Date.now() - start}ms)`,
      );
      return (data ?? null) as Record<string, unknown> | null;
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `[trackOrder] Track FAILED for AWB=${awb} — ${this.formatError(err)} (${Date.now() - start}ms)`);
      return null;
    }
  }

  async cancelOrder(awb: string): Promise<{ success: boolean; error?: string }> {
    const start = Date.now();
    try {
      const token = await this.getToken();
      if (!token) {
        this.log("error", `[cancelOrder] No token available — cannot cancel AWB=${awb}`);
        return { success: false, error: "No token available" };
      }

      this.log("info", `[cancelOrder] cancelling AWB=${awb}`);

      // Shiprocket cancels by AWB via the courier cancel endpoint.
      const data = await this.tracedRequest<any>("cancelOrder", {
        method: "POST",
        url: `${externalUrls.shiprocket.baseUrl}/orders/cancel/shipment/awbs`,
        data: { awbs: [awb] },
        headers: this.authHeaders(token),
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      if (data?.status_code && data.status_code !== 200) {
        const error = this.extractError(data) || "Cancel failed";
        this.log("warn", `[cancelOrder] Cancel rejected for AWB=${awb} — ${error} (${Date.now() - start}ms)`);
        return { success: false, error };
      }

      this.log("info", `[cancelOrder] Order cancelled — AWB: ${awb} (${Date.now() - start}ms)`);
      return { success: true };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `[cancelOrder] Cancel FAILED for AWB=${awb} — ${this.formatError(err)} (${Date.now() - start}ms)`);
      return { success: false, error: this.formatError(err) };
    }
  }

  /** Shiprocket's wording for "that id is not a shipment id" (HTTP 400 / 422). */
  private isInvalidShipmentId(message: string): boolean {
    return /invalid\s+shipment\s*_?\s*id/i.test(message);
  }

  /**
   * Resolve Shiprocket's `shipment_id` for an AWB.
   *
   * The shipment id is NOT the order id — /orders/create/adhoc returns both, and
   * only the shipment id is accepted by /courier/generate/pickup. Orders booked
   * before `metadata.providerShipmentId` existed carry only the order id, which
   * the pickup API rejects with HTTP 400 "Invalid shipment id". The AWB → shipment
   * mapping is on the tracking payload, so it is looked up on demand instead of
   * failing the manifest.
   */
  private async resolveShipmentIdByAwb(awb: string, token: string): Promise<string | null> {
    // Manual / placeholder AWBs never existed on Shiprocket — nothing to resolve.
    if (!awb || /^(TEMP-|SHIP-|MAN)/.test(awb)) return null;

    try {
      const data = await this.tracedRequest<any>("resolveShipmentId", {
        method: "GET",
        url: `${externalUrls.shiprocket.trackAwb}/${awb}`,
        headers: this.authHeaders(token),
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      // Shiprocket returns tracking either keyed by AWB or flat, depending on
      // account settings — check both shapes before giving up.
      const trackingData = data?.tracking_data ?? data?.[awb]?.tracking_data;
      const track = trackingData?.shipment_track;
      const first = Array.isArray(track) ? track[0] : undefined;
      const resolved = first?.shipment_id ?? first?.id;

      if (resolved == null) {
        this.log("warn", `[requestPickup] tracking payload for AWB=${awb} carries no shipment_id`);
        return null;
      }

      this.log("info", `[requestPickup] resolved shipment_id=${resolved} for AWB=${awb}`);
      return String(resolved);
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("warn", `[requestPickup] shipment_id lookup FAILED for AWB=${awb} — ${this.formatError(err)}`);
      return null;
    }
  }

  /** POST /courier/generate/pickup for a single shipment id. */
  private async postPickup(
    awb: string,
    shipmentId: string,
    token: string,
  ): Promise<{ success: boolean; error?: string; invalidShipmentId?: boolean }> {
    const classify = (message: string) => ({
      success: false as const,
      error: message || "Pickup request failed",
      invalidShipmentId: this.isInvalidShipmentId(message),
    });

    try {
      const data = await this.tracedRequest<any>("requestPickup", {
        method: "POST",
        url: externalUrls.shiprocket.generatePickup,
        data: { shipment_id: [shipmentId] },
        headers: this.authHeaders(token),
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      const message = this.extractError(data) ?? "";

      // "Already in Pickup Queue" / "pickup already scheduled" is the end state
      // we want, so it must not fail the manifest on a retry.
      if (/already/i.test(message)) {
        this.log("info", `[requestPickup] shipment ${shipmentId} already queued for pickup — treated as success`);
        return { success: true };
      }

      if (data?.pickup_status === 0) return classify(message);

      this.log(
        "info",
        `[requestPickup] Pickup requested — shipment_id: ${shipmentId}${
          data?.response?.pickup_scheduled_date ? ` scheduled ${data.response.pickup_scheduled_date}` : ""
        }`,
      );
      return { success: true };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();

      // Read response.data structurally (see registerPickupAddress) — the 400
      // body carries the real reason, e.g. { message: "Invalid shipment id" }.
      const body = (err as { response?: { data?: unknown } })?.response?.data;
      const message = this.extractError(body) ?? "";
      if (/already/i.test(message)) {
        this.log("info", `[requestPickup] shipment ${shipmentId} already queued for pickup — treated as success`);
        return { success: true };
      }

      const httpError = this.formatError(err);
      this.log("error", `[requestPickup] POST failed for AWB=${awb} (shipment_id=${shipmentId}) — ${httpError}`);
      return {
        success: false,
        error: message || httpError,
        invalidShipmentId: this.isInvalidShipmentId(message) || this.isInvalidShipmentId(httpError),
      };
    }
  }

  async requestPickup(
    awb: string,
    params: { pickupDate?: string; pickupTime?: string; pickupLocation?: string; shipmentId?: string },
  ): Promise<{ success: boolean; error?: string }> {
    const start = Date.now();
    try {
      const token = await this.getToken();
      if (!token) {
        this.log("error", `[requestPickup] No token available — cannot schedule pickup for AWB=${awb}`);
        return { success: false, error: "No token available" };
      }

      // Shiprocket schedules pickup by shipment_id — never by AWB, never by the
      // order id. `params.shipmentId` is what the order carries; if it is missing
      // or turns out to be the order id, resolve the real one from tracking.
      let shipmentId = params.shipmentId;
      let alreadyResolved = false;

      if (!shipmentId) {
        shipmentId = (await this.resolveShipmentIdByAwb(awb, token)) ?? undefined;
        alreadyResolved = true;
        if (!shipmentId) {
          // Not a silent skip: without a shipment_id no pickup is raised at all,
          // so reporting success would mark the order "Pickup Initiated" on the
          // seller's dashboard for a pickup Shiprocket never received.
          const error = `No Shiprocket shipment_id for AWB=${awb} (not on the order and not resolvable from tracking) — cannot raise pickup`;
          this.log("error", `[requestPickup] ${error}`);
          return { success: false, error };
        }
      }

      this.log("info", `[requestPickup] AWB=${awb} shipment_id=${shipmentId}`);

      let result = await this.postPickup(awb, shipmentId, token);

      // Self-heal legacy orders: metadata stamped the Shiprocket *order* id, so
      // the first attempt 400s with "Invalid shipment id". Look the shipment up
      // by AWB and retry once before failing the manifest.
      if (!result.success && result.invalidShipmentId && !alreadyResolved) {
        const resolved = await this.resolveShipmentIdByAwb(awb, token);
        if (resolved && resolved !== shipmentId) {
          this.log(
            "warn",
            `[requestPickup] "${shipmentId}" rejected as a shipment id (it is the Shiprocket order id) — retrying with ${resolved}`,
          );
          shipmentId = resolved;
          result = await this.postPickup(awb, shipmentId, token);
        }
      }

      if (!result.success) {
        this.log(
          "warn",
          `[requestPickup] Pickup REJECTED for AWB=${awb} (shipment_id=${shipmentId}) — ${result.error} (${Date.now() - start}ms)`,
        );
        return { success: false, error: result.error };
      }

      this.log("info", `[requestPickup] OK — AWB=${awb} shipment_id=${shipmentId} (${Date.now() - start}ms)`);
      return { success: true };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log(
        "error",
        `[requestPickup] Pickup request FAILED for AWB=${awb} — ${this.formatError(err)} (${Date.now() - start}ms)`,
      );
      return { success: false, error: this.formatError(err) };
    }
  }

  /**
   * Register a pickup location on the Shiprocket dashboard.
   *
   * POST /settings/company/addpickup — the `pickup_location` nickname this
   * creates is what createOrder later sends, so an address that is never
   * registered here makes every order for it fail.
   *
   * Shiprocket treats the nickname as a unique key and rejects a repeat with
   * "already exists"; that is reported as success since the end state is the
   * one we want (the seed/sync is re-runnable).
   */
  async registerPickupAddress(params: {
    nickname: string;
    contactName: string;
    email: string;
    phone: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    country?: string;
    pincode: string;
  }): Promise<{ success: boolean; pickupLocation?: string; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) {
        this.log("error", `[registerPickupAddress] No token available — cannot register "${params.nickname}"`);
        return { success: false, error: "No token available" };
      }

      // Shiprocket rejects anything but a bare 10-digit number.
      const phone = params.phone.replace(/\D/g, "").slice(-10);

      const payload = {
        pickup_location: params.nickname,
        name: params.contactName,
        email: params.email,
        phone,
        address: params.addressLine1,
        address_2: params.addressLine2 ?? "",
        city: params.city,
        state: params.state,
        country: params.country ?? "India",
        pin_code: params.pincode,
      };

      const data = await this.tracedRequest<any>("registerPickupAddress", {
        method: "POST",
        url: externalUrls.shiprocket.addPickupLocation,
        data: payload,
        headers: this.authHeaders(token),
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      if (data?.success === true || data?.address) {
        const created = (data?.address?.pickup_location as string) ?? params.nickname;
        this.log("info", `[registerPickupAddress] Pickup location "${created}" registered on Shiprocket`);
        return { success: true, pickupLocation: created };
      }

      const errorMsg = this.extractError(data) ?? "Registration failed";
      this.log("warn", `[registerPickupAddress] Pickup location "${params.nickname}" not registered — ${errorMsg}`);
      return { success: false, error: errorMsg };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();

      // A duplicate nickname comes back as a 422 — the location already exists,
      // which is the state we wanted, so don't treat it as a failure.
      // Read `response.data` structurally rather than via axios.isAxiosError:
      // BaseProvider re-exports axios, and the guard proved unreliable here,
      // silently blanking the body and losing the real validation message.
      const body = (err as { response?: { data?: unknown } })?.response?.data;
      const msg = this.extractError(body) ?? "";
      if (/already\s*exist/i.test(msg)) {
        // "…already exists and is inactive" is NOT a success: an inactive
        // location can't be booked against, and only a human can re-activate it
        // in the Shiprocket dashboard. Surface it instead of swallowing it.
        if (/inactive/i.test(msg)) {
          this.log(
            "warn",
            `Pickup location "${params.nickname}" exists on Shiprocket but is INACTIVE — ` +
              `activate it in the Shiprocket dashboard or orders using it will fail`,
          );
          return { success: false, error: msg };
        }
        this.log("info", `Pickup location "${params.nickname}" already exists on Shiprocket`);
        return { success: true, pickupLocation: params.nickname };
      }

      this.log("error", `registerPickupAddress FAILED for "${params.nickname}" — ${this.formatError(err)}`);
      return { success: false, error: msg || this.formatError(err) };
    }
  }

  /**
   * Shiprocket reports validation problems inconsistently:
   *   { errors: { field: [msg] } }
   *   { message: "plain text" }
   *   { message: "{\"address\":[\"...\"]}", status_code: 422 }  ← JSON *inside* a string
   *   { address: ["..."] }                                       ← bare field map
   * Flatten all four to one readable line, so callers don't get raw JSON.
   */
  private extractError(body: unknown): string | null {
    if (!body || typeof body !== "object") return null;
    const b = body as { message?: unknown; errors?: Record<string, string[] | string> };

    const flatten = (map: Record<string, string[] | string>) =>
      Object.entries(map)
        .map(([field, msgs]) => `${field}: ${Array.isArray(msgs) ? msgs.join(", ") : msgs}`)
        .join("; ");

    const asFieldMap = (value: unknown): string | null => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return null;
      const entries = Object.entries(value as Record<string, unknown>);
      const ok =
        entries.length > 0 &&
        entries.every(
          ([, v]) => typeof v === "string" || (Array.isArray(v) && v.every((x) => typeof x === "string")),
        );
      return ok ? flatten(value as Record<string, string[] | string>) : null;
    };

    if (b.errors && typeof b.errors === "object") {
      const parts = flatten(b.errors);
      if (parts) return parts;
    }

    if (typeof b.message === "string") {
      // The message is often a JSON-encoded field map rather than prose.
      try {
        const parsed = JSON.parse(b.message) as unknown;
        const mapped = asFieldMap(parsed);
        if (mapped) return mapped;
        if (typeof parsed === "string") return parsed;
      } catch {
        // Not JSON — it's already prose.
      }
      return b.message;
    }

    return asFieldMap(body);
  }
}
