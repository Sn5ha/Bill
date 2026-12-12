import type { ExtractedInvoice, LineItem } from "../types/invoice.ts";

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatValidIso(year: number, month: number, day: number): string | null {
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  ) {
    return `${year}-${pad2(month)}-${pad2(day)}`;
  }
  return null;
}

export function detectCurrency(text: string): string {
  if (text.includes("€") || /\bEUR\b/i.test(text)) return "EUR";
  if (text.includes("£") || /\bGBP\b/i.test(text)) return "GBP";
  if (text.includes("₹") || /\bINR\b/i.test(text)) return "INR";
  if (/\bCAD\b/i.test(text)) return "CAD";
  return "USD";
}

export function parseMoney(token: string): number | null {
  let cleaned = token.trim();
  let negative = false;
  if (cleaned.startsWith("(") && cleaned.endsWith(")")) {
    negative = true;
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (cleaned.startsWith("-")) {
    negative = true;
    cleaned = cleaned.slice(1).trim();
  }
  cleaned = cleaned.replace(/[$€£₹,\s]/g, "");
  if (cleaned.startsWith("-")) {
    negative = true;
    cleaned = cleaned.slice(1);
  }
  if (!cleaned) return null;
  const val = Number(cleaned);
  if (Number.isNaN(val)) return null;
  return negative && val !== 0 ? -val : val;
}

export function normalizeDateToken(rawDate: string): string {
  const s = rawDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // Month DD, YYYY (e.g. June 14, 2026)
  const mdyText = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),\s*(\d{4})$/);
  if (mdyText) {
    const month = MONTHS[mdyText[1].toLowerCase()];
    if (month) {
      return formatValidIso(Number(mdyText[3]), month, Number(mdyText[2])) ?? s;
    }
  }

  // DD Mon YYYY (e.g. 22 Jul 2026)
  const dmyText = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/);
  if (dmyText) {
    const month = MONTHS[dmyText[2].toLowerCase()];
    if (month) {
      return formatValidIso(Number(dmyText[3]), month, Number(dmyText[1])) ?? s;
    }
  }

  // MM/DD/YYYY or DD/MM/YYYY — normalize ONLY if unambiguous (one part > 12)
  const slashMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    const year = Number(slashMatch[3]);
    if (p1 <= 12 && p2 > 12) {
      return formatValidIso(year, p1, p2) ?? s;
    }
    if (p1 > 12 && p2 <= 12) {
      return formatValidIso(year, p2, p1) ?? s;
    }
    return s; // Ambiguous numeric date preserved as printed
  }

  // DD.MM.YYYY
  const dotMatch = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (dotMatch) {
    const p1 = Number(dotMatch[1]);
    const p2 = Number(dotMatch[2]);
    const year = Number(dotMatch[3]);
    if (p1 > 12 && p2 <= 12) {
      return formatValidIso(year, p2, p1) ?? s;
    }
    return s;
  }

  return s;
}

function extractDate(text: string): string | null {
  const patterns = [
    /(?:date|issued|invoice\s*date)\s*[:#-]?\s*(\d{4}-\d{2}-\d{2})/i,
    /(?:date|issued|invoice\s*date)\s*[:#-]?\s*([A-Za-z]{3,9}\s+\d{1,2},\s+\d{4})/i,
    /(?:date|issued|invoice\s*date)\s*[:#-]?\s*(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/i,
    /(?:date|issued|invoice\s*date)\s*[:#-]?\s*(\d{1,2}[/.-]\d{1,2}[/.-]\d{4})/i,
    /\b(\d{4}-\d{2}-\d{2})\b/,
    /\b([A-Za-z]{3,9}\s+\d{1,2},\s+\d{4})\b/,
    /\b(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})\b/,
    /\b(\d{1,2}[/.-]\d{1,2}[/.-]\d{4})\b/,
  ];
  for (const pattern of patterns) {
    const m = text.match(pattern);
    if (m?.[1]) return normalizeDateToken(m[1]);
  }
  return null;
}

function extractVendor(lines: string[]): string | null {
  const skipRe =
    /^(tax\s+invoice|invoice|receipt|credit\s+memo|warranty\s+receipt|bill\s+to|ship\s+to|date|issued|invoice\s*(?:#|no|number)|currency|page\s+\d+|[-=_*#]{3,}|###)/i;
  for (const raw of lines.slice(0, 8)) {
    const cleaned = raw.trim();
    if (cleaned.length < 2) continue;
    if (cleaned.toLowerCase().startsWith("vendor:")) {
      const val = cleaned.slice(7).trim();
      return val || null;
    }
    if (skipRe.test(cleaned)) continue;
    if (/^\d+[/.-]\d+/.test(cleaned) || cleaned.includes("@")) continue;
    if (/[$€£₹]\s*-?\d+|\d+\.\d{2}$/.test(cleaned)) continue;
    if (/[A-Za-z]/.test(cleaned)) return cleaned;
  }
  return null;
}

function extractInvoiceNumber(text: string): string | null {
  const patterns = [
    /(?:invoice|receipt|credit\s*memo|order)\s*(?:#|no\.?|number|id)\s*[:#]?\s*([A-Z0-9][A-Z0-9\-/]{2,})/i,
    /\b(?:inv|rcpt|cm)[-#]([A-Z0-9\-]{2,})\b/i,
  ];
  for (const pattern of patterns) {
    const m = text.match(pattern);
    if (m?.[1]) return m[1].trim();
  }
  return null;
}

function extractSummaryAmount(lines: string[], labelRegex: RegExp): number | null {
  const moneyGlobalRe = /(\(?-?\s*[$€£₹]?\s*(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}\)?)/g;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i];
    if (labelRegex.test(line)) {
      const matches = line.match(moneyGlobalRe);
      if (matches && matches.length > 0) {
        return parseMoney(matches[matches.length - 1]);
      }
    }
  }
  return null;
}

/**
 * Deterministic regex/heuristic parser used when GEMINI_API_KEY is missing
 * or rate-limited (HTTP 429). Never silently fixes arithmetic errors.
 */
export function parseInvoiceTextLocally(rawText: string): {
  invoice: ExtractedInvoice;
  warnings: string[];
} {
  const warnings: string[] = [];
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const vendor = extractVendor(lines);
  const invoice_number = extractInvoiceNumber(rawText);
  const date = extractDate(rawText);
  const currency = detectCurrency(rawText);

  const subtotal = extractSummaryAmount(lines, /\bsub\s*-?\s*total\b/i);
  const tax = extractSummaryAmount(lines, /\b(?:sales\s+tax|tax|vat|gst|hst)\b/i);
  const total = extractSummaryAmount(
    lines,
    /\b(?:grand\s+total|total\s+due|amount\s+due|balance\s+due|(?<!sub-?)\btotal)\b/i
  );

  const nonItemRe =
    /^(?:invoice|receipt|credit\s*memo|vendor|bill\s+to|ship\s+to|date|issued|currency|sub\s*-?\s*total|sales\s+tax|tax|vat|gst|hst|grand\s+total|total|amount\s+due|balance\s+due|payment|thank\s+you|description\b|item\b|qty\b|address|tel:|phone)/i;
  const moneyToken = String.raw`(\(?-?\s*[$€£₹]?\s*(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}\)?)`;

  const pipeRe = new RegExp(
    String.raw`^(.+?)\s*\|\s*(\d+(?:\.\d+)?)\s*\|\s*${moneyToken}\s*\|\s*${moneyToken}$`
  );
  const multRe = new RegExp(
    String.raw`^(.+?)\s+(\d+(?:\.\d+)?)\s*[xX@]\s*${moneyToken}\s*=?\s*${moneyToken}$`
  );
  const threeNumRe = new RegExp(
    String.raw`^(.+?)\s+(\d+(?:\.\d+)?)\s+${moneyToken}\s+${moneyToken}$`
  );
  const singleAmtRe = new RegExp(String.raw`^(.+?)\s+${moneyToken}$`);

  const line_items: LineItem[] = [];
  for (const line of lines) {
    if (/^[-=_*#.\s]{3,}$/.test(line)) continue;
    if (nonItemRe.test(line)) continue;
    if (vendor && line === vendor) continue;

    const mPipe = line.match(pipeRe);
    if (mPipe) {
      line_items.push({
        description: mPipe[1].trim(),
        quantity: Number(mPipe[2]),
        unit_price: parseMoney(mPipe[3]),
        line_total: parseMoney(mPipe[4]),
      });
      continue;
    }

    const mMult = line.match(multRe);
    if (mMult) {
      line_items.push({
        description: mMult[1].trim(),
        quantity: Number(mMult[2]),
        unit_price: parseMoney(mMult[3]),
        line_total: parseMoney(mMult[4]),
      });
      continue;
    }

    const mThree = line.match(threeNumRe);
    if (mThree) {
      line_items.push({
        description: mThree[1].trim(),
        quantity: Number(mThree[2]),
        unit_price: parseMoney(mThree[3]),
        line_total: parseMoney(mThree[4]),
      });
      continue;
    }

    const mSingle = line.match(singleAmtRe);
    if (mSingle) {
      const desc = mSingle[1].replace(/[-|:\s]+$/, "").trim();
      const ltot = parseMoney(mSingle[2]);
      if (desc && !nonItemRe.test(desc)) {
        line_items.push({
          description: desc,
          quantity: 1.0,
          unit_price: ltot,
          line_total: ltot,
        });
        continue;
      }
    }

    if (/\?\?|N\/A|DAMAGED|GARBLED/i.test(line)) {
      warnings.push(`Skipped malformed line: ${line.slice(0, 80)}`);
    }
  }

  return {
    invoice: {
      vendor,
      invoice_number,
      date,
      currency,
      line_items,
      subtotal,
      tax,
      total,
    },
    warnings,
  };
}
