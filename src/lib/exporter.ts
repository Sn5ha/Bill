import type { ExtractionOutput } from "../types/invoice.ts";

function safeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  let text = String(value);
  if (text.length > 0 && ["=", "+", "-", "@", "\t", "\r"].includes(text[0])) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function toCsvRow(cells: unknown[]): string {
  return cells.map(safeCsvCell).join(",");
}

export function exportSummaryCsv(outputs: ExtractionOutput[]): string {
  const header = toCsvRow([
    "vendor",
    "invoice_number",
    "date",
    "currency",
    "subtotal",
    "tax",
    "total",
    "computed_line_items_sum",
    "computed_expected_total",
    "is_valid",
    "needs_review",
    "confidence_level",
    "confidence_score",
    "flag_codes",
    "extraction_mode",
    "source_type",
  ]);

  const rows = outputs.map((out) => {
    const inv = out.invoice;
    const val = out.validation;
    return toCsvRow([
      inv.vendor,
      inv.invoice_number,
      inv.date,
      inv.currency,
      inv.subtotal,
      inv.tax,
      inv.total,
      val.computed_line_items_sum,
      val.computed_expected_total,
      val.is_valid,
      val.needs_review,
      val.confidence_level,
      val.confidence_score,
      val.flags.map((f) => f.code).join(";"),
      out.extraction_mode,
      out.source_type,
    ]);
  });

  return [header, ...rows].join("\n");
}

export function exportLineItemsCsv(outputs: ExtractionOutput[]): string {
  const header = toCsvRow([
    "vendor",
    "invoice_number",
    "date",
    "currency",
    "item_index",
    "description",
    "quantity",
    "unit_price",
    "line_total",
  ]);

  const rows: string[] = [];
  for (const out of outputs) {
    const inv = out.invoice;
    inv.line_items.forEach((item, idx) => {
      rows.push(
        toCsvRow([
          inv.vendor,
          inv.invoice_number,
          inv.date,
          inv.currency,
          idx + 1,
          item.description,
          item.quantity,
          item.unit_price,
          item.line_total,
        ])
      );
    });
  }

  return [header, ...rows].join("\n");
}
