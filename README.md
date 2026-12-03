# DocExtract frontend

React app for DocExtract. Upload an invoice or other business document as a PDF, check what the model extracted beside the original, and add it to a dataset. Document types are user-defined templates, so invoices, purchase orders, offer letters and KYC forms all work without code changes.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests + extraction accuracy on the sample invoices
npm run build
```

Without `VITE_API_URL`, the app runs on a **mock API**: data lives in the browser's IndexedDB, and extraction uses text heuristics. Click **Load demo data** on the empty dashboard for a populated dataset.

To use the Spring Boot backend, create `.env.development.local` with:

```
VITE_API_URL=http://localhost:8080
```

The REST contract is documented in `src/api/httpApi.ts`, and the shared types are in `src/api/types.ts`.

## What's in it

- **Dashboard:** net position (earnings minus expenditure), GST paid vs collected with net GST payable, money in and out by month, top vendors and customers, field accuracy, the fields reviewers correct most, and documents waiting for verification. Each document type is classified as **Expenditure**, **Earning** or **Not counted** (e.g. purchase orders, KYC forms), and that decides where its amounts appear.
- **Add data flow:** choose a document type (or define a new one), upload PDFs, then verify.
- **Verify screen:** the PDF beside the extracted fields.
  - Clicking a field highlights where it came from on the page, by searching the PDF text layer for the model's quoted source and for printed forms of the value (`1,18,000.00`, `15/03/2024`, …).
  - Values under 80% confidence are flagged; **Next to check** and Enter step through them.
  - Validation runs live: required fields, types, the GSTIN format and check character, sum rules, and duplicate invoices.
- **Data:** verified records as a table per type. Sort by any column (empty values last, natural order for invoice numbers). Filter by period on the type's date field (this or last month, last 3 months, this or last financial year, April to March), or by any field with conditions that fit its type, including "was corrected by a reviewer". Totals and CSV export follow the filters, and the whole view lives in the URL.
- **Document types:** an editor for fields, line-item columns, sum checks and duplicate detection.

## Layout

```
src/api/         API contract, mock API, demo data, heuristic mock extractor
src/lib/         click-to-source locator, validation, insights, PDF text layout
src/components/  PDF viewer, charts, stepper, dropzone
src/pages/       one file per screen
scripts/         sample invoice generator (writes PDFs + ground-truth JSON)
```
