import type { Request, Response } from "express";
import { parseQuery, QType } from "../utils/parseQuery.js";
import {
  listPricing,
  getPricingByCourier,
  upsertPricing,
  batchUpsertPricing,
  deletePricing,
} from "../services/b2cPricing.js";

export async function handleListPricing(req: Request, res: Response) {
  // plan/courier/serviceProvider/mode are multi-value (`?plan=a,b`); parseQuery
  // normalises single values, CSV, and repeated params to a string[].
  const { page, limit, minWeight, search, plan, courier, serviceProvider, mode } = parseQuery(req, {
    page: QType.NUMBER,
    limit: QType.NUMBER,
    minWeight: QType.NUMBER,
    search: QType.STRING,
    plan: QType.STRING_ARRAY,
    courier: QType.STRING_ARRAY,
    serviceProvider: QType.STRING_ARRAY,
    mode: QType.STRING_ARRAY,
  });

  const result = await listPricing({
    page,
    limit,
    minWeight,
    search,
    plan,
    courier,
    serviceProvider,
    mode,
  });
  res.json(result);
}

export async function handleGetPricingByCourier(req: Request, res: Response) {
  const plan = req.query.plan as string | undefined;
  const doc = await getPricingByCourier(req.params.courierId, plan);

  // If plan was specified, return single pricing; otherwise return array
  if (plan) {
    res.json({ pricing: doc });
  } else {
    res.json({ pricing: doc });
  }
}

export async function handleUpsertPricing(req: Request, res: Response) {
  const doc = await upsertPricing(req.body);
  res.json({
    message: "Pricing saved",
    pricing: { id: doc._id, courier: doc.courier, plan: doc.plan },
  });
}

export async function handleBatchUpsertPricing(req: Request, res: Response) {
  const result = await batchUpsertPricing(req.body);
  res.json({
    message: `Pricing saved for ${result.saved} plan(s)`,
    ...result,
  });
}

export async function handleDeletePricing(req: Request, res: Response) {
  await deletePricing(req.params.id);
  res.json({ message: "Pricing deleted" });
}
