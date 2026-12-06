import type { Request } from "express";

export enum QType {
  STRING = "string",
  NUMBER = "number",
  BOOLEAN = "boolean",
  /** Multi-value filter. Accepts `?k=a,b` or a repeated `?k=a&k=b`. */
  STRING_ARRAY = "string_array",
}

type TypeMap = {
  [QType.STRING]: string;
  [QType.NUMBER]: number;
  [QType.BOOLEAN]: boolean;
  [QType.STRING_ARRAY]: string[];
};

type Schema = Record<string, QType>;

type ParsedQuery<S extends Schema> = {
  [K in keyof S]: TypeMap[S[K]] | undefined;
};

/**
 * Parses req.query against a schema and coerces each value to the declared type.
 * Missing or empty-string values become `undefined`.
 *
 * Usage:
 *   const { search, page, isActive, status } = parseQuery(req, {
 *     search: QType.STRING,
 *     page: QType.NUMBER,
 *     isActive: QType.BOOLEAN,
 *     status: QType.STRING_ARRAY,
 *   });
 */
export function parseQuery<S extends Schema>(req: Request, schema: S): ParsedQuery<S> {
  const result = {} as Record<string, unknown>;

  for (const [key, type] of Object.entries(schema)) {
    const raw = req.query[key];

    if (raw === undefined || raw === "") {
      result[key] = undefined;
      continue;
    }

    // Handled before the String() coercion below, which would otherwise flatten
    // a repeated param into a single comma-joined string.
    if (type === QType.STRING_ARRAY) {
      const values = (Array.isArray(raw) ? raw : [raw])
        .flatMap((v) => String(v).split(","))
        .map((v) => v.trim())
        .filter(Boolean);
      result[key] = values.length > 0 ? values : undefined;
      continue;
    }

    const value = String(raw);

    switch (type) {
      case QType.STRING:
        result[key] = value;
        break;
      case QType.NUMBER: {
        const num = Number(value);
        result[key] = Number.isNaN(num) ? undefined : num;
        break;
      }
      case QType.BOOLEAN:
        result[key] = value === "true";
        break;
    }
  }

  return result as ParsedQuery<S>;
}

/**
 * Parses sort params from request query.
 * Returns a MongoDB-compatible sort object.
 *
 * @param req - Express request
 * @param allowedFields - Whitelist of sortable fields (prevents injection)
 * @param defaultField - Default sort field
 * @param defaultOrder - Default sort order
 */
export function parseSortParams(
  req: Request,
  allowedFields: string[],
  defaultField = "createdAt",
  defaultOrder: "asc" | "desc" = "desc",
): Record<string, 1 | -1> {
  const rawField = typeof req.query.sortField === "string" ? req.query.sortField : defaultField;
  const rawOrder = typeof req.query.sortOrder === "string" ? req.query.sortOrder : defaultOrder;

  const field = allowedFields.includes(rawField) ? rawField : defaultField;
  const order: 1 | -1 = rawOrder === "asc" ? 1 : -1;

  return { [field]: order };
}
