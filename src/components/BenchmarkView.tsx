import { AlertTriangle, CheckCircle2, Play, ArrowUpRight } from "lucide-react";
import { useState } from "react";
import type { BenchmarkReport, ExtractionOutput } from "../types/invoice.ts";

interface BenchmarkViewProps {
  onOpenInWorkbench: (output: ExtractionOutput) => void;
}

export function BenchmarkView({ onOpenInWorkbench }: BenchmarkViewProps) {
  const [mode, setMode] = useState<"local" | "auto">("local");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<BenchmarkReport | null>(null);

  async function handleRunBenchmark() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/benchmark", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Benchmark failed.");
      }
      setReport(data as BenchmarkReport);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to execute benchmark.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-4 border border-slate-200 bg-white p-6 rounded-lg sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">15-Sample Evaluation Benchmark</h1>
          <p className="mt-1 text-sm text-slate-600">
            Measures field-level extraction accuracy across 15 invoice layouts and deterministic mismatch detection.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="flex items-center rounded-md border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => setMode("local")}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                mode === "local"
                  ? "bg-white text-slate-900 shadow-xs border border-slate-200"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Local Fallback
            </button>
            <button
              type="button"
              onClick={() => setMode("auto")}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                mode === "auto"
                  ? "bg-white text-slate-900 shadow-xs border border-slate-200"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Auto (Gemini + Fallback)
            </button>
          </div>

          <button
            type="button"
            onClick={handleRunBenchmark}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
          >
            <Play className="h-4 w-4" />
            {loading ? "Running Benchmark..." : "Run 15-Sample Benchmark"}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!report && !loading && (
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center">
          <h2 className="text-base font-semibold text-slate-900">Ready to evaluate 15 invoice &amp; receipt cases</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600">
            Includes B2B SaaS, POS receipts, EUR/GBP VAT formats, missing tax/subtotal edge cases,
            negative credit memos, zero-total receipts, ambiguous dates, malformed lines, and deliberate math mismatches.
          </p>
        </div>
      )}

      {loading && (
        <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-3">
          <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
          <div className="h-10 w-full animate-pulse rounded bg-slate-100" />
          <div className="h-10 w-full animate-pulse rounded bg-slate-100" />
          <div className="h-10 w-full animate-pulse rounded bg-slate-100" />
        </div>
      )}

      {report && !loading && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">Overall Field Accuracy</div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900">
                {report.overall_accuracy_pct.toFixed(1)}%
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Across {report.total_docs * 8} evaluated fields
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">Mismatch &amp; Edge Catch</div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-emerald-700">
                {report.caught_mismatches}/{report.expected_mismatches}
              </div>
              <div className="mt-1 text-xs text-slate-500">Flagged for review accurately</div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">False Positives</div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900">
                {report.false_positives}
              </div>
              <div className="mt-1 text-xs text-slate-500">Clean invoices flagged wrongly</div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">Requested Mode</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-slate-900">
                {report.requested_mode}
              </div>
              <div className="mt-1 text-xs text-slate-500">With 429 circuit breaker</div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">Field-Level Accuracy Breakdown</h2>
            <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
              {Object.entries(report.field_accuracy).map(([field, stat]) => (
                <div key={field} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-medium text-slate-700">{field}</span>
                    <span className="font-mono tabular-nums text-slate-600">
                      {stat.hits}/{stat.total} ({stat.pct.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-sm bg-slate-100">
                    <div
                      className="h-full bg-blue-700 transition-all"
                      style={{ width: `${stat.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-6 py-4">
              <h2 className="text-base font-semibold text-slate-900">Per-Document Results</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <th className="px-4 py-3">ID</th>
                    <th className="px-4 py-3">Document &amp; Layout</th>
                    <th className="px-4 py-3">Engine</th>
                    <th className="px-4 py-3 text-right">Fields Matched</th>
                    <th className="px-4 py-3">Review Status</th>
                    <th className="px-4 py-3 text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {report.rows.map((row) => {
                    const reviewCorrect = row.needs_review === row.expected_needs_review;
                    return (
                      <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="px-4 py-3 font-mono text-xs font-medium text-slate-700">
                          {row.id}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{row.title}</div>
                          <div className="font-mono text-xs text-slate-500">{row.layout_type}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600">
                          {row.extraction_mode}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">
                          {row.fields_matched}/{row.fields_total}
                        </td>
                        <td className="px-4 py-3">
                          <div className="inline-flex items-center gap-1.5 text-xs font-medium">
                            {reviewCorrect ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                            ) : (
                              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                            )}
                            <span className={reviewCorrect ? "text-emerald-800" : "text-amber-800"}>
                              {row.needs_review ? "Needs Review" : "Valid"}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="text-slate-500">
                              Expected: {row.expected_needs_review ? "Review" : "Valid"}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => onOpenInWorkbench(row.output)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            Open
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
