import { test } from 'node:test';
import assert from 'node:assert/strict';
import { axios } from '../src/services/providers/BaseProvider.js';
import { FlexiworldProvider } from '../src/services/providers/FlexiworldProvider.js';
import { normalizeFlexiworldTracking } from '../src/services/providers/flexiworldTracking.js';
import { resolveOrderStatus } from '../src/config/courierStatusMap.js';

const account = { id: 'test', slug: 'flexiworld', name: 'test', credentials: { b2c: { values: {
  email: 'test@example.invalid', password: 'fake-test-only', apiBaseUrl: 'https://uat.flexiworld.in/api/v1/customer', policyAccepted: 'true',
} } } };

test('tracking picks newest timestamp, preserves return statuses, ignores unrelated AWBs', () => {
  const result = normalizeFlexiworldTracking('A1', { data: { tracking_history: [
    { awb_number: 'A1', ship_status: 'in transit', event_time: '100' },
    { awb_number: 'A1', ship_status: 'rto delivered', event_time: '200' },
    { awb_number: 'OTHER', ship_status: 'delivered', event_time: '300' },
  ] } });
  assert.equal(result?.eventTimestamp, '1970-01-01T00:03:20.000Z');
  assert.equal(resolveOrderStatus('flexiworld', result!.courierStatus), 'rto_delivered');
  assert.equal(normalizeFlexiworldTracking('A1', { data: { tracking_history: [] } }), null);
});

test('pickup partial failures are not reported as successful', async () => {
  const post = axios.post, request = axios.request;
  try {
    axios.post = (async () => ({ data: { token: 'fake' } })) as typeof axios.post;
    axios.request = (async () => ({ data: { message: { success: 'Pickup Scheduled successfully', failed: ['A1 - rejected'] } } })) as typeof axios.request;
    const provider = new FlexiworldProvider(account);
    assert.equal((await provider.requestPickup('A1', {})).success, false);
  } finally { axios.post = post; axios.request = request; }
});

test('serviceability uses the customer API with kg weight and normalizes the production 500g route', async () => {
  const post = axios.post, request = axios.request;
  let call: any;
  try {
    axios.post = (async () => ({ data: { token: 'fake' } })) as typeof axios.post;
    axios.request = (async (config: any) => {
      call = config;
      return { data: { data: { rates: [{ id: '1004', name: 'Delhivery Surface .5 KG', total_price: 74 }] } } };
    }) as typeof axios.request;
    const provider = new FlexiworldProvider(account);
    const result = await provider.checkServiceability({ origin: '110001', destination: '110011', weight: 500, paymentType: 'prepaid' });
    assert.equal(call.url.endsWith('/shipment/get-serviceability'), true);
    assert.equal(call.data.weight, 0.5);
    assert.deepEqual(result.serviceableCouriers, ['Delhivery Flat 500g']);
    assert.deepEqual(result.quotes, [{ courierName: 'Delhivery Flat 500g', rate: 74, carrierId: 1044 }]);
  } finally { axios.post = post; axios.request = request; }
});

test('booking sends kilograms used by production and resolves exact warehouse; no replay on timeout', async () => {
  const post = axios.post, request = axios.request;
  const calls: any[] = [];
  const address = { contactName: 'Test', phone: '9999999999', addressLine1: 'Test Road', city: 'Delhi', state: 'Delhi', country: 'India', pincode: '110001' };
  const params = { orderId: 'TEST', orderType: 'B2C' as const, paymentType: 'prepaid' as const, orderDate: '2026-10-19', pickup: address,
    delivery: { ...address, name: 'Test Buyer' }, weight: 1500, length: 10, breadth: 10, height: 10,
    products: [{ name: 'Book', quantity: 1, unitPrice: 100 }], orderAmount: 100, codAmount: 0, metaData: { courier_code: 12 } };
  try {
    axios.post = (async () => ({ data: { token: 'fake' } })) as typeof axios.post;
    axios.request = (async (config: any) => {
      calls.push(config);
      return { data: config.method === 'GET' ? { warehouses: [{ warehouse_id: 'W1', zipcode: '110001', address_line_1: 'Test Road' }] } : { tracking_number: 'A1' } };
    }) as typeof axios.request;
    const provider = new FlexiworldProvider(account);
    assert.equal((await provider.createOrder(params)).awb, 'A1');
    const payload = calls.find(c => c.url.endsWith('/create')).data;
    assert.equal(payload.box_data[0].weight, 1.5);
    assert.equal(payload.warehouse_code, 'W1');
    assert.equal(payload.rto_warehouse_code, 'W1');
    let bookings = 0;
    axios.request = (async (config: any) => {
      if (config.method === 'GET') return { data: { warehouses: [{ warehouse_id: 'W1', zipcode: '110001', address_line_1: 'Test Road' }] } };
      bookings++; throw new Error('timeout');
    }) as typeof axios.request;
    assert.equal((await provider.createOrder(params)).success, false);
    assert.equal(bookings, 1);
  } finally { axios.post = post; axios.request = request; }
});

test('booking creates a missing warehouse and uses its returned code', async () => {
  const post = axios.post, request = axios.request;
  const calls: any[] = [];
  const address = { contactName: 'Test Seller', phone: '9999999999', addressLine1: 'Test Road', city: 'Delhi', state: 'Delhi', country: 'India', pincode: '110001' };
  try {
    axios.post = (async () => ({ data: { token: 'fake' } })) as typeof axios.post;
    axios.request = (async (config: any) => {
      calls.push(config);
      if (config.url.endsWith('/shipment/warehouses')) return { data: { warehouses: [] } };
      if (config.url.endsWith('/shipment/warehouse/create')) return { data: { message: 'Warehouse Created', warehouse_code: 501 } };
      if (config.url.endsWith('/shipment/create')) return { data: { message: 'Shipment Booked Successfully', tracking_number: 'A2' } };
      throw new Error(`Unexpected URL ${config.url}`);
    }) as typeof axios.request;
    const provider = new FlexiworldProvider(account);
    const result = await provider.createOrder({ orderId: 'TEST-WH', orderType: 'B2C', paymentType: 'prepaid', orderDate: '2026-10-22',
      pickup: address, delivery: { ...address, name: 'Buyer' }, weight: 500, length: 10, breadth: 10, height: 10,
      products: [{ name: 'Book', quantity: 1, unitPrice: 100 }], orderAmount: 100, codAmount: 0,
      metaData: { courier_code: 1044, pickupLocation: 'Delhi Warehouse' } });
    assert.equal(result.awb, 'A2');
    const warehouseCall = calls.find((call) => call.url.endsWith('/shipment/warehouse/create'));
    assert.equal(warehouseCall.data.zip, '110001');
    assert.equal(warehouseCall.data.hide_label_address, 1);
    const bookingCall = calls.find((call) => call.url.endsWith('/shipment/create'));
    assert.equal(bookingCall.data.warehouse_code, '501');
  } finally { axios.post = post; axios.request = request; }
});

test('pickup and cancellation accept the documented nested success response', async () => {
  const post = axios.post, request = axios.request;
  try {
    axios.post = (async () => ({ data: { token: 'fake' } })) as typeof axios.post;
    axios.request = (async (config: any) => ({ data: { message: {
      success: config.url.endsWith('/pickup') ? 'Pickup Scheduled successfully' : 'Shipments cancelled successfully',
      failed: null,
    } } })) as typeof axios.request;
    const provider = new FlexiworldProvider(account);
    assert.equal((await provider.requestPickup('A1', {})).success, true);
    assert.equal((await provider.cancelOrder('A1')).success, true);
  } finally { axios.post = post; axios.request = request; }
});

test('label download follows only a small number of Flexiworld-hosted redirects', async () => {
  const post = axios.post, request = axios.request, get = axios.get;
  try {
    axios.post = (async () => ({ data: { token: 'fake' } })) as typeof axios.post;
    axios.request = (async () => ({ data: { label_url: 'https://uat.flexiworld.in/labels/A1' } })) as typeof axios.request;
    axios.get = (async (_url: string, config: any) => {
      assert.equal(config.maxRedirects, 3);
      assert.doesNotThrow(() => config.beforeRedirect({ protocol: 'https:', hostname: 'cdn.flexiworld.in' }));
      assert.throws(() => config.beforeRedirect({ protocol: 'https:', hostname: 'example.com' }));
      return { data: Buffer.from('%PDF-test') };
    }) as typeof axios.get;
    const provider = new FlexiworldProvider(account);
    assert.equal((await provider.fetchLabelPdf('A1'))?.subarray(0, 5).toString(), '%PDF-');
  } finally { axios.post = post; axios.request = request; axios.get = get; }
});
