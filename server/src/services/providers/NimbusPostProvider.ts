import { BaseProvider, axios, AxiosError } from "./BaseProvider.js";
import type {
  ServiceabilityParams,
  ServiceabilityResult,
  OrderCreationParams,
  OrderCreationResult,
} from "../../types/provider.js";
import { externalUrls } from "../../config/externalUrls.js";
import { HTTP_TIMEOUT_SHORT, HTTP_TIMEOUT_MEDIUM } from "../../config/constants.js";
import { resolveSku } from "../../utils/sku.js";

/**
 * NimbusPost can include couriers in a successful serviceability response even
 * when this account has no priced slab for them. Those entries have zero total
 * and freight charges and will always fail booking with "Unable to calculate
 * freight", so they must not be presented as bookable.
 */
export function hasNimbusPostRate(courier: Record<string, unknown>): boolean {
  const totalCharges = Number(courier.total_charges);
  const freightCharges = Number(courier.freight_charges);

  return (
    (Number.isFinite(totalCharges) && totalCharges > 0) ||
    (Number.isFinite(freightCharges) && freightCharges > 0)
  );
}

/**
 * NimbusPost aggregator integration (Partners API).
 *
 * API reference: https://documenter.getpostman.com/view/9692837/TW6wHnoz
 *
 * NOTE — NimbusPost publishes TWO different APIs:
 *   1. Partners API  → https://api.nimbuspost.com/v1  + email/password → Bearer JWT   ← this class
 *   2. Seller API    → https://ship.nimbuspost.com/api + `NP-API-KEY` header
 *      (https://documenter.getpostman.com/view/9692837/SWE6beC7)
 * The Seller API has no rate/serviceability or NDR endpoint, so we integrate
 * against the Partners API. If the account only has an API key (Settings → API →
 * Generate API Key) rather than API-user credentials, login here will fail with
 * "Invalid email or password" and the account needs Partners API access.
 *
 * Auth is email/password → JWT (Bearer). The token is short-lived (~3h), so we
 * cache it for 2.5h and refresh on expiry / 401.
 *
 * Order creation is a *single* call: POST /shipments takes the full pickup +
 * consignee + item payload and returns an AWB directly. `request_auto_pickup:
 * "yes"` schedules the pickup as part of booking, so there is no separate
 * warehouse-registration or pickup step (unlike Shiprocket).
 *
 * Weights are sent in GRAMS (the same unit our params use — no conversion).
 *
 * The pickup warehouse nickname is read from `metaData.pickupLocation` (falling
 * back to the pickup contact name). NimbusPost matches the inline pickup address
 * against a registered warehouse by `warehouse_name`, so the nickname must
 * already exist in the NimbusPost dashboard.
 *
 * Every outbound call goes through `npRequest()`, which logs the API URL, the
 * request headers, the full request payload, the HTTP status, the elapsed time
 * and the complete response body (secrets masked) — so a failed booking can be
 * diagnosed straight from the logs without re-running it.
 */
const TOKEN_TTL_MS = 2.5 * 60 * 60 * 1000;

interface NpRequestConfig {
  method: "GET" | "POST";
  url: string;
  /** Request body — omitted for GET. */
  data?: unknown;
  /** Bearer JWT (Partners API); when present an Authorization header is added. */
  token?: string | null;
  /** Dashboard API key (Seller API); when present an `NP-API-KEY` header is added. */
  apiKey?: string | null;
  /** Override the request Content-Type (e.g. form-encoded retries). */
  contentType?: string;
  timeout?: number;
}

export class NimbusPostProvider extends BaseProvider {
  get displayName(): string {
    return `NimbusPost:${this.accountName}`;
  }

  /**
   * Single entry point for every NimbusPost HTTP call.
   *
   * Logs (in order): method + URL → headers → request payload → curl →
   * HTTP status + latency → full response body. On failure it logs the status,
   * the error body and the response headers, then rethrows so callers keep
   * their existing 401 / error handling.
   */
  private async npRequest<T = any>(op: string, cfg: NpRequestConfig): Promise<T> {
    const headers: Record<string, string> = {
      "Content-Type": cfg.contentType ?? "application/json",
      Accept: "application/json",
    };
    if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
    if (cfg.apiKey) headers["NP-API-KEY"] = cfg.apiKey;

    return this.tracedRequest<T>(op, {
      method: cfg.method,
      url: cfg.url,
      data: cfg.data,
      headers,
      timeout: cfg.timeout ?? HTTP_TIMEOUT_MEDIUM,
    });
  }


  // ── Auth ─────────────────────────────────────────────────────────────────

  /** Login and cache the JWT. Returns null if creds missing or login fails. */
  private async getToken(): Promise<string | null> {
    const cached = this.getCachedToken();
    if (cached) {
      this.log("debug", `[login] reusing cached JWT (${this.maskSecret(cached)})`);
      return cached;
    }

    const creds = await this.getCredentials();
    // Accept the login id under either `email` or `username` — the admin UI's
    // credential field key varies. NimbusPost's login API expects it as `email`.
    const email = creds?.email || creds?.username;
    if (!email || !creds?.password) {
      this.log("warn", "[login] No email/password configured — cannot authenticate");
      return null;
    }

    try {
      this.log("info", `[login] authenticating as ${email}`);
      const data = await this.npRequest<any>("login", {
        method: "POST",
        url: externalUrls.nimbuspost.login,
        data: { email, password: creds.password },
        timeout: HTTP_TIMEOUT_SHORT,
      });

      // Success: { status: true, data: "<JWT>" }. Failure: { status: false, message }.
      const token = data?.status === true && typeof data?.data === "string" ? data.data : undefined;
      if (!token) {
        this.log("warn", `[login] Login failed: ${data?.message || "no token in response"}`);
        return null;
      }

      this.setCachedToken(token, TOKEN_TTL_MS);
      this.log("info", `[login] JWT obtained and cached for ${Math.round(TOKEN_TTL_MS / 60000)}min (${this.maskSecret(token)})`);
      return token;
    } catch (err) {
      this.log("error", `[login] Login request failed — ${this.formatError(err)}`);
      return null;
    }
  }

  // ── Serviceability ───────────────────────────────────────────────────────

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

      const payload = {
        origin: params.origin,
        destination: params.destination,
        payment_type: isCod ? "cod" : "prepaid",
        // NimbusPost rejects order_amount <= 0 ("must be a number greater than 0"),
        // which breaks the availability pre-check when no declared value is set.
        // Send a nominal ₹1 when unknown — this only affects the rate estimate,
        // not serviceability; real bookings send the true collectible amount.
        order_amount: params.orderAmount && params.orderAmount > 0 ? params.orderAmount : 1,
        // NimbusPost expects weight in GRAMS.
        weight: params.weight,
        length: params.length ?? 10,
        breadth: params.breadth ?? 10,
        height: params.height ?? 10,
      };

      const data = await this.npRequest<any>("serviceability", {
        method: "POST",
        url: externalUrls.nimbuspost.serviceability,
        data: payload,
        token,
        timeout: HTTP_TIMEOUT_SHORT,
      });

      // Success: { status: true, data: [ { id, name, total_charges, ... } ] }.
      const returnedCouriers =
        data?.status === true && Array.isArray(data?.data)
          ? (data.data as Array<Record<string, unknown>>)
          : [];
      const couriers = returnedCouriers.filter(hasNimbusPostRate);
      const serviceable = couriers.length > 0;

      if (returnedCouriers.length > couriers.length) {
        this.log(
          "info",
          `[serviceability] ignored ${returnedCouriers.length - couriers.length} courier(s) with no live rate`,
        );
      }

      if (!serviceable && data?.status !== true) {
        this.log("warn", `[serviceability] API returned status=false — ${data?.message || "no message"}`);
      }

      this.log(
        "info",
        `[serviceability] ${params.origin} → ${params.destination} → ${serviceable ? `SERVICEABLE (${couriers.length} couriers)` : "NOT SERVICEABLE"} (${Date.now() - start}ms)`,
      );
      if (serviceable) {
        // Logged at info, not debug: these id↔name pairs are the only way to
        // spot our seeded courier catalogue drifting away from what the account
        // can actually rate (the "Unable to calculate freight" class of failure).
        this.log(
          "info",
          `[serviceability] rateable couriers: ${couriers
            .map((c) => `${c.name}(id=${c.id}, ₹${c.total_charges})`)
            .join(", ")}`,
        );
      }

      return this.serviceabilityResult(serviceable, {
        serviceableCouriers: couriers
          .map((c) => c.name as string)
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

  // ── Booking ──────────────────────────────────────────────────────────────

  /**
   * Decide which `courier_id` to send at booking.
   *
   * Our courier catalogue is seeded from NimbusPost's *generic* courier list, but
   * the ids that a given account can actually rate come from
   * `POST /courier/serviceability` for the specific lane + weight. When the two
   * disagree, NimbusPost accepts the booking call and then fails it with
   * "<Courier>(<id>): Unable to calculate freight" — an error that looks like a
   * malformed payload but is really "this account has no priced slab for that
   * courier id".
   *
   * So we ask NimbusPost what it can rate right now and match on courier NAME:
   *   - name found → use the id NimbusPost just returned (self-heals a stale seed)
   *   - name missing but the seeded id is rateable → keep the seeded id
   *   - neither    → fail fast with the list of couriers that ARE available,
   *                  instead of letting the booking die on a cryptic message
   *
   * If the serviceability call itself fails we fall back to the seeded id — this
   * check must never be the reason a booking that would have worked doesn't.
   */
  private async resolveCourierId(
    params: OrderCreationParams,
    token: string,
  ): Promise<{ courierId?: string; error?: string }> {
    const seededId = String(params.metaData?.courierId);
    const courierName =
      typeof params.metaData?.courierName === "string" ? params.metaData.courierName.trim() : "";

    let couriers: Array<Record<string, unknown>>;
    try {
      const data = await this.npRequest<any>("createOrder:courierCheck", {
        method: "POST",
        url: externalUrls.nimbuspost.serviceability,
        data: {
          origin: params.pickup.pincode,
          destination: params.delivery.pincode,
          payment_type: params.paymentType === "cod" ? "cod" : "prepaid",
          order_amount: params.orderAmount > 0 ? params.orderAmount : 1,
          weight: params.weight,
          length: params.length ?? 10,
          breadth: params.breadth ?? 10,
          height: params.height ?? 10,
        },
        token,
        timeout: HTTP_TIMEOUT_SHORT,
      });
      const returnedCouriers =
        data?.status === true && Array.isArray(data?.data)
          ? (data.data as Array<Record<string, unknown>>)
          : [];
      couriers = returnedCouriers.filter(hasNimbusPostRate);
      if (returnedCouriers.length > couriers.length) {
        this.log(
          "info",
          `[createOrder] Ignored ${returnedCouriers.length - couriers.length} courier(s) with no live rate`,
        );
      }
    } catch (err) {
      this.log(
        "warn",
        `[createOrder] Courier pre-check failed (${this.formatError(err)}) — booking with seeded courier_id=${seededId}`,
      );
      return { courierId: seededId };
    }

    if (couriers.length === 0) {
      return {
        error: `NimbusPost cannot rate any courier for ${params.pickup.pincode} → ${params.delivery.pincode} at ${params.weight}g. Check the account's rate cards and wallet balance.`,
      };
    }

    const byName = courierName
      ? couriers.find((c) => String(c.name ?? "").trim().toLowerCase() === courierName.toLowerCase())
      : undefined;

    if (byName) {
      const liveId = String(byName.id);
      if (liveId !== seededId) {
        this.log(
          "warn",
          `[createOrder] Stale courier id for "${courierName}" — catalogue says ${seededId}, NimbusPost says ${liveId}. Using ${liveId}. Re-run seed:nimbuspost-couriers to fix the catalogue.`,
        );
      }
      return { courierId: liveId };
    }

    if (couriers.some((c) => String(c.id) === seededId)) {
      this.log("info", `[createOrder] Courier "${courierName}" matched by id ${seededId}`);
      return { courierId: seededId };
    }

    const available = couriers.map((c) => `${c.name}(${c.id})`).join(", ");
    return {
      error:
        `NimbusPost cannot rate "${courierName || seededId}" (id ${seededId}) for ${params.pickup.pincode} → ${params.delivery.pincode} at ${params.weight}g. ` +
        `Available on this account: ${available}`,
    };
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
      const rawWarehouseName = String(
        (typeof params.metaData?.pickupLocation === "string" && params.metaData.pickupLocation) ||
        params.pickup.contactName ||
        "hub",
      ).trim();
      // NimbusPost requires at least three characters. Preserve the seller's
      // nickname when valid; otherwise derive a stable provider-only key
      // without changing the saved pickup address shown in Searchcraft.
      const warehouseName = rawWarehouseName.length >= 3
        ? rawWarehouseName
        : `${rawWarehouseName || "hub"}-${params.pickup.pincode}`;

      this.log("info", `[createOrder] pickup warehouse_name: "${warehouseName}"`);

      const payload: Record<string, unknown> = {
        order_number: params.orderId,
        shipping_charges: params.shippingCharges ?? 0,
        discount: params.discount ?? 0,
        cod_charges: params.codCharges ?? 0,
        payment_type: isCod ? "cod" : "prepaid",
        order_amount: params.orderAmount,
        // NimbusPost expects package dimensions in cm and weight in GRAMS.
        package_weight: params.weight,
        package_length: params.length,
        package_breadth: params.breadth,
        package_height: params.height,
        request_auto_pickup: "yes",
        consignee: {
          name: params.delivery.name,
          address: params.delivery.addressLine1,
          address_2: params.delivery.addressLine2 || "",
          city: params.delivery.city,
          state: params.delivery.state,
          pincode: params.delivery.pincode,
          phone: params.delivery.phone,
        },
        pickup: {
          warehouse_name: warehouseName,
          name: params.pickup.contactName,
          address: params.pickup.addressLine1,
          address_2: params.pickup.addressLine2 || "",
          city: params.pickup.city,
          state: params.pickup.state,
          pincode: params.pickup.pincode,
          phone: params.pickup.phone,
        },
        order_items: params.products.map((p, i) => ({
          name: p.name,
          qty: String(p.quantity),
          price: String(p.unitPrice),
          sku: resolveSku(p, i),
        })),
      };

      // Optional explicit courier selection from the Courier document metadata.
      // NimbusPost also accepts the literal "autoship" to apply the account's
      // order-allocation rules instead of a fixed courier.
      if (params.metaData?.courierId != null) {
        const resolved = await this.resolveCourierId(params, token);
        if (resolved.error) {
          this.log("warn", `[createOrder] ${resolved.error} (${Date.now() - start}ms)`);
          this.log("info", "[createOrder] ========== END (failed) ==========");
          return this.orderResult({ success: false, error: resolved.error });
        }
        payload.courier_id = resolved.courierId;
      }

      const data = await this.npRequest<any>("createOrder", {
        method: "POST",
        url: externalUrls.nimbuspost.createShipment,
        data: payload,
        token,
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      const awb = data?.status === true ? data?.data?.awb_number : undefined;
      if (!awb) {
        const errorMsg = data?.message || "Shipment creation failed (no awb_number)";
        this.log(
          "warn",
          `[createOrder] Order creation FAILED for ${params.orderId} — ${errorMsg} (${Date.now() - start}ms)`,
        );
        this.log("info", "[createOrder] ========== END (failed) ==========");
        return this.orderResult({ success: false, error: errorMsg, rawResponse: data });
      }

      const providerOrderId = data?.data?.shipment_id ?? data?.data?.order_id;
      this.log(
        "info",
        `[createOrder] Order ${params.orderId} created — AWB: ${awb} | courier: ${data?.data?.courier_name ?? "?"} (id=${data?.data?.courier_id ?? "?"}) | shipment_id: ${data?.data?.shipment_id ?? "?"} (${Date.now() - start}ms)`,
      );
      if (data?.data?.label) this.log("info", `[createOrder] label: ${data.data.label}`);
      this.log("info", "[createOrder] ========== END (success) ==========");

      return this.orderResult({
        success: true,
        awb: String(awb),
        providerOrderId: providerOrderId != null ? String(providerOrderId) : undefined,
        // Amazon Shipping only accepts its own sheet, and this is where we get
        // it — the URL is on the booking response and nowhere else that is
        // reliably reachable later. See fetchLabelPdf.
        providerLabelUrl: typeof data?.data?.label === "string" ? data.data.label : undefined,
        rawResponse: data,
      });
    } catch (err) {
      if (this.isUnauthorized(err)) {
        this.clearCachedToken();
        this.log("warn", "[createOrder] Token expired (401) — cleared cache");
      }
      this.log("error", `[createOrder] FAILED for ${params.orderId} — ${this.formatError(err)} (${Date.now() - start}ms)`);
      this.log("info", "[createOrder] ========== END (error) ==========");
      return this.orderResult({ success: false, error: this.formatError(err) });
    }
  }

  // ── Tracking ─────────────────────────────────────────────────────────────

  async trackOrder(awb: string): Promise<Record<string, unknown> | null> {
    const start = Date.now();
    try {
      const token = await this.getToken();
      if (!token) {
        this.log("warn", `[trackOrder] No token available — skipping AWB=${awb}`);
        return null;
      }

      const data = await this.npRequest<any>("trackOrder", {
        method: "GET",
        url: `${externalUrls.nimbuspost.trackShipment}/${awb}`,
        token,
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      // Success: { status: true, data: { status, history: [...] } }.
      if (data?.status === true && data?.data) {
        const history = Array.isArray(data.data.history) ? data.data.history.length : 0;
        this.log(
          "info",
          `[trackOrder] AWB=${awb} → status "${data.data.status ?? "?"}" with ${history} history events (${Date.now() - start}ms)`,
        );
        return data.data as Record<string, unknown>;
      }

      this.log("warn", `[trackOrder] AWB=${awb} → no tracking data — ${data?.message || "status not true"}`);
      return null;
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `[trackOrder] Track FAILED for AWB=${awb} — ${this.formatError(err)} (${Date.now() - start}ms)`);
      return null;
    }
  }

  // ── Labels ───────────────────────────────────────────────────────────────

  /**
   * The courier's own label PDF for a shipment.
   *
   * Two ways to get one, in order of reliability:
   *   1. the `label` URL NimbusPost returns on the booking response, which we
   *      persist to `metadata.providerLabelUrl` — no extra call, no API key;
   *   2. the Seller API's `POST /shipments/label { ids }`, which needs the
   *      dashboard NP-API-KEY and the shipment id.
   *
   * Both ultimately yield a URL to a PDF, which is then downloaded. Returns null
   * (never a partial or placeholder document) when neither path produces one —
   * the caller decides whether a house label is an acceptable substitute.
   */
  async fetchLabelPdf(
    awb: string,
    opts: { shipmentId?: string | null; labelUrl?: string | null } = {},
  ): Promise<Buffer | null> {
    const start = Date.now();
    let url = (opts.labelUrl ?? "").trim() || null;

    if (!url) {
      const creds = await this.getCredentials();
      const apiKey = creds?.apiKey || creds?.api_key || "";
      if (!apiKey || !opts.shipmentId) {
        this.log(
          "warn",
          `[fetchLabelPdf] AWB=${awb} — no label URL stored, and the Seller label API needs both an API key (${apiKey ? "present" : "missing"}) and a shipment id (${opts.shipmentId ?? "missing"})`,
        );
        return null;
      }

      try {
        const data = await this.npRequest<any>("fetchLabel", {
          method: "POST",
          url: externalUrls.nimbuspost.sellerLabel,
          data: { ids: String(opts.shipmentId) },
          apiKey,
          timeout: HTTP_TIMEOUT_MEDIUM,
        });
        // The endpoint has been seen returning the URL as a bare string under
        // `data`, and as `{ label }` / `{ url }` — accept all three rather than
        // failing on a shape difference.
        const d = data?.data;
        url =
          (typeof d === "string" && d) ||
          (typeof d?.label === "string" && d.label) ||
          (typeof d?.url === "string" && d.url) ||
          (typeof data?.label === "string" && data.label) ||
          null;
        if (!url) {
          this.log("warn", `[fetchLabelPdf] AWB=${awb} — label API returned no URL: ${JSON.stringify(data)}`);
          return null;
        }
      } catch (err) {
        this.log("error", `[fetchLabelPdf] AWB=${awb} — label API failed: ${this.formatError(err)}`);
        return null;
      }
    }

    try {
      const res = await axios.get<ArrayBuffer>(url, {
        responseType: "arraybuffer",
        timeout: HTTP_TIMEOUT_MEDIUM,
      });
      const buffer = Buffer.from(res.data);
      // A courier that 200s an HTML error page would otherwise be handed to the
      // seller as a "label"; PDFs start with %PDF.
      if (!buffer.subarray(0, 5).toString("latin1").startsWith("%PDF")) {
        this.log("warn", `[fetchLabelPdf] AWB=${awb} — ${url} did not return a PDF (${buffer.length} bytes)`);
        return null;
      }
      this.log("info", `[fetchLabelPdf] AWB=${awb} — courier label fetched, ${buffer.length} bytes (${Date.now() - start}ms)`);
      return buffer;
    } catch (err) {
      this.log("error", `[fetchLabelPdf] AWB=${awb} — could not download ${url}: ${this.formatError(err)}`);
      return null;
    }
  }

  // ── Cancellation ─────────────────────────────────────────────────────────

  async cancelOrder(awb: string): Promise<{ success: boolean; error?: string }> {
    const start = Date.now();
    try {
      const token = await this.getToken();
      if (!token) {
        this.log("error", `[cancelOrder] No token available — cannot cancel AWB=${awb}`);
        return { success: false, error: "No token available" };
      }

      this.log("info", `[cancelOrder] cancelling AWB=${awb}`);

      const data = await this.npRequest<any>("cancelOrder", {
        method: "POST",
        url: externalUrls.nimbuspost.cancelShipment,
        data: { awb },
        token,
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      if (data?.status !== true) {
        const error = data?.message || "Cancel failed";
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

  // ── Pickup / manifest ────────────────────────────────────────────────────

  /**
   * Raise a pickup for an already-booked shipment.
   *
   * NimbusPost splits this across its two APIs:
   *  - **Partners API** (JWT — the one we book on) has NO pickup endpoint. Its
   *    only pickup hook is `request_auto_pickup: "yes"`, which `createOrder`
   *    already sends. That is why a fresh booking sits at "Waiting for Pickup"
   *    (tracking code `PP` = Pending Pickup) until the courier scans it — that
   *    status is the normal post-booking state, not a failure. The closest
   *    Partners action is `POST /v1/shipments/manifest`, which manifests the
   *    AWB for handover and returns the manifest PDF.
   *  - **Seller API** (`NP-API-KEY` header, `ship.nimbuspost.com`) has the real
   *    `POST /shipments/pickups`, which takes NimbusPost *shipment ids* —
   *    NOT AWBs, and not `/orders/ship` (that one only generates an AWB for an
   *    order that doesn't have one yet, which our booking already did).
   *
   * We NEVER report success on assumption. The order only advances to
   * `pickup_initiated` if NimbusPost itself confirms the shipment is registered
   * for pickup — either because the Seller pickup call succeeded, or because
   * tracking reports the shipment at/past "pending pickup". If neither holds,
   * this returns a failure and manifestService correctly refuses to advance the
   * order, so our portal can never claim a pickup the courier didn't accept.
   */
  async requestPickup(
    awb: string,
    params: { pickupDate?: string; pickupTime?: string; pickupLocation?: string; shipmentId?: string },
  ): Promise<{ success: boolean; error?: string }> {
    const start = Date.now();
    const creds = await this.getCredentials();
    const apiKey = creds?.apiKey || creds?.api_key || "";
    const shipmentId = params.shipmentId;

    this.log(
      "info",
      `[requestPickup] AWB=${awb} shipment_id=${shipmentId ?? "<unknown>"} apiKey=${apiKey ? "configured" : "not configured"} date=${params.pickupDate || "-"} time=${params.pickupTime || "-"}`,
    );

    let sellerError: string | undefined;

    // ── 1. Seller API pickup request (only path that raises a NEW pickup) ──
    //
    // Known broken as of 2026-07-25: this endpoint answers
    // `404 {"status":false,"message":"Invalid Content-Type. Only application/json
    // is allowed."}` to an application/json body AND to a form-encoded one, i.e.
    // the message is unrelated to what we send — the route appears to be absent
    // or disabled for the account. Raised with NimbusPost. We still attempt it so
    // it starts working the moment they fix it.
    if (apiKey && shipmentId) {
      try {
        const data = await this.npRequest<any>("requestPickup", {
          method: "POST",
          url: externalUrls.nimbuspost.sellerPickupRequest,
          data: { ids: [shipmentId] },
          apiKey,
          timeout: HTTP_TIMEOUT_MEDIUM,
        });

        if (data?.status === false) {
          sellerError = data?.message || "Pickup request rejected";
        } else {
          this.log(
            "info",
            `[requestPickup] Pickup raised — AWB=${awb} shipment_id=${shipmentId} (${Date.now() - start}ms)`,
          );
          return { success: true };
        }
      } catch (err) {
        sellerError = this.formatError(err);
      }
      this.log("error", `[requestPickup] Seller pickup API REJECTED AWB=${awb} — ${sellerError}`);
    } else if (apiKey && !shipmentId) {
      sellerError = "No NimbusPost shipment_id on the order (metadata.providerOrderId missing)";
      this.log("warn", `[requestPickup] ${sellerError} — cannot call the pickup API`);
    } else {
      this.log(
        "info",
        "[requestPickup] No NimbusPost API key configured — the Partners API has no pickup endpoint, so pickup can only come from the auto-pickup requested at booking.",
      );
    }

    // ── 2. Manifest the AWB (real Partners API call — handover document) ──
    const manifest = await this.manifestShipments([awb]);
    if (!manifest.success) {
      this.log("warn", `[requestPickup] Manifest call failed for AWB=${awb} — ${manifest.error}`);
    }

    // ── 3. Verify with NimbusPost instead of assuming ──
    return this.verifyPickupRegistered(awb, sellerError, start);
  }

  /**
   * Shipment states that mean "NimbusPost has this shipment registered and
   * queued for (or already past) collection". `request_auto_pickup: "yes"` at
   * booking is what normally puts a shipment here, but we confirm it from
   * NimbusPost's own tracking rather than trusting the flag we sent.
   */
  private static readonly PICKUP_REGISTERED_STATUSES = [
    "pending pickup",
    "pending_pickup",
    "pickup",
    "booked",
    "manifested",
    "in transit",
    "intransit",
    "out for delivery",
    "delivered",
    "rto",
  ];

  /**
   * Ask NimbusPost what state the shipment is actually in, and only report
   * success when the answer proves a pickup is registered.
   *
   * Returning `{ success: false }` here makes manifestService abort the order,
   * which is the intended behaviour: a pickup the courier never accepted must
   * not show as "Pickup Initiated" on the seller's dashboard.
   */
  private async verifyPickupRegistered(
    awb: string,
    sellerError: string | undefined,
    start: number,
  ): Promise<{ success: boolean; error?: string }> {
    const tracking = await this.trackOrder(awb);
    const status = String(tracking?.status ?? "").toLowerCase().trim();

    if (status && NimbusPostProvider.PICKUP_REGISTERED_STATUSES.some((s) => status.includes(s))) {
      this.log(
        "info",
        `[requestPickup] Pickup CONFIRMED by NimbusPost tracking — AWB=${awb} status="${status}"${
          sellerError ? ` (pickup API unavailable: ${sellerError})` : ""
        } (${Date.now() - start}ms)`,
      );
      return { success: true };
    }

    const error =
      sellerError ??
      `NimbusPost reports status "${status || "unknown"}" for AWB ${awb} — pickup is not registered`;
    this.log(
      "error",
      `[requestPickup] Pickup NOT confirmed for AWB=${awb} (tracking status "${status || "unavailable"}") — ${error} (${Date.now() - start}ms)`,
    );
    return { success: false, error };
  }

  /**
   * Manifest one or more AWBs on the Partners API.
   * Returns the manifest PDF URL on success: { status: true, data: "<url>" }.
   */
  async manifestShipments(
    awbs: string[],
  ): Promise<{ success: boolean; manifestUrl?: string; error?: string }> {
    const start = Date.now();
    try {
      const token = await this.getToken();
      if (!token) {
        this.log("error", `[manifest] No token available — cannot manifest ${awbs.length} AWB(s)`);
        return { success: false, error: "No token available" };
      }

      this.log("info", `[manifest] manifesting ${awbs.length} AWB(s): ${awbs.join(", ")}`);

      const data = await this.npRequest<any>("manifest", {
        method: "POST",
        url: externalUrls.nimbuspost.manifest,
        data: { awbs },
        token,
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      if (data?.status !== true) {
        const error = data?.message || "Manifest failed";
        this.log("warn", `[manifest] Manifest rejected — ${error} (${Date.now() - start}ms)`);
        return { success: false, error };
      }

      const manifestUrl = typeof data?.data === "string" ? data.data : undefined;
      this.log("info", `[manifest] Manifested ${awbs.length} AWB(s) — ${manifestUrl ?? "no URL returned"} (${Date.now() - start}ms)`);
      return { success: true, manifestUrl };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `[manifest] Manifest FAILED — ${this.formatError(err)} (${Date.now() - start}ms)`);
      return { success: false, error: this.formatError(err) };
    }
  }

  // ── NDR ──────────────────────────────────────────────────────────────────

  async ndrAction(
    awb: string,
    params: { action: string; rescheduledDate?: string; updatedPhone?: string; updatedAddress?: string },
  ): Promise<{ success: boolean; error?: string }> {
    const start = Date.now();
    try {
      const token = await this.getToken();
      if (!token) {
        this.log("error", `[ndrAction] No token available — cannot action AWB=${awb}`);
        return { success: false, error: "No token available" };
      }

      // NimbusPost NDR actions: "re-attempt" (with re_attempt_date),
      // "change_phone" (with phone), "change_address" (with name/address_1/address_2).
      const action_data: Record<string, unknown> = {};
      let action = params.action;
      if (params.action === "re-attempt" || params.action === "reattempt") {
        action = "re-attempt";
        if (params.rescheduledDate) action_data.re_attempt_date = params.rescheduledDate;
      } else if (params.action === "change_phone") {
        if (params.updatedPhone) action_data.phone = params.updatedPhone;
      } else if (params.action === "change_address") {
        if (params.updatedAddress) action_data.address_1 = params.updatedAddress;
      }

      this.log("info", `[ndrAction] AWB=${awb} action="${action}" data=${JSON.stringify(action_data)}`);

      const data = await this.npRequest<any>("ndrAction", {
        method: "POST",
        url: externalUrls.nimbuspost.ndrAction,
        data: [{ awb, action, action_data }],
        token,
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      // The NDR endpoint answers with an array — one entry per submitted AWB:
      // [ { status, awb, message } ]. A bare object is returned on hard failures.
      const entry = Array.isArray(data) ? data[0] : data;
      if (entry?.status === false || data?.status === false) {
        const error = entry?.message || data?.message || "NDR action failed";
        this.log("warn", `[ndrAction] NDR rejected for AWB=${awb} — ${error} (${Date.now() - start}ms)`);
        return { success: false, error };
      }

      this.log(
        "info",
        `[ndrAction] NDR action '${action}' submitted — AWB: ${awb} — ${entry?.message || "accepted"} (${Date.now() - start}ms)`,
      );
      return { success: true };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `[ndrAction] NDR action FAILED for AWB=${awb} — ${this.formatError(err)} (${Date.now() - start}ms)`);
      return { success: false, error: this.formatError(err) };
    }
  }
}
