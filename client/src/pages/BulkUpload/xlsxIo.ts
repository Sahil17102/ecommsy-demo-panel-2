import * as XLSX from "xlsx";

export const ORDERS_SHEET = "Orders";

export interface ReadSheetResult {
  header: string[];
  rows: Array<Record<string, string>>;
}

export async function readOrdersFromFile(file: File): Promise<ReadSheetResult> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  const name = wb.SheetNames.includes(ORDERS_SHEET) ? ORDERS_SHEET : wb.SheetNames[0];
  if (!name) throw new Error("Workbook has no sheets");
  const sheet = wb.Sheets[name];
  const matrix: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: false });
  if (matrix.length < 1) throw new Error(`Sheet "${name}" is empty`);
  const [headerRow, ...data] = matrix;
  const header = headerRow.map((h) => String(h ?? "").trim().replace(/\s*\*$/, ""));
  const rows = data
    .map((cells) => {
      const raw: Record<string, string> = {};
      header.forEach((h, i) => { raw[h] = String(cells[i] ?? "").trim(); });
      return raw;
    })
    .filter((r) => Object.values(r).some((v) => v.length > 0));
  return { header, rows };
}

/** One Orders sheet only; pickup warehouse and courier are selected in-app. */
export function buildTemplateWorkbook(columns: readonly string[], required: readonly string[]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const requiredSet = new Set(required);
  const headers = columns.map((column) => requiredSet.has(column) ? `${column} *` : column);
  const orderMatrix: string[][] = [headers, columns.map(() => "")];
  const ordersSheet = XLSX.utils.aoa_to_sheet(orderMatrix);
  ordersSheet["!cols"] = columns.map((c) => ({ wch: Math.max(12, c.length + 4) }));
  XLSX.utils.book_append_sheet(wb, ordersSheet, ORDERS_SHEET);
  return wb;
}

export function downloadWorkbook(wb: XLSX.WorkBook, fileName: string): void {
  XLSX.writeFile(wb, fileName, { bookType: "xlsx", compression: true });
}
