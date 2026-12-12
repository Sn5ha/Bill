import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Info,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { type ChangeEvent, useEffect, useMemo, useState } from "react";
import { BenchmarkView } from "./components/BenchmarkView.tsx";
import { RulebookView } from "./components/RulebookView.tsx";
import { exportLineItemsCsv, exportSummaryCsv } from "./lib/exporter.ts";
import { parseInvoiceTextLocally } from "./lib/localParser.ts";
import { SAMPLE_DOCUMENTS } from "./lib/sampleData.ts";
import { validateInvoice } from "./lib/validator.ts";
import type { ExtractedInvoice, ExtractionOutput, LineItem } from "./types/invoice.ts";

type ActiveTab = "extractor" | "benchmark" | "rulebook";
type InputSource = "sample" | "upload" | "paste";

function createInitialOutput(): ExtractionOutput {
  const sample = SAMPLE_DOCUMENTS[0];
  const parsed = parseInvoiceTextLocally(sample.raw_text);
  return {
    invoice: parsed.invoice,
    validation: validateInvoice(parsed.invoice),
    source_type: "text",
    extraction_mode: "local_fallback",
    warnings: parsed.warnings,
    raw_text_preview: sample.raw_text,
    document_name: `${sample.id} — ${sample.title}`,
  };
}

function triggerCsvDownload(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function formatNumInput(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "";
  return String(val);
}

function parseOptionalNumber(raw: string): { value: number | null; invalid: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: null, invalid: false };
  const parsed = Number(trimmed.replace(/,/g, ""));
  if (Number.isNaN(parsed)) return { value: null, invalid: true };
  return { value: parsed, invalid: false };
}

async function fetchWithRetry(input: RequestInfo | URL, init: RequestInit): Promise<Response> {
  try {
    return await fetch(input, { ...init, credentials: "same-origin" });
  } catch (firstErr) {
    await new Promise((resolve) => setTimeout(resolve, 900));
    try {
      return await fetch(input, { ...init, credentials: "same-origin" });
    } catch {
      throw firstErr;
    }
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("extractor");
  const [inputSource, setInputSource] = useState<InputSource>("sample");
  const [useGemini, setUseGemini] = useState<boolean>(true);
  const [selectedSampleId, setSelectedSampleId] = useState<string>(SAMPLE_DOCUMENTS[0].id);
  const [pastedText, setPastedText] = useState<string>(SAMPLE_DOCUMENTS[8].raw_text);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  const [loading, setLoading] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [currentOutput, setCurrentOutput] = useState<ExtractionOutput>(createInitialOutput);
  const [vendor, setVendor] = useState<string>(currentOutput.invoice.vendor ?? "");
  const [invoiceNumber, setInvoiceNumber] = useState<string>(
    currentOutput.invoice.invoice_number ?? ""
  );
  const [dateStr, setDateStr] = useState<string>(currentOutput.invoice.date ?? "");
  const [currency, setCurrency] = useState<string>(currentOutput.invoice.currency ?? "USD");
  const [subtotalStr, setSubtotalStr] = useState<string>(
    formatNumInput(currentOutput.invoice.subtotal)
  );
  const [taxStr, setTaxStr] = useState<string>(formatNumInput(currentOutput.invoice.tax));
  const [totalStr, setTotalStr] = useState<string>(formatNumInput(currentOutput.invoice.total));
  const [lineItems, setLineItems] = useState<LineItem[]>(currentOutput.invoice.line_items);

  const [batchQueue, setBatchQueue] = useState<ExtractionOutput[]>([]);

  useEffect(() => {
    return () => {
      if (previewImageUrl) URL.revokeObjectURL(previewImageUrl);
    };
  }, [previewImageUrl]);

  function loadOutputIntoEditor(out: ExtractionOutput, imageUrl: string | null = null) {
    if (previewImageUrl && previewImageUrl !== imageUrl) {
      URL.revokeObjectURL(previewImageUrl);
    }
    setPreviewImageUrl(imageUrl);
    setCurrentOutput(out);
    setVendor(out.invoice.vendor ?? "");
    setInvoiceNumber(out.invoice.invoice_number ?? "");
    setDateStr(out.invoice.date ?? "");
    setCurrency(out.invoice.currency ?? "USD");
    setSubtotalStr(formatNumInput(out.invoice.subtotal));
    setTaxStr(formatNumInput(out.invoice.tax));
    setTotalStr(formatNumInput(out.invoice.total));
    setLineItems(out.invoice.line_items.map((item) => ({ ...item })));
  }

  const subParsed = parseOptionalNumber(subtotalStr);
  const taxParsed = parseOptionalNumber(taxStr);
  const totParsed = parseOptionalNumber(totalStr);

  const numberErrors = useMemo(() => {
    const errs: string[] = [];
    if (subParsed.invalid) errs.push("Subtotal must be a valid number or blank.");
    if (taxParsed.invalid) errs.push("Tax must be a valid number or blank.");
    if (totParsed.invalid) errs.push("Total must be a valid number or blank.");
    return errs;
  }, [subParsed.invalid, taxParsed.invalid, totParsed.invalid]);

  const liveInvoice: ExtractedInvoice = useMemo(
    () => ({
      vendor: vendor.trim() || null,
      invoice_number: invoiceNumber.trim() || null,
      date: dateStr.trim() || null,
      currency: currency.trim() || "USD",
      line_items: lineItems,
      subtotal: subParsed.value,
      tax: taxParsed.value,
      total: totParsed.value,
    }),
    [vendor, invoiceNumber, dateStr, currency, lineItems, subParsed.value, taxParsed.value, totParsed.value]
  );

  const liveValidation = useMemo(() => validateInvoice(liveInvoice), [liveInvoice]);

  const liveOutput: ExtractionOutput = useMemo(
    () => ({
      ...currentOutput,
      invoice: liveInvoice,
      validation: liveValidation,
    }),
    [currentOutput, liveInvoice, liveValidation]
  );

  async function handleExtractSample() {
    const sample = SAMPLE_DOCUMENTS.find((s) => s.id === selectedSampleId);
    if (!sample) return;
    setLoading(true);
    setActionError(null);
    try {
      const res = await fetchWithRetry("/api/extract-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: sample.raw_text,
          useGemini,
          name: `${sample.id} — ${sample.title}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Extraction failed.");
      loadOutputIntoEditor(data as ExtractionOutput, null);
    } catch {
      const parsed = parseInvoiceTextLocally(sample.raw_text);
      loadOutputIntoEditor(
        {
          invoice: parsed.invoice,
          validation: validateInvoice(parsed.invoice),
          source_type: "text",
          extraction_mode: "local_fallback",
          warnings: [
            "Extraction server temporarily unreachable; processed with deterministic local parser.",
            ...parsed.warnings,
          ],
          raw_text_preview: sample.raw_text,
          document_name: `${sample.id} — ${sample.title}`,
        },
        null
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleExtractPasted() {
    if (!pastedText.trim()) {
      setActionError("Please paste invoice or receipt text before extracting.");
      return;
    }
    setLoading(true);
    setActionError(null);
    try {
      const res = await fetchWithRetry("/api/extract-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: pastedText,
          useGemini,
          name: "Pasted Document",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Extraction failed.");
      loadOutputIntoEditor(data as ExtractionOutput, null);
    } catch {
      const parsed = parseInvoiceTextLocally(pastedText);
      loadOutputIntoEditor(
        {
          invoice: parsed.invoice,
          validation: validateInvoice(parsed.invoice),
          source_type: "text",
          extraction_mode: "local_fallback",
          warnings: [
            "Extraction server temporarily unreachable; processed with deterministic local parser.",
            ...parsed.warnings,
          ],
          raw_text_preview: pastedText,
          document_name: "Pasted Document",
        },
        null
      );
    } finally {
      setLoading(false);
    }
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setActionError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setActionError("File exceeds the 10 MB safety limit.");
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  }

  async function handleExtractFile() {
    if (!selectedFile) {
      setActionError("Choose a PDF, PNG, JPG, or JPEG file first.");
      return;
    }
    setLoading(true);
    setActionError(null);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      formData.append("useGemini", String(useGemini));

      const res = await fetchWithRetry("/api/extract-file", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "File extraction failed.");

      const out = data as ExtractionOutput;
      const imgUrl =
        out.source_type === "image_vision" ? URL.createObjectURL(selectedFile) : null;
      loadOutputIntoEditor(out, imgUrl);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "File extraction failed.");
    } finally {
      setLoading(false);
    }
  }

  function updateLineItem(idx: number, patch: Partial<LineItem>) {
    setLineItems((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  }

  function addLineItem() {
    setLineItems((prev) => [
      ...prev,
      { description: "New Line Item", quantity: 1, unit_price: 0, line_total: 0 },
    ]);
  }

  function removeLineItem(idx: number) {
    setLineItems((prev) => prev.filter((_, i) => i !== idx));
  }

  const exportTargets = batchQueue.length > 0 ? batchQueue : [liveOutput];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-6 py-3.5">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab("extractor");
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            LedgerParse
          </a>

          <nav className="flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab("extractor")}
              className={`border-b-2 py-1 whitespace-nowrap shrink-0 transition-colors ${
                activeTab === "extractor"
                  ? "border-blue-700 text-slate-900"
                  : "border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              Extractor
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("benchmark")}
              className={`border-b-2 py-1 whitespace-nowrap shrink-0 transition-colors ${
                activeTab === "benchmark"
                  ? "border-blue-700 text-slate-900"
                  : "border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              Benchmark
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("rulebook")}
              className={`border-b-2 py-1 whitespace-nowrap shrink-0 transition-colors ${
                activeTab === "rulebook"
                  ? "border-blue-700 text-slate-900"
                  : "border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              Rulebook
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => triggerCsvDownload("invoice_summary.csv", exportSummaryCsv(exportTargets))}
              className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0 transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              Export Summary CSV
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-6 py-6">
        {activeTab === "benchmark" && (
          <BenchmarkView
            onOpenInWorkbench={(out) => {
              loadOutputIntoEditor(out, null);
              setActiveTab("extractor");
            }}
          />
        )}

        {activeTab === "rulebook" && <RulebookView />}

        {activeTab === "extractor" && (
          <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
            {/* Sidebar Controls (272px on desktop) */}
            <aside className="w-full shrink-0 space-y-5 rounded-lg border border-slate-200 bg-white p-5 lg:w-[272px]">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Ingestion Source</h2>
                <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-md border border-slate-200 bg-slate-50 p-1">
                  <button
                    type="button"
                    onClick={() => setInputSource("sample")}
                    className={`rounded py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      inputSource === "sample"
                        ? "bg-white text-slate-900 shadow-xs border border-slate-200"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Samples
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputSource("upload")}
                    className={`rounded py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      inputSource === "upload"
                        ? "bg-white text-slate-900 shadow-xs border border-slate-200"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Upload
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputSource("paste")}
                    className={`rounded py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      inputSource === "paste"
                        ? "bg-white text-slate-900 shadow-xs border border-slate-200"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Paste
                  </button>
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useGemini}
                  onChange={(e) => setUseGemini(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                />
                <span>
                  Use Gemini 4 Flash
                  <span className="block text-slate-500">
                    Auto-falls back locally if offline or HTTP 429
                  </span>
                </span>
              </label>

              {inputSource === "sample" && (
                <div className="space-y-3 border-t border-slate-200 pt-4">
                  <label className="block text-xs font-medium text-slate-700" htmlFor="sample-select">
                    Choose Test Case (15 Layouts)
                  </label>
                  <select
                    id="sample-select"
                    value={selectedSampleId}
                    onChange={(e) => setSelectedSampleId(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                  >
                    {SAMPLE_DOCUMENTS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.id}: {s.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleExtractSample}
                    disabled={loading}
                    className="w-full rounded-md bg-blue-700 px-3 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 transition-colors"
                  >
                    {loading ? "Extracting..." : "Extract Selected Sample"}
                  </button>
                </div>
              )}

              {inputSource === "upload" && (
                <div className="space-y-3 border-t border-slate-200 pt-4">
                  <label className="block text-xs font-medium text-slate-700" htmlFor="file-upload">
                    PDF, PNG, JPG, JPEG (max 10 MB)
                  </label>
                  <label
                    htmlFor="file-upload"
                    className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-5 text-center hover:border-blue-600 transition-colors"
                  >
                    <Upload className="h-5 w-5 text-slate-500" />
                    <span className="text-xs font-medium text-slate-700">
                      {selectedFile ? selectedFile.name : "Select document file"}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Digital PDFs parse text locally first
                    </span>
                    <input
                      id="file-upload"
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg"
                      onChange={handleFileChange}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleExtractFile}
                    disabled={loading || !selectedFile}
                    className="w-full rounded-md bg-blue-700 px-3 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 transition-colors"
                  >
                    {loading ? "Extracting..." : "Extract Uploaded File"}
                  </button>
                </div>
              )}

              {inputSource === "paste" && (
                <div className="space-y-3 border-t border-slate-200 pt-4">
                  <label className="block text-xs font-medium text-slate-700" htmlFor="paste-area">
                    Raw Invoice / Receipt Text
                  </label>
                  <textarea
                    id="paste-area"
                    rows={8}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    placeholder="Paste invoice or receipt lines..."
                    className="w-full rounded-md border border-slate-300 bg-white p-2.5 font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleExtractPasted}
                    disabled={loading}
                    className="w-full rounded-md bg-blue-700 px-3 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 transition-colors"
                  >
                    {loading ? "Extracting..." : "Extract Pasted Text"}
                  </button>
                </div>
              )}

              <div className="space-y-2.5 border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900">Batch CSV Queue</span>
                  <span className="font-mono tabular-nums text-slate-600">
                    {batchQueue.length} queued
                  </span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setBatchQueue((prev) => [...prev, liveOutput])}
                    className="flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    Add to Batch
                  </button>
                  {batchQueue.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setBatchQueue([])}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </aside>

            {/* Main 2-Column Side-by-Side Workspace */}
            <div className="flex-1 min-w-0 space-y-4">
              {actionError && (
                <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{actionError}</span>
                </div>
              )}

              {currentOutput.warnings.map((warning, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900"
                >
                  <Info className="h-4 w-4 shrink-0 text-amber-700" />
                  <span>{warning}</span>
                </div>
              ))}

              <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-stretch">
                {/* Left Column: Original Document */}
                <section className="flex min-w-0 flex-col rounded-lg border border-slate-200 bg-white xl:col-span-5">
                  <div className="border-b border-slate-200 px-5 py-4">
                    <h2 className="text-sm font-semibold text-slate-900">Original Document</h2>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      <span className="font-mono">{currentOutput.source_type}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{currentOutput.extraction_mode}</span>
                      {currentOutput.document_name && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[220px]">{currentOutput.document_name}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex-1 p-5">
                    {previewImageUrl ? (
                      <img
                        src={previewImageUrl}
                        alt="Uploaded invoice preview"
                        className="max-h-[540px] w-full rounded border border-slate-200 object-contain bg-slate-50"
                      />
                    ) : currentOutput.raw_text_preview ? (
                      <pre className="h-full max-h-[540px] overflow-auto whitespace-pre-wrap rounded border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800">
                        {currentOutput.raw_text_preview}
                      </pre>
                    ) : (
                      <div className="flex h-64 flex-col items-center justify-center gap-2 rounded border border-dashed border-slate-200 bg-slate-50 text-center px-4">
                        <FileText className="h-6 w-6 text-slate-400" />
                        <p className="text-xs text-slate-600">
                          Scanned PDF processed via vision path. Review extracted fields on the right.
                        </p>
                      </div>
                    )}
                  </div>
                </section>

                {/* Right Column: Editable Extraction & Live Re-Validation */}
                <section className="flex min-w-0 flex-col rounded-lg border border-slate-200 bg-white xl:col-span-7">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Editable Fields &amp; Live Re-Validation
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Edits recalculate deterministic checks instantly.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-medium">
                      {liveValidation.is_valid && !liveValidation.needs_review ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700">
                          <CheckCircle2 className="h-4 w-4" />
                          Valid
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-red-700">
                          <AlertTriangle className="h-4 w-4" />
                          Needs Review
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex-1 space-y-5 p-5">
                    {/* Header Fields */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-600">Vendor</label>
                        <input
                          type="text"
                          value={vendor}
                          onChange={(e) => setVendor(e.target.value)}
                          placeholder="Missing vendor"
                          className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Invoice Number
                        </label>
                        <input
                          type="text"
                          value={invoiceNumber}
                          onChange={(e) => setInvoiceNumber(e.target.value)}
                          placeholder="Optional"
                          className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Date (YYYY-MM-DD)
                        </label>
                        <input
                          type="text"
                          value={dateStr}
                          onChange={(e) => setDateStr(e.target.value)}
                          placeholder="YYYY-MM-DD"
                          className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">Currency</label>
                        <input
                          type="text"
                          value={currency}
                          onChange={(e) => setCurrency(e.target.value)}
                          className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Subtotal (optional)
                        </label>
                        <input
                          type="text"
                          value={subtotalStr}
                          onChange={(e) => setSubtotalStr(e.target.value)}
                          placeholder="Blank if omitted"
                          className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Tax (optional)
                        </label>
                        <input
                          type="text"
                          value={taxStr}
                          onChange={(e) => setTaxStr(e.target.value)}
                          placeholder="0.00 if omitted"
                          className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">Printed Total</label>
                        <input
                          type="text"
                          value={totalStr}
                          onChange={(e) => setTotalStr(e.target.value)}
                          placeholder="Required"
                          className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none"
                        />
                      </div>
                    </div>

                    {numberErrors.map((err, i) => (
                      <div key={i} className="text-xs font-medium text-red-700">
                        {err}
                      </div>
                    ))}

                    {/* Editable Line Items Table */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700">
                          Line Items ({lineItems.length})
                        </span>
                        <button
                          type="button"
                          onClick={addLineItem}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add Item
                        </button>
                      </div>

                      <div className="overflow-x-auto rounded border border-slate-200">
                        <table className="w-full min-w-[500px] border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                              <th className="px-3 py-2 font-medium">Description</th>
                              <th className="w-16 px-2 py-2 font-medium text-right">Qty</th>
                              <th className="w-24 px-2 py-2 font-medium text-right">Unit Price</th>
                              <th className="w-24 px-2 py-2 font-medium text-right">Line Total</th>
                              <th className="w-10 px-2 py-2" />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {lineItems.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                                  No line items extracted. Click &ldquo;Add Item&rdquo; to enter one manually.
                                </td>
                              </tr>
                            ) : (
                              lineItems.map((item, idx) => (
                                <tr key={idx}>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="text"
                                      value={item.description}
                                      onChange={(e) =>
                                        updateLineItem(idx, { description: e.target.value })
                                      }
                                      className="w-full rounded border border-transparent px-1.5 py-1 text-xs text-slate-900 hover:border-slate-300 focus:border-blue-700 focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="number"
                                      step="any"
                                      value={item.quantity ?? ""}
                                      onChange={(e) =>
                                        updateLineItem(idx, {
                                          quantity:
                                            e.target.value === "" ? null : Number(e.target.value),
                                        })
                                      }
                                      className="w-full rounded border border-transparent px-1.5 py-1 text-right font-mono tabular-nums text-xs text-slate-900 hover:border-slate-300 focus:border-blue-700 focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="number"
                                      step="0.01"
                                      value={item.unit_price ?? ""}
                                      onChange={(e) =>
                                        updateLineItem(idx, {
                                          unit_price:
                                            e.target.value === "" ? null : Number(e.target.value),
                                        })
                                      }
                                      className="w-full rounded border border-transparent px-1.5 py-1 text-right font-mono tabular-nums text-xs text-slate-900 hover:border-slate-300 focus:border-blue-700 focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <input
                                      type="number"
                                      step="0.01"
                                      value={item.line_total ?? ""}
                                      onChange={(e) =>
                                        updateLineItem(idx, {
                                          line_total:
                                            e.target.value === "" ? null : Number(e.target.value),
                                        })
                                      }
                                      className="w-full rounded border border-transparent px-1.5 py-1 text-right font-mono tabular-nums text-xs text-slate-900 hover:border-slate-300 focus:border-blue-700 focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-1.5 text-center">
                                    <button
                                      type="button"
                                      onClick={() => removeLineItem(idx)}
                                      aria-label={`Remove line item ${idx + 1}`}
                                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Deterministic Reconciliation Summary */}
                    <div className="grid grid-cols-3 gap-3 border-t border-slate-200 pt-4">
                      <div>
                        <div className="text-[11px] font-medium text-slate-500">
                          Computed Line Sum
                        </div>
                        <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900">
                          {liveValidation.computed_line_items_sum.toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-slate-500">
                          Expected Total (+Tax)
                        </div>
                        <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900">
                          {liveValidation.computed_expected_total.toFixed(2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-slate-500">Confidence</div>
                        <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900">
                          {liveValidation.confidence_level} ({liveValidation.confidence_score.toFixed(2)})
                        </div>
                      </div>
                    </div>

                    {/* Validation Flags */}
                    {liveValidation.flags.length === 0 ? (
                      <div className="flex items-center gap-2 rounded border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>All deterministic accounting and schema rules passed.</span>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {liveValidation.flags.map((flag, i) => {
                          const isErr = flag.severity === "error";
                          return (
                            <div
                              key={`${flag.code}-${i}`}
                              className={`flex items-start gap-2 rounded border px-3.5 py-2.5 text-xs ${
                                isErr
                                  ? "border-red-200 bg-red-50 text-red-900"
                                  : "border-amber-200 bg-amber-50 text-amber-900"
                              }`}
                            >
                              <AlertTriangle
                                className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                  isErr ? "text-red-600" : "text-amber-700"
                                }`}
                              />
                              <div>
                                <span className="font-mono font-semibold">{flag.code}</span>
                                <span className="mx-1.5 text-slate-400">·</span>
                                <span>{flag.message}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* CSV Downloads */}
                    <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-4">
                      <button
                        type="button"
                        onClick={() =>
                          triggerCsvDownload("invoice_summary.csv", exportSummaryCsv(exportTargets))
                        }
                        className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download Summary CSV
                        {batchQueue.length > 0 ? ` (${batchQueue.length})` : ""}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          triggerCsvDownload(
                            "invoice_line_items.csv",
                            exportLineItemsCsv(exportTargets)
                          )
                        }
                        className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download Line Items CSV
                        {batchQueue.length > 0 ? ` (${batchQueue.length})` : ""}
                      </button>
                    </div>
                  </div>
                </section>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
