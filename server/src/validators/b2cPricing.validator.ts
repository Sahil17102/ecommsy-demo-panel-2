import { body, param, query } from "express-validator";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Builds a validator for a multi-value query param, accepting either a
 * comma-separated string or a repeated param. Every item must pass `check`.
 */
function isCsvOf(check: (value: string) => boolean) {
  return (raw: unknown) => {
    const items = (Array.isArray(raw) ? raw : [raw])
      .flatMap((v) => String(v).split(","))
      .map((v) => v.trim())
      .filter(Boolean);
    return items.length > 0 && items.every(check);
  };
}

export const listPricingValidation = [
  query("page")
    .optional()
    .isInt({ min: 1 })
    .toInt()
    .withMessage("page must be a positive integer"),
  query("limit")
    .optional()
    .isInt({ min: 1, max: 500 })
    .toInt()
    .withMessage("limit must be 1-500"),
  // The four filters below are multi-value: each accepts a single value, a
  // comma-separated list (`?plan=a,b`), or a repeated param (`?plan=a&plan=b`).
  // Values are validated per-item; parseQuery() does the splitting downstream.
  query("plan")
    .optional()
    .custom(isCsvOf((v) => v.length > 0))
    .withMessage("plan must be a plan slug or comma-separated list of slugs"),
  query("courier")
    .optional()
    .custom(isCsvOf((v) => UUID_RE.test(v)))
    .withMessage("courier must be a valid ID or comma-separated list of IDs"),
  query("serviceProvider")
    .optional()
    .custom(isCsvOf((v) => v.length > 0))
    .withMessage("serviceProvider must be a slug or comma-separated list of slugs"),
  query("mode")
    .optional()
    .custom(isCsvOf((v) => v === "air" || v === "surface"))
    .withMessage("mode must be air, surface, or a comma-separated list of them"),
  query("minWeight")
    .optional()
    .isFloat({ min: 0 })
    .toFloat()
    .withMessage("minWeight must be a non-negative number"),
];

const weightSlabsValidation = [
  body("weightSlabs")
    .isArray({ min: 1 })
    .withMessage("weightSlabs must be a non-empty array"),
  body("weightSlabs.*.minWeight")
    .isFloat({ min: 0 })
    .withMessage("Slab minWeight must be a non-negative number"),
  body("weightSlabs.*.maxWeight")
    .custom((v) => v === null || (typeof v === "number" && v > 0))
    .withMessage("Slab maxWeight must be null or a positive number"),
  body("weightSlabs").custom((slabs: { minWeight: number; maxWeight: number | null }[]) => {
    for (let i = 0; i < slabs.length; i++) {
      const s = slabs[i];
      if (s.maxWeight !== null && s.maxWeight <= s.minWeight) {
        throw new Error(`Slab ${i + 1}: maxWeight must be greater than minWeight`);
      }
      if (i > 0) {
        const prev = slabs[i - 1];
        if (prev.maxWeight === null) {
          throw new Error(`Slab ${i}: only the last slab can be open-ended`);
        }
        if (s.minWeight !== prev.maxWeight) {
          throw new Error(`Slab ${i + 1}: minWeight must equal previous slab's maxWeight`);
        }
      }
    }
    return true;
  }),
];

const zoneRatesValidation = (path: string) => [
  body(path).isArray().withMessage(`${path} must be an array`),
  body(`${path}.*.zone`)
    .isUUID()
    .withMessage("Each zone rate must have a valid zone ID"),
  body(`${path}.*.slabRates`)
    .isArray()
    .withMessage("slabRates must be an array"),
  body(`${path}.*.slabRates.*.forward`)
    .isFloat({ min: 0 })
    .withMessage("Forward rate must be a non-negative number"),
  body(`${path}.*.slabRates.*.rto`)
    .isFloat({ min: 0 })
    .withMessage("RTO rate must be a non-negative number"),
  body(`${path}.*.slabRates.*.codCharges`)
    .isFloat({ min: 0 })
    .withMessage("codCharges must be a non-negative number"),
  body(`${path}.*.slabRates.*.codPercent`)
    .isFloat({ min: 0, max: 100 })
    .withMessage("codPercent must be between 0 and 100"),
];

export const upsertPricingValidation = [
  body("courierId").isUUID().withMessage("Valid courier ID is required"),
  body("plan")
    .isString()
    .trim()
    .toLowerCase()
    .notEmpty()
    .withMessage("Plan slug is required"),
  body("mode")
    .isIn(["air", "surface"])
    .withMessage("Mode must be air or surface"),
  body("otherCharges")
    .isFloat({ min: 0 })
    .withMessage("Other charges must be a non-negative number"),
  ...weightSlabsValidation,
  ...zoneRatesValidation("zoneRates"),
];

export const batchUpsertPricingValidation = [
  body("courierId").isUUID().withMessage("Valid courier ID is required"),
  body("mode")
    .isIn(["air", "surface"])
    .withMessage("Mode must be air or surface"),
  body("otherCharges")
    .isFloat({ min: 0 })
    .withMessage("Other charges must be a non-negative number"),
  ...weightSlabsValidation,
  body("planRates")
    .isObject()
    .withMessage("planRates must be an object keyed by plan slug"),
];

export const pricingIdValidation = [
  param("id").isUUID().withMessage("Invalid pricing ID"),
];

export const courierIdParamValidation = [
  param("courierId").isUUID().withMessage("Invalid courier ID"),
];
