import type PDFDocument from "pdfkit";

type Doc = InstanceType<typeof PDFDocument>;
type TextOptions = PDFKit.Mixins.TextOptions & { width: number };

/**
 * Draw `text` at (x, y) and return the y the NEXT line should start at.
 *
 * PDFKit wraps text to `width` by itself but never tells the caller how tall the
 * result was, so a layout that advances by a hardcoded line height silently
 * draws the following line on top of a wrapped one — that is the "address lines
 * printed over each other" bug on labels and invoices. Measuring what was
 * actually drawn (`doc.y`, which PDFKit leaves at the bottom of the block, and
 * which respects `height`/`ellipsis` clamps) keeps a stack of lines honest no
 * matter how long any one of them is.
 *
 * @param gap extra leading to leave after the block.
 */
export function drawBlock(
  doc: Doc,
  text: string,
  x: number,
  y: number,
  opts: TextOptions & { gap?: number },
): number {
  const { gap = 0, ...textOptions } = opts;
  doc.text(text ?? "", x, y, textOptions);
  return doc.y + gap;
}

/**
 * Height a stack of lines will occupy at the current font/size — used to
 * reserve room for a block that is drawn later (e.g. the footer of a fixed-size
 * label), so earlier content can stop instead of spilling onto a second page.
 */
export function measureBlock(doc: Doc, lines: string[], width: number, gap = 0): number {
  return lines.reduce((h, line) => h + doc.heightOfString(line, { width }) + gap, 0);
}

/**
 * Join the parts of an address line, dropping the ones the order doesn't have.
 * A draft or a manual order can be missing any single field, and blind
 * templating leaves ", - " artefacts on the printed label.
 */
export function joinParts(parts: Array<string | null | undefined>, separator = ", "): string {
  return parts.map((p) => p?.trim()).filter(Boolean).join(separator);
}

/** "City, State - Pincode", skipping whatever is missing. */
export function cityStateLine(a: {
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
}): string {
  const cityState = joinParts([a.city, a.state]);
  return joinParts([cityState, a.pincode], " - ");
}
