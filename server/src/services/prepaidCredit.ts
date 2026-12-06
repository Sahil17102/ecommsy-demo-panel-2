import { and, asc, count, desc, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "../config/db.js";
import {
  prepaidCreditAccounts,
  prepaidCreditTransactions,
  users,
} from "../db/schema.js";
import { AppError } from "../utils/AppError.js";

const money = (value: string | number | null | undefined) =>
  Math.round(Number(value ?? 0) * 100) / 100;

export interface SaveCreditAccountInput {
  userId: string;
  creditLimit: number;
  dueDate?: string | null;
  statementFrequency?: "weekly" | "monthly";
  statementDay?: number;
  usageAlertPercent?: number;
  allowedSettlementModes?: string[];
  isActive?: boolean;
  adminId: string;
}

export function serializeCreditAccount<T extends {
  creditLimit: string | number;
  usedCredit: string | number;
}>(account: T) {
  const creditLimit = money(account.creditLimit);
  const usedCredit = money(account.usedCredit);
  return {
    ...account,
    creditLimit,
    usedCredit,
    availableCredit: Math.max(0, money(creditLimit - usedCredit)),
    usagePercent: creditLimit > 0 ? Math.min(100, money((usedCredit / creditLimit) * 100)) : 0,
  };
}

export async function getCreditAccount(userId: string) {
  const account = await db.query.prepaidCreditAccounts.findFirst({
    where: eq(prepaidCreditAccounts.userId, userId),
  });
  return account ? serializeCreditAccount(account) : null;
}

export async function saveCreditAccount(input: SaveCreditAccountInput) {
  if (!Number.isFinite(input.creditLimit) || input.creditLimit < 0) {
    throw new AppError(400, "Credit limit must be zero or greater");
  }
  const statementDay = input.statementDay ?? 1;
  if (!Number.isInteger(statementDay) || statementDay < 1 || statementDay > 28) {
    throw new AppError(400, "Statement day must be between 1 and 28");
  }
  const usageAlertPercent = input.usageAlertPercent ?? 80;
  if (!Number.isFinite(usageAlertPercent) || usageAlertPercent < 1 || usageAlertPercent > 100) {
    throw new AppError(400, "Usage alert must be between 1 and 100");
  }

  const existing = await db.query.prepaidCreditAccounts.findFirst({
    where: eq(prepaidCreditAccounts.userId, input.userId),
  });
  if (existing && money(existing.usedCredit) > input.creditLimit) {
    throw new AppError(400, "Credit limit cannot be lower than the seller's used credit");
  }

  const values = {
    creditLimit: String(money(input.creditLimit)),
    dueDate: input.dueDate ? new Date(input.dueDate) : null,
    statementFrequency: input.statementFrequency ?? "monthly",
    statementDay,
    usageAlertPercent: Math.round(usageAlertPercent),
    allowedSettlementModes: input.allowedSettlementModes ?? ["cod_adjustment", "manual_payout"],
    isActive: input.isActive ?? true,
    assignedBy: input.adminId,
    updatedAt: new Date(),
  };

  const [account] = existing
    ? await db
        .update(prepaidCreditAccounts)
        .set(values)
        .where(eq(prepaidCreditAccounts.id, existing.id))
        .returning()
    : await db
        .insert(prepaidCreditAccounts)
        .values({ userId: input.userId, ...values })
        .returning();

  return serializeCreditAccount(account);
}

export async function listCreditAccounts(opts: {
  search?: string;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
  const searchClause = opts.search
    ? or(
        ilike(users.email, `%${opts.search}%`),
        ilike(users.name, `%${opts.search}%`),
        ilike(users.businessName, `%${opts.search}%`),
      )
    : undefined;

  const [rows, totalRows, totals] = await Promise.all([
    db
      .select({ account: prepaidCreditAccounts, user: { id: users.id, email: users.email, name: users.name, businessName: users.businessName } })
      .from(prepaidCreditAccounts)
      .innerJoin(users, eq(users.id, prepaidCreditAccounts.userId))
      .where(searchClause)
      .orderBy(desc(prepaidCreditAccounts.updatedAt))
      .limit(limit)
      .offset((page - 1) * limit),
    db
      .select({ value: count() })
      .from(prepaidCreditAccounts)
      .innerJoin(users, eq(users.id, prepaidCreditAccounts.userId))
      .where(searchClause),
    db.select({
      assigned: count(),
      totalLimit: sql<number>`coalesce(sum(${prepaidCreditAccounts.creditLimit}::numeric), 0)`,
      totalUsed: sql<number>`coalesce(sum(${prepaidCreditAccounts.usedCredit}::numeric), 0)`,
    }).from(prepaidCreditAccounts),
  ]);

  const total = Number(totalRows[0]?.value ?? 0);
  const totalLimit = money(totals[0]?.totalLimit);
  const totalUsed = money(totals[0]?.totalUsed);
  return {
    accounts: rows.map(({ account, user }) => ({ ...serializeCreditAccount(account), user })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    stats: {
      assigned: Number(totals[0]?.assigned ?? 0),
      totalLimit,
      totalUsed,
      totalAvailable: money(totalLimit - totalUsed),
    },
  };
}

export async function listCreditTransactions(userId: string, limit = 50) {
  const account = await db.query.prepaidCreditAccounts.findFirst({
    where: eq(prepaidCreditAccounts.userId, userId),
  });
  if (!account) return [];
  const rows = await db
    .select()
    .from(prepaidCreditTransactions)
    .where(eq(prepaidCreditTransactions.accountId, account.id))
    .orderBy(desc(prepaidCreditTransactions.createdAt))
    .limit(Math.min(100, Math.max(1, limit)));
  return rows.map((row) => ({
    ...row,
    amount: money(row.amount),
    usedCreditAfter: money(row.usedCreditAfter),
  }));
}

export async function refundCreditUsage(opts: {
  userId: string;
  reference: string;
  amount: number;
  notes: string;
}): Promise<number> {
  return db.transaction(async (tx) => {
    const account = await tx.query.prepaidCreditAccounts.findFirst({
      where: eq(prepaidCreditAccounts.userId, opts.userId),
    });
    if (!account) return 0;

    const usage = await tx.query.prepaidCreditTransactions.findFirst({
      where: and(
        eq(prepaidCreditTransactions.accountId, account.id),
        eq(prepaidCreditTransactions.type, "usage"),
        eq(prepaidCreditTransactions.reference, opts.reference),
      ),
      orderBy: asc(prepaidCreditTransactions.createdAt),
    });
    if (!usage) return 0;
    const priorRefund = await tx.query.prepaidCreditTransactions.findFirst({
      where: and(
        eq(prepaidCreditTransactions.accountId, account.id),
        eq(prepaidCreditTransactions.type, "refund"),
        eq(prepaidCreditTransactions.reference, opts.reference),
      ),
    });
    if (priorRefund) return money(priorRefund.amount);

    const refund = Math.min(money(usage.amount), money(account.usedCredit), money(opts.amount));
    if (refund <= 0) return 0;
    const [updated] = await tx
      .update(prepaidCreditAccounts)
      .set({ usedCredit: sql`${prepaidCreditAccounts.usedCredit} - ${refund}`, updatedAt: new Date() })
      .where(and(eq(prepaidCreditAccounts.id, account.id), sql`${prepaidCreditAccounts.usedCredit} >= ${refund}`))
      .returning();
    if (!updated) return 0;
    await tx.insert(prepaidCreditTransactions).values({
      accountId: account.id,
      userId: opts.userId,
      type: "refund",
      amount: String(refund),
      usedCreditAfter: updated.usedCredit,
      reference: opts.reference,
      notes: opts.notes,
    });
    return refund;
  });
}

