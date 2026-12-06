/**
 * All external / third-party URLs used across the server.
 * Grouped by service provider — each section defines a `baseUrl`
 * and endpoints are built from it so we never duplicate the origin.
 * Every value falls back to an env-var override per environment.
 */

const delhiveryBase =
  process.env.DELHIVERY_BASE_URL || "https://track.delhivery.com";

const xpressbeesBase =
  process.env.XPRESSBEES_API_URL || "https://ship.xpressbees.com";

const ekartBase =
  process.env.EKART_API_URL || "https://app.elite.ekartlogistics.in";

const shipexBase =
  process.env.SHIPEX_BASE_URL || "https://api.shiproxx.com";

// Shiprocket (aggregator) — single REST base for all external endpoints.
// API reference: https://apidocs.shiprocket.in/
const shiprocketBase =
  process.env.SHIPROCKET_API_URL || "https://apiv2.shiprocket.in/v1/external";

// NimbusPost (aggregator) — single REST base for all external endpoints.
// We integrate the *Partners API* (email/password → Bearer JWT):
//   https://documenter.getpostman.com/view/9692837/TW6wHnoz
// NimbusPost also publishes a *Seller API* on a different host with `NP-API-KEY`
// header auth (https://documenter.getpostman.com/view/9692837/SWE6beC7). That one
// has no rate/serviceability and no NDR endpoint, so it is not used here.
const nimbuspostBase =
  process.env.NIMBUSPOST_API_URL || "https://api.nimbuspost.com/v1";

// NimbusPost Seller API base — only used for the few actions the Partners API
// does not expose (pickup request, label by shipment id). Auth is the dashboard
// API key sent as an `NP-API-KEY` header, NOT the Partners JWT.
const nimbuspostSellerBase =
  process.env.NIMBUSPOST_SELLER_API_URL || "https://ship.nimbuspost.com/api";

const shipmaxxBase =
  process.env.SHIPMAXX_API_URL || "https://appapi.losung360.com/external/v1";

// Delhivery B2B (LTL — Less-than-Truckload) — separate base URL from B2C.
// Prod: https://ltl-clients-api.delhivery.com
// Dev:  https://ltl-clients-api-dev.delhivery.com
const delhiveryB2bBase =
  process.env.DELHIVERY_B2B_BASE_URL || "https://ltl-clients-api.delhivery.com";

// DTDC PX (B2C / Express) — three distinct hosts:
//   - pxapi.dtdc.in            → booking, label, cancel (api-key auth)
//   - blktracksvc.dtdc.com     → tracking auth + tracking pull (x-access-token)
//   - smarttrack.ctbsplus.dtdc.com → public pincode-pair serviceability (no auth)
const dtdcBookingBase =
  process.env.DTDC_BOOKING_BASE_URL || "https://pxapi.dtdc.in";
const dtdcTrackingBase =
  process.env.DTDC_TRACKING_BASE_URL || "https://blktracksvc.dtdc.com";
const dtdcPincodeBase =
  process.env.DTDC_PINCODE_BASE_URL || "http://smarttrack.ctbsplus.dtdc.com";

export const externalUrls = {
  google: {
    /** Google OAuth2 user info endpoint */
    userInfo:
      process.env.GOOGLE_USERINFO_URL ||
      "https://www.googleapis.com/oauth2/v2/userinfo",
  },

  pincode: {
    /** Primary pincode CSV dataset (dropdev) */
    csvPrimary:
      process.env.PINCODE_CSV_PRIMARY_URL ||
      "https://raw.githubusercontent.com/dropdevrahul/pincodes-india/main/pincode.csv",

    /** Secondary/fallback pincode CSV dataset (kishorek) */
    csvFallback:
      process.env.PINCODE_CSV_SECONDARY_URL ||
      "https://raw.githubusercontent.com/kishorek/India-Codes/master/csv/pincodes.csv",

    /** Postal pincode lookup API */
    lookupApi:
      process.env.PINCODE_API_URL || "https://api.postalpincode.in",
  },

  delhivery: {
    baseUrl: delhiveryBase,

    /** Pincode serviceability endpoint */
    serviceability:
      process.env.DELHIVERY_PINCODE_URL ||
      `${delhiveryBase}/c/api/pin-codes/json/`,

    /** Heavy/surface serviceability endpoint */
    heavyServiceability:
      process.env.DELHIVERY_HEAVY_SERVICEABILITY_URL ||
      `${delhiveryBase}/api/dc/fetch/serviceability/pincode`,

    /** Create order / shipment endpoint */
    createOrder:
      process.env.DELHIVERY_CREATE_ORDER_URL ||
      `${delhiveryBase}/api/cmu/create.json`,

    /** Create client warehouse / pickup location endpoint */
    createWarehouse:
      process.env.DELHIVERY_CREATE_WAREHOUSE_URL ||
      `${delhiveryBase}/api/backend/clientwarehouse/create/`,

    /** List client warehouses / pickup locations endpoint */
    listWarehouses:
      process.env.DELHIVERY_LIST_WAREHOUSES_URL ||
      `${delhiveryBase}/api/backend/clientwarehouse/`,

    /** Tracking API (GET ?waybill=xxx) */
    tracking:
      process.env.DELHIVERY_TRACKING_URL ||
      `${delhiveryBase}/api/v1/packages/json/`,

    /** Cancel / Edit shipment endpoint (POST) */
    editOrder:
      process.env.DELHIVERY_EDIT_ORDER_URL ||
      `${delhiveryBase}/api/p/edit`,

    /** Pickup request endpoint */
    pickupRequest:
      process.env.DELHIVERY_PICKUP_URL ||
      `${delhiveryBase}/fm/request/new/`,

    /** NDR action endpoint (async) */
    ndrAction:
      process.env.DELHIVERY_NDR_URL ||
      `${delhiveryBase}/api/p/update`,
  },

  xpressbees: {
    baseUrl: xpressbeesBase,

    /** Franchise login endpoint (returns JWT token) */
    franchiseLogin:
      process.env.XPRESSBEES_FRANCHISE_LOGIN_URL ||
      `${xpressbeesBase}/api/users/franchise_login`,

    /** List franchise couriers */
    couriers:
      process.env.XPRESSBEES_COURIERS_URL ||
      `${xpressbeesBase}/api/franchise/shipments/courier`,

    /** Rate calculator (used for serviceability check) */
    calculatePricing:
      process.env.XPRESSBEES_CALCULATE_PRICING_URL ||
      `${xpressbeesBase}/api/franchise/shipments/calculate_pricing`,

    /** Create shipment order endpoint */
    createOrder:
      process.env.XPRESSBEES_CREATE_ORDER_URL ||
      `${xpressbeesBase}/api/franchise/shipments/`,

    /** B2B create shipment endpoint (Franchise B2B custom API) */
    createB2bOrder:
      process.env.XPRESSBEES_B2B_CREATE_ORDER_URL ||
      `${xpressbeesBase}/api/b2b/shipments`,

    /** B2B cancel shipment endpoint */
    cancelB2bOrder:
      process.env.XPRESSBEES_B2B_CANCEL_URL ||
      `${xpressbeesBase}/api/b2b/shipments/cancel_shipment`,

    /** Track shipment endpoint */
    tracking:
      process.env.XPRESSBEES_TRACKING_URL ||
      `${xpressbeesBase}/api/franchise/shipments/track_shipment`,

    /** Cancel shipment endpoint */
    cancel:
      process.env.XPRESSBEES_CANCEL_URL ||
      `${xpressbeesBase}/api/franchise/shipments/cancel_shipment`,
    /** Pickup request endpoint */
    pickupRequest:
      process.env.XPRESSBEES_PICKUP_URL ||
      `${xpressbeesBase}/api/franchise/shipments/pickup`,

    /** NDR action endpoint */
    ndrCreate:
      process.env.XPRESSBEES_NDR_CREATE_URL ||
      `${xpressbeesBase}/api/franchise/ndr/create`,
  },

  ekart: {
    baseUrl: ekartBase,

    /** Auth token endpoint */
    authUrl:
      process.env.EKART_AUTH_URL ||
      `${ekartBase}/integrations/v2/auth/token`,

    /** Serviceability endpoint (elite) */
    serviceability:
      process.env.EKART_SERVICEABILITY_URL ||
      `${ekartBase}/api/v2/serviceability`,

    /** Create order endpoint */
    createOrder:
      process.env.EKART_CREATE_ORDER_URL ||
      `${ekartBase}/api/v1/package/create`,

    /** Create pickup address endpoint */
    createPickupAddress:
      process.env.EKART_CREATE_PICKUP_URL ||
      `${ekartBase}/api/v2/address`,

    /** List all pickup addresses endpoint */
    listPickupAddresses:
      process.env.EKART_LIST_PICKUPS_URL ||
      `${ekartBase}/api/v2/addresses`,

    /** Track order endpoint (GET /api/v1/track/{id}) */
    tracking:
      process.env.EKART_TRACKING_URL ||
      `${ekartBase}/api/v1/track`,

    /** NDR action endpoint (POST) */
    ndrAction:
      process.env.EKART_NDR_URL ||
      `${ekartBase}/api/v2/package/ndr`,

    /** Cancel order endpoint (DELETE /api/v1/package/cancel) */
    cancelOrder:
      process.env.EKART_CANCEL_URL ||
      `${ekartBase}/api/v1/package/cancel`,

    // Apptmyz B2B API endpoints (separate base URL)
    /** Apptmyz base URL (B2B API for tracking, cancel, etc.) */
    apptmyzBaseUrl:
      process.env.EKART_APPTMYZ_BASE_URL ||
      "https://ekart.apptmyz.com/flipkart",

    /** Apptmyz login endpoint */
    apptmyzLogin: `${process.env.EKART_APPTMYZ_BASE_URL || "https://ekart.apptmyz.com/flipkart"}/api/customer/login`,

    /** Apptmyz track order endpoint */
    apptmyzTrack: `${process.env.EKART_APPTMYZ_BASE_URL || "https://ekart.apptmyz.com/flipkart"}/api/customer/order/track`,

    /** Apptmyz cancel order endpoint */
    apptmyzCancel: `${process.env.EKART_APPTMYZ_BASE_URL || "https://ekart.apptmyz.com/flipkart"}/api/customer/order/cancel`,

    /** Apptmyz cancel reasons master */
    apptmyzCancelReasons: `${process.env.EKART_APPTMYZ_BASE_URL || "https://ekart.apptmyz.com/flipkart"}/api/customer/cancelreasons`,

    /** Apptmyz create pickup request */
    apptmyzCreatePickup: `${process.env.EKART_APPTMYZ_BASE_URL || "https://ekart.apptmyz.com/flipkart"}/api/customer/create/prqs`,
  },

  delhiveryB2b: {
    baseUrl: delhiveryB2bBase,

    /** Login → returns Bearer token (24h expiry) */
    login:
      process.env.DELHIVERY_B2B_LOGIN_URL ||
      `${delhiveryB2bBase}/ums/login`,

    /** Logout → invalidates current token */
    logout:
      process.env.DELHIVERY_B2B_LOGOUT_URL ||
      `${delhiveryB2bBase}/ums/logout`,

    /** Pincode serviceability → GET /pincode-service/{pincode}?weight={kg} */
    pincodeServiceability:
      process.env.DELHIVERY_B2B_PINCODE_URL ||
      `${delhiveryB2bBase}/pincode-service`,

    /** TAT estimator → GET /tat/estimate?origin_pin=&destination_pin= */
    tatEstimate:
      process.env.DELHIVERY_B2B_TAT_URL ||
      `${delhiveryB2bBase}/tat/estimate`,

    /** Manifest (shipment creation) → POST multipart/form-data */
    manifest:
      process.env.DELHIVERY_B2B_MANIFEST_URL ||
      `${delhiveryB2bBase}/manifest`,

    /** LR tracking → GET /lrn/track?lrnum={lrn} */
    lrTrack:
      process.env.DELHIVERY_B2B_TRACK_URL ||
      `${delhiveryB2bBase}/lrn/track`,

    /** Pickup request create → POST /pickup_requests */
    pickupRequest:
      process.env.DELHIVERY_B2B_PICKUP_URL ||
      `${delhiveryB2bBase}/pickup_requests`,

    /** Last-mile delivery appointment → POST /v2/appointments/lm */
    appointment:
      process.env.DELHIVERY_B2B_APPOINTMENT_URL ||
      `${delhiveryB2bBase}/v2/appointments/lm`,
  },

  shipex: {
    baseUrl: shipexBase,

    /** Generate token endpoint */
    generateToken:
      process.env.SHIPEX_TOKEN_URL ||
      `${shipexBase}/v1/api/external/generateToken`,

    /** Pincode serviceability endpoint */
    serviceability:
      process.env.SHIPEX_SERVICEABILITY_URL ||
      `${shipexBase}/v1/api/external/pincodeServiceability`,

    /** Rate calculation endpoint */
    rateCalculate:
      process.env.SHIPEX_RATE_URL ||
      `${shipexBase}/v1/api/external/serviceableCourierServices/rate`,

    /** Create order endpoint */
    createOrder:
      process.env.SHIPEX_CREATE_ORDER_URL ||
      `${shipexBase}/v1/api/external/createOrder`,

    /** Track order endpoint */
    trackOrder:
      process.env.SHIPEX_TRACK_URL ||
      `${shipexBase}/v1/api/external/trackOrder`,

    /** Cancel order endpoint (POST with /{awb_number}) */
    cancelOrder:
      process.env.SHIPEX_CANCEL_URL ||
      `${shipexBase}/v1/api/external/cancelledOrder`,

    /** Register a pickup address / warehouse on ShipEx */
    createPickupAddress:
      process.env.SHIPEX_CREATE_PICKUP_URL ||
      `${shipexBase}/v1/api/external/createPickupAddress`,

    /** Book order with selected courier (step 2 after createOrder) */
    orderBooking:
      process.env.SHIPEX_ORDER_BOOKING_URL ||
      `${shipexBase}/v1/api/external/orderBooking`,

    /** NDR action endpoint (reattempt/RTO) */
    ndrAction:
      process.env.SHIPEX_NDR_ACTION_URL ||
      `${shipexBase}/v1/api/external/ndr/create`,

    /** List current NDR / exception shipments */
    exceptionList:
      process.env.SHIPEX_EXCEPTION_LIST_URL ||
      `${shipexBase}/v1/api/external/exceptionList`,

    /** Generate the carrier label for an AWB */
    generateLabel:
      process.env.SHIPEX_GENERATE_LABEL_URL ||
      `${shipexBase}/v1/api/external/generateLabel`,

    /** Generate a carrier manifest for one or more AWBs */
    generateManifest:
      process.env.SHIPEX_GENERATE_MANIFEST_URL ||
      `${shipexBase}/v1/api/external/generateManifest`,

  },

  dtdc: {
    bookingBaseUrl: dtdcBookingBase,
    trackingBaseUrl: dtdcTrackingBase,
    pincodeBaseUrl: dtdcPincodeBase,

    /** Pincode-pair serviceability — POST { orgPincode, desPincode }. No auth. */
    pincodeServiceability:
      process.env.DTDC_PINCODE_URL ||
      `${dtdcPincodeBase}/ratecalapi/PincodeApiCall`,

    /** Order upload / booking (single + MPS) — POST with `api-key` header. */
    createOrder:
      process.env.DTDC_CREATE_ORDER_URL ||
      `${dtdcBookingBase}/api/customer/integration/consignment/softdata`,

    /** Shipping label stream — GET ?reference_number=&label_code=&label_format= */
    shippingLabel:
      process.env.DTDC_LABEL_URL ||
      `${dtdcBookingBase}/api/customer/integration/consignment/shippinglabel/stream`,

    /** Cancellation — POST { AWBNo: [...], customerCode } with `api-key` header. */
    cancel:
      process.env.DTDC_CANCEL_URL ||
      `${dtdcBookingBase}/api/customer/integration/consignment/cancel`,

    /** Tracking token issuer — GET ?username=&password=. Returns x-access-token. */
    trackingAuth:
      process.env.DTDC_TRACKING_AUTH_URL ||
      `${dtdcTrackingBase}/dtdc-api/api/dtdc/authenticate`,

    /** Tracking pull — POST { trkType, strcnno, addtnlDtl } with x-access-token. */
    tracking:
      process.env.DTDC_TRACKING_URL ||
      `${dtdcTrackingBase}/dtdc-api/rest/JSONCnTrk/getTrackDetails`,
  },

  shiprocket: {
    baseUrl: shiprocketBase,

    /** Login → POST { email, password } → returns { token } (JWT, ~240h TTL) */
    login:
      process.env.SHIPROCKET_LOGIN_URL ||
      `${shiprocketBase}/auth/login`,

    /** Courier serviceability + rate list → GET ?pickup_postcode=&delivery_postcode=&weight=&cod= */
    serviceability:
      process.env.SHIPROCKET_SERVICEABILITY_URL ||
      `${shiprocketBase}/courier/serviceability/`,

    /** Create order (adhoc) → POST. Returns { order_id, shipment_id } */
    createOrder:
      process.env.SHIPROCKET_CREATE_ORDER_URL ||
      `${shiprocketBase}/orders/create/adhoc`,

    /** Assign / generate AWB for a shipment → POST { shipment_id, courier_id? } */
    assignAwb:
      process.env.SHIPROCKET_ASSIGN_AWB_URL ||
      `${shiprocketBase}/courier/assign/awb`,

    /** Request pickup → POST { shipment_id } */
    generatePickup:
      process.env.SHIPROCKET_PICKUP_URL ||
      `${shiprocketBase}/courier/generate/pickup`,

    /** Generate shipping label → POST { shipment_id: [...] } → returns label_url */
    generateLabel:
      process.env.SHIPROCKET_LABEL_URL ||
      `${shiprocketBase}/courier/generate/label`,

    /** Track shipment by AWB → GET /courier/track/awb/{awb} */
    trackAwb:
      process.env.SHIPROCKET_TRACK_URL ||
      `${shiprocketBase}/courier/track/awb`,

    /** Cancel order(s) → POST { ids: [order_id] } */
    cancelOrder:
      process.env.SHIPROCKET_CANCEL_URL ||
      `${shiprocketBase}/orders/cancel`,

    /** Register a pickup location / warehouse → POST */
    addPickupLocation:
      process.env.SHIPROCKET_ADD_PICKUP_URL ||
      `${shiprocketBase}/settings/company/addpickup`,

    /** Full courier catalogue → GET → { total_courier_count, courier_data: [...] } */
    courierList:
      process.env.SHIPROCKET_COURIER_LIST_URL ||
      `${shiprocketBase}/courier/courierListWithCounts`,
  },

  shipmaxx: {
    baseUrl: shipmaxxBase,
    login: process.env.SHIPMAXX_LOGIN_URL || `${shipmaxxBase}/auth/login`,
    orders: process.env.SHIPMAXX_ORDERS_URL || `${shipmaxxBase}/orders`,
    createOrder: process.env.SHIPMAXX_CREATE_ORDER_URL || `${shipmaxxBase}/orders/create`,
    createShipment: process.env.SHIPMAXX_CREATE_SHIPMENT_URL || `${shipmaxxBase}/shipping/create-shipment`,
    serviceability: process.env.SHIPMAXX_SERVICEABILITY_URL || `${shipmaxxBase}/shipping/serviceability`,
    tracking: process.env.SHIPMAXX_TRACKING_URL || `${shipmaxxBase}/shipping/track-shipment`,
    downloadLabel: process.env.SHIPMAXX_LABEL_URL || `${shipmaxxBase}/shipping/download-label`,
    manifest: process.env.SHIPMAXX_MANIFEST_URL || `${shipmaxxBase}/shipping/manifest`,
    cancelShipment: process.env.SHIPMAXX_CANCEL_URL || `${shipmaxxBase}/shipping/cancel-shipment`,
    warehouses: process.env.SHIPMAXX_WAREHOUSES_URL || `${shipmaxxBase}/warehouses`,
    createWarehouse: process.env.SHIPMAXX_CREATE_WAREHOUSE_URL || `${shipmaxxBase}/warehouses/create`,
  },

  nimbuspost: {
    baseUrl: nimbuspostBase,

    /** Login → POST { email, password } → returns { status, data: "<JWT>" } (JWT, ~3h TTL) */
    login:
      process.env.NIMBUSPOST_LOGIN_URL ||
      `${nimbuspostBase}/users/login`,

    /** Rate + serviceability → POST { origin, destination, payment_type, order_amount, weight, ... } */
    serviceability:
      process.env.NIMBUSPOST_SERVICEABILITY_URL ||
      `${nimbuspostBase}/courier/serviceability`,

    /** Create shipment → POST. Returns { data: { awb_number, shipment_id, courier_name, label, ... } } */
    createShipment:
      process.env.NIMBUSPOST_CREATE_SHIPMENT_URL ||
      `${nimbuspostBase}/shipments`,

    /** Track single shipment by AWB → GET /shipments/track/{awb} */
    trackShipment:
      process.env.NIMBUSPOST_TRACK_URL ||
      `${nimbuspostBase}/shipments/track`,

    /** Bulk tracking (up to 100 AWBs) → POST { awb: [...] } */
    trackShipmentsBulk:
      process.env.NIMBUSPOST_TRACK_BULK_URL ||
      `${nimbuspostBase}/shipments/track/bulk`,

    /** Full courier catalogue → GET → { status, data: [ { id, name } ] } */
    courierList:
      process.env.NIMBUSPOST_COURIER_LIST_URL ||
      `${nimbuspostBase}/courier`,

    /** Cancel shipment → POST { awb } */
    cancelShipment:
      process.env.NIMBUSPOST_CANCEL_URL ||
      `${nimbuspostBase}/shipments/cancel`,

    /** Manifest shipments → POST { awbs: [...] } */
    manifest:
      process.env.NIMBUSPOST_MANIFEST_URL ||
      `${nimbuspostBase}/shipments/manifest`,

    /** NDR action → POST [ { awb, action, action_data } ] */
    ndrAction:
      process.env.NIMBUSPOST_NDR_URL ||
      `${nimbuspostBase}/ndr/action`,

    // ── Seller API (NP-API-KEY header, different host) ──
    // Docs: https://documenter.getpostman.com/view/9692837/SWE6beC7
    // The Partners API has no pickup endpoint — `request_auto_pickup: "yes"` at
    // booking is its only pickup hook — so an explicit "raise pickup now" needs
    // these. Requires an API key from the NimbusPost dashboard (Settings → API).
    sellerBaseUrl: nimbuspostSellerBase,

    /** Raise pickup for ready shipments → POST { ids: [shipment_id, ...] } */
    sellerPickupRequest:
      process.env.NIMBUSPOST_SELLER_PICKUP_URL ||
      `${nimbuspostSellerBase}/shipments/pickups`,

    /** Shipping label PDF by shipment id → POST { ids: "4423,4424" } */
    sellerLabel:
      process.env.NIMBUSPOST_SELLER_LABEL_URL ||
      `${nimbuspostSellerBase}/shipments/label`,
  },
} as const;
