import type { Request, Response } from "express";
import {
  getCreditAccount,
  listCreditAccounts,
  listCreditTransactions,
  saveCreditAccount,
} from "../services/prepaidCredit.js";

export async function handleListCreditAccounts(req: Request, res: Response) {
  res.json(await listCreditAccounts({
    search: req.query.search as string | undefined,
    page: req.query.page ? Number(req.query.page) : undefined,
    limit: req.query.limit ? Number(req.query.limit) : undefined,
  }));
}

export async function handleGetCreditAccount(req: Request, res: Response) {
  res.json({ account: await getCreditAccount(req.params.userId) });
}

export async function handleSaveCreditAccount(req: Request, res: Response) {
  const account = await saveCreditAccount({
    userId: req.params.userId,
    creditLimit: Number(req.body.creditLimit),
    dueDate: req.body.dueDate ?? null,
    statementFrequency: req.body.statementFrequency,
    statementDay: req.body.statementDay === undefined ? undefined : Number(req.body.statementDay),
    usageAlertPercent: req.body.usageAlertPercent === undefined ? undefined : Number(req.body.usageAlertPercent),
    allowedSettlementModes: req.body.allowedSettlementModes,
    isActive: req.body.isActive,
    adminId: req.userId!,
  });
  res.json({ message: "Seller credit saved", account });
}

export async function handleGetCreditTransactions(req: Request, res: Response) {
  res.json({ transactions: await listCreditTransactions(req.params.userId, Number(req.query.limit ?? 50)) });
}

export async function handleGetMyCredit(req: Request, res: Response) {
  res.json({ account: await getCreditAccount(req.userId!) });
}

export async function handleGetMyCreditTransactions(req: Request, res: Response) {
  res.json({ transactions: await listCreditTransactions(req.userId!, Number(req.query.limit ?? 50)) });
}

