import { body } from "express-validator";

export const availableCouriersValidation = [
  body("origin")
    .isString()
    .isLength({ min: 6, max: 6 })
    .withMessage("Valid 6-digit origin pincode required"),
  body("destination")
    .isString()
    .isLength({ min: 6, max: 6 })
    .withMessage("Valid 6-digit destination pincode required"),
  body("weight")
    .isFloat({ min: 1 })
    .withMessage("Weight in grams must be a positive number"),
  body("length")
    .optional()
    .isFloat({ min: 0 })
    .withMessage("Length must be a positive number (cm)"),
  body("breadth")
    .optional()
    .isFloat({ min: 0 })
    .withMessage("Breadth must be a positive number (cm)"),
  body("height")
    .optional()
    .isFloat({ min: 0 })
    .withMessage("Height must be a positive number (cm)"),
  body("paymentType")
    .isIn(["prepaid", "cod"])
    .withMessage("paymentType must be 'prepaid' or 'cod'"),
  body("orderAmount")
    .optional()
    .isFloat({ min: 0 })
    .withMessage("orderAmount must be a non-negative number"),
  body("orderType")
    .optional()
    .customSanitizer((v) => (typeof v === "string" ? v.toUpperCase() : v))
    .isIn(["B2B", "B2C"])
    .withMessage("orderType must be 'B2B' or 'B2C'"),
];

// INTENTIONALLY shape-only. Per-field rules here would 400 the ENTIRE batch if a
// single row were invalid — so pricing 55 orders would fail wholesale because of
// one bad pincode, and every row would show a meaningless "Invalid value". Each
// row is instead validated individually in the controller, which returns a human
// reason for the bad rows while still pricing all the good ones.
export const availableCouriersBulkValidation = [
  body("rows").isArray({ min: 1, max: 500 }).withMessage("rows must be an array of 1–500 items"),
];
