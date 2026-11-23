import { groupLines, type PageText, type TextLine } from '../lib/textLayout';
import { parseAmount } from '../lib/validation';
import type { DocumentRecord, DocumentTemplate, ExtractedValue, FieldDef, FieldType, LineItem, LineItemsDef } from './types';

/**
 * Heuristic stand-in for the LLM so the UI can be built and demoed before the
 * backend exists. It returns the same shape the real extractor will: a
 * normalised value, a confidence, and the verbatim source text.
 */

const LABELS: Record<string, string[]> = {
  invoice_number: ['invoice no', 'invoice number', 'invoice #', 'bill no'],
  invoice_date: ['invoice date', 'date of invoice', 'dated', 'date'],
  due_date: ['due date', 'payment due'],
  po_number: ['po no', 'po number', 'purchase order no', 'order no'],
  po_date: ['po date', 'order date'],
  delivery_date: ['delivery date', 'deliver by'],
  place_of_supply: ['place of supply'],
  subtotal: ['subtotal', 'sub total', 'taxable value', 'taxable amount'],
  cgst: ['cgst'],
  sgst: ['sgst'],
  igst: ['igst'],
  total: ['grand total', 'total amount', 'amount payable', 'total'],
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const NUMBER_RE = /\(?-?\d[\d,]*(?:\.\d+)?\)?/g;
const NUMBER_TOKEN = /^\(?-?\d[\d,]*(?:\.\d+)?\)?$/;
const GSTIN_RE = /\b\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]\b/g;

interface Found {
  value: string;
  raw: string;
  page: number;
  confidence: number;
}

function iso(y: string, m: number, d: string): string | null {
  if (m < 1 || m > 12) return null;
  const day = Number(d);
  if (day < 1 || day > 31) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const monthNumber = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

const DATE_PATTERNS: { re: RegExp; parse: (m: RegExpExecArray) => string | null }[] = [
  { re: /\b(\d{4})-(\d{2})-(\d{2})\b/, parse: (m) => iso(m[1], Number(m[2]), m[3]) },
  { re: /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/, parse: (m) => iso(m[3], Number(m[2]), m[1]) },
  { re: /\b(\d{1,2})[\s-]([A-Za-z]{3,9})[\s,-]+(\d{4})\b/, parse: (m) => iso(m[3], monthNumber(m[2]), m[1]) },
  { re: /\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/, parse: (m) => iso(m[3], monthNumber(m[1]), m[2]) },
];

function normalizeNumber(raw: string, type: FieldType): string | null {
  const n = parseAmount(raw);
  if (n === null) return null;
  return type === 'currency' ? n.toFixed(2) : String(n);
}

function valueFrom(type: FieldType, rest: string): Omit<Found, 'page' | 'confidence'> | null {
  if (type === 'currency' || type === 'number') {
    const raw = rest.match(NUMBER_RE)?.at(-1);
    const value = raw ? normalizeNumber(raw, type) : null;
    return raw && value ? { value, raw } : null;
  }
  if (type === 'date') {
    for (const { re, parse } of DATE_PATTERNS) {
      const m = re.exec(rest);
      const value = m && parse(m);
      if (m && value) return { value, raw: m[0] };
    }
    return null;
  }
  const value = rest.replace(/^[\s:#.–-]+/, '').trim();
  return value ? { value, raw: value } : null;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface Context {
  lines: TextLine[];
  segments: TextLine[];
  gstins: { raw: string; page: number }[];
}

function extractField(def: FieldDef, ctx: Context): Found | null {
  const key = def.key.toLowerCase();

  if (def.type === 'gstin') {
    const wantsBuyer = /buyer|customer|bill|recipient|consignee/.test(key);
    const hit = ctx.gstins[wantsBuyer ? 1 : 0];
    return hit ? { value: hit.raw, raw: hit.raw, page: hit.page, confidence: ctx.gstins.length > 2 ? 0.7 : 0.92 } : null;
  }

  if (/^(vendor|supplier|seller)(_name)?$/.test(key)) {
    const first = ctx.segments[0];
    return first ? { value: first.text, raw: first.text, page: first.page, confidence: 0.72 } : null;
  }

  if (/^(buyer|customer|bill_to)(_name)?$/.test(key)) {
    const label = ctx.segments.find((s) => /\b(bill(ed)?\s*to|buyer|customer)\b/i.test(s.text));
    if (!label) return null;
    const after = label.text.replace(/^.*?(bill(ed)?\s*to|buyer|customer)\s*:?/i, '').trim();
    if (after) return { value: after, raw: after, page: label.page, confidence: 0.8 };
    const below = ctx.segments
      .filter((s) => s.page === label.page && s.base > label.base && Math.abs(s.x - label.x) < 30)
      .sort((a, b) => a.base - b.base)[0];
    return below ? { value: below.text, raw: below.text, page: below.page, confidence: 0.75 } : null;
  }

  // Amounts usually sit at the far right of their label's line, so search
  // whole lines for them, and column segments for everything else.
  const pool = def.type === 'currency' || def.type === 'number' ? ctx.lines : ctx.segments;
  const labels = LABELS[key] ?? [def.label.toLowerCase()];
  for (const [rank, label] of labels.entries()) {
    const re = new RegExp(`(?:^|[^a-z])${escapeRe(label)}(?![a-z])`, 'i');
    for (const line of pool) {
      const m = re.exec(line.text);
      if (!m) continue;
      const found = valueFrom(def.type, line.text.slice(m.index + m[0].length));
      if (found) return { ...found, page: line.page, confidence: rank === 0 ? 0.94 : 0.86 };
    }
  }
  return null;
}

function toExtracted(def: FieldDef, found: Found | null): ExtractedValue {
  // A missing optional field is usually genuinely absent (e.g. no IGST on an
  // intra-state invoice), so don't flag it. A missing required one is flagged.
  if (!found) return { value: null, confidence: def.required ? 0 : 0.85 };
  return { value: found.value, confidence: found.confidence, source: { page: found.page, text: found.raw } };
}

function extractLineItems(def: LineItemsDef, lines: TextLine[]): LineItem[] {
  const header = lines.findIndex((l) => /description|item|particulars/i.test(l.text) && /qty|quantity|amount|rate/i.test(l.text));
  if (header < 0) return [];
  const descCol = def.columns.find((c) => c.type === 'text') ?? def.columns[0];
  const otherCols = def.columns.filter((c) => c !== descCol);
  const items: LineItem[] = [];

  for (const line of lines.slice(header + 1)) {
    if (line.page !== lines[header].page) break;
    if (/sub\s*total|\btotal\b|taxable|[cis]gst/i.test(line.text)) break;
    const tokens = line.text.split(' ');
    // Take trailing numbers right-to-left, at most one per non-description column,
    // so "Cloud hosting - March 2024" keeps its year.
    const trailing: string[] = [];
    while (tokens.length && trailing.length < otherCols.length && NUMBER_TOKEN.test(tokens[tokens.length - 1])) {
      trailing.unshift(tokens.pop()!);
    }
    if (trailing.length < 2) continue;

    const description = tokens.join(' ');
    const cells: Record<string, ExtractedValue> = {
      [descCol.key]: description
        ? { value: description, confidence: 0.86, source: { page: line.page, text: description } }
        : { value: null, confidence: 0 },
    };
    const offset = otherCols.length - trailing.length;
    otherCols.forEach((col, i) => {
      const raw = trailing[i - offset];
      const value = raw === undefined ? null : col.type === 'text' ? raw : normalizeNumber(raw, col.type);
      cells[col.key] = value
        ? { value, confidence: 0.9, source: { page: line.page, text: raw } }
        : { value: null, confidence: col.required ? 0 : 0.85 };
    });
    items.push({ id: crypto.randomUUID().slice(0, 8), cells });
  }
  return items;
}

export function extractFromPages(pages: PageText[], template: DocumentTemplate): Pick<DocumentRecord, 'fields' | 'lineItems'> {
  const lines = pages.flatMap((p) => groupLines(p));
  if (!lines.length) {
    throw new Error('No text found. This looks like a scanned PDF; only text-based PDFs are supported so far.');
  }
  const ctx: Context = {
    lines,
    segments: pages.flatMap((p) => groupLines(p, 18)),
    gstins: lines.flatMap((l) => [...l.text.matchAll(GSTIN_RE)].map((m) => ({ raw: m[0], page: l.page }))),
  };

  const fields: Record<string, ExtractedValue> = {};
  for (const def of template.fields) fields[def.key] = toExtracted(def, extractField(def, ctx));
  return {
    fields,
    lineItems: template.lineItems.enabled ? extractLineItems(template.lineItems, lines) : [],
  };
}
