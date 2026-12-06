import { WEBHOOK_EVENTS } from "../services/webhook.js";

/**
 * OpenAPI 3.0 specification for the public Searchcraft API (v1).
 * Served as JSON by the docs router and rendered by the hosted docs page.
 */
export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "Searchcraft Public API",
    version: "1.0.0",
    description: [
      "The Searchcraft Public API lets you manage pickup addresses, create and cancel",
      "shipments, look up orders, track by AWB, and run serviceability / rate checks",
      "programmatically.",
      "",
      "## Authentication",
      "There is **one API key per account**, issued by Searchcraft. You do **not** generate",
      "it yourself — view (and copy) your key from **Settings → API Integration**. If no",
      "key has been issued yet, contact your account manager / support to get one; the",
      "same channel rotates it if needed.",
      "",
      "Send the key on every request either as an `X-API-KEY` header or as",
      "`Authorization: Bearer sk_live_...`. The key grants full access to your account,",
      "so keep it secret.",
      "",
      "## Webhooks",
      "Register webhook endpoints from **Settings → API Integration** to receive shipment",
      "lifecycle events. Each delivery is a `POST` with these headers:",
      "- `X-Webhook-Event` — the event type (see below)",
      "- `X-Webhook-Signature` — HMAC-SHA256 of the raw JSON body, keyed with your webhook secret (hex)",
      "- `X-Webhook-Timestamp` — ISO-8601 send time",
      "",
      "Verify the signature by computing `HMAC_SHA256(rawBody, secret)` and comparing (constant-time)",
      "to `X-Webhook-Signature`. Failed deliveries are retried up to 3 times.",
      "",
      "**Supported events:** " + WEBHOOK_EVENTS.join(", "),
    ].join("\n"),
  },
  servers: [
    { url: "https://app.searchcraft.tech/api/v1", description: "Production" },
    { url: "http://localhost:3002/api/v1", description: "Local development" },
  ],
  security: [{ ApiKeyHeader: [] }, { BearerApiKey: [] }],
  components: {
    securitySchemes: {
      ApiKeyHeader: {
        type: "apiKey",
        in: "header",
        name: "X-API-KEY",
        description: "Issued API key, e.g. sk_live_...",
      },
      BearerApiKey: {
        type: "http",
        scheme: "bearer",
        description: "Send the API key as a Bearer token (Authorization: Bearer sk_live_...).",
      },
    },
    schemas: {
      Error: {
        type: "object",
        properties: {
          success: { type: "boolean", example: false },
          error: { type: "string" },
        },
      },
      CreateOrderRequest: {
        type: "object",
        required: [
          "orderId",
          "orderType",
          "paymentType",
          "buyerName",
          "buyerPhone",
          "address",
          "city",
          "state",
          "pincode",
          "weight",
          "orderAmount",
          "courierId",
          "pickupAddressId",
        ],
        properties: {
          orderId: { type: "string", description: "Your reference/order number", example: "ORD-1001" },
          orderType: { type: "string", enum: ["B2C", "B2B"], example: "B2C" },
          paymentType: { type: "string", enum: ["prepaid", "cod"], example: "prepaid" },
          buyerName: { type: "string", example: "Anita Sharma" },
          buyerPhone: { type: "string", example: "9876543210" },
          buyerEmail: { type: "string", example: "anita@example.com" },
          address: { type: "string", example: "12 MG Road" },
          city: { type: "string", example: "Bengaluru" },
          state: { type: "string", example: "Karnataka" },
          pincode: { type: "string", example: "560001" },
          weight: { type: "number", description: "Weight in grams", example: 500 },
          length: { type: "number", description: "cm", example: 10 },
          breadth: { type: "number", description: "cm", example: 10 },
          height: { type: "number", description: "cm", example: 10 },
          orderAmount: { type: "number", example: 1499 },
          codAmount: { type: "number", example: 0 },
          courierId: { type: "string", format: "uuid" },
          pickupAddressId: { type: "string", format: "uuid" },
          products: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                quantity: { type: "integer" },
                price: { type: "number" },
              },
            },
          },
        },
      },
      ServiceabilityRequest: {
        type: "object",
        required: ["origin", "destination", "weight", "paymentType"],
        properties: {
          origin: { type: "string", description: "6-digit pickup pincode", example: "560001" },
          destination: { type: "string", description: "6-digit delivery pincode", example: "110001" },
          weight: { type: "number", description: "Weight in grams", example: 500 },
          length: { type: "number", example: 10 },
          breadth: { type: "number", example: 10 },
          height: { type: "number", example: 10 },
          paymentType: { type: "string", enum: ["prepaid", "cod"], example: "prepaid" },
          orderAmount: { type: "number", example: 1499 },
          orderType: { type: "string", enum: ["B2B", "B2C"], example: "B2C" },
        },
      },
      PickupAddress: {
        type: "object",
        required: [
          "nickname",
          "contactName",
          "phone",
          "email",
          "role",
          "addressLine1",
          "city",
          "state",
          "pincode",
          "isSameAsRto",
        ],
        properties: {
          nickname: { type: "string", description: "Label for this warehouse", example: "Main Warehouse" },
          contactName: { type: "string", example: "Ravi Kumar" },
          phone: { type: "string", description: "10-digit phone", example: "9876543210" },
          email: { type: "string", format: "email", example: "warehouse@example.com" },
          role: {
            type: "string",
            enum: ["warehouse_manager", "warehouse_assistant", "warehouse_helper"],
            example: "warehouse_manager",
          },
          addressLine1: { type: "string", example: "Plot 4, Industrial Area" },
          addressLine2: { type: "string", example: "Phase 2" },
          landmark: { type: "string", example: "Near metro station" },
          city: { type: "string", example: "Bengaluru" },
          state: { type: "string", example: "Karnataka" },
          country: { type: "string", example: "India" },
          pincode: { type: "string", description: "6-digit pincode", example: "560001" },
          gstNumber: { type: "string", example: "29ABCDE1234F1Z5" },
          latitude: { type: "number", example: 12.9716 },
          longitude: { type: "number", example: 77.5946 },
          isSameAsRto: {
            type: "boolean",
            description: "When false, `rtoAddress` is required and used as the return address.",
            example: true,
          },
          rtoAddress: {
            type: "object",
            description: "Return (RTO) address — required only when isSameAsRto is false.",
            properties: {
              contactName: { type: "string" },
              phone: { type: "string" },
              email: { type: "string", format: "email" },
              role: {
                type: "string",
                enum: ["warehouse_manager", "warehouse_assistant", "warehouse_helper"],
              },
              addressLine1: { type: "string" },
              addressLine2: { type: "string" },
              landmark: { type: "string" },
              city: { type: "string" },
              state: { type: "string" },
              country: { type: "string" },
              pincode: { type: "string" },
              gstNumber: { type: "string" },
              latitude: { type: "number" },
              longitude: { type: "number" },
            },
          },
        },
      },
      CancelOrderRequest: {
        type: "object",
        properties: {
          reason: { type: "string", description: "Optional cancellation reason", example: "Customer requested cancellation" },
        },
      },
    },
  },
  paths: {
    "/pickup-addresses": {
      post: {
        summary: "Create a pickup address",
        description: "Creates a pickup (warehouse) address. Use the returned `id` as `pickupAddressId` when creating orders.",
        operationId: "createPickupAddress",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/PickupAddress" },
            },
          },
        },
        responses: {
          "201": { description: "Pickup address created" },
          "400": {
            description: "Validation error",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
          },
          "401": {
            description: "Missing or invalid API key",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
          },
        },
      },
      get: {
        summary: "List pickup addresses",
        description: "Returns the account's pickup addresses. Use an entry's `id` as `pickupAddressId` when creating orders.",
        operationId: "listPickupAddresses",
        responses: {
          "200": {
            description: "The pickup addresses",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    addresses: { type: "array", items: { type: "object" } },
                  },
                },
              },
            },
          },
          "401": {
            description: "Missing or invalid API key",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
          },
        },
      },
    },
    "/orders": {
      post: {
        summary: "Create an order",
        description: "Creates a shipment for the authenticated seller. Requires a completed KYC.",
        operationId: "createOrder",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/CreateOrderRequest" },
            },
          },
        },
        responses: {
          "201": { description: "Order created" },
          "400": {
            description: "Validation error",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
          },
          "401": {
            description: "Missing or invalid API key",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
          },
          "403": {
            description: "KYC not verified",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
          },
        },
      },
    },
    "/orders/{id}": {
      get: {
        summary: "Get an order",
        operationId: "getOrder",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
            description: "Searchcraft order UUID",
          },
        ],
        responses: {
          "200": { description: "The order" },
          "404": {
            description: "Not found",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
          },
        },
      },
    },
    "/orders/{id}/cancel": {
      post: {
        summary: "Cancel an order",
        description: "Cancels an order that is still in a cancellable state. Refunds freight to the wallet.",
        operationId: "cancelOrder",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
            description: "Searchcraft order UUID",
          },
        ],
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/CancelOrderRequest" },
            },
          },
        },
        responses: {
          "200": { description: "Order cancelled" },
          "400": {
            description: "Order is not in a cancellable state",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
          },
          "404": {
            description: "Order not found",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
          },
        },
      },
    },
    "/track/{awb}": {
      get: {
        summary: "Track a shipment by AWB",
        operationId: "trackByAwb",
        parameters: [
          {
            name: "awb",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "Air waybill / tracking number",
          },
        ],
        responses: {
          "200": {
            description: "Shipment status and tracking history",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    success: { type: "boolean" },
                    shipment: { type: "object" },
                    tracking: { type: "array", items: { type: "object" } },
                  },
                },
              },
            },
          },
          "404": {
            description: "No shipment for that AWB",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
          },
        },
      },
    },
    "/serviceability": {
      post: {
        summary: "Serviceability & rate check",
        description: "Returns the couriers that can service a lane, with rates.",
        operationId: "serviceability",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ServiceabilityRequest" },
            },
          },
        },
        responses: {
          "200": { description: "Available couriers with rates" },
          "400": {
            description: "Validation error",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
          },
        },
      },
    },
  },
} as const;
