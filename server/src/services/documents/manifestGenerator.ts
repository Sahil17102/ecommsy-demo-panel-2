import PDFDocument from "pdfkit";

/**
 * ──────────────────────────────────────────────────────────────────────────
 *  PICKUP MANIFEST — one sheet per COURIER
 * ──────────────────────────────────────────────────────────────────────────
 *  A manifest is a hand-over document: the pickup executive of ONE courier
 *  signs it against the shipments they are physically collecting. So the unit
 *  of a manifest is the courier, not the order — every courier in the
 *  selection gets its own section, starting on a fresh page, with its own
 *  manifest number, its own shipment table and its own sign-off block. A Blue
 *  Dart executive must never be handed a sheet listing Delhivery shipments,
 *  and handing over 40 shipments must not mean signing 40 sheets.
 *
 *  A bulk download is therefore N sections in one document, each paginated
 *  independently ("page 1 of 2" restarts per courier).
 *
 *  Branding rules (the seller white-label convention, same as everywhere else):
 *    • the logo is always the PLATFORM's — never a courier's, never an
 *      aggregator's
 *    • the "Courier" line is the courier BRAND the seller bought (Bluedart,
 *      Delhivery …), never the service-provider slug that booked it
 *
 *  This file is pure layout: everything it prints is resolved by the caller
 *  (documents/index.ts), so a sheet can be composed and eyeballed without a
 *  database.
 */

// ── Page geometry (A4 portrait: 595.28 × 841.89pt) ──

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const M = 30; // outer margin (border box)
const PAD = 16; // padding inside the border box
const L = M + PAD;
const R = PAGE_W - M - PAD;
const CW = R - L;
const TOP = M + PAD;
const BOTTOM = PAGE_H - M - PAD - 20;
/**
 * Lowest baseline for the "page x of y" label. It must stay above PDFKit's own
 * bottom margin — text placed below it silently spawns a blank page, which is
 * how a 2-page manifest turns into a 4-page one.
 */
const FOOT_LABEL_Y = BOTTOM + PAD + 10;

// ── Palette ──

const INK = "#111827";
const MUTED = "#6b7280";
const HAIR = "#d1d5db";
const FAINT = "#e9ecef";
const HEAD = "#f3f4f6";

// ── Fixed block heights ──
// Pagination is planned before a glyph is drawn, so every block whose height
// could depend on how a name wrapped is fixed and ellipsised instead.

const MASTHEAD_H = 108;
const CONT_HEAD_H = 20;
const TABLE_HEAD_H = 18;
const FOOTER_H = 186;
const ROW_MIN_H = 26;
const LINE_H = 8.5;
const MAX_CONTENT_LINES = 4;
const MAX_ADDRESS_LINES = 3;

// ── Shipment table columns ──

const COL = {
  sno: { x: L, w: 28 },
  order: { x: L + 28, w: 84 },
  check: { x: L + 112, w: 24 },
  awb: { x: L + 136, w: 88 },
  contents: { x: L + 224, w: 132 },
  payment: { x: L + 356, w: 52 },
  barcode: { x: L + 408, w: CW - 408 },
} as const;

// ── Public types ──

/** One shipment = one row on its courier's sheet. */
export interface ManifestLine {
  /** Seller's own order number (orders.order_id). */
  orderNo: string;
  awb: string;
  /** One entry per product — rendered one per line in the Contents column. */
  contents: string[];
  /** "COD" / "Prepaid" — as printed. */
  paymentMode: string;
  /** Amount to collect on delivery; 0 for prepaid. */
  codAmount: number;
  weightGrams: number;
  /** CODE128 PNG of the AWB (bars only). Null when it can't be rendered. */
  barcodePng: Buffer | null;
}

export interface ManifestParty {
  name: string;
  /** Address, pre-split into printable lines. */
  addressLines: string[];
  contact?: string | null;
}

/** One courier = one manifest sheet. */
export interface ManifestGroup {
  /** Sequential, human-quotable id printed on the sheet — e.g. "MANIFEST-0293". */
  manifestId: string;
  /** Courier BRAND the seller bought — never the aggregator slug. */
  courierName: string;
  lines: ManifestLine[];
  /** Pickup location these shipments are collected from. */
  seller?: ManifestParty;
}

export interface ManifestDocInput {
  /** Platform display name — heads every sheet ("Searchcraft Manifest"). */
  platformName: string;
  /** Platform logo PNG. Always ours; never a courier's. */
  logo: Buffer | null;
  generatedAt: Date;
  /** Fallback pickup party for groups that don't carry their own. */
  seller: ManifestParty;
  groups: ManifestGroup[];
}

// ── Helpers ──

const RS = "Rs. ";

function money(n: number): string {
  return `${RS}${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatStamp(d: Date): string {
  const date = d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
  const time = d
    .toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" })
    .toLowerCase();
  return `${date}, ${time}`;
}

function isCod(line: ManifestLine): boolean {
  return (line.paymentMode || "").toLowerCase().includes("cod");
}

/** Contents trimmed to a printable number of lines, with an overflow marker. */
function contentLines(contents: string[]): string[] {
  const clean = contents.map((c) => c.trim()).filter(Boolean);
  if (clean.length === 0) return ["—"];
  if (clean.length <= MAX_CONTENT_LINES) return clean;
  return [...clean.slice(0, MAX_CONTENT_LINES - 1), `+${clean.length - MAX_CONTENT_LINES + 1} more item(s)`];
}

function rowHeight(lines: string[]): number {
  return Math.max(ROW_MIN_H, 10 + lines.length * LINE_H);
}

type Doc = InstanceType<typeof PDFDocument>;

/**
 * A rendered page: which courier group it belongs to, which rows it carries
 * and whether the sign-off block closes out here. Computed up-front so every
 * sheet can print an honest "page 2 of 3".
 */
interface PlannedPage {
  groupIndex: number;
  /** Full masthead + totals strip — first page of a group only. */
  masthead: boolean;
  rows: number[];
  footer: boolean;
}

function dashedRule(doc: Doc, y: number) {
  doc.save().strokeColor(HAIR).lineWidth(0.7).dash(3, { space: 2.5 })
    .moveTo(L, y).lineTo(R, y).stroke().undash().restore();
}

function rule(doc: Doc, y: number, color = HAIR, width = 0.8) {
  doc.save().strokeColor(color).lineWidth(width).moveTo(L, y).lineTo(R, y).stroke().restore();
}

/**
 * Clamp `text` to `width` at the CURRENT font/size, appending an ellipsis.
 *
 * Every block on this sheet has a planned height, so a value that wrapped would
 * shift everything below it out of the plan — and PDFKit's own `ellipsis`
 * option only bites when a `height` is supplied, which is easy to forget at one
 * of two dozen call sites. Measuring here makes the clamp unconditional.
 */
function fit(doc: Doc, text: string, width: number): string {
  const value = text ?? "";
  if (doc.widthOfString(value) <= width) return value;
  let lo = 0;
  let hi = value.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (doc.widthOfString(`${value.slice(0, mid)}…`) <= width) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? `${value.slice(0, lo)}…` : "";
}

/**
 * Masthead: platform logo + title, then the hand-over's identity — seller and
 * courier on the left, manifest id / shipment count on the right — closed by a
 * totals strip (shipments, weight, COD to collect) the executive checks against
 * what they are loading. Fixed height ({@link MASTHEAD_H}); long values are
 * ellipsised, never wrapped.
 */
function drawMasthead(doc: Doc, input: ManifestDocInput, group: ManifestGroup): number {
  const y0 = TOP;

  if (input.logo) {
    try {
      doc.image(input.logo, L, y0, { fit: [96, 26] });
    } catch {
      /* a broken logo must never break the manifest */
    }
  }

  doc.fillColor(INK).font("Helvetica-Bold").fontSize(13);
  doc.text(`${input.platformName} Manifest`, L, y0 + 2, { width: CW, align: "center", lineBreak: false });
  doc.fillColor(MUTED).font("Helvetica").fontSize(7);
  doc.text(`Generated on: ${formatStamp(input.generatedAt)}`, L, y0 + 19, {
    width: CW,
    align: "center",
    lineBreak: false,
  });

  const leftW = CW * 0.55;
  const rightX = L + leftW;
  const rightW = CW - leftW;

  /**
   * Label + value on one line. The right-hand column is laid out from the right
   * edge inwards — a right-aligned `continued` run would print both fragments
   * at the same right edge, i.e. on top of each other.
   */
  const pair = (label: string, value: string, x: number, w: number, y: number, align: "left" | "right" = "left") => {
    doc.font("Helvetica").fontSize(8.5);
    const labelW = doc.widthOfString(label);

    if (align === "right") {
      doc.font("Helvetica-Bold").fontSize(8.5);
      const clamped = fit(doc, value || "—", w - labelW);
      const valueW = doc.widthOfString(clamped);
      doc.fillColor(INK).text(clamped, x + w - valueW, y, { width: valueW, lineBreak: false });
      // The label's trailing space is eaten by right-alignment, so the gap is
      // taken out of its box instead.
      doc.font("Helvetica").fillColor(MUTED);
      doc.text(label.trimEnd(), x, y, { width: w - valueW - 3, align: "right", lineBreak: false });
      return;
    }

    doc.fillColor(MUTED).text(label, x, y, { width: labelW, lineBreak: false });
    doc.font("Helvetica-Bold").fillColor(INK);
    doc.text(fit(doc, value || "—", w - labelW), x + labelW, y, { width: w - labelW, lineBreak: false });
  };

  const seller = group.seller ?? input.seller;
  pair("Seller: ", seller.name, L, leftW, y0 + 36);
  pair("Courier: ", group.courierName, L, leftW, y0 + 49);
  pair("Pickup From: ", seller.addressLines[0] ?? "—", L, leftW, y0 + 62);

  pair("Manifest ID: ", group.manifestId, rightX, rightW, y0 + 36, "right");
  pair("Total shipments: ", String(group.lines.length), rightX, rightW, y0 + 49, "right");
  pair("Pickup Contact: ", seller.contact || "—", rightX, rightW, y0 + 62, "right");

  // Totals strip — what the courier is walking away with, in one line.
  const codLines = group.lines.filter(isCod);
  const codTotal = codLines.reduce((sum, l) => sum + (l.codAmount || 0), 0);
  const weightKg = group.lines.reduce((sum, l) => sum + (l.weightGrams || 0), 0) / 1000;
  const cells: Array<[string, string]> = [
    ["SHIPMENTS", String(group.lines.length)],
    ["PREPAID", String(group.lines.length - codLines.length)],
    ["COD", String(codLines.length)],
    ["COD TO COLLECT", codTotal > 0 ? money(codTotal) : "—"],
    ["TOTAL WEIGHT", `${weightKg.toFixed(2)} kg`],
  ];

  const stripY = y0 + 78;
  const boxH = 24;
  const cellW = CW / cells.length;
  doc.save().rect(L, stripY, CW, boxH).fill(HEAD).restore();
  doc.save().strokeColor(HAIR).lineWidth(0.6).rect(L, stripY, CW, boxH).stroke().restore();
  cells.forEach(([label, value], i) => {
    const x = L + cellW * i;
    if (i > 0) {
      doc.save().strokeColor(HAIR).lineWidth(0.5).moveTo(x, stripY + 3).lineTo(x, stripY + boxH - 3).stroke().restore();
    }
    doc.fillColor(MUTED).font("Helvetica-Bold").fontSize(6);
    doc.text(fit(doc, label, cellW - 8), x + 4, stripY + 5, { width: cellW - 8, align: "center", lineBreak: false });
    doc.fillColor(INK).font("Helvetica-Bold").fontSize(8.5);
    doc.text(fit(doc, value, cellW - 8), x + 4, stripY + 14, { width: cellW - 8, align: "center", lineBreak: false });
  });

  return TOP + MASTHEAD_H;
}

/**
 * Slim running header for continuation pages. Sheets get separated on a
 * warehouse floor, so every page must still name its manifest and its courier.
 */
function drawContinuationHeader(doc: Doc, input: ManifestDocInput, group: ManifestGroup): number {
  const seller = group.seller ?? input.seller;
  doc.fillColor(MUTED).font("Helvetica").fontSize(7.5);
  const contd = `${group.manifestId}  ·  ${group.courierName}  ·  ${group.lines.length} shipment(s)  (contd.)`;
  doc.text(fit(doc, contd, CW * 0.6), L, TOP, { width: CW * 0.6, lineBreak: false });
  doc.text(fit(doc, `Seller: ${seller.name}`, CW * 0.4), L + CW * 0.6, TOP, {
    width: CW * 0.4,
    align: "right",
    lineBreak: false,
  });
  rule(doc, TOP + 13, FAINT, 0.6);
  return TOP + CONT_HEAD_H;
}

function drawTableHead(doc: Doc, y: number): number {
  doc.save().rect(L, y, CW, TABLE_HEAD_H).fill(HEAD).restore();

  doc.fillColor(MUTED).font("Helvetica-Bold").fontSize(7);
  const ty = y + 6;
  doc.text("S.no", COL.sno.x, ty, { width: COL.sno.w, align: "center" });
  doc.text("Order no / Weight", COL.order.x, ty, { width: COL.order.w });
  doc.text("Awb no", COL.awb.x, ty, { width: COL.awb.w });
  doc.text("Contents", COL.contents.x, ty, { width: COL.contents.w });
  doc.text("Payment", COL.payment.x, ty, { width: COL.payment.w });
  doc.text("Barcode", COL.barcode.x, ty, { width: COL.barcode.w, align: "center" });

  rule(doc, y + TABLE_HEAD_H, HAIR, 0.6);
  return y + TABLE_HEAD_H;
}

function drawRow(doc: Doc, line: ManifestLine, index: number, y: number, lines: string[]): number {
  const h = rowHeight(lines);
  const mid = y + h / 2;

  doc.fillColor(INK).font("Helvetica").fontSize(7);
  doc.text(String(index + 1), COL.sno.x, mid - 3.5, { width: COL.sno.w, align: "center" });
  doc.font("Helvetica-Bold").fontSize(7.5);
  doc.text(fit(doc, line.orderNo, COL.order.w), COL.order.x, mid - 8, { width: COL.order.w, lineBreak: false });
  doc.font("Helvetica").fontSize(6.5).fillColor(MUTED);
  doc.text(`${(line.weightGrams / 1000).toFixed(2)} kg`, COL.order.x, mid + 1, {
    width: COL.order.w,
    lineBreak: false,
  });

  // Tick box the executive marks off while loading the shipment.
  doc.save().strokeColor("#9ca3af").lineWidth(0.8)
    .rect(COL.check.x + COL.check.w / 2 - 5, mid - 5, 10, 10).stroke().restore();

  doc.fillColor(INK).font("Courier").fontSize(7.5);
  doc.text(fit(doc, line.awb || "—", COL.awb.w), COL.awb.x, mid - 3.5, { width: COL.awb.w, lineBreak: false });

  doc.font("Helvetica").fontSize(6.5).fillColor("#374151");
  let cy = y + (h - lines.length * LINE_H) / 2;
  for (const l of lines) {
    doc.text(fit(doc, l, COL.contents.w), COL.contents.x, cy, { width: COL.contents.w, lineBreak: false });
    cy += LINE_H;
  }

  // Payment mode, with the amount the executive has to collect under it.
  const cod = isCod(line);
  doc.font("Helvetica-Bold").fontSize(7).fillColor(cod ? "#b45309" : INK);
  doc.text(cod ? "COD" : "Prepaid", COL.payment.x, mid - 8, { width: COL.payment.w, lineBreak: false });
  doc.font("Helvetica").fontSize(6.5).fillColor(MUTED);
  doc.text(cod ? fit(doc, money(line.codAmount), COL.payment.w) : "—", COL.payment.x, mid + 1, {
    width: COL.payment.w,
    lineBreak: false,
  });

  if (line.barcodePng) {
    try {
      doc.image(line.barcodePng, COL.barcode.x + 4, mid - 8, {
        fit: [COL.barcode.w - 8, 17],
        align: "center",
        valign: "center",
      });
    } catch {
      /* ignore an unrenderable barcode — the AWB is still printed alongside */
    }
  }

  y += h;
  rule(doc, y, FAINT, 0.5);
  return y;
}

/** Blank-line helper for the hand-over block. */
function fillLine(doc: Doc, label: string, x: number, y: number, labelW: number, lineW: number, value?: string) {
  doc.fillColor(INK).font("Helvetica").fontSize(8);
  doc.text(label, x, y, { width: labelW, lineBreak: false });
  if (value) {
    doc.font("Helvetica-Bold").fontSize(8);
    doc.text(fit(doc, value, lineW - 6), x + labelW + 4, y, { width: lineW - 4, lineBreak: false });
  }
  doc.save().strokeColor("#9ca3af").lineWidth(0.6)
    .moveTo(x + labelW, y + 10).lineTo(x + labelW + lineW, y + 10).stroke().restore();
}

/** Executive sign-off block that closes a courier's section. */
function drawFooter(doc: Doc, input: ManifestDocInput, group: ManifestGroup, y: number): number {
  const seller = group.seller ?? input.seller;
  dashedRule(doc, y);
  y += 8;

  doc.fillColor(INK).font("Helvetica-Bold").fontSize(9);
  // "Ekart Logistics Logistics Executive" reads like a bug to whoever signs it.
  const role = /logistics$/i.test(group.courierName.trim()) ? "Executive" : "Logistics Executive";
  doc.text(`To Be Filled By ${group.courierName} ${role}`, L, y, { width: CW, align: "center" });
  y += 12;
  dashedRule(doc, y);
  y += 14;

  const colX = L + 40;
  const rightX = L + CW / 2 + 20;
  const labelW = 78;
  const lineW = 110;

  fillLine(doc, "Pick up date/time:", colX, y, labelW, lineW);
  fillLine(doc, "Total shipments:", rightX, y, 90, lineW, String(group.lines.length));
  y += 22;
  fillLine(doc, "FE Name:", colX, y, labelW, lineW);
  fillLine(doc, "Shipments picked:", rightX, y, 90, lineW);
  y += 22;
  fillLine(doc, "FE Signature:", colX, y, labelW, lineW);
  fillLine(doc, "Seller Name:", rightX, y, 90, lineW, seller.name);
  y += 22;
  fillLine(doc, "FE Phone:", colX, y, labelW, lineW);
  fillLine(doc, "Seller Signature:", rightX, y, 90, lineW);
  y += 26;

  doc.fillColor(MUTED).font("Helvetica").fontSize(6.5);
  for (const line of seller.addressLines.slice(0, MAX_ADDRESS_LINES)) {
    doc.text(fit(doc, line, CW), L, y, { width: CW, align: "center", lineBreak: false });
    y += 9;
  }
  if (seller.contact) {
    doc.font("Helvetica-Bold").fontSize(6.5).fillColor(INK);
    doc.text(`Contact : ${seller.contact}`, L, y, { width: CW, align: "center", lineBreak: false });
    y += 10;
  }

  doc.fillColor(MUTED).font("Helvetica").fontSize(6.5);
  doc.text("This is a system generated document", L, y + 3, { width: CW, align: "center", lineBreak: false });
  return y + 14;
}

/**
 * Plan pagination for every courier group before rendering, so each sheet can
 * print an accurate "page x of y" and no sign-off block is ever split across a
 * break.
 */
function planPages(input: ManifestDocInput, rowHeights: number[][]): PlannedPage[] {
  const pages: PlannedPage[] = [];

  input.groups.forEach((group, gi) => {
    let i = 0;
    let masthead = true;
    while (i < group.lines.length || masthead) {
      let y = TOP + (masthead ? MASTHEAD_H : CONT_HEAD_H) + TABLE_HEAD_H;
      const rows: number[] = [];
      while (i < group.lines.length && y + rowHeights[gi][i] <= BOTTOM) {
        y += rowHeights[gi][i];
        rows.push(i);
        i++;
      }
      // A single row taller than a whole page would otherwise loop forever;
      // take it anyway and let it be the only row on the sheet.
      if (rows.length === 0 && i < group.lines.length) {
        y += rowHeights[gi][i];
        rows.push(i);
        i++;
      }
      const done = i >= group.lines.length;
      const footerFits = done && y + 6 + FOOTER_H <= BOTTOM;
      pages.push({ groupIndex: gi, masthead, rows, footer: footerFits });
      masthead = false;
      if (done) {
        if (!footerFits) pages.push({ groupIndex: gi, masthead: false, rows: [], footer: true });
        break;
      }
    }
  });

  return pages;
}

/**
 * Render the manifest PDF: one section per courier, each starting on its own
 * page.
 */
export async function generateManifest(input: ManifestDocInput): Promise<Buffer> {
  const groups = input.groups.filter((g) => g.lines.length > 0);
  if (groups.length === 0) throw new Error("Manifest requires at least one shipment");
  const data: ManifestDocInput = { ...input, groups };

  const perGroupLines = groups.map((g) => g.lines.map((l) => contentLines(l.contents)));
  const rowHeights = perGroupLines.map((g) => g.map((lines) => rowHeight(lines)));
  const pages = planPages(data, rowHeights);

  // Page numbers restart per courier — each section is its own hand-over sheet.
  const pageTotals = new Map<number, number>();
  for (const p of pages) pageTotals.set(p.groupIndex, (pageTotals.get(p.groupIndex) ?? 0) + 1);

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: M, bottom: M, left: M, right: M },
      autoFirstPage: false,
      info: { Title: "Pickup Manifest", Author: data.platformName },
    });

    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const seen = new Map<number, number>();

    pages.forEach((page) => {
      const group = groups[page.groupIndex];
      const lines = perGroupLines[page.groupIndex];
      doc.addPage();

      let y = page.masthead
        ? drawMasthead(doc, data, group)
        : drawContinuationHeader(doc, data, group);

      if (page.rows.length > 0) {
        y = drawTableHead(doc, y);
        for (const idx of page.rows) y = drawRow(doc, group.lines[idx], idx, y, lines[idx]);
        y += 6;
      }

      if (page.footer) {
        y = drawFooter(doc, data, group, page.rows.length === 0 ? y + 8 : y);
      }

      // Border box around the sheet, drawn last so nothing paints over it.
      const boxBottom = Math.min(BOTTOM + PAD, y + PAD);
      doc.save().strokeColor(HAIR).lineWidth(0.8)
        .rect(M, M, PAGE_W - M * 2, boxBottom - M).stroke().restore();

      const n = (seen.get(page.groupIndex) ?? 0) + 1;
      seen.set(page.groupIndex, n);
      doc.fillColor(MUTED).font("Helvetica").fontSize(7);
      doc.text(`page ${n} of ${pageTotals.get(page.groupIndex)}`, L, Math.min(boxBottom + 10, FOOT_LABEL_Y), {
        width: CW,
        align: "center",
        lineBreak: false,
      });
    });

    doc.end();
  });
}
