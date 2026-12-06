import { test } from "node:test";
import assert from "node:assert/strict";
import { axios } from "../src/services/providers/BaseProvider.js";
import { ShiprocketProvider } from "../src/services/providers/ShiprocketProvider.js";

const account = {
  id: "shiprocket-test",
  slug: "shiprocket",
  name: "Shiprocket-test",
  credentials: { b2c: { values: { email: "test@example.invalid", password: "fake-test-only" } } },
};

test("booking registers a missing pickup nickname and retries exactly once", async () => {
  const original = axios.request;
  const calls: any[] = [];
  let createAttempts = 0;
  try {
    axios.request = (async (config: any) => {
      calls.push(config);
      if (config.url.endsWith("/auth/login")) return { status: 200, data: { token: "fake" } };
      if (config.url.endsWith("/orders/create/adhoc")) {
        createAttempts += 1;
        if (createAttempts === 1) {
          const error = new Error("Request failed") as Error & { response: { status: number; data: unknown } };
          error.response = { status: 422, data: { message: "Wrong Pickup location entered. Please choose one location from the data given" } };
          throw error;
        }
        return { status: 200, data: { order_id: 101, shipment_id: 202 } };
      }
      if (config.url.endsWith("/settings/company/addpickup")) {
        return { status: 200, data: { success: true, address: { pickup_location: "Delhi Hub" } } };
      }
      if (config.url.endsWith("/courier/assign/awb")) {
        return { status: 200, data: { response: { data: { awb_code: "AWB123" } } } };
      }
      throw new Error(`Unexpected request ${config.url}`);
    }) as typeof axios.request;

    const result = await new ShiprocketProvider(account).createOrder({
      orderId: "ORDER-1",
      orderType: "B2C",
      paymentType: "prepaid",
      orderDate: "2026-10-22",
      pickup: {
        contactName: "Seller",
        phone: "9999999999",
        addressLine1: "Test Road",
        city: "Delhi",
        state: "Delhi",
        country: "India",
        pincode: "110001",
      },
      delivery: {
        name: "Buyer",
        phone: "8888888888",
        email: "buyer@example.invalid",
        addressLine1: "Buyer Road",
        city: "Delhi",
        state: "Delhi",
        country: "India",
        pincode: "110002",
      },
      weight: 500,
      length: 10,
      breadth: 10,
      height: 10,
      products: [{ name: "Product", quantity: 1, unitPrice: 100 }],
      orderAmount: 100,
      codAmount: 0,
      metaData: { pickupLocation: "Delhi Hub", pickupEmail: "seller@example.invalid", courierId: 55 },
    });

    assert.equal(result.success, true);
    assert.equal(result.awb, "AWB123");
    assert.equal(createAttempts, 2);
    assert.equal(calls.filter((call) => call.url.endsWith("/settings/company/addpickup")).length, 1);
    assert.equal(calls.find((call) => call.url.endsWith("/settings/company/addpickup")).data.pickup_location, "Delhi Hub");
    assert.equal(calls.filter((call) => call.url.endsWith("/orders/create/adhoc"))[1].data.pickup_location, "Delhi Hub");
  } finally {
    axios.request = original;
  }
});

test("booking repairs a missing pickup nickname returned with HTTP 200", async () => {
  const original = axios.request;
  let createAttempts = 0;
  let pickupRegistrations = 0;
  try {
    axios.request = (async (config: any) => {
      if (config.url.endsWith("/auth/login")) return { status: 200, data: { token: "fake" } };
      if (config.url.endsWith("/orders/create/adhoc")) {
        createAttempts += 1;
        if (createAttempts === 1) {
          return { status: 200, data: { message: "Wrong Pickup location entered. Please choose one location from the data given" } };
        }
        return { status: 200, data: { order_id: 303, shipment_id: 404 } };
      }
      if (config.url.endsWith("/settings/company/addpickup")) {
        pickupRegistrations += 1;
        return { status: 200, data: { success: true, address: { pickup_location: "Delhi Hub" } } };
      }
      if (config.url.endsWith("/courier/assign/awb")) {
        return { status: 200, data: { response: { data: { awb_code: "AWB200" } } } };
      }
      throw new Error(`Unexpected request ${config.url}`);
    }) as typeof axios.request;

    const result = await new ShiprocketProvider(account).createOrder({
      orderId: "ORDER-200",
      orderType: "B2C",
      paymentType: "prepaid",
      orderDate: "2026-10-22",
      pickup: { contactName: "Seller", phone: "9050790505", addressLine1: "Test Road", city: "Delhi", state: "Delhi", country: "India", pincode: "110001" },
      delivery: { name: "Buyer", phone: "9050790505", addressLine1: "Buyer Road", city: "Delhi", state: "Delhi", country: "India", pincode: "110002" },
      weight: 500,
      length: 10,
      breadth: 10,
      height: 10,
      products: [{ name: "Product", quantity: 1, unitPrice: 100 }],
      orderAmount: 100,
      codAmount: 0,
      metaData: { pickupLocation: "Delhi Hub", pickupEmail: "seller@example.invalid", courierId: 55 },
    });

    assert.equal(result.success, true);
    assert.equal(result.awb, "AWB200");
    assert.equal(createAttempts, 2);
    assert.equal(pickupRegistrations, 1);
  } finally {
    axios.request = original;
  }
});
