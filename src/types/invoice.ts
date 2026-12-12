import { z } from "zod";

export const LineItemSchema = z.object({
  description: z.string().trim().transform((s) => (s.length > 0 ? s : "Unnamed item")),
  quantity: z.number().nullable().optional().default(1.0),
  unit_price: z.number().nullable().optional().default(null),
  line_total: z.number().nullable().optional().default(null),
});

export type LineItem = z.infer<typeof LineItemSchema>;

const nullableTrimmedString = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((val) => {
    if (val == null) return null;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  });

export const ExtractedInvoiceSchema = z.object({
  vendor: nullableTrimmedString.default(null),
  invoice_number: nullableTrimmedString.default(null),
  date: nullableTrimmedString.default(null),
  currency: nullableTrimmedString.default("USD").transform((val) => val ?? "USD"),
  line_items: z.array(LineItemSchema).default([]),
  subtotal: z.number().nullable().optional().default(null),
  tax: z.number().nullable().optional().default(null),
  total: z.number().nullable().optional().default(null),
});

export type ExtractedInvoice = z.infer<typeof ExtractedInvoiceSchema>;

export type ValidationSeverity = "error" | "warning" | "info";
export type ConfidenceLevel = "HIGH" | "MEDIUM" | "LOW";
export type SourceType = "text" | "pdf_text" | "pdf_vision" | "image_vision";
export type ExtractionMode = "gemini" | "local_fallback";

export interface ValidationFlag {
  code: string;
  severity: ValidationSeverity;
  field: string;
  message: string;
}

export interface ValidationResult {
  is_valid: boolean;
  needs_review: boolean;
  confidence_score: number;
  confidence_level: ConfidenceLevel;
  computed_line_items_sum: number;
  computed_expected_total: number;
  flags: ValidationFlag[];
}

export interface ExtractionOutput {
  invoice: ExtractedInvoice;
  validation: ValidationResult;
  source_type: SourceType;
  extraction_mode: ExtractionMode;
  warnings: string[];
  raw_text_preview: string | null;
  document_name?: string;
}

export interface SampleDocument {
  id: string;
  title: string;
  layout_type: string;
  raw_text: string;
  expected_invoice: ExtractedInvoice;
  expected_needs_review: boolean;
}

export interface BenchmarkRow {
  id: string;
  title: string;
  layout_type: string;
  extraction_mode: ExtractionMode;
  fields_matched: number;
  fields_total: number;
  field_results: Record<string, boolean>;
  needs_review: boolean;
  expected_needs_review: boolean;
  output: ExtractionOutput;
}

export interface BenchmarkReport {
  requested_mode: "auto" | "local" | "gemini";
  total_docs: number;
  overall_accuracy_pct: number;
  field_accuracy: Record<string, { hits: number; total: number; pct: number }>;
  caught_mismatches: number;
  expected_mismatches: number;
  false_positives: number;
  rows: BenchmarkRow[];
}
