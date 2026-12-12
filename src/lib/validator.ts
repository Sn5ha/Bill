import type {
  ConfidenceLevel,
  ExtractedInvoice,
  ValidationFlag,
  ValidationResult,
} from "../types/invoice.ts";

export const MATH_TOLERANCE = 0.02;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [yStr, mStr, dStr] = value.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Deterministic accounting and schema validation for an ExtractedInvoice.
 * - Required fields: vendor, date (valid YYYY-MM-DD), non-empty line_items, total.
 * - Missing tax is treated as 0.0 without creating a missing-field error.
 * - Missing subtotal is optional; when present, checked against line_items sum (±0.02).
 * - (sum(line_items) + effective_tax) checked against printed total (±0.02).
 */
export function validateInvoice(invoice: ExtractedInvoice): ValidationResult {
  const flags: ValidationFlag[] = [];

  if (!invoice.vendor || !invoice.vendor.trim()) {
    flags.push({
      code: "MISSING_VENDOR",
      severity: "error",
      field: "vendor",
      message: "Vendor name is missing.",
    });
  }

  if (!invoice.date || !invoice.date.trim()) {
    flags.push({
      code: "MISSING_DATE",
      severity: "error",
      field: "date",
      message: "Invoice date is missing.",
    });
  } else if (!isValidIsoDate(invoice.date.trim())) {
    flags.push({
      code: "INVALID_DATE_FORMAT",
      severity: "error",
      field: "date",
      message: `Date '${invoice.date}' is not an unambiguous valid YYYY-MM-DD date.`,
    });
  }

  if (!invoice.line_items || invoice.line_items.length === 0) {
    flags.push({
      code: "MISSING_LINE_ITEMS",
      severity: "error",
      field: "line_items",
      message: "No line items were extracted.",
    });
  }

  if (invoice.total === null || invoice.total === undefined || Number.isNaN(invoice.total)) {
    flags.push({
      code: "MISSING_TOTAL",
      severity: "error",
      field: "total",
      message: "Printed total amount is missing.",
    });
  }

  let computedLineSum = 0;
  invoice.line_items.forEach((item, idx) => {
    const qty = item.quantity ?? 1.0;
    const hasQty = item.quantity !== null && item.quantity !== undefined;
    const hasUnit = item.unit_price !== null && item.unit_price !== undefined;
    const hasLineTotal = item.line_total !== null && item.line_total !== undefined;

    if (hasQty && hasUnit && hasLineTotal) {
      const expectedLine = round2(qty * (item.unit_price as number));
      const printedLine = item.line_total as number;
      if (Math.abs(expectedLine - printedLine) > MATH_TOLERANCE) {
        flags.push({
          code: "LINE_ITEM_MATH_MISMATCH",
          severity: "error",
          field: `line_items[${idx}]`,
          message: `Line ${idx + 1} ('${item.description}'): ${qty} x ${(item.unit_price as number).toFixed(2)} = ${expectedLine.toFixed(2)}, but printed line_total is ${printedLine.toFixed(2)}.`,
        });
      }
      computedLineSum += printedLine;
    } else if (hasLineTotal) {
      computedLineSum += item.line_total as number;
    } else if (hasUnit) {
      computedLineSum += round2(qty * (item.unit_price as number));
    } else {
      flags.push({
        code: "LINE_ITEM_MISSING_AMOUNT",
        severity: "warning",
        field: `line_items[${idx}]`,
        message: `Line ${idx + 1} ('${item.description}') has no unit_price or line_total.`,
      });
    }
  });

  computedLineSum = round2(computedLineSum);
  const effectiveTax = invoice.tax !== null && invoice.tax !== undefined ? round2(invoice.tax) : 0.0;
  const computedExpectedTotal = round2(computedLineSum + effectiveTax);

  if (
    invoice.subtotal !== null &&
    invoice.subtotal !== undefined &&
    invoice.line_items.length > 0 &&
    Math.abs(computedLineSum - invoice.subtotal) > MATH_TOLERANCE
  ) {
    flags.push({
      code: "SUBTOTAL_MISMATCH",
      severity: "error",
      field: "subtotal",
      message: `Line items sum to ${computedLineSum.toFixed(2)}, which differs from printed subtotal ${invoice.subtotal.toFixed(2)}.`,
    });
  }

  if (invoice.total !== null && invoice.total !== undefined) {
    if (
      invoice.line_items.length > 0 &&
      Math.abs(computedExpectedTotal - invoice.total) > MATH_TOLERANCE
    ) {
      flags.push({
        code: "TOTAL_MISMATCH",
        severity: "error",
        field: "total",
        message: `Line items (${computedLineSum.toFixed(2)}) + tax (${effectiveTax.toFixed(2)}) = ${computedExpectedTotal.toFixed(2)}, but printed total is ${invoice.total.toFixed(2)}.`,
      });
    } else if (
      invoice.line_items.length === 0 &&
      invoice.subtotal !== null &&
      invoice.subtotal !== undefined &&
      Math.abs(round2(invoice.subtotal + effectiveTax) - invoice.total) > MATH_TOLERANCE
    ) {
      flags.push({
        code: "SUBTOTAL_TAX_TOTAL_MISMATCH",
        severity: "error",
        field: "total",
        message: `Subtotal (${invoice.subtotal.toFixed(2)}) + tax (${effectiveTax.toFixed(2)}) does not equal printed total (${invoice.total.toFixed(2)}).`,
      });
    }

    if (invoice.total < 0) {
      flags.push({
        code: "NEGATIVE_TOTAL",
        severity: "warning",
        field: "total",
        message: `Total is negative (${invoice.total.toFixed(2)}); verify credit memo or refund.`,
      });
    } else if (Math.abs(invoice.total) <= 1e-9) {
      flags.push({
        code: "ZERO_TOTAL",
        severity: "warning",
        field: "total",
        message: "Total is 0.00; verify promotional, warranty, or voided receipt.",
      });
    }
  }

  const errorCount = flags.filter((f) => f.severity === "error").length;
  const warningCount = flags.filter((f) => f.severity === "warning").length;

  const score = Math.max(0, Math.min(1, round2(1.0 - errorCount * 0.25 - warningCount * 0.1)));

  let confidenceLevel: ConfidenceLevel = "LOW";
  if (errorCount === 0 && score >= 0.85) {
    confidenceLevel = "HIGH";
  } else if (score >= 0.55) {
    confidenceLevel = "MEDIUM";
  }

  const isValid = errorCount === 0;
  const needsReview = errorCount > 0 || warningCount > 0;

  return {
    is_valid: isValid,
    needs_review: needsReview,
    confidence_score: score,
    confidence_level: confidenceLevel,
    computed_line_items_sum: computedLineSum,
    computed_expected_total: computedExpectedTotal,
    flags,
  };
}
