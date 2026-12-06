import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "../config/db.js";
import {
  orders,
  couriers,
  pickupAddresses,
  users,
  wallets,
  walletTransactions,
  prepaidCreditAccounts,
  prepaidCreditTransactions,
} from "../db/schema.js";
import {
  createProvider,
  resolveAccountForCourier,
  type OrderCreationParams,
  type ProviderAccount,
} from "./providers/index.js";
import { createWalletTransaction, TransactionType } from "./wallet.js";
import { dispatchWebhookEvent } from "./webhook.js";
import { notifyAsync, notifyAdmins } from "./notificationService.js";
import { getOrderLabel } from "./documents/index.js";
import { computeRtoRisk, type RtoRiskLevel } from "./rtoRisk.service.js";
import logger from "../config/logger.js";
import { AppError } from "../utils/AppError.js";
import { sanitizeSellerMessage } from "../utils/sellerErrors.js";
import { trace } from "../utils/journey.js";
import { BOOKING_WRITE_STATUSES } from "./orderStatus.js";
import { queueShopifyTrackingPush } from "./shopify.js";

const TAG = "[OrderCreation]";

type OrderRow = typeof orders.$inferSelect;

export class OrderCreationError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "OrderCreationError";
  }
}

/**
 * Thrown inside the booking transaction when the order is no longer in a
 * bookable state — i.e. the seller cancelled it while we were talking to the
 * courier. Throwing rolls back the wallet debit; the AWB is released outside.
 */
class OrderVanishedError extends Error {
  constructor(message: string, readonly awb: string) {
    super(message);
    this.name = "OrderVanishedError";
  }
}

/**
 * Some courier accounts are registered to a single pickup hub and will only
 * accept shipments originating from one fixed pincode. Admins capture that as a
 * `defaultPincode` credential on the service-provider account. When present,
 * the order's pickup pincode must match it exactly. Returns the trimmed pincode
 * or null when no hub restriction is configured.
 *
 * Mirrors the b2c/b2b block-selection logic in BaseProvider.getCredentials so
 * the value validated here is the same block the provider will actually use.
 */
function getConfiguredHubPincode(
  account: ProviderAccount,
  orderType: "B2B" | "B2C",
): string | null {
  // ShipMaxx resolves (or creates) a warehouse that matches the seller's
  // selected pickup address. Do not treat its fallback defaultPincode as a
  // single-hub restriction.
  if (account.slug === "shipmaxx") return null;

  const creds = account.credentials;
  if (!creds) return null;

  const b2b = creds.b2b;
  const useB2c =
    orderType === "B2C" ||
    b2b?.sameAsB2c === true ||
    !b2b?.values ||
    Object.keys(b2b.values).length === 0;
  const values = useB2c ? creds.b2c?.values : b2b?.values;

  const raw = values?.defaultPincode;
  return raw && raw.trim() ? raw.trim() : null;
}

export interface CreateOrderInput {
  userId: string;
  orderId: string;
  orderDate: string;
  orderType: "B2B" | "B2C";
  paymentType: "prepaid" | "cod";

  // Delivery
  buyerName: string;
  buyerPhone: string;
  buyerEmail?: string;
  address: string;
  address2?: string;
  city: string;
  state: string;
  pincode: string;

  // Package (used for B2C single-package; for B2B these hold aggregate/primary values)
  weight: number; // grams
  length: number; // cm
  breadth: number; // cm
  height: number; // cm
  chargeableWeight: number; // grams (client-provided, will be recalculated)

  // Products & value
  products: Array<{
    name: string;
    sku?: string;
    unitPrice: number;
    quantity: number;
    hsn?: string;
    taxRate?: number;
  }>;
  orderAmount: number;
  codAmount: number;
  discount?: number;

  // Selected courier
  courierId: string;

  // Pickup
  pickupAddressId: string;
  preferredPickupDate: string;
  preferredPickupTime: string;

  // Rate snapshot from courier selection step
  rate: {
    forward: number;
    rto: number;
    codCharges: number;
    otherCharges: number;
    freightCharge: number;
    totalCharge: number;
    zone: string;
  };

  // ── B2B-specific fields (optional, only for orderType === "B2B") ──
  companyName?: string;
  companyGst?: string;

  /** Multi-box packages for B2B */
  packages?: Array<{
    boxId: string;
    quantity?: number; // identical-box count, defaults to 1
    weight: number; // kg per box
    length: number; // cm
    breadth: number; // cm
    height: number; // cm
  }>;

  /** Invoice details for B2B */
  invoices?: Array<{
    invoiceNumber: string;
    invoiceDate: string;
    invoiceValue: number;
    ebn?: string;
    ebnExpiry?: string; // YYYY-MM-DD
    fileUrl?: string;
  }>;

  /** Detailed B2B charges breakdown */
  chargesBreakdown?: {
    baseFreight: number;
    overheads: Array<{
      code: string;
      name: string;
      type: string;
      amount: number;
    }>;
    total: number;
  };
}

// ── Helpers ──

function calculateChargeableWeight(
  weightG: number,
  length: number,
  breadth: number,
  height: number,
): number {
  const volumetricG = (length * breadth * height) / 5; // dimensions in cm → grams
  return Math.ceil(Math.max(weightG, volumetricG));
}

/** B2B chargeable weight: sum of per-box max(dead, volumetric) in kg × box quantity, then convert to grams */
function calculateB2bChargeableWeight(
  packages: Array<{ quantity?: number; weight: number; length: number; breadth: number; height: number }>,
  volumetricDivisor = 5000,
): number {
  let totalKg = 0;
  for (const pkg of packages) {
    const qty = Math.max(1, Math.floor(pkg.quantity ?? 1));
    const volumetricKg = (pkg.length * pkg.breadth * pkg.height) / volumetricDivisor;
    totalKg += Math.max(pkg.weight, volumetricKg) * qty;
  }
  return Math.ceil(totalKg * 1000); // return in grams for consistency with Order model
}

// ── Prepared context ──

interface PreparedOrder {
  courier: typeof couriers.$inferSelect;
  pickupAddr: typeof pickupAddresses.$inferSelect;
  chargeableWeight: number;
  providerParams: OrderCreationParams;
  rtoAddr: OrderCreationParams["rtoAddress"];
}

/**
 * Validate the order and assemble everything needed to either save a draft or
 * book it with the courier — WITHOUT any external side effects (no provider
 * call, no wallet debit). Splitting this out lets three call sites share the
 * exact same validation + payload build: live booking (createOrder), draft save
 * (saveDraftOrder), and async re-booking from the queue (bookDraftOrder).
 *
 * `excludeOrderRowId` omits a specific orders row from the duplicate-ID check —
 * used when re-booking an existing draft, which would otherwise collide with
 * itself.
 */
async function prepareOrder(
  input: CreateOrderInput,
  opts: { excludeOrderRowId?: string } = {},
): Promise<PreparedOrder> {
  trace("prepare.start", `Preparing ${input.orderType} order ${input.orderId}`, {
    data: {
      courierId: input.courierId,
      pickupAddressId: input.pickupAddressId,
      paymentType: input.paymentType,
      weight: input.weight,
      destinationPincode: input.pincode,
      rate: input.rate,
    },
  });

  // ── 1. Validate courier exists and is enabled ──
  const courier = await db.query.couriers.findFirst({ where: eq(couriers.id, input.courierId) });
  if (!courier) {
    throw new OrderCreationError(400, `Courier ${input.courierId} not found`);
  }
  if (!courier.isEnabled) {
    throw new OrderCreationError(400, `Courier ${courier.name} is currently disabled`);
  }
  trace("prepare.courier", `Courier resolved — ${courier.name} (${courier.serviceProvider})`, {
    data: { courierId: courier.id, name: courier.name, serviceProvider: courier.serviceProvider },
  });

  // ── 2. Duplicate order ID check (per-seller uniqueness) ──
  const existingOrder = await db.query.orders.findFirst({
    where: and(
      eq(orders.orderId, input.orderId),
      eq(orders.userId, input.userId),
      ...(opts.excludeOrderRowId ? [ne(orders.id, opts.excludeOrderRowId)] : []),
    ),
    columns: { id: true },
  });
  if (existingOrder) {
    throw new OrderCreationError(400, `Order number "${input.orderId}" already exists`);
  }

  // ── 3. Fetch pickup address ──
  const pickupAddr = await db.query.pickupAddresses.findFirst({
    where: and(
      eq(pickupAddresses.id, input.pickupAddressId),
      eq(pickupAddresses.userId, input.userId),
      eq(pickupAddresses.isActive, true),
    ),
  });

  if (!pickupAddr) {
    throw new OrderCreationError(400, "Pickup address not found or inactive");
  }
  trace("prepare.pickup", `Pickup address resolved — ${pickupAddr.city ?? "?"} ${pickupAddr.pincode ?? "?"}`, {
    data: { pickupAddressId: pickupAddr.id, pincode: pickupAddr.pincode, city: pickupAddr.city },
  });

  // ── 4. Server-side chargeable weight calculation ──
  // Serviceability is already verified upstream by the rate-card / courier-availability
  // step (see courierAvailability.ts) — the user can only reach this point with a
  // courier the rate-card flow declared serviceable, so re-checking here just adds
  // latency and unnecessary external API calls (including to unrelated providers).

  const chargeableWeight =
    input.orderType === "B2B" && input.packages && input.packages.length > 0
      ? calculateB2bChargeableWeight(input.packages)
      : calculateChargeableWeight(input.weight, input.length, input.breadth, input.height);

  // ── 6. Build RTO address ──
  const rtoAddrJson = (pickupAddr.rtoAddress ?? null) as
    | {
        contactName?: string;
        phone?: string;
        addressLine1?: string;
        addressLine2?: string;
        city?: string;
        state?: string;
        country?: string;
        pincode?: string;
      }
    | null;
  const rtoAddr = pickupAddr.isSameAsRto
    ? {
        contactName: pickupAddr.contactName ?? "",
        phone: pickupAddr.phone ?? "",
        addressLine1: pickupAddr.addressLine1 ?? "",
        addressLine2: pickupAddr.addressLine2 ?? undefined,
        city: pickupAddr.city ?? "",
        state: pickupAddr.state ?? "",
        country: pickupAddr.country ?? "India",
        pincode: pickupAddr.pincode ?? "",
      }
    : rtoAddrJson
      ? {
          contactName: rtoAddrJson.contactName ?? "",
          phone: rtoAddrJson.phone ?? "",
          addressLine1: rtoAddrJson.addressLine1 ?? "",
          addressLine2: rtoAddrJson.addressLine2,
          city: rtoAddrJson.city ?? "",
          state: rtoAddrJson.state ?? "",
          country: rtoAddrJson.country ?? "India",
          pincode: rtoAddrJson.pincode ?? "",
        }
      : undefined;

  // ── 7. Build provider params ──
  const providerParams: OrderCreationParams = {
    orderId: input.orderId,
    orderType: input.orderType,
    paymentType: input.paymentType,
    orderDate: input.orderDate,
    pickup: {
      contactName: pickupAddr.contactName ?? "",
      phone: pickupAddr.phone ?? "",
      addressLine1: pickupAddr.addressLine1 ?? "",
      addressLine2: pickupAddr.addressLine2 ?? undefined,
      city: pickupAddr.city ?? "",
      state: pickupAddr.state ?? "",
      country: pickupAddr.country ?? "India",
      pincode: pickupAddr.pincode ?? "",
    },
    delivery: {
      name: input.buyerName,
      phone: input.buyerPhone,
      email: input.buyerEmail,
      addressLine1: input.address,
      addressLine2: input.address2,
      city: input.city,
      state: input.state,
      country: "India",
      pincode: input.pincode,
    },
    weight: input.weight,
    length: input.length,
    breadth: input.breadth,
    height: input.height,
    products: input.products,
    orderAmount: input.orderAmount,
    codAmount: input.codAmount,
    shippingCharges: input.rate.freightCharge,
    codCharges: input.rate.codCharges,
    discount: input.discount,
    rtoAddress: rtoAddr,
    metaData: {
      ...(courier.metaData as Record<string, unknown> | null ?? {}),
      courierName: courier.name,
      // Aggregators such as Shiprocket book against the registered warehouse
      // nickname, not the contact person's name. Keeping this alongside the
      // courier metadata makes checkout and booking use the same address row.
      pickupLocation: pickupAddr.nickname ?? pickupAddr.contactName ?? "",
      pickupEmail: pickupAddr.email ?? "",
    },
    preferredPickupDate: input.preferredPickupDate,
    preferredPickupTime: input.preferredPickupTime,

    // B2B-specific fields
    ...(input.orderType === "B2B" && {
      packages: input.packages,
      companyName: input.companyName,
      companyGst: input.companyGst,
      invoices: input.invoices?.map((inv) => ({
        invoiceNumber: inv.invoiceNumber,
        invoiceDate: inv.invoiceDate,
        invoiceValue: inv.invoiceValue,
        ebn: inv.ebn,
        ebnExpiry: inv.ebnExpiry,
      })),
    }),
  };

  return { courier, pickupAddr, chargeableWeight, providerParams, rtoAddr };
}

// ── Draft-specific metadata ──
// Everything a draft needs to be re-priced & booked later is parked on the order
// row itself; the raw booking input is preserved under metadata.draftInput so the
// queue worker (or a manual "Book" click) can replay it without the client.
//
// Drafts can be saved at ANY step of the create flow, so a draft's input may be
// partial (e.g. no courier/pickup/rate yet). `DraftOrderInput` captures that:
// only user/order identity is guaranteed; everything else is optional.
export type DraftOrderInput = {
  userId: string;
  orderId: string;
  orderType: "B2B" | "B2C";
} & Partial<Omit<CreateOrderInput, "userId" | "orderId" | "orderType">>;

interface DraftMeta {
  draftInput?: Omit<DraftOrderInput, "userId">;
  draftError?: string;
}

/**
 * Statuses that still behave like a draft: never booked yet, or booked and
 * FAILED. A failed order keeps its stored draftInput, so it can be edited,
 * re-couriered and re-booked exactly like a draft — that's what makes the
 * Failed tab actionable rather than a graveyard.
 */
const DRAFT_LIKE_STATUSES = ["draft", "failed"];

function stripUserId(input: DraftOrderInput): Omit<DraftOrderInput, "userId"> {
  const { userId: _userId, ...rest } = input;
  return rest;
}

// ── Booking (external side effects) ──

/**
 * The booking half: pre-flight wallet check → provider AWB call → atomic wallet
 * debit + order write → fire-and-forget post-tasks. When `existingOrderId` is
 * given the row is UPDATEd in place (draft → booked); otherwise a new row is
 * INSERTed. Returns the booked order.
 */
async function bookPreparedOrder(
  input: CreateOrderInput,
  prepared: PreparedOrder,
  opts: { existingOrderId?: string; silent?: boolean } = {},
): Promise<OrderRow> {
  const start = Date.now();
  const { courier, pickupAddr, chargeableWeight, providerParams, rtoAddr } = prepared;

  // ── 8. Pre-flight wallet + assigned credit check ──
  // Done BEFORE the provider API call so we don't book an AWB at the courier
  // for an order we then can't debit. The atomic debit below is still the source
  // of truth (and protects against TOCTOU races from concurrent orders).
  if (input.rate.totalCharge > 0) {
    const [wallet, credit] = await Promise.all([
      db.query.wallets.findFirst({
        where: eq(wallets.userId, input.userId),
        columns: { balance: true },
      }),
      db.query.prepaidCreditAccounts.findFirst({
        where: and(
          eq(prepaidCreditAccounts.userId, input.userId),
          eq(prepaidCreditAccounts.isActive, true),
        ),
        columns: { creditLimit: true, usedCredit: true },
      }),
    ]);
    if (!wallet) {
      throw new OrderCreationError(404, "Wallet not found for user");
    }
    const walletBalance = Number(wallet.balance);
    const availableCredit = credit
      ? Math.max(0, Number(credit.creditLimit) - Number(credit.usedCredit))
      : 0;
    if (walletBalance + availableCredit < input.rate.totalCharge) {
      trace("wallet.precheck", "Insufficient wallet balance and credit", {
        level: "error",
        data: { balance: walletBalance, availableCredit, required: input.rate.totalCharge },
      });
      throw new OrderCreationError(400, "Insufficient wallet balance or available credit limit");
    }
    trace("wallet.precheck", `Funds OK — ₹${walletBalance} wallet + ₹${availableCredit} credit available`, {
      data: { balance: walletBalance, availableCredit, required: input.rate.totalCharge },
    });
  }

  // ── 9. Resolve the account this courier ships through, then call its API ──
  const account = await resolveAccountForCourier(courier);
  if (!account) {
    throw new OrderCreationError(
      400,
      `${courier.name} is not available for booking right now. Please pick another courier.`,
    );
  }
  trace("provider.account", `Shipping via account "${account.name}" (${account.slug})`, {
    data: { accountId: account.id, slug: account.slug, name: account.name },
  });

  // ── Hub-pincode guard ──────────────────────────────────────────────────
  const hubPincode = getConfiguredHubPincode(account, input.orderType);
  if (hubPincode && (pickupAddr.pincode ?? "").trim() !== hubPincode) {
    trace("provider.hubGuard", `Pickup pincode does not match ${courier.name}'s hub`, {
      level: "error",
      data: { pickupPincode: pickupAddr.pincode, hubPincode },
    });
    throw new OrderCreationError(
      400,
      `Pickup pincode ${pickupAddr.pincode || "(none)"} is not serviced by ${courier.name}'s hub. ` +
        `This courier picks up only from pincode ${hubPincode}. ` +
        `Please select a pickup address in ${hubPincode}, or choose a different courier.`,
    );
  }

  const provider = createProvider(account, input.orderType);
  if (!provider) {
    // Seller-facing: naming the integration slug here would expose exactly what
    // utils/sellerErrors.ts scrubs everywhere else.
    logger.error(`${TAG} No integration class registered for provider slug "${account.slug}"`);
    throw new OrderCreationError(
      400,
      `${courier.name} can't be booked right now — this courier is not available. Please pick another courier.`,
    );
  }
  logger.info(
    `${TAG} Calling ${account.slug} API via "${account.name}" to create ${input.orderType} shipment for ${input.orderId}`,
  );
  const providerResult = await provider.createOrder(providerParams);

  if (!providerResult.success || !providerResult.awb) {
    logger.error(
      `${TAG} ${account.name} (${account.slug}) rejected order ${input.orderId} — ${providerResult.error}`,
    );
    trace("provider.rejected", `${account.name} rejected the order — ${providerResult.error ?? "no reason given"}`, {
      level: "error",
      data: providerResult,
    });
    // The seller chose a courier, not an account — the message names the
    // courier and the reason is scrubbed of every provider identity and URL.
    throw new OrderCreationError(
      502,
      `${courier.name} rejected the order: ` +
        `${(await sanitizeSellerMessage(providerResult.error, courier.name)) || "Unknown error"}`,
    );
  }

  logger.info(`${TAG} Provider confirmed — AWB: ${providerResult.awb}`);
  trace("provider.accepted", `AWB assigned — ${providerResult.awb}`, {
    data: {
      awb: providerResult.awb,
      provider: providerResult.provider,
      providerOrderId: providerResult.providerOrderId,
      providerShipmentId: providerResult.providerShipmentId,
    },
  });

  // ── 8b. RTO-risk snapshot (advisory, never blocks) ──
  let rtoRiskSnapshot:
    | {
        level: RtoRiskLevel;
        rtoRate: number;
        rtoOrders: number;
        totalOrders: number;
        lastRtoAt: string | null;
        checkedAt: string;
      }
    | undefined;
  try {
    const risk = await computeRtoRisk(input.userId, {
      phone: input.buyerPhone,
      pincode: input.pincode,
      email: input.buyerEmail,
    });
    if (risk.riskLevel !== "none") {
      rtoRiskSnapshot = {
        level: risk.riskLevel,
        rtoRate: Math.round(risk.rtoRate * 100) / 100,
        rtoOrders: risk.rtoOrders,
        totalOrders: risk.totalOrders,
        lastRtoAt: risk.lastRtoAt,
        checkedAt: new Date().toISOString(),
      };
    }
  } catch (err) {
    logger.warn(`${TAG} RTO risk snapshot failed for ${input.orderId} — ${(err as Error).message}`);
  }

  // Shared column values for both the fresh insert and the draft → booked update.
  const bookedValues = {
    orderType: input.orderType.toLowerCase(),
    paymentMode: input.paymentType,
    status: "booked" as const,
    courierId: input.courierId,
    // Record the actual provider variant used (e.g. "delhivery_b2b") so webhook
    // status resolution and tracking polling pick the right map.
    serviceProvider: providerResult.provider || courier.serviceProvider,
    awb: providerResult.awb,
    pickupAddressId: input.pickupAddressId,
    deliveryAddress: {
      contactName: input.buyerName,
      phone: input.buyerPhone,
      email: input.buyerEmail,
      addressLine1: input.address,
      addressLine2: input.address2,
      city: input.city,
      state: input.state,
      country: "India",
      pincode: input.pincode,
    },
    customer: {
      name: input.buyerName,
      phone: input.buyerPhone,
      email: input.buyerEmail,
    },
    items: input.products,
    weight: input.weight,
    dimensions: {
      length: input.length,
      breadth: input.breadth,
      height: input.height,
    },
    declaredValue: String(input.orderAmount),
    codAmount: String(input.codAmount),
    rateSnapshot: input.rate,
    metadata: {
      orderDate: input.orderDate,
      chargeableWeight,
      // The booking input is kept on a BOOKED order too, not just on drafts.
      // Unassigning an AWB puts the order back into the New Orders pool, and a
      // draft is only re-bookable if `draftInput` is there to replay — without
      // this the seller would have to retype the whole order.
      draftInput: stripUserId(input),
      providerOrderId: providerResult.providerOrderId,
      // Shiprocket-style aggregators return a shipment id distinct from the
      // order id; pickup APIs only accept the shipment id (see manifestService).
      ...(providerResult.providerShipmentId && {
        providerShipmentId: providerResult.providerShipmentId,
      }),
      // Carriers that will only accept their own label (Amazon Shipping) hand
      // the URL back at booking; the label download reads it from here.
      ...(providerResult.providerLabelUrl && {
        providerLabelUrl: providerResult.providerLabelUrl,
      }),
      serviceProviderId: account.id,
      serviceProviderName: account.name,
      preferredPickupDate: input.preferredPickupDate,
      preferredPickupTime: input.preferredPickupTime,
      rtoAddress: rtoAddr,
      ...(rtoRiskSnapshot && { rtoRisk: rtoRiskSnapshot }),
      ...(input.orderType === "B2B" && {
        companyName: input.companyName,
        companyGst: input.companyGst,
        packages: input.packages,
        invoices: input.invoices,
        chargesBreakdown: input.chargesBreakdown,
      }),
    },
  };

  // ── 9. Atomic: wallet debit + order save in a single Postgres transaction ──
  const bookOrder = () => db.transaction(async (tx) => {
    // 9a. Wallet debit
    const totalCharge = input.rate.totalCharge;
    let walletDebit = 0;
    let creditDebit = 0;
    if (totalCharge > 0) {
      const wallet = await tx.query.wallets.findFirst({ where: eq(wallets.userId, input.userId) });
      if (!wallet) {
        throw new OrderCreationError(404, "Wallet not found for user");
      }

      const reason =
        input.paymentType === "cod"
          ? "B2C COD Service Charges"
          : `${input.orderType} Prepaid Order Payment`;

      walletDebit = Math.min(Number(wallet.balance), totalCharge);
      creditDebit = Math.round((totalCharge - walletDebit) * 100) / 100;
      let updated = wallet;

      if (walletDebit > 0) {
        const [updatedWallet] = await tx
          .update(wallets)
          .set({ balance: sql`${wallets.balance} - ${walletDebit}`, updatedAt: new Date() })
          .where(and(eq(wallets.id, wallet.id), sql`${wallets.balance} >= ${walletDebit}`))
          .returning();
        if (!updatedWallet) {
          throw new OrderCreationError(400, "Wallet balance changed; please try again");
        }
        updated = updatedWallet;
        await tx.insert(walletTransactions).values({
          walletId: wallet.id,
          amount: String(walletDebit),
          currency: updated.currency,
          type: TransactionType.DEBIT,
          reason,
          ref: providerResult.awb ?? input.orderId,
          meta: {
            awb: providerResult.awb ?? null,
            order_number: input.orderId,
            courier_name: courier.name,
            freight_charges: input.rate.freightCharge,
            cod_charges: input.rate.codCharges,
            other_charges: input.rate.otherCharges,
            zone: input.rate.zone,
            total_charge: totalCharge,
            wallet_used: walletDebit,
            credit_used: creditDebit,
          },
        });
      }

      if (creditDebit > 0) {
        const [updatedCredit] = await tx
          .update(prepaidCreditAccounts)
          .set({ usedCredit: sql`${prepaidCreditAccounts.usedCredit} + ${creditDebit}`, updatedAt: new Date() })
          .where(and(
            eq(prepaidCreditAccounts.userId, input.userId),
            eq(prepaidCreditAccounts.isActive, true),
            sql`${prepaidCreditAccounts.usedCredit} + ${creditDebit} <= ${prepaidCreditAccounts.creditLimit}`,
          ))
          .returning();
        if (!updatedCredit) {
          throw new OrderCreationError(400, "Available credit limit changed; please try again");
        }
        await tx.insert(prepaidCreditTransactions).values({
          accountId: updatedCredit.id,
          userId: input.userId,
          type: "usage",
          amount: String(creditDebit),
          usedCreditAfter: updatedCredit.usedCredit,
          reference: providerResult.awb ?? input.orderId,
          notes: reason,
          metadata: { orderId: input.orderId, awb: providerResult.awb, totalCharge, walletUsed: walletDebit },
        });
      }

      logger.info(`${TAG} Charged ₹${totalCharge} for order ${input.orderId} (wallet ₹${walletDebit}, credit ₹${creditDebit})`);
      trace("wallet.debit", `Charged ₹${totalCharge}`, {
        data: { walletId: wallet.id, walletDebit, creditDebit, balanceAfter: Number(updated.balance) },
      });
    }

    const chargedValues = {
      ...bookedValues,
      metadata: { ...bookedValues.metadata, paymentSplit: { wallet: walletDebit, credit: creditDebit } },
    };

    // 9b. Save order — update the draft row in place, or insert a fresh one.
    if (opts.existingOrderId) {
      // Guarded: only write onto an order that is STILL waiting to be booked.
      // The seller can cancel while we're inside the courier's API call; without
      // this condition the booking would resurrect the cancelled order AND keep
      // the wallet debit. Zero rows → throw, which rolls back the debit above,
      // and the caller cancels the AWB we just created at the courier.
      const [updatedOrder] = await tx
        .update(orders)
        .set({ ...chargedValues, updatedAt: new Date() })
        .where(and(eq(orders.id, opts.existingOrderId), inArray(orders.status, BOOKING_WRITE_STATUSES)))
        .returning();
      if (!updatedOrder) {
        throw new OrderVanishedError(
          `Order ${input.orderId} was cancelled while it was being booked — rolling back the charge`,
          providerResult.awb!,
        );
      }
      return updatedOrder;
    }

    const [createdOrder] = await tx
      .insert(orders)
      .values({ userId: input.userId, orderId: input.orderId, ...chargedValues })
      .returning();
    return createdOrder;
  });

  let order: OrderRow;
  try {
    order = await bookOrder();
  } catch (err) {
    if (err instanceof OrderVanishedError) {
      // The debit rolled back with the transaction, but the courier already
      // issued an AWB for a shipment nobody wants. Hand it back, best effort —
      // a failure here only leaves an unused AWB, never a charge.
      logger.warn(`${TAG} ${err.message} — cancelling AWB ${err.awb} at ${account.name}`);
      trace("order.vanished", `Order cancelled mid-booking — releasing AWB ${err.awb}`, {
        level: "warn",
        data: { awb: err.awb, orderId: input.orderId },
      });
      try {
        await provider.cancelOrder(err.awb);
      } catch (cancelErr) {
        logger.error(
          `${TAG} Could not release AWB ${err.awb} after a cancelled-mid-booking order — ${(cancelErr as Error).message}`,
        );
      }
      throw new OrderCreationError(409, err.message);
    }
    throw err;
  }

  logger.info(
    `${TAG} Order saved — id: ${order.id}, AWB: ${providerResult.awb}, provider: ${courier.serviceProvider} (${Date.now() - start}ms)`,
  );
  trace("order.saved", `Order booked and saved — AWB ${order.awb}`, {
    durationMs: Date.now() - start,
    data: { orderRowId: order.id, awb: order.awb, status: order.status },
  });

  // ── 10. Post-creation: fire-and-forget tasks ──
  dispatchWebhookEvent(input.userId, "order.booked", {
    order_id: order.id,
    order_number: order.orderId,
    awb_number: order.awb,
    status: order.status,
    courier_partner: courier.name,
    courier_id: order.courierId ?? "",
    payment_type: order.paymentMode,
    order_amount: Number(order.declaredValue),
    created_at: order.createdAt.toISOString(),
  });
  queueShopifyTrackingPush(order.id);

  // Per-order seller + admin notifications. Suppressed for bulk (silent) — the
  // queue sends ONE summary for the whole batch instead of a flood of emails.
  if (!opts.silent) {
    notifyAsync({
      userId: input.userId,
      event: "order.booked",
      data: {
        orderId: order.orderId,
        orderObjectId: order.id,
        awb: order.awb,
        amount: Number(order.declaredValue),
        courier: courier.name,
      },
    });

    (async () => {
      const seller = await db.query.users.findFirst({
        where: eq(users.id, input.userId),
        columns: { name: true, firstName: true, email: true },
      });
      notifyAdmins("admin.new_order", {
        orderId: order.orderId,
        orderObjectId: order.id,
        amount: Number(order.declaredValue),
        courier: courier.name,
        sellerName: seller?.name ?? seller?.firstName ?? "a seller",
      });
    })().catch(() => {});
  }

  getOrderLabel(order).catch((err) => {
    logger.warn(`${TAG} Background label fetch failed for ${order.awb} — ${(err as Error).message}`);
  });

  // Silence unused-import warning when createWalletTransaction is bypassed inside tx
  void createWalletTransaction;

  return order;
}

// ── Public API ──

/** Create and immediately book an order with the courier. */
export async function createOrder(input: CreateOrderInput): Promise<OrderRow> {
  logger.info(`${TAG} Starting order creation — ${input.orderId} (courier: ${input.courierId})`);
  const prepared = await prepareOrder(input);
  return bookPreparedOrder(input, prepared);
}

/** Fail if another of the user's orders already claims this orderId. */
async function assertOrderIdFree(orderId: string, userId: string, excludeOrderRowId?: string): Promise<void> {
  const existing = await db.query.orders.findFirst({
    where: and(
      eq(orders.orderId, orderId),
      eq(orders.userId, userId),
      ...(excludeOrderRowId ? [ne(orders.id, excludeOrderRowId)] : []),
    ),
    columns: { id: true },
  });
  if (existing) throw new OrderCreationError(400, `Order number "${orderId}" already exists`);
}

/** Compute the derived bits a draft can carry without a full booking prepare. */
async function draftExtras(input: DraftOrderInput): Promise<{ chargeableWeight: number | null; serviceProvider: string | null }> {
  let chargeableWeight: number | null = null;
  if (input.orderType === "B2B" && input.packages && input.packages.length > 0) {
    chargeableWeight = calculateB2bChargeableWeight(input.packages);
  } else if (input.weight != null) {
    chargeableWeight = calculateChargeableWeight(input.weight, input.length ?? 0, input.breadth ?? 0, input.height ?? 0);
  }

  let serviceProvider: string | null = null;
  if (input.courierId) {
    const courier = await db.query.couriers.findFirst({
      where: eq(couriers.id, input.courierId),
      columns: { serviceProvider: true },
    });
    serviceProvider = courier?.serviceProvider ?? null;
  }
  return { chargeableWeight, serviceProvider };
}

/**
 * Shared column values for a draft row — used by both insert and update. Tolerates
 * partial input (a draft saved mid-flow may have no courier/pickup/rate/products).
 */
function buildDraftValues(
  input: DraftOrderInput,
  extras: { chargeableWeight: number | null; serviceProvider: string | null },
  opts: { error?: string } = {},
) {
  const meta: DraftMeta & Record<string, unknown> = {
    orderDate: input.orderDate ?? null,
    chargeableWeight: extras.chargeableWeight,
    preferredPickupDate: input.preferredPickupDate ?? null,
    preferredPickupTime: input.preferredPickupTime ?? null,
    draftInput: stripUserId(input),
    ...(opts.error ? { draftError: opts.error } : {}),
    ...(input.orderType === "B2B" && {
      companyName: input.companyName,
      companyGst: input.companyGst,
      packages: input.packages,
      invoices: input.invoices,
      chargesBreakdown: input.chargesBreakdown,
    }),
  };

  const hasDelivery = !!(input.buyerName || input.address || input.pincode);
  const hasDims = input.length != null || input.breadth != null || input.height != null;

  return {
    orderId: input.orderId,
    orderType: input.orderType.toLowerCase(),
    paymentMode: input.paymentType ?? null,
    status: "draft" as const,
    courierId: input.courierId ?? null,
    serviceProvider: extras.serviceProvider,
    pickupAddressId: input.pickupAddressId ?? null,
    awb: null,
    deliveryAddress: hasDelivery
      ? {
          contactName: input.buyerName,
          phone: input.buyerPhone,
          email: input.buyerEmail,
          addressLine1: input.address,
          addressLine2: input.address2,
          city: input.city,
          state: input.state,
          country: "India",
          pincode: input.pincode,
        }
      : null,
    customer: input.buyerName || input.buyerPhone
      ? { name: input.buyerName, phone: input.buyerPhone, email: input.buyerEmail }
      : null,
    items: input.products ?? null,
    weight: input.weight ?? null,
    dimensions: hasDims ? { length: input.length, breadth: input.breadth, height: input.height } : null,
    declaredValue: input.orderAmount != null ? String(input.orderAmount) : null,
    codAmount: input.codAmount != null ? String(input.codAmount) : null,
    rateSnapshot: input.rate ?? null,
    metadata: meta,
  };
}

/**
 * Persist an order as a DRAFT — NOT booked, NOT charged to the wallet. Accepts a
 * partial payload so a seller can save at any step of the create flow. `error`
 * records why a bulk row fell back to a draft.
 */
export async function saveDraftOrder(
  input: DraftOrderInput,
  opts: { error?: string } = {},
): Promise<OrderRow> {
  if (input.orderId) await assertOrderIdFree(input.orderId, input.userId);
  const extras = await draftExtras(input);
  const [draft] = await db
    .insert(orders)
    .values({ userId: input.userId, ...buildDraftValues(input, extras, opts) })
    .returning();

  logger.info(`${TAG} Draft saved — id: ${draft.id}, orderId: ${draft.orderId}${opts.error ? ` (fallback: ${opts.error})` : ""}`);
  return draft;
}

/**
 * Update an existing DRAFT order in place (edit before booking). Overwrites the
 * row's columns + stored draft input. Refuses anything that isn't still a draft
 * owned by the user.
 */
export async function updateDraftOrder(orderId: string, input: DraftOrderInput): Promise<OrderRow> {
  const existing = await db.query.orders.findFirst({
    where: and(eq(orders.id, orderId), eq(orders.userId, input.userId)),
    columns: { id: true, status: true },
  });
  if (!existing) throw new OrderCreationError(404, "Draft not found");
  if (!DRAFT_LIKE_STATUSES.includes(existing.status)) {
    throw new OrderCreationError(400, `Order is not a draft and can't be edited (status: ${existing.status})`);
  }

  if (input.orderId) await assertOrderIdFree(input.orderId, input.userId, orderId);
  const extras = await draftExtras(input);
  // Editing a failed order is the seller fixing what went wrong, so it goes back
  // to being a plain draft — buildDraftValues sets status "draft" — and the stale
  // failure detail is dropped along with it.
  const [updated] = await db
    .update(orders)
    .set({ ...buildDraftValues(input, extras), updatedAt: new Date() })
    .where(eq(orders.id, orderId))
    .returning();

  logger.info(`${TAG} Draft updated — id: ${updated.id}, orderId: ${updated.orderId}`);
  return updated;
}

/** A draft is bookable once it has a pickup, a courier, and a priced rate. */
export function isDraftBookable(stored: Partial<CreateOrderInput> | undefined | null): boolean {
  return !!(stored && stored.courierId && stored.pickupAddressId && stored.rate);
}

/**
 * Attach the seller-chosen courier + priced rate to a DRAFT (still a draft, still
 * unbooked, wallet untouched). Used by the ship-drafts flow before the draft is
 * enqueued for booking. Merges into the stored draftInput so a later book replays
 * the right courier.
 */
export async function setDraftCourier(
  orderId: string,
  userId: string,
  courier: { courierId: string; chargeableWeight: number; rate: CreateOrderInput["rate"] },
): Promise<OrderRow> {
  const order = await db.query.orders.findFirst({
    where: and(eq(orders.id, orderId), eq(orders.userId, userId)),
  });
  if (!order) throw new OrderCreationError(404, "Draft not found");
  if (!DRAFT_LIKE_STATUSES.includes(order.status)) {
    throw new OrderCreationError(400, `Order ${order.orderId} is not a draft (status: ${order.status})`);
  }

  const courierRow = await db.query.couriers.findFirst({
    where: eq(couriers.id, courier.courierId),
    columns: { id: true, isEnabled: true, serviceProvider: true, name: true },
  });
  if (!courierRow) throw new OrderCreationError(400, "Selected courier not found");
  if (!courierRow.isEnabled) throw new OrderCreationError(400, `Courier ${courierRow.name} is currently disabled`);

  const meta = (order.metadata as (DraftMeta & Record<string, unknown>) | null) ?? {};
  const draftInput = { ...(meta.draftInput ?? {}), courierId: courier.courierId, rate: courier.rate, chargeableWeight: courier.chargeableWeight };

  const [updated] = await db
    .update(orders)
    .set({
      courierId: courier.courierId,
      serviceProvider: courierRow.serviceProvider,
      rateSnapshot: courier.rate,
      metadata: { ...meta, draftInput, chargeableWeight: courier.chargeableWeight },
      updatedAt: new Date(),
    })
    .where(eq(orders.id, orderId))
    .returning();

  logger.info(`${TAG} Draft ${updated.orderId} assigned courier ${courierRow.name}`);
  return updated;
}

/**
 * Book an existing DRAFT order with the courier, replaying the booking input
 * stored on the draft. Used by the manual "Book"/"Ship" action and the async
 * queue worker. Throws with a clear message if the draft is incomplete.
 */
export async function bookDraftOrder(order: OrderRow, opts: { silent?: boolean } = {}): Promise<OrderRow> {
  if (!DRAFT_LIKE_STATUSES.includes(order.status) && order.status !== "queued") {
    throw new OrderCreationError(400, `Order ${order.orderId} is not a draft (status: ${order.status})`);
  }
  const stored = (order.metadata as DraftMeta | null)?.draftInput as Partial<CreateOrderInput> | undefined;
  if (!isDraftBookable(stored)) {
    throw new OrderCreationError(
      400,
      `Draft ${order.orderId} is incomplete — open it and select a pickup address and courier before shipping.`,
    );
  }
  const input: CreateOrderInput = { ...(stored as CreateOrderInput), userId: order.userId };
  logger.info(`${TAG} Booking draft — id: ${order.id}, orderId: ${order.orderId}`);
  const prepared = await prepareOrder(input, { excludeOrderRowId: order.id });
  return bookPreparedOrder(input, prepared, { existingOrderId: order.id, silent: opts.silent });
}
