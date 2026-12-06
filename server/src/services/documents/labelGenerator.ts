import PDFDocument from "pdfkit";
import fs from "fs";
import path from "path";
import { eq } from "drizzle-orm";
import { db } from "../../config/db.js";
import { orders, pickupAddresses, labelSettings, couriers } from "../../db/schema.js";
import { generateBarcodePng } from "./barcode.js";
import { cityStateLine, drawBlock, measureBlock } from "./pdfText.js";
import { downloadDocument } from "../storage.js";
import logger from "../../config/logger.js";

const DEFAULT_LOGO_PATH = path.resolve(process.cwd(), "src/assets/searchcraft-logo.jpg");

type OrderRow = typeof orders.$inferSelect;
type LabelSettingsRow = typeof labelSettings.$inferSelect;

interface OrderAddress {
  contactName?: string;
  phone?: string;
  email?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  country?: string;
  pincode?: string;
  gstNumber?: string;
}

interface OrderProduct {
  name: string;
  /** Seller's own stock code. Older orders have none — the SKU cell then dashes. */
  sku?: string;
  unitPrice: number;
  quantity: number;
  hsn?: string;
}

interface OrderDimensions {
  length?: number;
  breadth?: number;
  height?: number;
}

type LabelDefaults = Pick<
  LabelSettingsRow,
  | "showLogo"
  | "hideCustomerMobile"
  | "hideCustomerOrderBar"
  | "hideGstNumber"
  | "hidePickupAddress"
  | "hideRtoAddress"
  | "hideRtoName"
  | "hidePickupMobile"
  | "hideRtoMobile"
  | "hidePickupName"
  | "hideHsn"
  | "hideSku"
  | "hideQty"
  | "hideTotalAmount"
  | "hideOrderAmount"
  | "hideProduct"
> & { logoUrl?: string | null };

/**
 * Default label settings used when user has no saved settings.
 */
const DEFAULTS: LabelDefaults = {
  showLogo: false,
  hideCustomerMobile: false,
  hideCustomerOrderBar: false,
  hideGstNumber: false,
  hidePickupAddress: false,
  hideRtoAddress: false,
  hideRtoName: false,
  hidePickupMobile: false,
  hideRtoMobile: false,
  hidePickupName: false,
  hideHsn: false,
  hideSku: false,
  hideQty: false,
  hideTotalAmount: false,
  hideOrderAmount: false,
  hideProduct: false,
};

/**
 * Try to fetch the logo image buffer from storage.
 * Returns null if logo is not available.
 */
export async function fetchLogoBuffer(logoUrl: string | undefined | null): Promise<Buffer | null> {
  // If user uploaded a custom logo, fetch from S3
  if (logoUrl) {
    try {
      // logoUrl is like "/api/label-settings/logo/{userId}/label-logo.png"
      // The actual S3 key is "logos/{userId}/label-logo.{ext}"
      const match = logoUrl.match(/\/logo\/(.+)/);
      if (!match) {
        logger.warn(`[LabelGen] Could not parse logoUrl: ${logoUrl}`);
      } else {
        const key = `logos/${match[1]}`;
        const { buffer } = await downloadDocument(key);
        logger.info(`[LabelGen] Custom logo fetched (${buffer.length} bytes)`);
        return buffer;
      }
    } catch (err) {
      logger.warn(`[LabelGen] Could not fetch custom logo, falling back to default`, err);
    }
  }

  // Fall back to default platform logo
  try {
    const buffer = fs.readFileSync(DEFAULT_LOGO_PATH);
    logger.info(`[LabelGen] Using default platform logo (${buffer.length} bytes)`);
    return buffer;
  } catch {
    logger.warn("[LabelGen] Default logo file not found at " + DEFAULT_LOGO_PATH);
    return null;
  }
}

/**
 * Everything the renderer needs, already resolved.
 * Kept separate from DB access so the layout can be unit/visually tested.
 */
export interface LabelRenderData {
  settings: LabelDefaults;
  orderId: string;
  awb: string;
  serviceProvider: string;
  orderDate: string;
  paymentMode: string;
  orderAmount: number;
  weightGrams: number;
  dimensions: OrderDimensions;
  deliveryAddress: OrderAddress;
  products: OrderProduct[];
  pickupAddr: {
    contactName?: string | null;
    phone?: string | null;
    addressLine1?: string | null;
    addressLine2?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
    gstNumber?: string | null;
  } | null;
  rto: OrderAddress | null;
  // Pre-rendered assets
  awbBarcodePng: Buffer | null;
  orderBarcodePng: Buffer | null;
  logoBuffer: Buffer | null;
}

const INK = "#0f172a"; // near-black, slightly warm
const MUTED = "#64748b";
const HAIR = "#cbd5e1";
const FAINT = "#e2e8f0";

/**
 * Pure renderer — draws a 4×6 inch (288×432pt) thermal shipping label.
 *
 * Design goals (per client brief): clean, professional, "big courier" look,
 * with an AWB barcode large enough to scan from a distance — it spans the
 * full label width with a tall bar height and a large monospace AWB number.
 */
export function drawHouseLabel(doc: InstanceType<typeof PDFDocument>, data: LabelRenderData): void {
  const {
    settings: s,
    orderId,
    awb,
    serviceProvider,
    orderDate,
    paymentMode,
    orderAmount,
    weightGrams,
    dimensions,
    deliveryAddress: da,
    products,
    pickupAddr,
    rto,
    awbBarcodePng,
    orderBarcodePng,
    logoBuffer,
  } = data;

  {
    const W = 288;
    const H = 432;
    const L = 12;
    const R = W - 12;
    const CW = R - L;
    const MID = L + CW / 2;
    /** Last y a block may occupy; past this PDFKit would start a second page. */
    const BOTTOM = H - 12;
    let y = 12;

    const FOOTER_TEXT = "This is a computer-generated document and does not require a signature.";

    // ── Helpers ─────────────────────────────────────────────
    const divider = (gapBefore = 6, gapAfter = 6) => {
      y += gapBefore;
      doc.strokeColor(HAIR).lineWidth(0.8).moveTo(L, y).lineTo(R, y).stroke();
      doc.strokeColor(INK);
      y += gapAfter;
    };
    const thinDivider = (gapBefore = 4, gapAfter = 4) => {
      y += gapBefore;
      doc.strokeColor(FAINT).lineWidth(0.4).moveTo(L, y).lineTo(R, y).stroke();
      doc.strokeColor(INK);
      y += gapAfter;
    };

    // ── Header: logo (left) + payment badge (right) ─────────
    const headerTop = y;
    const hasLogo = logoBuffer !== null;
    if (hasLogo) {
      try {
        doc.image(logoBuffer as Buffer, L, headerTop, { fit: [96, 30] });
      } catch (err) {
        logger.warn(`[LabelGen] Logo embed failed: ${err}`);
      }
    }

    const mode = (paymentMode || "").toUpperCase();
    const isCod = mode.includes("COD");
    const badgeText = isCod ? `COD  Rs.${orderAmount.toFixed(0)}` : mode || "PREPAID";
    doc.fontSize(11).font("Helvetica-Bold");
    const badgeW = Math.max(64, doc.widthOfString(badgeText) + 20);
    const badgeH = 20;
    const badgeX = R - badgeW;
    if (isCod) {
      doc.roundedRect(badgeX, headerTop, badgeW, badgeH, 4).fill(INK);
      doc.fillColor("#ffffff").text(badgeText, badgeX, headerTop + 5.5, { width: badgeW, align: "center" });
    } else {
      doc.lineWidth(1.2).roundedRect(badgeX, headerTop, badgeW, badgeH, 4).stroke(INK);
      doc.fillColor(INK).text(badgeText, badgeX, headerTop + 5.5, { width: badgeW, align: "center" });
    }
    doc.fillColor(INK);

    y = headerTop + Math.max(hasLogo ? 30 : 0, badgeH);

    // Courier / service line
    const courier = (serviceProvider || "").toUpperCase();
    if (courier) {
      y += 3;
      doc.fontSize(8.5).font("Helvetica-Bold").fillColor(MUTED).text(courier, L, y, { width: CW });
      y += 11;
    }
    divider(4, 7);

    // ── Ship To (left) + Destination pincode box (right) ────
    const shipToY = y;
    const pinBoxW = 78;
    const pinBoxH = 38;
    const pinBoxX = R - pinBoxW;
    doc.lineWidth(1).strokeColor(INK).rect(pinBoxX, shipToY, pinBoxW, pinBoxH).stroke();
    doc.fontSize(6).font("Helvetica-Bold").fillColor(MUTED)
      .text("DESTINATION", pinBoxX, shipToY + 4, { width: pinBoxW, align: "center" });
    doc.fontSize(17).font("Helvetica-Bold").fillColor(INK)
      .text(da.pincode || "—", pinBoxX, shipToY + 13, { width: pinBoxW, align: "center" });

    // Every line advances by the height PDFKit actually drew: a long consignee
    // name or street wraps to two or three lines and must push the rest of the
    // block down, not get written over.
    const toW = CW - pinBoxW - 12;
    doc.fontSize(7.5).font("Helvetica-Bold").fillColor(MUTED).text("SHIP TO", L, shipToY, { width: toW });
    let ty = shipToY + 11;
    doc.fontSize(10).font("Helvetica-Bold").fillColor(INK);
    ty = drawBlock(doc, da.contactName || "", L, ty, { width: toW, gap: 2 });
    doc.fontSize(8).font("Helvetica").fillColor(INK);
    if (da.addressLine1) ty = drawBlock(doc, da.addressLine1, L, ty, { width: toW });
    if (da.addressLine2) ty = drawBlock(doc, da.addressLine2, L, ty, { width: toW });
    ty = drawBlock(doc, cityStateLine(da), L, ty, { width: toW });
    if (!s.hideCustomerMobile && da.phone) {
      ty = drawBlock(doc, `Mobile: ${da.phone}`, L, ty, { width: toW });
    }

    y = Math.max(ty, shipToY + pinBoxH);
    divider(5, 8);

    // ── AWB barcode — the hero element, full width & tall ───
    const awbY = y;
    const BC_H = 50;
    if (awbBarcodePng) {
      try {
        doc.image(awbBarcodePng, L, awbY, { fit: [CW, BC_H], align: "center" });
        y = awbY + BC_H + 1;
      } catch {
        y = awbY;
      }
    }
    doc.fontSize(15).font("Courier-Bold").fillColor(INK)
      .text(awb || "", L, y, { width: CW, align: "center", characterSpacing: 1.5 });
    y += 19;
    divider(3, 7);

    // ── Order info grid (left) + customer order barcode (right) ──
    const infoY = y;
    const infoW = MID - L - 4;
    doc.fontSize(7.5).font("Helvetica-Bold").fillColor(INK);
    doc.text(`Order Date: ${orderDate}`, L, infoY, { width: infoW });
    doc.text(`Invoice No: ${orderId}`, L, infoY + 10, { width: infoW });
    doc.font("Helvetica").fillColor(INK);
    doc.text(`Weight: ${(weightGrams / 1000).toFixed(2)} kg`, L, infoY + 20, { width: infoW });
    doc.text(
      `Dimensions: ${dimensions.length ?? 0}x${dimensions.breadth ?? 0}x${dimensions.height ?? 0} cm`,
      L,
      infoY + 30,
      { width: infoW },
    );
    let infoBottom = infoY + 40;
    if (!s.hideGstNumber && pickupAddr?.gstNumber) {
      doc.text(`GSTIN: ${pickupAddr.gstNumber}`, L, infoBottom, { width: infoW });
      infoBottom += 10;
    }

    if (!s.hideCustomerOrderBar && orderBarcodePng) {
      const obX = MID + 8;
      const obW = R - obX;
      try {
        doc.image(orderBarcodePng, obX, infoY, { fit: [obW, 26], align: "center" });
        doc.fontSize(7).font("Courier-Bold").fillColor(INK)
          .text(orderId, obX, infoY + 28, { width: obW, align: "center" });
      } catch {
        doc.fontSize(6).font("Helvetica").fillColor(MUTED)
          .text(orderId, obX, infoY + 10, { width: obW, align: "center" });
      }
    }

    y = Math.max(infoBottom, infoY + 42);

    // ── Space budget for the blocks drawn further down ───────
    // The pickup/return columns and the footer come after the products table but
    // their heights are known now, so the table can stop early instead of
    // pushing the label onto a second page. Everything above grows with the
    // consignee address, which is why this is measured rather than assumed.
    const showPickup = !s.hidePickupAddress && !!pickupAddr;
    const showRto = !s.hideRtoAddress && !!rto;
    const colW = CW / 2 - 6;

    type CompactAddress = {
      contactName?: string | null;
      addressLine1?: string | null;
      addressLine2?: string | null;
      city?: string | null;
      state?: string | null;
      pincode?: string | null;
      phone?: string | null;
    };
    const addrLines = (a: CompactAddress, showName: boolean, showMobile: boolean): string[] =>
      [
        showName ? a.contactName : null,
        a.addressLine1,
        a.addressLine2,
        cityStateLine(a),
        showMobile && a.phone ? `Ph: ${a.phone}` : null,
      ].filter((line): line is string => !!line);

    const pickupLines =
      showPickup && pickupAddr ? addrLines(pickupAddr, !s.hidePickupName, !s.hidePickupMobile) : [];
    const rtoLines = showRto && rto ? addrLines(rto, !s.hideRtoName, !s.hideRtoMobile) : [];

    doc.font("Helvetica").fontSize(6.5);
    const addrBlockH =
      showPickup || showRto
        ? 10 + 9 + Math.max(measureBlock(doc, pickupLines, colW), measureBlock(doc, rtoLines, colW))
        : 0;
    doc.font("Helvetica").fontSize(5.5);
    const footerH = 8 + measureBlock(doc, [FOOTER_TEXT], CW);
    doc.font("Helvetica-Bold").fontSize(7.5);
    const amountRowH = s.hideOrderAmount ? 0 : 6 + doc.currentLineHeight() + 4;
    const productsLimit = BOTTOM - addrBlockH - footerH - amountRowH;

    // ── Products table ──────────────────────────────────────
    if (!s.hideProduct) {
      divider(4, 6);
      doc.fontSize(7).font("Helvetica-Bold").fillColor(INK);
      doc.rect(L, y - 2, CW, 12).fill(FAINT);
      doc.fillColor(INK);

      let hx = L + 3;
      doc.text("ITEM", hx, y + 1, { width: 108 }); hx += 108;
      if (!s.hideSku) { doc.text("SKU", hx, y + 1, { width: 42 }); hx += 42; }
      if (!s.hideHsn) { doc.text("HSN", hx, y + 1, { width: 30 }); hx += 30; }
      if (!s.hideQty) { doc.text("QTY", hx, y + 1, { width: 24, align: "right" }); hx += 24; }
      if (!s.hideTotalAmount) { doc.text("TOTAL", hx, y + 1, { width: 40, align: "right" }); }
      y += 13;

      doc.font("Helvetica").fontSize(7).fillColor(INK);
      // One line per item (names are clamped, not wrapped) so a long catalogue
      // name can't shove the columns of the same row apart.
      const lineH = doc.currentLineHeight();
      for (let i = 0; i < products.length; i++) {
        if (y + lineH > productsLimit) {
          doc.font("Helvetica-Oblique").fillColor(MUTED);
          y = drawBlock(doc, `+ ${products.length - i} more item(s)`, L + 3, y, { width: CW - 6, gap: 1.5 });
          doc.font("Helvetica").fillColor(INK);
          break;
        }
        const p = products[i];
        const unitPrice = Number(p.unitPrice ?? 0);
        const quantity = Number(p.quantity ?? 0);
        let px = L + 3;
        let rowBottom = drawBlock(doc, p.name, px, y, { width: 108, ellipsis: true, height: lineH }); px += 108;
        const cell = (text: string, w: number, align?: "right") => {
          rowBottom = Math.max(rowBottom, drawBlock(doc, text, px, y, { width: w, height: lineH, ellipsis: true, align }));
          px += w;
        };
        // The SKU cell prints the seller's real stock code. It used to print
        // "SKU-<hsn>", a synthetic string no warehouse could pick against.
        if (!s.hideSku) cell(p.sku?.trim() || "-", 42);
        if (!s.hideHsn) cell(p.hsn || "-", 30);
        if (!s.hideQty) cell(String(quantity), 24, "right");
        if (!s.hideTotalAmount) cell(`Rs.${(unitPrice * quantity).toFixed(0)}`, 40, "right");
        y = rowBottom + 1.5;
      }

      if (!s.hideOrderAmount) {
        thinDivider(2, 4);
        doc.font("Helvetica-Bold").fontSize(7.5).fillColor(INK);
        doc.text("ORDER AMOUNT", L + 3, y, { width: 150 });
        y = drawBlock(doc, `Rs.${orderAmount.toFixed(0)}`, L + 3, y, { width: CW - 6, align: "right", gap: 2 });
      }
    }

    // ── Pickup + Return addresses (compact, two columns) ────
    if (showPickup || showRto) {
      divider(4, 6);
      const colY = y;

      const drawAddr = (title: string, x: number, lines: string[]) => {
        doc.fontSize(7).font("Helvetica-Bold").fillColor(MUTED).text(title, x, colY, { width: colW });
        let ay = colY + 9;
        doc.fontSize(6.5).font("Helvetica").fillColor(INK);
        // Same rule as SHIP TO: advance by what was drawn, so a wrapped street
        // line pushes the city/phone lines down instead of colliding with them.
        for (const line of lines) ay = drawBlock(doc, line, x, ay, { width: colW });
        return ay;
      };

      let leftBottom = colY;
      let rightBottom = colY;
      if (pickupLines.length) leftBottom = drawAddr("PICKUP ADDRESS", L, pickupLines);
      if (rtoLines.length) rightBottom = drawAddr("RETURN ADDRESS", MID + 6, rtoLines);
      y = Math.max(leftBottom, rightBottom);
    }

    // ── Footer (only if there's room) ───────────────────────
    if (y + footerH <= BOTTOM) {
      thinDivider(4, 4);
      doc.fontSize(5.5).font("Helvetica").fillColor(MUTED);
      doc.text(FOOTER_TEXT, L, y, { width: CW, align: "center" });
    }
  }
}

/** The label page size, shared by both formats. 4 × 6 in thermal stock. */
export const LABEL_PAGE: [number, number] = [288, 432];

/** Render the house label as a standalone one-page PDF. */
export function renderLabelPdf(data: LabelRenderData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: LABEL_PAGE,
      margins: { top: 12, bottom: 12, left: 12, right: 12 },
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    drawHouseLabel(doc, data);
    doc.end();
  });
}

/**
 * Everything one label needs, resolved from the DB.
 *
 * Only the house format lives here now. Carriers that issue their own label
 * (Amazon Shipping) never reach this code — their PDF is fetched from the
 * aggregator instead, because their sortation reads a routing block we are
 * never given and a label we drew gets mis-sorted. See documents/courierLabel.ts.
 */
export interface PreparedLabel {
  data: LabelRenderData;
}

/**
 * Resolve everything a label needs from the DB: pickup + RTO addresses, the
 * seller's label settings, the courier, barcodes and the logo.
 */
export async function prepareLabel(order: OrderRow): Promise<PreparedLabel> {
  const [pickupAddr, settings, courier] = await Promise.all([
    order.pickupAddressId
      ? db.query.pickupAddresses.findFirst({ where: eq(pickupAddresses.id, order.pickupAddressId) })
      : Promise.resolve(undefined),
    db.query.labelSettings.findFirst({ where: eq(labelSettings.userId, order.userId) }),
    order.courierId
      ? db.query.couriers.findFirst({ where: eq(couriers.id, order.courierId) })
      : Promise.resolve(undefined),
  ]);

  // RTO address: prefer pickup's rtoAddress jsonb (unless pickup.isSameAsRto), then fall back to pickup itself.
  const rtoData: OrderAddress | null =
    pickupAddr && !pickupAddr.isSameAsRto && pickupAddr.rtoAddress
      ? (pickupAddr.rtoAddress as OrderAddress)
      : null;

  const s: LabelDefaults = { ...DEFAULTS, ...(settings ?? {}) };

  const deliveryAddress = (order.deliveryAddress as OrderAddress | null) ?? {};
  const products = (order.items as OrderProduct[] | null) ?? [];
  const dimensions = (order.dimensions as OrderDimensions | null) ?? {};
  const metadata = (order.metadata as Record<string, unknown> | null) ?? {};
  const orderDate =
    typeof metadata.orderDate === "string"
      ? (metadata.orderDate as string)
      : order.createdAt.toISOString().slice(0, 10);
  const orderAmount = Number(order.declaredValue ?? 0);
  const paymentMode = order.paymentMode ?? "";
  const weightGrams = Number(order.weight ?? 0);

  // Seller-facing courier name (couriers.name) — never the aggregator slug.
  const courierName = courier?.name?.trim() || order.serviceProvider || "";

  // Pre-generate barcode images and fetch logo in parallel.
  // Bars only (includetext: false); the human-readable number is drawn in PDFKit.
  const [orderBarcodePng, awbBarcodePng, logoBuffer] = await Promise.all([
    !s.hideCustomerOrderBar && order.orderId
      ? generateBarcodePng(order.orderId, { height: 7, scale: 3, includetext: false }).catch((err) => {
          logger.warn(`[LabelGen] Order barcode failed: ${err}`);
          return null;
        })
      : null,
    order.awb
      ? generateBarcodePng(order.awb, { height: 16, scale: 4, includetext: false }).catch((err) => {
          logger.warn(`[LabelGen] AWB barcode failed: ${err}`);
          return null;
        })
      : null,
    s.showLogo ? fetchLogoBuffer(s.logoUrl) : null,
  ]);

  const rto: OrderAddress | null =
    rtoData ??
    (pickupAddr
      ? {
          contactName: pickupAddr.contactName ?? undefined,
          phone: pickupAddr.phone ?? undefined,
          addressLine1: pickupAddr.addressLine1 ?? undefined,
          addressLine2: pickupAddr.addressLine2 ?? undefined,
          city: pickupAddr.city ?? undefined,
          state: pickupAddr.state ?? undefined,
          pincode: pickupAddr.pincode ?? undefined,
        }
      : null);

  return {
    data: {
      settings: s,
      orderId: order.orderId,
      awb: order.awb ?? "",
      // Seller-facing courier name (couriers.name) — never the aggregator /
      // service-provider slug. Falls back to the slug only when the order has no
      // courier row (e.g. manual orders).
      serviceProvider: courierName,
      orderDate,
      paymentMode,
      orderAmount,
      weightGrams,
      dimensions,
      deliveryAddress,
      products,
      pickupAddr: pickupAddr ?? null,
      rto,
      awbBarcodePng,
      orderBarcodePng,
      logoBuffer,
    },
  };
}

/** Generate the house shipping-label PDF for one order. */
export async function generateLabel(order: OrderRow): Promise<Buffer> {
  const prepared = await prepareLabel(order);
  return renderLabelPdf(prepared.data);
}

/**
 * Draw one order's label onto a page the caller has already added — the bulk
 * download stacks many labels into a single document this way.
 */
export function drawLabelOnPage(doc: InstanceType<typeof PDFDocument>, prepared: PreparedLabel): void {
  drawHouseLabel(doc, prepared.data);
}

// Keep backward-compat alias
export { generateLabel as generateManualLabel };
