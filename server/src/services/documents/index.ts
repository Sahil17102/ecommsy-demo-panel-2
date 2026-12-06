import { and, eq, inArray, sql } from "drizzle-orm";
import PDFDocument from "pdfkit";
// Only needed to splice carrier-issued label PDFs into a bulk stack — PDFKit
// draws pages, it cannot embed an existing document.
import { PDFDocument as PDFLibDocument } from "pdf-lib";
import { db } from "../../config/db.js";
import { orders, couriers, pickupAddresses, users, labelSettings } from "../../db/schema.js";
import {
  drawLabelOnPage,
  fetchLogoBuffer,
  generateLabel,
  prepareLabel,
  LABEL_PAGE,
  type PreparedLabel,
} from "./labelGenerator.js";
import {
  requiresCourierLabel,
  fetchCourierLabel,
  courierLabelUnavailableMessage,
} from "./courierLabel.js";
import { drawInvoice, generateInvoice, prepareInvoice } from "./invoiceGenerator.js";
import { generateBarcodePng } from "./barcode.js";
import { cityStateLine, joinParts } from "./pdfText.js";
import {
  generateManifest as buildManifestPdf,
  type ManifestDocInput,
  type ManifestGroup,
  type ManifestLine,
  type ManifestParty,
} from "./manifestGenerator.js";
import { uploadDocument, downloadDocument, buildDocumentKey } from "../storage.js";
import { PLATFORM_NAME } from "../../config/constants.js";
import logger from "../../config/logger.js";
import { AppError } from "../../utils/AppError.js";

const TAG = "[Documents]";

type OrderRow = typeof orders.$inferSelect;

/** Hard cap on one bulk document, so a "select all" can't build a 500MB PDF. */
export const BULK_DOCUMENT_LIMIT = 200;

/** Centre each 4x6/carrier label page on its own printable A4 sheet. */
export async function labelsOnA4(buffer: Buffer): Promise<Buffer> {
  const source = await PDFLibDocument.load(buffer);
  const output = await PDFLibDocument.create();
  output.setTitle("Shipping Labels - A4");
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 36;
  for (const sourcePage of source.getPages()) {
    const embedded = await output.embedPage(sourcePage);
    const scale = Math.min(
      (pageWidth - margin * 2) / embedded.width,
      (pageHeight - margin * 2) / embedded.height,
      1,
    );
    const width = embedded.width * scale;
    const height = embedded.height * scale;
    const page = output.addPage([pageWidth, pageHeight]);
    page.drawPage(embedded, { x: (pageWidth - width) / 2, y: (pageHeight - height) / 2, width, height });
  }
  return Buffer.from(await output.save());
}

/**
 * Generate (or return cached) shipping label for an order.
 *
 * Most orders print the house label. Carriers that issue their own — Amazon
 * Shipping, whose sortation reads a routing block only they can fill in — get
 * the carrier's PDF instead, and an error rather than a substitute if it can't
 * be fetched. See documents/courierLabel.ts.
 */
export async function getOrderLabel(
  order: OrderRow,
): Promise<{ buffer: Buffer; contentType: string }> {
  const needsCourierLabel = await requiresCourierLabel(order);

  // A cached label is only reusable if it was produced the way this order needs
  // one. Orders booked before the carrier-label rule existed have a HOUSE label
  // sitting in storage under `labelUrl`; serving that to an Amazon shipment is
  // the exact bug this replaced, so those caches are treated as cold.
  const metadata = (order.metadata as Record<string, unknown> | null) ?? {};
  const cacheIsCourierIssued = metadata.labelSource === "carrier";
  const cacheUsable = !!order.labelUrl && (!needsCourierLabel || cacheIsCourierIssued);

  if (cacheUsable) {
    try {
      return await downloadDocument(order.labelUrl!);
    } catch {
      logger.warn(`${TAG} Cached label not found for ${order.awb}, regenerating`);
    }
  } else if (order.labelUrl && needsCourierLabel) {
    logger.info(`${TAG} Discarding the house label cached for AWB ${order.awb} — this carrier issues its own`);
  }

  const contentType = "application/pdf";

  if (needsCourierLabel) {
    const courierPdf = await fetchCourierLabel(order);
    if (!courierPdf) {
      throw new AppError(502, courierLabelUnavailableMessage(order));
    }
    logger.info(`${TAG} Courier label fetched for AWB ${order.awb} (${courierPdf.length} bytes)`);

    const courierKey = buildDocumentKey(order.userId, order.id, "label");
    await uploadDocument(courierKey, courierPdf, contentType);
    await db
      .update(orders)
      .set({
        labelUrl: courierKey,
        // Stamped so the cache above knows this PDF came from the carrier.
        metadata: sql`COALESCE(${orders.metadata}, '{}'::jsonb) || ${JSON.stringify({ labelSource: "carrier" })}::jsonb`,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id));
    return { buffer: courierPdf, contentType };
  }

  const buffer = await generateLabel(order);
  logger.info(`${TAG} Label generated for AWB ${order.awb} (${buffer.length} bytes)`);

  const key = buildDocumentKey(order.userId, order.id, "label");
  await uploadDocument(key, buffer, contentType);
  await db.update(orders).set({ labelUrl: key, updatedAt: new Date() }).where(eq(orders.id, order.id));

  return { buffer, contentType };
}

/**
 * Layout revision of the invoice PDF. Bump it whenever a change makes an
 * already-cached invoice *wrong* rather than merely older: a cached copy from
 * an earlier revision is discarded and re-rendered on the next download.
 *
 * 2 — freight and COD charges dropped from the buyer's invoice. They are what
 *     we bill the SELLER, debited from their wallet at booking, so printing
 *     them here billed the same money twice and inflated the grand total the
 *     courier collects on a COD shipment.
 */
const INVOICE_VERSION = 2;

/**
 * Generate (or return cached) invoice for an order.
 *
 * NOTE: the Drizzle `orders` schema does not currently have a dedicated
 * `invoiceUrl` column (only `labelUrl` and `manifestUrl`). We stash the
 * generated invoice key under `metadata.invoiceUrl` so subsequent calls can
 * reuse it, while still returning the freshly-generated buffer.
 */
export async function getOrderInvoice(
  order: OrderRow,
): Promise<{ buffer: Buffer; contentType: string }> {
  const metadata = (order.metadata as Record<string, unknown> | null) ?? null;
  const cachedKey = typeof metadata?.invoiceUrl === "string" ? (metadata.invoiceUrl as string) : null;
  // Invoices cached before the version marker existed are revision 1.
  const cachedVersion = Number(metadata?.invoiceVersion ?? 1);

  if (cachedKey && cachedVersion >= INVOICE_VERSION) {
    try {
      return await downloadDocument(cachedKey);
    } catch {
      logger.warn(`${TAG} Cached invoice not found for ${order.awb}, regenerating`);
    }
  } else if (cachedKey) {
    logger.info(
      `${TAG} Invoice for ${order.orderId} is revision ${cachedVersion} (current ${INVOICE_VERSION}) — re-rendering`,
    );
  }

  const buffer = await generateInvoice(order);
  const contentType = "application/pdf";

  const key = buildDocumentKey(order.userId, order.id, "invoice");
  await uploadDocument(key, buffer, contentType);

  // Stash invoice key inside the `metadata` jsonb blob (no dedicated column).
  await db
    .update(orders)
    .set({
      metadata: sql`COALESCE(${orders.metadata}, '{}'::jsonb) || ${JSON.stringify({ invoiceUrl: key, invoiceVersion: INVOICE_VERSION })}::jsonb`,
      updatedAt: new Date(),
    })
    .where(eq(orders.id, order.id));

  logger.info(`${TAG} Invoice generated for order ${order.orderId} (${buffer.length} bytes)`);
  return { buffer, contentType };
}

/* ────────────────────────── Shared lookups ─────────────────────────── */

/**
 * Fetch the caller's own orders, in the order the ids were given.
 *
 * Bulk downloads print in the order the seller selected rows, so a stable,
 * caller-controlled sequence matters — a `WHERE id IN (…)` returns whatever the
 * planner feels like.
 */
async function loadOwnedOrders(orderIds: string[], userId: string): Promise<OrderRow[]> {
  if (orderIds.length === 0) throw new AppError(400, "No orders selected");
  if (orderIds.length > BULK_DOCUMENT_LIMIT) {
    throw new AppError(400, `Too many orders selected — pick up to ${BULK_DOCUMENT_LIMIT} at a time.`);
  }

  const rows = await db
    .select()
    .from(orders)
    .where(and(inArray(orders.id, orderIds), eq(orders.userId, userId)));

  const byId = new Map(rows.map((r) => [r.id, r]));
  const ordered = orderIds.map((id) => byId.get(id)).filter((r): r is OrderRow => !!r);
  if (ordered.length === 0) throw new AppError(404, "No orders found");
  return ordered;
}

/** Seller-facing courier name per order id — never the provider slug. */
async function courierNamesFor(rows: OrderRow[]): Promise<Map<string, string>> {
  const ids = [...new Set(rows.map((r) => r.courierId).filter((id): id is string => !!id))];
  const byId = new Map<string, string>();
  if (ids.length === 0) return byId;
  const found = await db.select({ id: couriers.id, name: couriers.name }).from(couriers).where(inArray(couriers.id, ids));
  for (const c of found) byId.set(c.id, c.name);
  return byId;
}

/* ────────────────────────── Manifest ─────────────────────────── */

interface OrderAddressJson {
  contactName?: string;
  phone?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  country?: string;
  pincode?: string;
}

interface OrderItemJson {
  name?: string;
  hsn?: string;
  sku?: string;
  quantity?: number;
  unitPrice?: number;
}

/**
 * Manifest numbers are platform-wide and strictly increasing (MANIFEST-0293),
 * which is what a courier executive quotes back when a handover is disputed.
 * A Postgres sequence is the only counter that stays correct under concurrent
 * generation; it is created lazily so no migration has to be applied first.
 */
let manifestSequenceReady: Promise<void> | null = null;

async function nextManifestId(): Promise<string> {
  if (!manifestSequenceReady) {
    manifestSequenceReady = db
      .execute(sql`CREATE SEQUENCE IF NOT EXISTS manifest_number_seq START 1`)
      .then(() => undefined)
      .catch((err) => {
        // Let the next call retry rather than caching a poisoned promise.
        manifestSequenceReady = null;
        throw err;
      });
  }
  await manifestSequenceReady;

  const result = await db.execute<{ n: string }>(sql`SELECT nextval('manifest_number_seq') AS n`);
  const n = Number(result.rows[0]?.n ?? 0);
  return `MANIFEST-${String(n).padStart(4, "0")}`;
}

function partyFromAddress(name: string, a: OrderAddressJson | null): ManifestParty {
  return {
    name,
    addressLines: [
      joinParts([a?.addressLine1, a?.addressLine2]),
      cityStateLine(a ?? {}),
      a?.country || "India",
    ].filter(Boolean),
    contact: a?.phone ?? null,
  };
}

/** "Sunglasses x 2 (SKU S131)" — one printable line per product. */
function describeItems(items: unknown): string[] {
  const list = Array.isArray(items) ? (items as OrderItemJson[]) : [];
  return list
    .map((it) => {
      const name = (it?.name ?? "").toString().trim() || "Item";
      const qty = Number(it?.quantity ?? 1);
      const ref = (it?.sku ?? it?.hsn ?? "").toString().trim();
      const suffix = ref ? ` (${it?.sku ? "SKU" : "HSN"} ${ref})` : "";
      return `${name}${qty > 1 ? ` x ${qty}` : ""}${suffix}`;
    })
    .filter(Boolean);
}

/**
 * Generate a pickup manifest PDF — ONE sheet per COURIER (see manifestGenerator
 * for why), all of them in a single downloadable document.
 *
 * Shipments are bucketed by courier *and* by pickup location: a manifest is
 * signed by one executive, of one courier, collecting from one warehouse, so a
 * selection spanning two couriers (or two warehouses) yields two numbered
 * sections rather than one sheet nobody can sign for.
 *
 * `persist` is opt-in: stamping `orders.manifest_url` marks an order as
 * manifested (it gates the "Manifest & Ship" action), so a plain re-download
 * must never do it. The manifest *number* is always stamped onto metadata so
 * the same shipments keep quoting the same id on re-download.
 */
export async function generateManifest(
  orderIds: string[],
  userId: string,
  opts?: { persist?: boolean },
): Promise<{ buffer: Buffer; contentType: string }> {
  const orderRows = await loadOwnedOrders(orderIds, userId);

  const [courierByCourierId, seller, settings] = await Promise.all([
    courierNamesFor(orderRows),
    db.query.users.findFirst({ where: eq(users.id, userId) }),
    db.query.labelSettings.findFirst({ where: eq(labelSettings.userId, userId) }),
  ]);

  // Pickup addresses for the whole batch in one query.
  const pickupIds = [...new Set(orderRows.map((o) => o.pickupAddressId).filter((id): id is string => !!id))];
  const pickups = pickupIds.length
    ? await db.select().from(pickupAddresses).where(inArray(pickupAddresses.id, pickupIds))
    : [];
  const pickupById = new Map(pickups.map((p) => [p.id, p]));

  // The logo is ALWAYS the platform's — a manifest handed to Bluedart must not
  // carry Delhivery's mark, and it must never carry an aggregator's.
  const logo = await fetchLogoBuffer(settings?.logoUrl);

  const sellerName = seller?.businessName?.trim() || seller?.name?.trim() || "Seller";
  const sellerParty = (pickupId: string | null): ManifestParty => {
    const pickup = pickupId ? pickupById.get(pickupId) ?? null : null;
    if (!pickup) {
      return {
        name: sellerName,
        addressLines: [
          seller?.address ?? "",
          cityStateLine({ city: seller?.city ?? undefined, state: seller?.state ?? undefined, pincode: seller?.pincode ?? undefined }),
        ].filter(Boolean),
        contact: seller?.contactNumber ?? seller?.phone ?? null,
      };
    }
    return partyFromAddress(sellerName, {
      addressLine1: pickup.addressLine1 ?? undefined,
      addressLine2: pickup.addressLine2 ?? undefined,
      city: pickup.city ?? undefined,
      state: pickup.state ?? undefined,
      pincode: pickup.pincode ?? undefined,
      country: pickup.country ?? undefined,
      phone: pickup.phone ?? seller?.contactNumber ?? undefined,
    });
  };

  // ── Bucket by courier (+ pickup location) ──
  // The courier BRAND is the label, never the aggregator slug. The slug only
  // shows for manual orders that never had a courier row.
  const buckets = new Map<string, { label: string; pickupId: string | null; rows: OrderRow[] }>();
  for (const o of orderRows) {
    const label = (o.courierId ? courierByCourierId.get(o.courierId) : null) ?? o.serviceProvider ?? "Unassigned Courier";
    const courierKey = o.courierId ? `courier:${o.courierId}` : `provider:${o.serviceProvider ?? "unassigned"}`;
    const key = `${courierKey}|${o.pickupAddressId ?? "-"}`;
    const bucket = buckets.get(key);
    if (bucket) bucket.rows.push(o);
    else buckets.set(key, { label, pickupId: o.pickupAddressId ?? null, rows: [o] });
  }

  const groups: ManifestGroup[] = [];
  const stamped: Array<{ id: string; manifestId: string }> = [];

  for (const bucket of buckets.values()) {
    // Reuse the id these shipments were already manifested under; only mint a
    // new one when the bucket has no single agreed id yet.
    const existing = new Set(
      bucket.rows.map((o) => ((o.metadata as Record<string, unknown> | null)?.manifestId as string) ?? ""),
    );
    const manifestId = existing.size === 1 && !existing.has("") ? [...existing][0] : await nextManifestId();

    const lines: ManifestLine[] = await Promise.all(
      bucket.rows.map(async (o): Promise<ManifestLine> => ({
        orderNo: o.orderId,
        awb: o.awb ?? "",
        contents: describeItems(o.items),
        paymentMode: o.paymentMode ?? "",
        codAmount: Number(o.codAmount ?? 0),
        weightGrams: Number(o.weight ?? 0),
        barcodePng: o.awb
          ? await generateBarcodePng(o.awb, { height: 7, scale: 2, includetext: false }).catch((err) => {
              logger.warn(`${TAG} Manifest barcode failed for AWB=${o.awb}: ${err}`);
              return null;
            })
          : null,
      })),
    );

    groups.push({ manifestId, courierName: bucket.label, lines, seller: sellerParty(bucket.pickupId) });
    for (const o of bucket.rows) stamped.push({ id: o.id, manifestId });
  }

  const input: ManifestDocInput = {
    platformName: PLATFORM_NAME,
    logo,
    generatedAt: new Date(),
    seller: sellerParty(orderRows.find((o) => o.pickupAddressId)?.pickupAddressId ?? null),
    groups,
  };

  const buffer = await buildManifestPdf(input);
  const contentType = "application/pdf";

  // Archiving the PDF is best-effort: a storage outage must not stop the seller
  // from getting the sheet the pickup executive is standing there for.
  const key = buildDocumentKey(userId, `manifest_${Date.now()}`, "manifest");
  let archived = true;
  try {
    await uploadDocument(key, buffer, contentType);
  } catch (err) {
    archived = false;
    logger.warn(`${TAG} Manifest archive upload failed: ${(err as Error).message}`);
  }

  for (const { id, manifestId } of stamped) {
    await db
      .update(orders)
      .set({
        // Never point manifest_url at an object that was not stored.
        ...(opts?.persist && archived ? { manifestUrl: key } : {}),
        metadata: sql`COALESCE(${orders.metadata}, '{}'::jsonb) || ${JSON.stringify({ manifestId })}::jsonb`,
        updatedAt: new Date(),
      })
      .where(and(eq(orders.id, id), eq(orders.userId, userId)));
  }

  logger.info(
    `${TAG} Manifest generated for ${orderRows.length} order(s) across ${groups.length} courier sheet(s) (${buffer.length} bytes)`,
  );
  return { buffer, contentType };
}

/* ────────────────────────── Bulk label / invoice ─────────────────────────── */

/**
 * One PDF holding every selected order's label, a page each.
 *
 * Two kinds of page end up in the stack. House labels are DRAWN, so they all go
 * into one PDFKit document. Carrier-issued labels (Amazon Shipping) are fetched
 * as finished PDFs and cannot be drawn — they are merged in with pdf-lib, in
 * the order the seller selected, so the printed stack matches the list on
 * screen. An order whose carrier label can't be fetched is reported as skipped
 * rather than filled with a house label the carrier's hub would mis-sort.
 */
export async function generateBulkLabels(
  orderIds: string[],
  userId: string,
): Promise<{ buffer: Buffer; contentType: string; count: number; skipped: string[] }> {
  const orderRows = await loadOwnedOrders(orderIds, userId);

  // An order with no AWB was never booked — there is nothing to print, and a
  // blank label in the middle of a stack is worse than a shorter stack.
  const printable = orderRows.filter((o) => !!o.awb);
  const skipped = orderRows.filter((o) => !o.awb).map((o) => o.orderId);
  if (printable.length === 0) {
    throw new AppError(400, "None of the selected orders have an AWB yet — book them first.");
  }

  // Resolve each order to either a fetched carrier PDF or a drawable house
  // label, keeping the seller's ordering.
  const resolved = await Promise.all(
    printable.map(async (order) => {
      if (await requiresCourierLabel(order)) {
        const pdf = await fetchCourierLabel(order);
        return pdf
          ? { kind: "pdf" as const, order, pdf }
          : { kind: "unavailable" as const, order };
      }
      return { kind: "house" as const, order, label: await prepareLabel(order) };
    }),
  );

  for (const entry of resolved) {
    if (entry.kind === "unavailable") {
      logger.warn(`${TAG} Bulk labels — no carrier label for ${entry.order.orderId} (AWB=${entry.order.awb}), skipping`);
      skipped.push(entry.order.orderId);
    }
  }

  const houseLabels = resolved.filter((e) => e.kind === "house");
  const carrierPdfs = resolved.filter((e) => e.kind === "pdf");
  if (houseLabels.length === 0 && carrierPdfs.length === 0) {
    throw new AppError(502, "None of the selected shipments' carrier labels could be retrieved. Please try again shortly.");
  }

  // Fast path: nothing to merge, so skip pdf-lib entirely.
  if (carrierPdfs.length === 0) {
    const buffer = await drawHouseLabelStack(houseLabels.map((e) => e.label));
    logger.info(`${TAG} Bulk labels — ${houseLabels.length} label(s), ${skipped.length} skipped (${buffer.length} bytes)`);
    return { buffer, contentType: "application/pdf", count: houseLabels.length, skipped };
  }

  // The whole house stack is rendered once, then its pages are pulled back out
  // one at a time as the merged document is assembled in selection order.
  const housePdf = houseLabels.length ? await drawHouseLabelStack(houseLabels.map((e) => e.label)) : null;
  const houseDoc = housePdf ? await PDFLibDocument.load(housePdf) : null;

  const merged = await PDFLibDocument.create();
  merged.setTitle("Shipping Labels");
  merged.setProducer(PLATFORM_NAME);

  let housePageIndex = 0;
  for (const entry of resolved) {
    if (entry.kind === "unavailable") continue;

    if (entry.kind === "house") {
      if (!houseDoc) continue;
      const [page] = await merged.copyPages(houseDoc, [housePageIndex++]);
      merged.addPage(page);
      continue;
    }

    try {
      const src = await PDFLibDocument.load(entry.pdf);
      const pages = await merged.copyPages(src, src.getPageIndices());
      for (const page of pages) merged.addPage(page);
    } catch (err) {
      // A carrier PDF we can't parse is the same failure as one we couldn't
      // fetch — drop the page, say so, never substitute.
      logger.warn(`${TAG} Bulk labels — carrier label for ${entry.order.orderId} is unreadable (${(err as Error).message})`);
      skipped.push(entry.order.orderId);
    }
  }

  const buffer = Buffer.from(await merged.save());
  const count = merged.getPageCount();
  logger.info(`${TAG} Bulk labels — ${count} page(s) (${carrierPdfs.length} carrier-issued), ${skipped.length} skipped (${buffer.length} bytes)`);
  return { buffer, contentType: "application/pdf", count, skipped };
}

/** Render N drawable labels into one PDFKit document, a page each. */
function drawHouseLabelStack(labels: PreparedLabel[]): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: LABEL_PAGE,
      margins: { top: 12, bottom: 12, left: 12, right: 12 },
      autoFirstPage: false,
      info: { Title: "Shipping Labels", Author: PLATFORM_NAME },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    for (const label of labels) {
      doc.addPage({ size: LABEL_PAGE, margins: { top: 12, bottom: 12, left: 12, right: 12 } });
      drawLabelOnPage(doc, label);
    }
    doc.end();
  });
}

/** One PDF holding every selected order's tax invoice, a page each. */
export async function generateBulkInvoices(
  orderIds: string[],
  userId: string,
): Promise<{ buffer: Buffer; contentType: string; count: number }> {
  const orderRows = await loadOwnedOrders(orderIds, userId);
  const prepared = await Promise.all(orderRows.map((o) => prepareInvoice(o)));

  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: 40, bottom: 40, left: 40, right: 40 },
      autoFirstPage: false,
      info: { Title: "Tax Invoices", Author: PLATFORM_NAME },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    for (const invoice of prepared) {
      doc.addPage({ size: "A4", margins: { top: 40, bottom: 40, left: 40, right: 40 } });
      drawInvoice(doc, invoice);
    }
    doc.end();
  });

  logger.info(`${TAG} Bulk invoices — ${prepared.length} invoice(s) (${buffer.length} bytes)`);
  return { buffer, contentType: "application/pdf", count: prepared.length };
}
