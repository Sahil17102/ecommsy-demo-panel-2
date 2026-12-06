import { body, param } from "express-validator";

export const presetIdValidation = [
  param("id").isUUID().withMessage("Invalid preset id"),
];

export const createPresetValidation = [
  body("name").isString().trim().notEmpty().withMessage("Name is required").isLength({ max: 80 }),
  body("description").optional({ checkFalsy: true }).isString().trim().isLength({ max: 300 }),
  body("permissions").isArray().withMessage("permissions must be an array"),
  body("permissions.*").isString(),
];

export const updatePresetValidation = [
  ...presetIdValidation,
  body("name").optional().isString().trim().isLength({ min: 1, max: 80 }),
  body("description").optional({ checkFalsy: true }).isString().trim().isLength({ max: 300 }),
  body("permissions").optional().isArray(),
  body("permissions.*").isString(),
];
