import { body, type ValidationChain } from "express-validator";
import { regex } from "../config/regex.js";
import { normalizeDate } from "../utils/normalizeDate.js";

// A date field that accepts *any* recognizable format and normalizes it in-place
// to YYYY-MM-DD before validation. Unparseable values are left untouched so the
// subsequent isDate() check produces a clear error. `required` = false makes the
// field optional (skipped when falsy).
function dateField(path: string, label: string, required = true): ValidationChain {
  let chain = body(path);
  if (!required) chain = chain.optional({ values: "falsy" });
  return chain
    .customSanitizer((v) => normalizeDate(v) ?? v)
    .isDate({ format: "YYYY-MM-DD", strictMode: true })
    .withMessage(`${label} is not a recognizable date`);
}

// Returns all validation chains for an order payload rooted at `prefix`.
// prefix = "" → top-level (single order). prefix = "orders.*." → each row in a bulk payload.
function orderFieldValidation(prefix: string): ValidationChain[] {
  const f = (k: string) => `${prefix}${k}`;
  const ifB2B = (chain: ValidationChain) => chain.if(body(f("orderType")).equals("B2B"));
  const ifB2C = (chain: ValidationChain) => chain.if(body(f("orderType")).equals("B2C"));

  return [
    // Order details
    body(f("orderId")).isString().trim().notEmpty().withMessage("Order ID is required"),
    body(f("orderType")).isIn(["B2B", "B2C"]).withMessage("orderType must be 'B2B' or 'B2C'"),
    body(f("paymentType")).isIn(["prepaid", "cod"]).withMessage("paymentType must be 'prepaid' or 'cod'"),

    // Delivery
    body(f("buyerName")).isString().trim().notEmpty().withMessage("Buyer name is required"),
    body(f("buyerPhone")).isString().trim().matches(regex.phone).withMessage("Valid 10-digit phone required"),
    body(f("buyerEmail")).optional({ values: "falsy" }).isString().trim().isEmail().withMessage("Valid email required"),
    body(f("address")).isString().trim().isLength({ min: 5 }).withMessage("Address must be at least 5 characters"),
    body(f("address2")).optional({ values: "falsy" }).isString().trim(),
    body(f("city")).isString().trim().notEmpty().withMessage("City is required"),
    body(f("state")).isString().trim().notEmpty().withMessage("State is required"),
    body(f("pincode")).isString().trim().matches(regex.pincode).withMessage("Valid 6-digit pincode required"),

    // Package (B2C required; B2B uses packages[])
    ifB2C(body(f("weight"))).isFloat({ min: 1 }).withMessage("Weight in grams must be positive"),
    ifB2C(body(f("length"))).isFloat({ min: 0.1 }).withMessage("Length is required"),
    ifB2C(body(f("breadth"))).isFloat({ min: 0.1 }).withMessage("Breadth is required"),
    ifB2C(body(f("height"))).isFloat({ min: 0.1 }).withMessage("Height is required"),
    body(f("chargeableWeight")).isFloat({ min: 1 }).withMessage("Chargeable weight is required"),

    // Products
    body(f("products")).isArray({ min: 1 }).withMessage("At least one product is required"),
    body(f("products.*.name")).isString().trim().notEmpty().withMessage("Product name is required"),
    // Seller's own stock code. Optional, but capped — it is forwarded verbatim
    // to couriers that have their own (shorter) SKU limits.
    body(f("products.*.sku"))
      .optional({ values: "falsy" })
      .isString()
      .trim()
      .isLength({ max: 64 })
      .withMessage("SKU cannot exceed 64 characters"),
    body(f("products.*.unitPrice")).isFloat({ min: 0 }).withMessage("Product price must be non-negative"),
    body(f("products.*.quantity")).isInt({ min: 1 }).withMessage("Quantity must be at least 1"),
    body(f("products.*.hsn")).optional({ values: "falsy" }).isString().trim(),
    body(f("products.*.taxRate")).optional().isFloat({ min: 0, max: 100 }),

    body(f("orderAmount")).isFloat({ min: 0 }).withMessage("Order amount must be non-negative"),
    body(f("codAmount")).isFloat({ min: 0 }).withMessage("COD amount must be non-negative"),

    dateField(f("orderDate"), "Order date"),

    // Courier & pickup
    body(f("courierId")).isUUID().withMessage("Valid courier ID is required"),
    body(f("pickupAddressId")).isUUID().withMessage("Valid pickup address ID is required"),
    dateField(f("preferredPickupDate"), "Preferred pickup date").bail()
      .custom((val: string) => {
        const selected = new Date(val);
        selected.setHours(0, 0, 0, 0);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (selected < today) throw new Error("Preferred pickup date cannot be in the past");
        return true;
      }),
    body(f("preferredPickupTime")).optional({ values: "falsy" }).isTime({ hourFormat: "hour24", mode: "default" })
      .withMessage("Preferred pickup time must be HH:MM"),

    // Rate snapshot
    body(f("rate")).isObject().withMessage("Rate snapshot is required"),
    body(f("rate.forward")).isFloat({ min: 0 }),
    body(f("rate.rto")).isFloat({ min: 0 }),
    body(f("rate.codCharges")).isFloat({ min: 0 }),
    body(f("rate.otherCharges")).isFloat({ min: 0 }),
    body(f("rate.freightCharge")).isFloat({ min: 0 }),
    body(f("rate.totalCharge")).isFloat({ min: 0 }),
    body(f("rate.zone")).isString().trim().notEmpty(),

    // B2B conditional
    ifB2B(body(f("companyName"))).isString().trim().notEmpty().withMessage("Company name is required for B2B orders"),
    ifB2B(body(f("companyGst"))).optional({ values: "falsy" }).isString().trim().matches(regex.gstin).withMessage("Valid GSTIN required"),
    ifB2B(body(f("packages"))).isArray({ min: 1 }).withMessage("At least one package is required for B2B orders"),
    ifB2B(body(f("packages.*.boxId"))).isString().trim().notEmpty(),
    ifB2B(body(f("packages.*.quantity"))).optional().isInt({ min: 1 }).withMessage("Quantity must be a positive integer"),
    ifB2B(body(f("packages.*.weight"))).isFloat({ min: 0.01 }),
    ifB2B(body(f("packages.*.length"))).isFloat({ min: 0.1 }),
    ifB2B(body(f("packages.*.breadth"))).isFloat({ min: 0.1 }),
    ifB2B(body(f("packages.*.height"))).isFloat({ min: 0.1 }),
    ifB2B(body(f("invoices"))).isArray({ min: 1 }),
    ifB2B(body(f("invoices.*.invoiceNumber"))).isString().trim().notEmpty(),
    ifB2B(dateField(f("invoices.*.invoiceDate"), "Invoice date")),
    ifB2B(body(f("invoices.*.invoiceValue"))).isFloat({ min: 0 }),
    ifB2B(body(f("invoices.*.ebn"))).optional({ values: "falsy" }).isString().trim(),
    ifB2B(dateField(f("invoices.*.ebnExpiry"), "E-way bill expiry", false)),
    ifB2B(body(f("invoices.*.fileUrl"))).optional({ values: "falsy" }).isString().trim(),
    ifB2B(body(f("chargesBreakdown"))).optional().isObject(),
    ifB2B(body(f("chargesBreakdown.baseFreight"))).optional().isFloat({ min: 0 }),
    ifB2B(body(f("chargesBreakdown.total"))).optional().isFloat({ min: 0 }),
  ];
}

export const createOrderValidation = orderFieldValidation("");

// Draft save/update — a draft can be persisted at ANY step, so only the order's
// identity is required; every other field is validated only when present.
export const draftOrderValidation: ValidationChain[] = [
  body("orderId").isString().trim().notEmpty().withMessage("Order ID is required"),
  body("orderType").isIn(["B2B", "B2C"]).withMessage("orderType must be 'B2B' or 'B2C'"),
  body("paymentType").optional({ values: "falsy" }).isIn(["prepaid", "cod"]).withMessage("paymentType must be 'prepaid' or 'cod'"),
  body("buyerEmail").optional({ values: "falsy" }).isString().trim().isEmail().withMessage("Valid email required"),
  body("buyerPhone").optional({ values: "falsy" }).isString().trim().matches(regex.phone).withMessage("Valid 10-digit phone required"),
  body("pincode").optional({ values: "falsy" }).isString().trim().matches(regex.pincode).withMessage("Valid 6-digit pincode required"),
  dateField("orderDate", "Order date", false),
  dateField("preferredPickupDate", "Preferred pickup date", false),
  body("courierId").optional({ values: "falsy" }).isUUID().withMessage("Valid courier ID required"),
  body("pickupAddressId").optional({ values: "falsy" }).isUUID().withMessage("Valid pickup address ID required"),
  body("products").optional().isArray(),
  body("weight").optional({ values: "falsy" }).isFloat({ min: 0 }),
  body("orderAmount").optional({ values: "falsy" }).isFloat({ min: 0 }),
  body("codAmount").optional({ values: "falsy" }).isFloat({ min: 0 }),
];

// Bulk B2C — INTENTIONALLY lenient. We only validate the request shape (an array
// of rows, each tagged B2C); per-field validation is NOT done here on purpose.
// A strict per-row gate would 400 the ENTIRE batch if a single row were invalid,
// so nothing would be created — not even the good rows. Instead each row is
// handled independently in the service: valid rows book, anything that fails
// (bad data, unserviceable, insufficient balance, courier rejection) is saved as
// a draft so nothing is lost. Dates are normalized in the controller mapper.
export const bulkCreateB2COrdersValidation: ValidationChain[] = [
  body("orders").isArray({ min: 1, max: 500 }).withMessage("orders must be an array of 1–500 items"),
  body("orders.*.orderType").custom((val) => {
    if (val !== "B2C") throw new Error("Use /orders/bulk-create-b2b for B2B orders");
    return true;
  }),
];

// Bulk B2B — lenient for the same reason as bulk B2C above.
export const bulkCreateB2BOrdersValidation: ValidationChain[] = [
  body("orders").isArray({ min: 1, max: 500 }).withMessage("orders must be an array of 1–500 items"),
  body("orders.*.orderType").custom((val) => {
    if (val !== "B2B") throw new Error("Use /orders/bulk-create for B2C orders");
    return true;
  }),
  ...orderFieldValidation("orders.*."),
];

// RTO risk-check (single). All identifiers optional — phone is what actually
// drives the lookup; an empty body simply returns riskLevel "none".
export const riskCheckValidation: ValidationChain[] = [
  body("phone").optional({ values: "falsy" }).isString().trim(),
  body("pincode").optional({ values: "falsy" }).isString().trim(),
  body("email").optional({ values: "falsy" }).isString().trim(),
];

// RTO risk-check (bulk) — one entry per review row.
export const riskCheckBulkValidation: ValidationChain[] = [
  body("customers").isArray({ min: 1, max: 500 }).withMessage("customers must be an array of 1–500 items"),
  body("customers.*.phone").optional({ values: "falsy" }).isString().trim(),
  body("customers.*.pincode").optional({ values: "falsy" }).isString().trim(),
  body("customers.*.email").optional({ values: "falsy" }).isString().trim(),
];

// Enqueue drafts for async booking.
export const bookDraftsValidation: ValidationChain[] = [
  body("orderIds").isArray({ min: 1, max: 500 }).withMessage("orderIds must be an array of 1–500 items"),
  body("orderIds.*").isUUID().withMessage("Each orderId must be a valid UUID"),
];

// Ship drafts — seller chose a courier per draft.
export const shipDraftsValidation: ValidationChain[] = [
  body("items").isArray({ min: 1, max: 500 }).withMessage("items must be an array of 1–500 items"),
  body("items.*.orderId").isUUID().withMessage("Each item needs a valid order id"),
  body("items.*.courierId").isUUID().withMessage("Each item needs a valid courier id"),
  body("items.*.chargeableWeight").isFloat({ min: 0 }).withMessage("chargeableWeight is required"),
  body("items.*.rate").isObject().withMessage("rate is required"),
  body("items.*.rate.totalCharge").isFloat({ min: 0 }),
  body("items.*.rate.zone").isString().trim().notEmpty(),
];

// Bulk cancel.
export const bulkCancelValidation: ValidationChain[] = [
  body("orderIds").isArray({ min: 1, max: 500 }).withMessage("orderIds must be an array of 1–500 items"),
  body("orderIds.*").isUUID().withMessage("Each orderId must be a valid UUID"),
];

export const bulkManifestValidation: ValidationChain[] = [
  body("orderIds").isArray({ min: 1, max: 500 }).withMessage("orderIds must be an array of 1–500 items"),
  body("orderIds.*").isUUID().withMessage("Each orderId must be a valid UUID"),
];
