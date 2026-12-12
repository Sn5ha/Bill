export function RulebookView() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <h1 className="text-xl font-bold text-slate-900">Extraction &amp; Validation Architecture</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          LedgerParse strictly separates probabilistic extraction from deterministic accounting verification.
          The extractor reads printed numbers verbatim without silently fixing math errors, and the rule engine
          checks every figure before export.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">01. Deterministic Accounting Rules</h2>
          <ul className="space-y-2 text-sm text-slate-600 list-disc pl-4">
            <li>
              <strong>Required Fields:</strong> <code className="font-mono text-xs">vendor</code>,{" "}
              <code className="font-mono text-xs">date</code>, non-empty{" "}
              <code className="font-mono text-xs">line_items</code>, and{" "}
              <code className="font-mono text-xs">total</code>.
            </li>
            <li>
              <strong>Line-Item Math:</strong> Verifies{" "}
              <code className="font-mono text-xs">qty × unit_price == line_total</code> within{" "}
              <code className="font-mono text-xs">±0.02</code>.
            </li>
            <li>
              <strong>Subtotal &amp; Total Reconciliation:</strong> Optional{" "}
              <code className="font-mono text-xs">tax</code> defaults to{" "}
              <code className="font-mono text-xs">0.00</code> without triggering false errors. Compares{" "}
              <code className="font-mono text-xs">sum(line_items) + tax</code> against printed{" "}
              <code className="font-mono text-xs">total</code> within{" "}
              <code className="font-mono text-xs">±0.02</code>.
            </li>
            <li>
              <strong>Ambiguous Dates &amp; Edge Totals:</strong> Numeric dates like{" "}
              <code className="font-mono text-xs">04/05/2026</code> stay un-normalized and trigger review;
              negative credit memos and zero totals raise review warnings.
            </li>
          </ul>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">02. Quota &amp; Security Controls</h2>
          <ul className="space-y-2 text-sm text-slate-600 list-disc pl-4">
            <li>
              <strong>Digital PDFs First:</strong> Text is extracted locally via{" "}
              <code className="font-mono text-xs">unpdf</code> before calling Gemini, saving vision tokens.
            </li>
            <li>
              <strong>Zero-Retry 429 Circuit Breaker:</strong> Missing keys or HTTP 429 rate limits
              route immediately to the deterministic local parser without retry loops.
            </li>
            <li>
              <strong>Safe In-Memory Uploads:</strong> Files stay in memory buffers capped at 10 MB with
              extension whitelisting and binary header checks (PDF, PNG, JPEG).
            </li>
            <li>
              <strong>Prompt &amp; CSV Safety:</strong> Untrusted document text is fenced inside{" "}
              <code className="font-mono text-xs">&lt;UNTRUSTED_INVOICE_TEXT&gt;</code> tags, errors are
              sanitized, and CSV exports escape leading formula characters.
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}
