import { and, asc, desc, eq, gte, lt, lte, ilike, or, sql, inArray, count } from "drizzle-orm";
import { db } from "../config/db.js";
import {
  codRemittances,
  codSettlements,
  wallets,
  users,
  walletTransactions,
  prepaidCreditAccounts,
  prepaidCreditTransactions,
} from "../db/schema.js";
import { createWalletTransaction, TransactionType } from "./wallet.js";
import type { Pagination } from "../types/index.js";
import { AppError } from "../utils/AppError.js";
import { dateEndExclusive, dateStart } from "../utils/dateRange.js";
import logger from "../config/logger.js";

const TAG = "[CodRemittance]";

// COD remittance status (inlined from old model).
// NOTE: schema enum is ["pending","in_transit","remitted","on_hold","failed"].
// Old code used "credited" — we map "credited" → "remitted" in the DB enum.
export enum CodRemittanceStatus {
  PENDING = "pending",
  CREDITED = "remitted",
}
export const COD_REMITTANCE_STATUSES = Object.values(CodRemittanceStatus);

export type ICodRemittance = typeof codRemittances.$inferSelect;

function toNum(v: string | number | null | undefined): number {
  if (v === null || v === undefined) return 0;
  return typeof v === "number" ? v : Number(v);
}

function normalizeStatus(status: string): string {
  return status === "credited" ? CodRemittanceStatus.CREDITED : status;
}

// ── Create COD remittance (called when order is delivered) ──

export interface CreateCodRemittanceInput {
  userId: string;
  orderId: string;
  orderType: "B2B" | "B2C";
  orderNumber: string;
  awbNumber: string;
  courierPartner: string;
  codAmount: number;
}

export async function createCodRemittance(input: CreateCodRemittanceInput): Promise<ICodRemittance> {
  const existing = await db.query.codRemittances.findFirst({
    where: eq(codRemittances.awbNumber, input.awbNumber),
  });
  if (existing) {
    logger.info(`${TAG} Remittance already exists for AWB=${input.awbNumber}, skipping`);
    return existing;
  }

  // No deductions — shipping is already paid from wallet at order creation
  const remittableAmount = input.codAmount;

  const [remittance] = await db
    .insert(codRemittances)
    .values({
      userId: input.userId,
      orderId: input.orderId,
      orderType: input.orderType,
      orderNumber: input.orderNumber,
      awbNumber: input.awbNumber,
      courierPartner: input.courierPartner,
      codAmount: String(input.codAmount),
      remittableAmount: String(remittableAmount),
      status: CodRemittanceStatus.PENDING,
      collectedAt: new Date(),
    })
    .returning();

  logger.info(
    `${TAG} Created remittance for AWB=${input.awbNumber} codAmount=₹${input.codAmount} remittable=₹${remittableAmount}`,
  );

  return remittance;
}

// ── Credit a single remittance to seller's wallet ──

export interface CreditRemittanceInput {
  remittanceId: string;
  adminId: string;
  utrNumber?: string;
  creditDate?: string;
  amount?: number;
  notes?: string;
}

export async function creditCodRemittanceToWallet(
  input: CreditRemittanceInput,
): Promise<ICodRemittance> {
  const remittance = await db.query.codRemittances.findFirst({
    where: eq(codRemittances.id, input.remittanceId),
  });
  if (!remittance) throw new AppError(404, "Remittance not found");
  if (remittance.status === CodRemittanceStatus.CREDITED) {
    throw new AppError(400, "Remittance already remitted");
  }

  const requestedAmount = input.amount ?? toNum(remittance.remittableAmount);
  if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
    throw new AppError(400, "Remittance amount must be greater than zero");
  }
  const creditAmount = Math.round(requestedAmount * 100) / 100;
  const wallet = await db.query.wallets.findFirst({ where: eq(wallets.userId, remittance.userId) });
  if (!wallet) throw new AppError(404, "Wallet not found for seller");

  // db.transaction wraps wallet credit + remittance status update atomically.
  // The createWalletTransaction helper uses the top-level `db` — for the COD
  // flow we accept that small split since the wallet helper writes are
  // already idempotent via the `ref` column and the broader atomicity story
  // is the remittance status flip, which we do inside the tx.
  const result = await db.transaction(async (tx) => {
    const txn = await createWalletTransaction({
      walletId: wallet.id,
      amount: creditAmount,
      type: TransactionType.CREDIT,
      reason: "COD Remittance",
      ref: remittance.id,
      meta: {
        awb: remittance.awbNumber,
        orderId: remittance.orderNumber,
        courierPartner: remittance.courierPartner,
        utrNumber: input.utrNumber,
        creditedBy: input.adminId,
      },
    });

    const [updated] = await tx
      .update(codRemittances)
      .set({
        status: CodRemittanceStatus.CREDITED,
        // Persist the final customized amount so admin/seller stats, exports,
        // and future settlement comparisons all match the wallet credit.
        remittableAmount: String(creditAmount),
        creditedAt: input.creditDate ? new Date(input.creditDate) : new Date(),
        walletTransactionId: txn.id,
        ...(input.utrNumber ? { utrNumber: input.utrNumber } : {}),
        ...(input.notes ? { notes: input.notes } : {}),
        updatedAt: new Date(),
      })
      .where(eq(codRemittances.id, remittance.id))
      .returning();

    return updated;
  });

  logger.info(
    `${TAG} Credited ₹${creditAmount} to wallet for AWB=${remittance.awbNumber} userId=${remittance.userId}`,
  );

  return result;
}

export async function autoCreditPendingRemittances(
  daysOld: number,
  adminId: string,
): Promise<{ remitted: number; failed: number; errors: string[] }> {
  if (!Number.isInteger(daysOld) || daysOld < 1 || daysOld > 365) {
    throw new AppError(400, "daysOld must be an integer between 1 and 365");
  }

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - daysOld);

  const eligible = await db
    .select({ id: codRemittances.id })
    .from(codRemittances)
    .where(
      and(
        eq(codRemittances.status, CodRemittanceStatus.PENDING),
        lte(codRemittances.createdAt, cutoff),
      ),
    );

  let remitted = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const { id } of eligible) {
    try {
      await creditCodRemittanceToWallet({
        remittanceId: id,
        adminId,
        notes: `Auto-remitted after ${daysOld} day${daysOld === 1 ? "" : "s"}`,
      });
      remitted++;
    } catch (error) {
      failed++;
      const message = (error as Error).message;
      errors.push(`${id}: ${message}`);
      logger.error(`${TAG} Auto-remittance failed for ${id}: ${message}`);
    }
  }

  return { remitted, failed, errors };
}

// ── Bulk credit from CSV settlement ──

export interface SettlementPreviewItem {
  awbNumber: string;
  courierAmount: number;
  remittanceId?: string;
  ourAmount?: number;
  category: "matched" | "discrepancy" | "not_found" | "already_credited";
  difference?: number;
}

export async function previewSettlementCsv(
  rows: Array<{ awbNumber: string; amount: number }>,
): Promise<{
  items: SettlementPreviewItem[];
  summary: { matched: number; discrepancies: number; notFound: number; alreadyCredited: number };
}> {
  const items: SettlementPreviewItem[] = [];
  const summary = { matched: 0, discrepancies: 0, notFound: 0, alreadyCredited: 0 };

  for (const row of rows) {
    const remittance = await db.query.codRemittances.findFirst({
      where: eq(codRemittances.awbNumber, row.awbNumber),
    });

    if (!remittance) {
      items.push({ awbNumber: row.awbNumber, courierAmount: row.amount, category: "not_found" });
      summary.notFound++;
      continue;
    }

    const remittable = toNum(remittance.remittableAmount);

    if (remittance.status === CodRemittanceStatus.CREDITED) {
      items.push({
        awbNumber: row.awbNumber,
        courierAmount: row.amount,
        remittanceId: remittance.id,
        ourAmount: remittable,
        category: "already_credited",
      });
      summary.alreadyCredited++;
      continue;
    }

    const diff = Math.abs(row.amount - remittable);
    if (diff <= 1) {
      items.push({
        awbNumber: row.awbNumber,
        courierAmount: row.amount,
        remittanceId: remittance.id,
        ourAmount: remittable,
        category: "matched",
      });
      summary.matched++;
    } else {
      items.push({
        awbNumber: row.awbNumber,
        courierAmount: row.amount,
        remittanceId: remittance.id,
        ourAmount: remittable,
        category: "discrepancy",
        difference: row.amount - remittable,
      });
      summary.discrepancies++;
    }
  }

  return { items, summary };
}

export async function confirmSettlement(
  remittanceIds: string[],
  utrNumber: string,
  adminId: string,
): Promise<{ credited: number; failed: number; errors: string[] }> {
  let credited = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const id of remittanceIds) {
    try {
      await creditCodRemittanceToWallet({
        remittanceId: id,
        adminId,
        utrNumber,
      });
      credited++;
    } catch (err) {
      failed++;
      errors.push(`${id}: ${(err as Error).message}`);
      logger.error(`${TAG} Failed to credit remittance ${id}: ${(err as Error).message}`);
    }
  }

  return { credited, failed, errors };
}

export async function bulkSettleCodRemittances(input: {
  remittanceIds: string[];
  mode: "manual_payout" | "credit_adjustment";
  utrNumber?: string;
  notes?: string;
  adminId: string;
}) {
  const ids = [...new Set(input.remittanceIds)];
  if (!ids.length) throw new AppError(400, "Select at least one COD remittance");
  if (!input.utrNumber?.trim()) throw new AppError(400, "UTR / bank reference is required");
  const utrNumber = input.utrNumber.trim();

  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(codRemittances)
      .where(inArray(codRemittances.id, ids));
    if (rows.length !== ids.length) throw new AppError(404, "One or more remittances were not found");
    if (rows.some((row) => row.status !== CodRemittanceStatus.PENDING)) {
      throw new AppError(400, "Only pending remittances can be settled");
    }
    const userId = rows[0].userId;
    if (rows.some((row) => row.userId !== userId)) {
      throw new AppError(400, "Bulk settlement can contain remittances for only one seller");
    }

    const totalRemittance = Math.round(
      rows.reduce((sum, row) => sum + toNum(row.remittableAmount), 0) * 100,
    ) / 100;
    let creditAdjusted = 0;
    let updatedCredit: typeof prepaidCreditAccounts.$inferSelect | undefined;

    if (input.mode === "credit_adjustment") {
      const account = await tx.query.prepaidCreditAccounts.findFirst({
        where: and(
          eq(prepaidCreditAccounts.userId, userId),
          eq(prepaidCreditAccounts.isActive, true),
        ),
      });
      if (!account) throw new AppError(400, "Seller does not have an active credit limit");
      creditAdjusted = Math.min(totalRemittance, toNum(account.usedCredit));
      if (creditAdjusted > 0) {
        [updatedCredit] = await tx
          .update(prepaidCreditAccounts)
          .set({
            usedCredit: sql`${prepaidCreditAccounts.usedCredit} - ${creditAdjusted}`,
            updatedAt: new Date(),
          })
          .where(and(
            eq(prepaidCreditAccounts.id, account.id),
            sql`${prepaidCreditAccounts.usedCredit} >= ${creditAdjusted}`,
          ))
          .returning();
        if (!updatedCredit) throw new AppError(409, "Credit usage changed; refresh and try again");
      } else {
        updatedCredit = account;
      }
    }

    const bankPayout = Math.round((totalRemittance - creditAdjusted) * 100) / 100;
    const [settlement] = await tx.insert(codSettlements).values({
      userId,
      mode: input.mode,
      remittanceCount: rows.length,
      totalRemittance: String(totalRemittance),
      creditAdjusted: String(creditAdjusted),
      bankPayout: String(bankPayout),
      utrNumber,
      notes: input.notes,
      createdBy: input.adminId,
    }).returning();

    let remainingAdjustment = creditAdjusted;
    for (const row of rows) {
      const amount = toNum(row.remittableAmount);
      const adjusted = Math.min(amount, remainingAdjustment);
      const payout = Math.round((amount - adjusted) * 100) / 100;
      remainingAdjustment = Math.round((remainingAdjustment - adjusted) * 100) / 100;
      const [updated] = await tx
        .update(codRemittances)
        .set({
          status: CodRemittanceStatus.CREDITED,
          creditedAt: new Date(),
          settlementId: settlement.id,
          creditAdjustedAmount: String(adjusted),
          bankPayoutAmount: String(payout),
          utrNumber,
          notes: input.notes ?? row.notes,
          updatedAt: new Date(),
        })
        .where(and(eq(codRemittances.id, row.id), eq(codRemittances.status, CodRemittanceStatus.PENDING)))
        .returning({ id: codRemittances.id });
      if (!updated) throw new AppError(409, "A remittance changed during settlement; refresh and try again");
    }

    if (creditAdjusted > 0 && updatedCredit) {
      await tx.insert(prepaidCreditTransactions).values({
        accountId: updatedCredit.id,
        userId,
        type: "settlement",
        amount: String(creditAdjusted),
        usedCreditAfter: updatedCredit.usedCredit,
        reference: settlement.id,
        notes: `COD credit adjustment (${rows.length} remittances)`,
        metadata: { remittanceIds: ids, utrNumber, totalRemittance, bankPayout },
        createdBy: input.adminId,
      });
    }

    return {
      settlement: {
        ...settlement,
        totalRemittance,
        creditAdjusted,
        bankPayout,
      },
      credit: updatedCredit
        ? {
            creditLimit: toNum(updatedCredit.creditLimit),
            usedCredit: toNum(updatedCredit.usedCredit),
            availableCredit: Math.max(0, toNum(updatedCredit.creditLimit) - toNum(updatedCredit.usedCredit)),
          }
        : null,
    };
  });
}

// ── Stats ──

export async function getAdminStats(): Promise<{
  totalPending: number;
  todayCredited: number;
  totalCredited: number;
  usersWithPending: number;
}> {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const [pendingResult, todayCreditedResult, totalCreditedResult, usersResult] = await Promise.all([
    db
      .select({
        total: sql<number>`coalesce(sum(${codRemittances.remittableAmount}::numeric), 0)`,
      })
      .from(codRemittances)
      .where(eq(codRemittances.status, CodRemittanceStatus.PENDING)),
    db
      .select({
        total: sql<number>`coalesce(sum(${codRemittances.remittableAmount}::numeric), 0)`,
      })
      .from(codRemittances)
      .where(
        and(
          eq(codRemittances.status, CodRemittanceStatus.CREDITED),
          gte(codRemittances.creditedAt, today),
        ),
      ),
    db
      .select({
        total: sql<number>`coalesce(sum(${codRemittances.remittableAmount}::numeric), 0)`,
      })
      .from(codRemittances)
      .where(eq(codRemittances.status, CodRemittanceStatus.CREDITED)),
    db
      .selectDistinct({ userId: codRemittances.userId })
      .from(codRemittances)
      .where(eq(codRemittances.status, CodRemittanceStatus.PENDING)),
  ]);

  return {
    totalPending: Number(pendingResult[0]?.total ?? 0),
    todayCredited: Number(todayCreditedResult[0]?.total ?? 0),
    totalCredited: Number(totalCreditedResult[0]?.total ?? 0),
    usersWithPending: usersResult.length,
  };
}

export async function getSellerStats(userId: string): Promise<{
  remittedTillDate: number;
  remittedCount: number;
  lastRemittanceAmount: number;
  pendingAmount: number;
  pendingCount: number;
}> {
  const [credited, pending, lastRemittance] = await Promise.all([
    db
      .select({
        total: sql<number>`coalesce(sum(${codRemittances.remittableAmount}::numeric), 0)`,
        count: count(),
      })
      .from(codRemittances)
      .where(
        and(
          eq(codRemittances.userId, userId),
          eq(codRemittances.status, CodRemittanceStatus.CREDITED),
        ),
      ),
    db
      .select({
        total: sql<number>`coalesce(sum(${codRemittances.remittableAmount}::numeric), 0)`,
        count: count(),
      })
      .from(codRemittances)
      .where(
        and(
          eq(codRemittances.userId, userId),
          eq(codRemittances.status, CodRemittanceStatus.PENDING),
        ),
      ),
    db.query.codRemittances.findFirst({
      where: and(
        eq(codRemittances.userId, userId),
        eq(codRemittances.status, CodRemittanceStatus.CREDITED),
      ),
      orderBy: desc(codRemittances.creditedAt),
    }),
  ]);

  return {
    remittedTillDate: Number(credited[0]?.total ?? 0),
    remittedCount: Number(credited[0]?.count ?? 0),
    lastRemittanceAmount: lastRemittance ? toNum(lastRemittance.remittableAmount) : 0,
    pendingAmount: Number(pending[0]?.total ?? 0),
    pendingCount: Number(pending[0]?.count ?? 0),
  };
}

// ── List remittances ──

export interface ListRemittancesResult {
  remittances: ICodRemittance[];
  pagination: Pagination;
  summary: { collectedAmount: number; remittedAmount: number; pendingAmount: number };
}

export async function listRemittances(opts: {
  userId?: string;
  status?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
  sort?: Record<string, 1 | -1>;
}): Promise<ListRemittancesResult> {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;
  const skip = (page - 1) * limit;

  const conditions: ReturnType<typeof eq>[] = [];

  if (opts.userId) conditions.push(eq(codRemittances.userId, opts.userId));
  if (opts.status) {
    conditions.push(
      eq(codRemittances.status, normalizeStatus(opts.status) as (typeof COD_REMITTANCE_STATUSES)[number]),
    );
  }

  if (opts.search) {
    const like = `%${opts.search}%`;
    const searchClause = or(
      ilike(codRemittances.orderNumber, like),
      ilike(codRemittances.awbNumber, like),
    );
    if (searchClause) conditions.push(searchClause as unknown as ReturnType<typeof eq>);
  }

  if (opts.dateFrom) conditions.push(gte(codRemittances.collectedAt, dateStart(opts.dateFrom)));
  if (opts.dateTo) conditions.push(lt(codRemittances.collectedAt, dateEndExclusive(opts.dateTo)));

  const whereClause = conditions.length ? and(...conditions) : undefined;

  const sortEntries = Object.entries(opts.sort ?? { createdAt: -1 });
  const [sortField, sortDir] = sortEntries[0] ?? ["createdAt", -1];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sortColMap: Record<string, any> = {
    createdAt: codRemittances.createdAt,
    codAmount: codRemittances.codAmount,
    remittableAmount: codRemittances.remittableAmount,
    collectedAt: codRemittances.collectedAt,
    creditedAt: codRemittances.creditedAt,
  };
  const sortCol = sortColMap[sortField] ?? codRemittances.createdAt;
  const sortOrderFn = sortDir === 1 ? asc : desc;

  const [totalRow, remittances, summaryRows] = await Promise.all([
    db.select({ value: count() }).from(codRemittances).where(whereClause),
    db
      .select()
      .from(codRemittances)
      .where(whereClause)
      .orderBy(sortOrderFn(sortCol))
      .offset(skip)
      .limit(limit),
    db
      .select({
        collectedAmount: sql<number>`coalesce(sum(${codRemittances.codAmount}::numeric), 0)`,
        remittedAmount: sql<number>`coalesce(sum(case when ${codRemittances.status} = ${CodRemittanceStatus.CREDITED} then ${codRemittances.remittableAmount}::numeric else 0 end), 0)`,
        pendingAmount: sql<number>`coalesce(sum(case when ${codRemittances.status} = ${CodRemittanceStatus.PENDING} then ${codRemittances.remittableAmount}::numeric else 0 end), 0)`,
      })
      .from(codRemittances)
      .where(whereClause),
  ]);

  const total = totalRow[0]?.value ?? 0;

  return {
    remittances,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    summary: {
      collectedAmount: Number(summaryRows[0]?.collectedAmount ?? 0),
      remittedAmount: Number(summaryRows[0]?.remittedAmount ?? 0),
      pendingAmount: Number(summaryRows[0]?.pendingAmount ?? 0),
    },
  };
}

// ── Admin list with user info (join) ──

export async function listRemittancesWithUsers(opts: {
  status?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
  sort?: Record<string, 1 | -1>;
}) {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;
  const skip = (page - 1) * limit;

  const conditions: ReturnType<typeof eq>[] = [];
  if (opts.status) {
    conditions.push(
      eq(codRemittances.status, normalizeStatus(opts.status) as (typeof COD_REMITTANCE_STATUSES)[number]),
    );
  }
  if (opts.dateFrom) conditions.push(gte(codRemittances.collectedAt, dateStart(opts.dateFrom)));
  if (opts.dateTo) conditions.push(lt(codRemittances.collectedAt, dateEndExclusive(opts.dateTo)));

  if (opts.search) {
    const like = `%${opts.search}%`;
    const searchClause = or(
      ilike(codRemittances.orderNumber, like),
      ilike(codRemittances.awbNumber, like),
      ilike(users.email, like),
    );
    if (searchClause) conditions.push(searchClause as unknown as ReturnType<typeof eq>);
  }

  const whereClause = conditions.length ? and(...conditions) : undefined;

  const sortEntries = Object.entries(opts.sort ?? { createdAt: -1 });
  const [sortField, sortDir] = sortEntries[0] ?? ["createdAt", -1];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sortColMap: Record<string, any> = {
    createdAt: codRemittances.createdAt,
    codAmount: codRemittances.codAmount,
    remittableAmount: codRemittances.remittableAmount,
    collectedAt: codRemittances.collectedAt,
    creditedAt: codRemittances.creditedAt,
  };
  const sortCol = sortColMap[sortField] ?? codRemittances.createdAt;
  const sortOrderFn = sortDir === 1 ? asc : desc;

  const [rows, totalRow, summaryRows] = await Promise.all([
    db
      .select({
        id: codRemittances.id,
        userId: codRemittances.userId,
        orderId: codRemittances.orderId,
        orderType: codRemittances.orderType,
        orderNumber: codRemittances.orderNumber,
        awbNumber: codRemittances.awbNumber,
        courierPartner: codRemittances.courierPartner,
        codAmount: codRemittances.codAmount,
        remittableAmount: codRemittances.remittableAmount,
        status: codRemittances.status,
        collectedAt: codRemittances.collectedAt,
        creditedAt: codRemittances.creditedAt,
        utrNumber: codRemittances.utrNumber,
        notes: codRemittances.notes,
        user: {
          email: users.email,
          name: users.name,
          businessName: users.businessName,
        },
      })
      .from(codRemittances)
      .innerJoin(users, eq(users.id, codRemittances.userId))
      .where(whereClause)
      .orderBy(sortOrderFn(sortCol))
      .offset(skip)
      .limit(limit),
    db
      .select({ value: count() })
      .from(codRemittances)
      .innerJoin(users, eq(users.id, codRemittances.userId))
      .where(whereClause),
    db
      .select({
        collectedAmount: sql<number>`coalesce(sum(${codRemittances.codAmount}::numeric), 0)`,
        remittedAmount: sql<number>`coalesce(sum(case when ${codRemittances.status} = ${CodRemittanceStatus.CREDITED} then ${codRemittances.remittableAmount}::numeric else 0 end), 0)`,
        pendingAmount: sql<number>`coalesce(sum(case when ${codRemittances.status} = ${CodRemittanceStatus.PENDING} then ${codRemittances.remittableAmount}::numeric else 0 end), 0)`,
      })
      .from(codRemittances)
      .where(whereClause),
  ]);

  const total = totalRow[0]?.value ?? 0;

  return {
    remittances: rows,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    summary: {
      collectedAmount: Number(summaryRows[0]?.collectedAmount ?? 0),
      remittedAmount: Number(summaryRows[0]?.remittedAmount ?? 0),
      pendingAmount: Number(summaryRows[0]?.pendingAmount ?? 0),
    },
  };
}

// ── Update notes ──

export async function updateRemittanceNotes(
  remittanceId: string,
  notes: string,
): Promise<ICodRemittance> {
  const [remittance] = await db
    .update(codRemittances)
    .set({ notes, updatedAt: new Date() })
    .where(eq(codRemittances.id, remittanceId))
    .returning();
  if (!remittance) throw new AppError(404, "Remittance not found");
  return remittance;
}

// ── Export data ──

export async function getRemittancesForExport(opts: {
  userId?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
}): Promise<ICodRemittance[]> {
  const conditions: ReturnType<typeof eq>[] = [];
  if (opts.userId) conditions.push(eq(codRemittances.userId, opts.userId));
  if (opts.status) {
    conditions.push(
      eq(codRemittances.status, normalizeStatus(opts.status) as (typeof COD_REMITTANCE_STATUSES)[number]),
    );
  }
  if (opts.dateFrom) conditions.push(gte(codRemittances.collectedAt, dateStart(opts.dateFrom)));
  if (opts.dateTo) conditions.push(lt(codRemittances.collectedAt, dateEndExclusive(opts.dateTo)));

  return db
    .select()
    .from(codRemittances)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(codRemittances.createdAt));
}

// keep imports used referenced
void inArray;
void walletTransactions;
