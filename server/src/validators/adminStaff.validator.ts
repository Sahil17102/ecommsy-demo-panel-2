import { body, param, query } from "express-validator";
import { regex } from "../config/regex.js";

export const staffIdValidation = [
  param("id").isUUID().withMessage("Invalid staff id"),
];

export const listStaffValidation = [
  query("search").optional().isString().trim().isLength({ max: 100 }),
  query("isActive").optional().isIn(["true", "false"]),
  query("page").optional().isInt({ min: 1 }).toInt(),
  query("limit").optional().isInt({ min: 1, max: 100 }).toInt(),
];

export const createStaffValidation = [
  body("name").isString().trim().notEmpty().withMessage("Name is required").isLength({ max: 100 }),
  body("email").isEmail().withMessage("Valid email is required").normalizeEmail(),
  body("phone")
    .optional({ checkFalsy: true })
    .isString()
    .trim()
    .matches(regex.phone)
    .withMessage("Phone must be a valid 10-digit number"),
  body("designation").optional({ checkFalsy: true }).isString().trim().isLength({ max: 80 }),
  body("password")
    .isString()
    .isLength({ min: 8 })
    .withMessage("Password must be at least 8 characters"),
  body("roleLabel").optional({ checkFalsy: true }).isString().trim().isLength({ max: 80 }),
  body("assignedSellerIds")
    .optional()
    .isArray()
    .withMessage("assignedSellerIds must be an array"),
  body("assignedSellerIds.*").isUUID().withMessage("Invalid seller id in assignment list"),
  body("permissions").optional().isArray().withMessage("permissions must be an array"),
  body("permissions.*").isString(),
];

export const updateStaffValidation = [
  ...staffIdValidation,
  body("name").optional().isString().trim().isLength({ max: 100 }),
  body("phone")
    .optional({ checkFalsy: true })
    .isString()
    .trim()
    .matches(regex.phone)
    .withMessage("Phone must be a valid 10-digit number"),
  body("designation").optional({ checkFalsy: true }).isString().trim().isLength({ max: 80 }),
  body("isActive").optional().isBoolean(),
];

export const setAssignedSellersValidation = [
  ...staffIdValidation,
  body("sellerIds").isArray().withMessage("sellerIds must be an array"),
  body("sellerIds.*").isUUID().withMessage("Invalid seller id"),
];

export const setPermissionsValidation = [
  ...staffIdValidation,
  body("permissions").isArray().withMessage("permissions must be an array"),
  body("permissions.*").isString(),
  body("roleLabel").optional({ checkFalsy: true }).isString().trim().isLength({ max: 80 }),
];

export const staffActivityValidation = [
  ...staffIdValidation,
  query("page").optional().isInt({ min: 1 }).toInt(),
  query("limit").optional().isInt({ min: 1, max: 200 }).toInt(),
  query("action").optional().isString().trim().isLength({ max: 100 }),
  query("sellerId").optional().isUUID(),
];
