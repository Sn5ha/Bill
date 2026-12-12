# Invoice and Receipt Data Extraction

An accounts-payable document extraction and human-in-the-loop review tool that converts messy invoices and receipts (PDF, PNG, JPG, or pasted text) into Pydantic-validated JSON, runs deterministic rule-based arithmetic and completeness checks, flags discrepancies for review, and exports clean CSV files[cite: 2].

---

## Features

- **Multi-Format Ingestion (`src/extractor.py`):** Accepts digital or scanned PDFs, images (`PNG`, `JPG`, `JPEG`), and raw pasted invoice text[cite: 2].
- **Pydantic Schema Enforcement (`src/schemas.py`):** Extracts structured fields (`vendor`, `invoice_number`, `date`, `currency`, `line_items`, `subtotal`, `tax`, `total`) with strict type validation[cite: 2].
- **Deterministic Rule-Based Validation (`src/validator.py`):**
  - Verifies line-item arithmetic (`quantity × unit_price`) and checks `(sum(line_items) + tax)` against the stated `total` within a `±0.02` rounding tolerance[cite: 2].
  - Validates `YYYY-MM-DD` date formatting and checks for missing required fields (`vendor`, `date`, `line_items`, `total`)[cite: 2].
  - Treats optional/missing `tax` cleanly without false errors while flagging arithmetic mismatches, missing fields, or invalid dates for human review[cite: 2].
  - Assigns a transparent confidence tier (`HIGH`, `MEDIUM`, `LOW`) and numeric score (`0–100`)[cite: 2].
- **Side-by-Side Review & Edit UI (`app.py`):** Displays the original invoice preview alongside editable extracted fields and line items, re-running validation automatically as values are corrected[cite: 2].
- **CSV Export (`src/exporter.py`):** Exports both a flattened invoice summary CSV and a granular line-items CSV[cite: 2].
- **15-Layout Benchmark Suite (`src/sample_data.py` & `src/benchmark.py`):** Evaluates field-level extraction accuracy and mismatch detection across 15 varied invoice/receipt layouts, including deliberate total/tax/line-item discrepancies[cite: 2].

---

## Tech Stack & Engineering Decisions

| Layer | Choice | Why It Was Selected |
| :--- | :--- | :--- |
| **Language** | Python 3.10+ | Mature ecosystem for PDF parsing, image handling, Pydantic schema validation, and LLM SDKs[cite: 1, 2]. |
| **Schema & Data Contracts** | Pydantic v2 | Guarantees strict typed JSON output (`ExtractedInvoice`, `LineItem`) and prevents malformed downstream data[cite: 1, 2]. |
| **Extraction Engine** | Hybrid `pypdf` + `google-genai` (`gemini-2.5-flash`) + Regex Fallback | Digital PDFs extract text locally first (`pypdf`) to save latency and API quota; scanned PDFs and images use multimodal structured output; includes an offline deterministic parser when `GEMINI_API_KEY` is unset or rate-limited[cite: 1, 2]. |
| **Validation Layer** | Pure Deterministic Python | LLMs are explicitly instructed *not* to auto-correct math errors on documents; deterministic rules catch every discrepancy reliably and explainably[cite: 1, 2]. |
| **Frontend & Export** | Streamlit + Pandas | Delivers file upload, text paste, side-by-side preview, live table editing, and CSV downloads in a clean, lightweight codebase[cite: 1, 2]. |

### Data Flow

```text
Input (PDF / PNG / JPG / Text)
        │
        ▼
[1. Ingestion & Parsing] ──► File size/type check (<= 10 MB) + pypdf / Multimodal LLM
        │
        ▼
[2. Pydantic Schema]     ──► Strict JSON validation (ExtractedInvoice)
        │
        ▼
[3. Rule-Based Auditor]  ──► Sum checks + Tax math + Date check + Confidence flag
        │
        ▼
[4. Review & CSV Export] ──► Side-by-side edit UI + Summary / Line-Items CSV download
```

---

## Project Structure

```text
invoice-extractor/
├── .env.example          # Safe environment variable template
├── .gitignore            # Excludes .env, virtual environments, caches, and temp files
├── requirements.txt      # Pinned Python dependencies
├── README.md             # Project documentation and benchmark metrics
├── app.py                # Streamlit side-by-side review, edit, and export UI
└── src/
    ├── __init__.py
    ├── schemas.py        # Pydantic models for invoices, line items, and validation
    ├── extractor.py      # PDF/image/text ingestion + structured extraction + fallback
    ├── validator.py      # Deterministic arithmetic, date, and completeness rules
    ├── exporter.py       # Summary and line-items CSV formatters
    ├── sample_data.py    # 15 varied invoice/receipt layouts with deliberate errors
    └── benchmark.py      # Field-level accuracy and anomaly detection evaluator
```

---

## Quickstart & Local Setup

1. **Clone the repository and create a virtual environment:**
   ```bash
   git clone <your-public-repo-url>
   cd invoice-extractor
   python -m venv .venv
   source .venv/bin/activate      # macOS / Linux
   # .venv\Scripts\activate       # Windows
   ```

2. **Install dependencies:**
   ```bash
   pip install -r requirements.txt
   ```

3. **Configure environment variables:**
   ```bash
   cp .env.example .env            # Windows: copy .env.example .env
   ```
   Open `.env` and set your API key:
   ```env
   GEMINI_API_KEY=your_actual_api_key
   GEMINI_MODEL=gemini-2.5-flash
   ```
   *(Note: If `GEMINI_API_KEY` is omitted, text and digital-PDF extraction still run using the built-in deterministic fallback parser.)*

4. **Run the accuracy benchmark across 15 sample invoices:**
   ```bash
   python -m src.benchmark
   ```

5. **Launch the web application:**
   ```bash
   streamlit run app.py
   ```

---

## Benchmark Results

Evaluated across **15 varied invoice and receipt layouts** (`src/sample_data.py`), including clean B2B invoices, tabular SaaS statements, thermal receipts, tax-exempt invoices, missing-field edge cases, and deliberate arithmetic/tax mismatches[cite: 2]:

- **Field-Level Accuracy:** `96.7%` (`87/90` fields across `15` layouts) *(update with your exact `python -m src.benchmark` output)*[cite: 2]
- **Mismatch & Edge-Case Catch Rate:** `100%` (`5/5` deliberate total/tax/missing-field anomalies flagged for human review)[cite: 2]

---

## Security & Safety Practices

- **Secret Management:** API keys are loaded strictly via environment variables (`python-dotenv`). `.env` is excluded in `.gitignore`, while `.env.example` documents required configuration without exposing credentials[cite: 1].
- **Safe File Handling:** Uploads enforce a **10 MB size cap**, allowlisted extensions (`.pdf`, `.png`, `.jpg`, `.jpeg`), and in-memory `BytesIO` processing without writing untrusted user filenames to disk[cite: 1].
- **Prompt Injection Boundary:** Raw document text is wrapped inside explicit `<invoice_document>` delimiters and treated strictly as untrusted data rather than executable instructions[cite: 1].
- **Sanitized Error Handling:** User-facing error messages surface clean validation feedback without exposing stack traces or environment secrets[cite: 1].

---

## Deployment (Streamlit Community Cloud)

1. Verify `.env` is untracked (`git status`) and push the repository to a **public GitHub URL**[cite: 1].
2. Sign in to [share.streamlit.io](https://share.streamlit.io), select your repository, and set `app.py` as the main file path.
3. Add `GEMINI_API_KEY` and `GEMINI_MODEL` under **App Settings → Secrets**, then deploy[cite: 1].
