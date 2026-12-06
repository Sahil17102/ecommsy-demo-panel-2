import { body, param } from "express-validator";
import { regex } from "../config/regex.js";
import {
  ASSIGNABLE_TEAM_ROLES,
  ALL_PERMISSIONS,
} from "../config/permissions.js";

const roleValidation = body("role")
  .optional()
  .isString()
  .isIn(ASSIGNABLE_TEAM_ROLES as unknown as string[])
  .withMessage(`Role must be one of: ${ASSIGNABLE_TEAM_ROLES.join(", ")}`);

const permissionsValidation = body("permissions")
  .optional({ nullable: true })
  .isArray()
  .withMessage("Permissions must be an array")
  .bail()
  .custom((value: unknown[]) =>
    value.every((p) => typeof p === "string" && (ALL_PERMISSIONS as string[]).includes(p)),
  )
  .withMessage("Permissions contains an unknown permission key");

export const createTeamMemberValidation = [
  body("firstName").isString().trim().notEmpty().withMessage("First name is required"),
  body("lastName").isString().trim().notEmpty().withMessage("Last name is required"),
  body("email").isEmail().normalizeEmail().withMessage("Valid email is required"),
  body("phone")
    .optional({ values: "falsy" })
    .isString()
    .trim()
    .matches(regex.phone)
    .withMessage("Valid 10-digit phone number is required"),
  body("password")
    .isString()
    .isLength({ min: 8 })
    .withMessage("Password must be at least 8 characters"),
  roleValidation,
  permissionsValidation,
];

export const updateTeamMemberValidation = [
  param("memberId").isUUID().withMessage("Invalid member ID"),
  body("firstName").optional().isString().trim().notEmpty().withMessage("First name cannot be empty"),
  body("lastName").optional().isString().trim().notEmpty().withMessage("Last name cannot be empty"),
  body("phone")
    .optional({ values: "falsy" })
    .isString()
    .trim()
    .matches(regex.phone)
    .withMessage("Valid 10-digit phone number is required"),
  roleValidation,
  permissionsValidation,
];

export const memberIdValidation = [
  param("memberId").isUUID().withMessage("Invalid member ID"),
];
