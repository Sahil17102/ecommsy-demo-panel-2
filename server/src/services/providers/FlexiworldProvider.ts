import { axios, BaseProvider, type OrderCreationParams, type ServiceabilityParams } from './BaseProvider.js';

type Json = Record<string, any>;
const DELHIVERY_FLAT_CODE = 1044;
const LEGACY_DELHIVERY_500G_CODE = 1004;
const DELHIVERY_FLAT_NAME = 'Delhivery Flat 500g';

/** Customer API documented in flexiworld-api-doc.pdf. No dashboard/private endpoints. */
export class FlexiworldProvider extends BaseProvider {
  readonly displayName = 'Flexiworld';

  private async configuration(): Promise<Record<string, string> & { base: string; email: string; password: string }> {
    const values = await this.getCredentials();
    if (!values?.email || !values.password) throw new Error('Configure Flexiworld email and password');
    const base = values.apiBaseUrl || process.env.FLEXIWORLD_API_BASE_URL;
    if (!base) throw new Error('Configure the Flexiworld customer API base URL confirmed by your provider');
    const url = new URL(base);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
        !(url.hostname === 'flexiworld.in' || url.hostname.endsWith('.flexiworld.in')) ||
        url.pathname.replace(/\/$/, '') !== '/api/v1/customer') {
      throw new Error('Flexiworld API URL must be HTTPS on flexiworld.in with path /api/v1/customer');
    }
    return { ...values, email: values.email, password: values.password, base: base.replace(/\/$/, '') };
  }

  private async request(path: string, data?: Json, retry = true): Promise<Json> {
    const config = await this.configuration();
    // Instance-local token: credential edits cannot reuse another instance's stale token.
    let token = this.token;
    if (!token || Date.now() >= this.tokenExpiresAt) {
      const response = await axios.post(`${config.base}/auth/login`, {
        email: config.email, password: config.password,
      }, { timeout: 15000, maxRedirects: 0 });
      token = response.data?.token;
      if (typeof token !== 'string' || !token) throw new Error('Flexiworld login returned no token');
      this.token = token;
      this.tokenExpiresAt = Date.now() + 5 * 60 * 1000;
    }
    try {
      const response = await axios.request({
        url: `${config.base}${path}`, method: data === undefined ? 'GET' : 'POST', data,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        timeout: 30000, maxRedirects: 0,
      });
      if (!response.data || typeof response.data !== 'object') throw new Error('Invalid Flexiworld response');
      if (response.data.error || response.data.success === false) throw new Error(String(response.data.error || response.data.message || 'Flexiworld rejected request'));
      return response.data;
    } catch (error) {
      if (retry && this.isUnauthorized(error)) {
        this.token = undefined;
        return this.request(path, data, false);
      }
      // Do not replay a booking after a timeout: its outcome may be unknown.
      throw error;
    }
  }
  private token?: string;
  private tokenExpiresAt = 0;

  async getWarehouses(): Promise<Json[]> {
    const result = await this.request('/shipment/warehouses');
    if (!Array.isArray(result.warehouses)) throw new Error('Flexiworld returned an invalid warehouse list');
    return result.warehouses;
  }

  async getWarehouse(id: string | number): Promise<Json> {
    if (!/^\d+$/.test(String(id))) throw new Error('Flexiworld warehouse id must be numeric');
    return this.request(`/shipment/warehouse/${id}`);
  }

  async createWarehouse(payload: Json): Promise<string> {
    const result = await this.request('/shipment/warehouse/create', payload);
    const code = result.warehouse_code;
    if ((typeof code !== 'string' && typeof code !== 'number') || !String(code).trim()) {
      throw new Error('Flexiworld warehouse creation returned no warehouse code');
    }
    return String(code);
  }

  async updateWarehouse(id: string | number, payload: Json): Promise<void> {
    if (!/^\d+$/.test(String(id))) throw new Error('Flexiworld warehouse id must be numeric');
    const result = await this.request(`/shipment/warehouse/update/${id}`, payload);
    if (typeof result.message !== 'string' || !/updated/i.test(result.message)) {
      throw new Error('Flexiworld did not confirm the warehouse update');
    }
  }

  async checkServiceability(params: ServiceabilityParams) {
    try {
      const result = await this.request('/shipment/get-serviceability', {
        // Despite the table saying grams, Flexiworld's examples use 1 / 2.5 and
        // production prices 500 as 500 kg. The live API therefore expects kg.
        origin: params.origin, destination: params.destination, weight: Math.max(params.weight / 1000, 0.01),
        cod: params.paymentType === 'cod' ? 'yes' : 'no',
        length: params.length || 0, breadth: params.breadth || 0, height: params.height || 0,
      });
      const rates = Array.isArray(result.data?.rates) ? result.data.rates as Json[] : [];
      const quotes = rates.map((rate) => {
        const upstreamName = String(rate.name || '').trim();
        const amount = Number(rate.total_price ?? rate.courier_charges);
        const upstreamId = Number(rate.id);
        const isDelhiveryFlat = upstreamId === DELHIVERY_FLAT_CODE || upstreamId === LEGACY_DELHIVERY_500G_CODE;
        const courierName = isDelhiveryFlat ? DELHIVERY_FLAT_NAME : upstreamName;
        const carrierId = isDelhiveryFlat ? DELHIVERY_FLAT_CODE : upstreamId;
        return courierName && Number.isFinite(amount) && amount >= 0
          ? { courierName, rate: amount, ...(Number.isSafeInteger(carrierId) ? { carrierId } : {}) }
          : null;
      }).filter((quote): quote is { courierName: string; rate: number; carrierId?: number } => Boolean(quote));
      return this.serviceabilityResult(quotes.length > 0, {
        serviceableCouriers: [...new Set(quotes.map((quote) => quote.courierName))], quotes,
      });
    } catch {
      return this.serviceabilityResult(false);
    }
  }

  private warehousePayload(address: OrderCreationParams['pickup'], requestedName?: unknown): Json {
    const cleanWords = (value: unknown) => String(value ?? '').replace(/[^a-z0-9 ]/gi, ' ').replace(/\s+/g, ' ').trim();
    const contact = cleanWords(address.contactName).slice(0, 20) || 'Searchcraft User';
    const name = (cleanWords(requestedName) || `Searchcraft ${address.pincode}`).slice(0, 40);
    return {
      name, contact_name: contact.length >= 2 ? contact : 'Searchcraft User', phone: address.phone,
      address_1: address.addressLine1, address_2: address.addressLine2 || undefined,
      city: address.city, state: address.state, zip: address.pincode,
      hide_label_address: 1, hide_label_pickup_mobile: 1, hide_label_products: 1,
    };
  }

  private async resolveWarehouseCode(
    address: OrderCreationParams['pickup'], explicit: unknown, requestedName?: unknown,
  ): Promise<string> {
    const normalize = (value: unknown) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const find = (warehouses: Json[]) => {
      const pincodeMatches = warehouses.filter((warehouse) => String(warehouse.zipcode) === address.pincode);
      const exact = pincodeMatches.find((warehouse) =>
        normalize(warehouse.address_line_1) === normalize(address.addressLine1) &&
        normalize(warehouse.address_line_2) === normalize(address.addressLine2));
      const configured = explicit
        ? pincodeMatches.find((warehouse) => String(warehouse.warehouse_id) === String(explicit))
        : undefined;
      return configured ?? exact ?? (pincodeMatches.length === 1 ? pincodeMatches[0] : undefined);
    };
    const existing = find(await this.getWarehouses());
    if (existing) return String(existing.warehouse_id);
    try {
      return await this.createWarehouse(this.warehousePayload(address, requestedName));
    } catch (error) {
      const concurrent = find(await this.getWarehouses());
      if (concurrent) return String(concurrent.warehouse_id);
      throw error;
    }
  }

  async createOrder(params: OrderCreationParams) {
    try {
      if (params.orderType !== 'B2C') throw new Error('Flexiworld B2B booking is not documented by the supplied API');
      const config = await this.configuration();
      const metadata = params.metaData ?? {};
      // Serviceability can expose a legacy upstream code while the local
      // catalog keeps the requested stable courier code. Prefer the explicit
      // upstream booking code when present.
      const courierCode = Number(metadata.upstreamCourierCode ?? metadata.courier_code ?? metadata.courierCode);
      if (!Number.isSafeInteger(courierCode) || courierCode <= 0) throw new Error('Set a confirmed Flexiworld courier_code in courier metadata');
      const warehouseCode = await this.resolveWarehouseCode(
        params.pickup, metadata.warehouse_code ?? config.warehouseCode,
        metadata.pickupLocation ?? metadata.warehouseName,
      );
      const rtoCode = params.rtoAddress
        ? await this.resolveWarehouseCode(
          params.rtoAddress, metadata.rto_warehouse_code ?? config.rtoWarehouseCode,
          metadata.rtoLocation ?? metadata.rtoWarehouseName,
        )
        : warehouseCode;
      const splitName = (name: string) => {
        const [first_name, ...rest] = name.trim().split(/\s+/);
        return { first_name, last_name: rest.join(' ') };
      };
      const shipping = {
        ...splitName(params.delivery.name), contact_no: params.delivery.phone,
        address_1: params.delivery.addressLine1, address_2: params.delivery.addressLine2 || '',
        pincode: params.delivery.pincode, city: params.delivery.city, state: params.delivery.state,
        country: params.delivery.country || 'India', company: params.companyName || '', gst: params.companyGst || '',
      };
      if (config.policyAccepted !== 'true') throw new Error('Confirm Flexiworld shipping terms using policyAccepted=true in provider settings');
      const response = await this.request('/shipment/create', {
        pay_mode: params.paymentType, order_no: params.orderId, billing: shipping, shipping,
        currency: 'INR', policy_accepted: true, ship_charges: params.shippingCharges ?? 0,
        discount: params.discount ?? 0,
        ...(params.paymentType === 'cod' ? { collectable_amount: params.codAmount || params.orderAmount } : {}),
        box_data: [{ length: params.length, breadth: params.breadth, height: params.height,
          weight: params.weight / 1000, invoice_no: params.invoices?.[0]?.invoiceNumber || params.orderId,
          identical_box_count: 1,
          items: params.products.map(p => ({ item_name: p.name, qnt: p.quantity, amt: p.unitPrice,
            hsnCode: p.hsn || '', sku: p.sku || p.name })) }],
        courier_code: courierCode, warehouse_code: warehouseCode, rto_warehouse_code: rtoCode,
      });
      const awb = findTrackingNumber(response);
      if ((typeof awb !== 'string' && typeof awb !== 'number') || !String(awb).trim()) throw new Error('Flexiworld returned no tracking number; reconcile the order before retrying');
      return this.orderResult({ success: true, awb: String(awb), rawResponse: response });
    } catch (error) {
      return this.orderResult({ success: false, error: this.formatError(error) });
    }
  }

  private async shipmentAction(path: string, awb: string) {
    try {
      const result = await this.request(path, { tracking_numbers: [awb] });
      const message = result.message && typeof result.message === 'object' ? result.message as Json : result;
      const failed = Object.prototype.hasOwnProperty.call(message, 'failed') ? message.failed : result.failed;
      if (failed !== null && !Array.isArray(failed)) {
        throw new Error('Flexiworld action response has no failure list; verify outcome before retrying');
      }
      if (Array.isArray(failed) && failed.length) return { success: false, error: JSON.stringify(failed) };
      const confirmation = message.success ?? result.success ?? (typeof result.message === 'string' ? result.message : '');
      if (typeof confirmation !== 'string' || !/success/i.test(confirmation)) throw new Error('Flexiworld did not confirm success');
      return { success: true };
    } catch (error) { return { success: false, error: this.formatError(error) }; }
  }
  async cancelOrder(awb: string) { return this.shipmentAction('/shipment/cancel', awb); }
  async requestPickup(awb: string, _params: { pickupDate?: string; pickupTime?: string; pickupLocation?: string; shipmentId?: string }) {
    return this.shipmentAction('/shipment/pickup', awb);
  }
  async ndrAction() { return { success: false, error: 'Flexiworld NDR actions are not available in the documented API' }; }
  async trackOrder(awb: string) { return this.request('/shipment/track', { tracking_number: awb }); }

  async fetchLabelPdf(awb: string): Promise<Buffer | null> {
    const result = await this.request('/shipment/generate-label', { tracking_numbers: [awb] });
    const url = new URL(result.label_url);
    if (url.protocol !== 'https:' || url.username || url.password ||
        !(url.hostname === 'flexiworld.in' || url.hostname.endsWith('.flexiworld.in'))) throw new Error('Unexpected Flexiworld label host');
    const response = await axios.get(url.href, { responseType: 'arraybuffer', timeout: 30000,
      maxRedirects: 3, maxContentLength: 20 * 1024 * 1024,
      beforeRedirect: (options) => {
        const hostname = options.hostname || '';
        if (options.protocol !== 'https:' ||
            !(hostname === 'flexiworld.in' || hostname.endsWith('.flexiworld.in'))) {
          throw new Error('Unexpected Flexiworld label redirect host');
        }
      },
    });
    const pdf = Buffer.from(response.data);
    if (!pdf.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error('Flexiworld label is not a PDF');
    return pdf;
  }
}

function findTrackingNumber(value: unknown, depth = 0): string | number | undefined {
  if (!value || depth > 4 || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  for (const key of ['tracking_number', 'trackingNumber', 'awb_number', 'awbNumber', 'awb', 'awb_no']) {
    const candidate = record[key];
    if ((typeof candidate === 'string' || typeof candidate === 'number') && String(candidate).trim()) return candidate;
  }
  for (const child of Object.values(record)) {
    const found = findTrackingNumber(child, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}
