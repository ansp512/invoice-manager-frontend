# DocExtract frontend

React app for DocExtract. Upload an invoice or other business document as a PDF, check what the model extracted beside the original, and add it to a dataset. Document types are user-defined templates, so invoices, purchase orders, offer letters and KYC forms all work without code changes.

## Run it

One codebase, two apps, chosen at build time:

| | Command | Data |
|---|---|---|
| **Live** | `npm run dev` / `npm run build` | The Spring Boot backend at `VITE_API_URL` (**required**: the build fails without it) |
| **Demo** | `npm run dev:demo` / `npm run build:demo` | Entirely in the browser: IndexedDB, a rule-based parser, preloaded demo data and four sample invoices. A backend URL is refused. |

```bash
npm install
echo "VITE_API_URL=http://localhost:8080" > .env.development.local   # live dev against a local backend
npm run dev          # http://localhost:5173
npm run dev:demo     # the public demo, locally
npm test             # unit tests + extraction accuracy on the sample invoices
```

Each build contains only its own mode. The demo bundle has no backend client or address. The live bundle has no demo data, demo UI or sample PDFs: those live in `demo-public/`, which only the demo build copies in. Never put secrets in `VITE_*` variables; they're compiled into public JavaScript. The Claude API key belongs to the backend only.

**Deploying the demo:** run `npm run build:demo` and host `dist/` on any static host (Vercel, Netlify, Cloudflare Pages). Send every path to `index.html` so links like `/data` work. The REST contract for the live app is in `src/api/httpApi.ts`, and the shared types are in `src/api/types.ts`.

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
