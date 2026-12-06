import { test } from "node:test";
import assert from "node:assert/strict";
import { axios } from "../src/services/providers/BaseProvider.js";
import { ShipmaxxProvider } from "../src/services/providers/ShipmaxxProvider.js";
import { normalizeShipmaxxTracking } from "../src/services/trackingPoller.js";
import { resolveOrderStatus } from "../src/config/courierStatusMap.js";

const address = {
  contactName: "Seller",
  name: "Buyer",
  phone: "9999999999",
  addressLine1: "Test Road",
  city: "Delhi",
  state: "Delhi",
  country: "India",
  pincode: "110001",
};

function account(id: string, values: Record<string, string> = {}) {
  return {
    id,
    slug: "shipmaxx",
    name: "ShipMaxx-test",
    credentials: { b2c: { values: { email: "test@example.invalid", password: "fake-test-only", channelId: "12", warehouseId: "34", ...values } } },
  };
}

test("serviceability exposes only the four configured ShipMaxx carrier variants", async () => {
  const request = axios.request;
  try {
    axios.request = (async (config: any) => {
      if (config.url.endsWith("/auth/login")) return { status: 200, data: { access_token: "fake" } };
      assert.equal(config.data.weight_kg, 0.5);
      assert.equal(config.data.source_pincode, "110001");
      assert.equal(config.data.payment_type, "prepaid");
      return { status: 200, data: [
        { carrier_id: 74, is_serviceable: true },
        { carrier_id: 77, is_serviceable: true },
        { carrier_id: 79, is_serviceable: false },
        { carrier_id: 999, is_serviceable: true },
      ] };
    }) as typeof axios.request;
    const result = await new ShipmaxxProvider(account("shipmaxx-serviceability")).checkServiceability({
      origin: "110001", destination: "400001", weight: 500, paymentType: "prepaid",
    });
    assert.equal(result.serviceable, true);
    assert.deepEqual(result.serviceableCouriers, ["Blue Dart Air 500g", "Blue Dart Surface 500g"]);
    assert.deepEqual(result.quotes, []);
  } finally {
    axios.request = request;
  }
});

test("serviceability exposes live ShipMaxx quotes for seller checkout", async () => {
  const request = axios.request;
  try {
    axios.request = (async (config: any) => {
      if (config.url.endsWith("/auth/login")) return { status: 200, data: { access_token: "fake" } };
      return { status: 200, data: [
        { carrier_id: 77, rate: 37.76, is_serviceable: true },
        { carrier_id: 74, rate: 53.1, is_serviceable: true },
        { carrier_id: 79, rate: 0, is_serviceable: true },
      ] };
    }) as typeof axios.request;
    const result = await new ShipmaxxProvider(account("shipmaxx-live-rates")).checkServiceability({
      origin: "122505", destination: "126116", weight: 500, paymentType: "prepaid", orderAmount: 100,
    });
    assert.deepEqual(result.quotes, [
      { courierName: "Blue Dart Surface 500g", rate: 37.76, carrierId: 77 },
      { courierName: "Blue Dart Air 500g", rate: 53.1, carrierId: 74 },
    ]);
  } finally {
    axios.request = request;
  }
});

test("booking creates the order then assigns the selected Blue Dart variant", async () => {
  const request = axios.request;
  const calls: any[] = [];
  try {
    axios.request = (async (config: any) => {
      calls.push(config);
      if (config.url.endsWith("/auth/login")) return { status: 200, data: { access_token: "fake" } };
      if (config.url.endsWith("/warehouses")) return { status: 200, data: [{ id: 34, pincode: "110001", address: "Test Road", city: "Delhi", state: "Delhi" }] };
      if (config.url.endsWith("/orders/create")) return { status: 202, data: { status: "success", data: { order_id: 456 } } };
      return { status: 200, data: { success: true, awb: "BD123", label_url: "https://example.invalid/label.pdf" } };
    }) as typeof axios.request;

    const result = await new ShipmaxxProvider(account("shipmaxx-booking")).createOrder({
      orderId: "ORDER-1",
      orderType: "B2C",
      paymentType: "cod",
      orderDate: "2026-10-21",
      pickup: address,
      delivery: { ...address, name: "Buyer" },
      weight: 2000,
      length: 20,
      breadth: 15,
      height: 10,
      products: [{ name: "Product", sku: "SKU-1", quantity: 1, unitPrice: 100 }],
      orderAmount: 100,
      codAmount: 100,
      metaData: { carrierVariantId: 79 },
    });

    assert.equal(result.success, true);
    assert.equal(result.awb, "BD123");
    const orderCall = calls.find((call) => call.url.endsWith("/orders/create"));
    const shipmentCall = calls.find((call) => call.url.endsWith("/shipping/create-shipment"));
    assert.equal(orderCall.data.package.weight, 2);
    assert.equal(orderCall.data.payment_method, "cod");
    assert.deepEqual(shipmentCall.data, { order_id: "456", warehouse_id: 34, carrier_variant_id: 79 });
  } finally {
    axios.request = request;
  }
});

test("booking fails safely when the ShipMaxx channel ID is missing", async () => {
  const request = axios.request;
  try {
    axios.request = (async (config: any) => ({
      status: 200,
      data: config.url.endsWith("/auth/login") ? { access_token: "fake" } : {},
    })) as typeof axios.request;
    const result = await new ShipmaxxProvider(account("shipmaxx-missing-ids", { channelId: "", warehouseId: "" })).createOrder({
      orderId: "ORDER-2", orderType: "B2C", paymentType: "prepaid", orderDate: "2026-10-21",
      pickup: address, delivery: { ...address, name: "Buyer" }, weight: 500, length: 10, breadth: 10, height: 10,
      products: [{ name: "Product", quantity: 1, unitPrice: 100 }], orderAmount: 100, codAmount: 0,
      metaData: { carrierVariantId: 74 },
    });
    assert.equal(result.success, false);
    assert.match(result.error ?? "", /channel ID/i);
  } finally {
    axios.request = request;
  }
});

test("booking creates a ShipMaxx pickup warehouse when no location matches", async () => {
  const request = axios.request;
  const calls: any[] = [];
  try {
    axios.request = (async (config: any) => {
      calls.push(config);
      if (config.url.endsWith("/auth/login")) return { status: 200, data: { access_token: "fake" } };
      if (config.url.endsWith("/warehouses") && config.method === "GET") return { status: 200, data: [] };
      if (config.url.endsWith("/warehouses/create")) return { status: 200, data: { id: 99 } };
      if (config.url.endsWith("/orders/create")) return { status: 202, data: { data: { order_id: 457 } } };
      return { status: 200, data: { success: true, awb: "BD124" } };
    }) as typeof axios.request;

    const result = await new ShipmaxxProvider(account("shipmaxx-auto-warehouse", { warehouseId: "" })).createOrder({
      orderId: "ORDER-3", orderType: "B2C", paymentType: "prepaid", orderDate: "2026-10-22",
      pickup: address, delivery: { ...address, name: "Buyer", pincode: "400001" }, weight: 500, length: 10, breadth: 10, height: 10,
      products: [{ name: "Product", quantity: 1, unitPrice: 100 }], orderAmount: 100, codAmount: 0,
      metaData: { carrierVariantId: 74 },
    });
    assert.equal(result.success, true);
    assert.equal(calls.find((call) => call.url.endsWith("/warehouses/create")).data.pincode, "110001");
    assert.equal(calls.find((call) => call.url.endsWith("/orders/create")).data.pickup_address_id, 99);
  } finally {
    axios.request = request;
  }
});

test("booking resumes an existing ShipMaxx order without creating a duplicate", async () => {
  const request = axios.request;
  const calls: any[] = [];
  try {
    axios.request = (async (config: any) => {
      calls.push(config);
      if (config.url.endsWith("/auth/login")) return { status: 200, data: { access_token: "fake" } };
      if (config.url.endsWith("/warehouses")) return { status: 200, data: [{ id: 34, pincode: "110001", address: "Test Road", city: "Delhi", state: "Delhi" }] };
      if (config.url.endsWith("/orders")) return { status: 200, data: { data: [{ order_id: 329990, order_number: "ORDER-4", awb: null, shipments: [] }] } };
      if (config.url.endsWith("/shipping/create-shipment")) return { status: 200, data: { success: true, awb: "BD125" } };
      throw new Error(`Unexpected request ${config.url}`);
    }) as typeof axios.request;

    const result = await new ShipmaxxProvider(account("shipmaxx-resume")).createOrder({
      orderId: "ORDER-4", orderType: "B2C", paymentType: "prepaid", orderDate: "2026-10-22",
      pickup: address, delivery: { ...address, name: "Buyer" }, weight: 500, length: 10, breadth: 10, height: 10,
      products: [{ name: "Product", quantity: 1, unitPrice: 100 }], orderAmount: 100, codAmount: 0,
      metaData: { carrierVariantId: 77 },
    });

    assert.equal(result.success, true);
    assert.equal(result.awb, "BD125");
    assert.equal(result.providerOrderId, "329990");
    assert.equal(calls.some((call) => call.url.endsWith("/orders/create")), false);
  } finally {
    axios.request = request;
  }
});

test("booking recovers an AWB when ShipMaxx shipment creation times out", async () => {
  const request = axios.request;
  try {
    axios.request = (async (config: any) => {
      if (config.url.endsWith("/auth/login")) return { status: 200, data: { access_token: "fake" } };
      if (config.url.endsWith("/warehouses")) return { status: 200, data: [{ id: 34, pincode: "110001", address: "Test Road", city: "Delhi", state: "Delhi" }] };
      if (config.url.endsWith("/orders") && !config.url.endsWith("/orders/500")) return { status: 200, data: { data: [{ order_id: 500, order_number: "ORDER-5", shipments: [] }] } };
      if (config.url.endsWith("/shipping/create-shipment")) throw new Error("timeout");
      if (config.url.endsWith("/orders/500")) return { status: 200, data: { data: { order: { order_id: 500, awb: "BD126" } } } };
      throw new Error(`Unexpected request ${config.url}`);
    }) as typeof axios.request;

    const result = await new ShipmaxxProvider(account("shipmaxx-timeout-recovery")).createOrder({
      orderId: "ORDER-5", orderType: "B2C", paymentType: "prepaid", orderDate: "2026-10-22",
      pickup: address, delivery: { ...address, name: "Buyer" }, weight: 500, length: 10, breadth: 10, height: 10,
      products: [{ name: "Product", quantity: 1, unitPrice: 100 }], orderAmount: 100, codAmount: 0,
      metaData: { carrierVariantId: 77 },
    });

    assert.equal(result.success, true);
    assert.equal(result.awb, "BD126");
    assert.equal(result.providerOrderId, "500");
  } finally {
    axios.request = request;
  }
});

test("pickup initiation manifests the booked shipment in ShipMaxx", async () => {
  const request = axios.request;
  const calls: any[] = [];
  try {
    axios.request = (async (config: any) => {
      calls.push(config);
      if (config.url.endsWith("/auth/login")) return { status: 200, data: { access_token: "fake" } };
      if (config.url.endsWith("/shipping/manifest/BD127")) {
        return { status: 200, data: Buffer.from("%PDF-1.7\nmanifest") };
      }
      throw new Error(`Unexpected request ${config.url}`);
    }) as typeof axios.request;

    const result = await new ShipmaxxProvider(account("shipmaxx-manifest")).requestPickup("BD127");

    assert.deepEqual(result, { success: true });
    const manifestCall = calls.find((call) => call.url.endsWith("/shipping/manifest/BD127"));
    assert.equal(manifestCall.method, "GET");
    assert.equal(manifestCall.responseType, "arraybuffer");
  } finally {
    axios.request = request;
  }
});

test("pickup initiation fails safely when ShipMaxx rejects the manifest", async () => {
  const request = axios.request;
  try {
    axios.request = (async (config: any) => {
      if (config.url.endsWith("/auth/login")) return { status: 200, data: { access_token: "fake" } };
      throw new Error("manifest rejected");
    }) as typeof axios.request;

    const result = await new ShipmaxxProvider(account("shipmaxx-manifest-failure")).requestPickup("BD128");
    assert.equal(result.success, false);
    assert.match(result.error ?? "", /manifest rejected/i);
  } finally {
    axios.request = request;
  }
});

test("tracking normalizes ShipMaxx system status and selects the newest event", () => {
  const payload = normalizeShipmaxxTracking("78004582445", {
    current_status: "INT",
    history: [
      {
        status: "SHIPMENT OUTSCANNED TO NETWORK",
        timestamp: "2026-10-28T05:19:00",
        location: "NEW DELHI",
        description: "SHIPMENT OUTSCANNED TO NETWORK",
        system_status_code: "INT",
        system_status_name: "In-Transit",
      },
      {
        status: "PICK UP SCAN ON FIELD",
        timestamp: "2026-10-27T16:57:00",
        location: "NEW DELHI",
        system_status_code: "PKD",
        system_status_name: "Pickup Done",
      },
      {
        status: "Booked",
        timestamp: "2026-10-25T12:04:31.34",
        system_status_code: "SPB",
        system_status_name: "Shipment Booked",
      },
    ],
  });

  assert.ok(payload);
  assert.equal(payload.courierStatus, "In-Transit");
  assert.equal(payload.courierStatusCode, "INT");
  assert.equal(payload.eventTimestamp, "2026-10-28T05:19:00");
  assert.equal(payload.location, "NEW DELHI");
  assert.equal(
    resolveOrderStatus("shipmaxx", payload.courierStatus, payload.remark, payload.courierStatusCode),
    "in_transit",
  );
});

test("tracking supports ShipMaxx history in oldest-first order", () => {
  const payload = normalizeShipmaxxTracking("AWB-OLD-FIRST", {
    data: {
      current_status: "PKD",
      history: [
        {
          status: "Booked",
          timestamp: "2026-10-25T12:04:31.34",
          system_status_code: "SPB",
          system_status_name: "Shipment Booked",
        },
        {
          status: "PICK UP SCAN ON FIELD",
          timestamp: "2026-10-27T16:57:00",
          system_status_code: "PKD",
          system_status_name: "Pickup Done",
        },
      ],
    },
  });

  assert.ok(payload);
  assert.equal(payload.courierStatus, "Pickup Done");
  assert.equal(payload.courierStatusCode, "PKD");
  assert.equal(resolveOrderStatus("shipmaxx", payload.courierStatus, "", payload.courierStatusCode), "pickup_initiated");
});
