import type { DocumentRecord, FieldDef, FieldType } from '../api/types';
import { formatDate, formatINR } from './format';
import { parseAmount } from './validation';

/*
 * Filtering and sorting for the Data table. Columns come from user-defined document types,
 * so everything here is driven by each field's type rather than by known field names.
 */

export type FilterOp = 'contains' | 'is' | 'gte' | 'lte' | 'between' | 'empty' | 'notEmpty' | 'corrected';

export interface Filter {
  key: string;
  op: FilterOp;
  value?: string;
  /** Upper bound for `between`. */
  value2?: string;
}

const COMMON: { op: FilterOp; label: string }[] = [
  { op: 'empty', label: 'is empty' },
  { op: 'notEmpty', label: 'is filled in' },
  { op: 'corrected', label: 'was corrected by a reviewer' },
];

/** The conditions that make sense for each field type, in menu order. */
export function opsFor(type: FieldType): { op: FilterOp; label: string }[] {
  switch (type) {
    case 'currency':
    case 'number':
      return [{ op: 'gte', label: 'is at least' }, { op: 'lte', label: 'is at most' }, { op: 'between', label: 'is between' }, ...COMMON];
    case 'date':
      return [{ op: 'between', label: 'is between' }, ...COMMON];
    default:
      return [{ op: 'contains', label: 'contains' }, { op: 'is', label: 'is exactly' }, ...COMMON];
  }
}

/** Does the condition need a value, and how many? */
export function valueCount(op: FilterOp): 0 | 1 | 2 {
  if (op === 'between') return 2;
  return op === 'empty' || op === 'notEmpty' || op === 'corrected' ? 0 : 1;
}

/** A filter is complete enough to apply: `between` needs at least one bound, others their one value. */
export function isComplete(f: Filter): boolean {
  const n = valueCount(f.op);
  if (n === 0) return true;
  if (n === 2) return !!(f.value?.trim() || f.value2?.trim());
  return !!f.value?.trim();
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

export function matches(doc: DocumentRecord, f: Filter, def: FieldDef): boolean {
  const ev = doc.fields[f.key];
  const raw = (ev?.value ?? '').trim();
  switch (f.op) {
    case 'empty':
      return raw === '';
    case 'notEmpty':
      return raw !== '';
    case 'corrected':
      return ev?.originalValue !== undefined;
    case 'contains':
      return norm(raw).includes(norm(f.value));
    case 'is':
      return norm(raw) === norm(f.value);
  }
  if (raw === '') return false;

  if (def.type === 'date') {
    // ISO dates compare correctly as strings.
    const lo = f.op === 'lte' ? '' : f.value?.trim() ?? '';
    const hi = f.op === 'gte' ? '' : (f.op === 'between' ? f.value2 : f.value)?.trim() ?? '';
    return (!lo || raw >= lo) && (!hi || raw <= hi);
  }

  const n = parseAmount(raw);
  if (n === null) return false;
  const lo = f.op === 'lte' ? null : parseAmount(f.value);
  const hi = f.op === 'gte' ? null : parseAmount(f.op === 'between' ? f.value2 : f.value);
  return (lo === null || n >= lo) && (hi === null || n <= hi);
}

/** Human-readable chip text, e.g. "Total is at least ₹10,000.00". */
export function describe(f: Filter, def: FieldDef): string {
  const label = opsFor(def.type).find((o) => o.op === f.op)?.label ?? f.op;
  const show = (v: string | undefined) => {
    if (!v?.trim()) return '';
    if (def.type === 'currency') {
      const n = parseAmount(v);
      return n === null ? v : formatINR(n);
    }
    if (def.type === 'date') return formatDate(v);
    return def.type === 'number' ? v : `“${v.trim()}”`;
  };
  if (f.op === 'between') {
    const [lo, hi] = [show(f.value), show(f.value2)];
    if (lo && hi) return `${def.label} is between ${lo} and ${hi}`;
    if (lo) return `${def.label} ${def.type === 'date' ? 'is on or after' : 'is at least'} ${lo}`;
    return `${def.label} ${def.type === 'date' ? 'is on or before' : 'is at most'} ${hi}`;
  }
  const n = valueCount(f.op);
  return n === 0 ? `${def.label} ${label}` : `${def.label} ${label} ${show(f.value)}`;
}

// --- Periods ------------------------------------------------------------------------------

export type Period = 'all' | 'this-month' | 'last-month' | 'last-3-months' | 'this-fy' | 'last-fy';

export const PERIODS: { value: Period; label: string }[] = [
  { value: 'all', label: 'All time' },
  { value: 'this-month', label: 'This month' },
  { value: 'last-month', label: 'Last month' },
  { value: 'last-3-months', label: 'Last 3 months' },
  { value: 'this-fy', label: 'This financial year' },
  { value: 'last-fy', label: 'Last financial year' },
];

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

/** Inclusive ISO date range for a period. Indian financial years run 1 April to 31 March. */
export function periodRange(period: Period, today: Date): { from: string; to: string } | null {
  const y = today.getFullYear();
  const m = today.getMonth();
  switch (period) {
    case 'this-month':
      return { from: iso(y, m, 1), to: iso(y, m + 1, 0) };
    case 'last-month':
      return { from: iso(y, m - 1, 1), to: iso(y, m, 0) };
    case 'last-3-months':
      return { from: iso(y, m - 2, 1), to: iso(y, m + 1, 0) };
    case 'this-fy':
    case 'last-fy': {
      const start = (m >= 3 ? y : y - 1) - (period === 'last-fy' ? 1 : 0);
      return { from: iso(start, 3, 1), to: iso(start + 1, 2, 31) };
    }
    default:
      return null;
  }
}

/** "FY 2026–27" for the financial year a period falls in. */
export function fyLabel(range: { from: string }): string {
  const start = Number(range.from.slice(0, 4));
  return `FY ${start}–${String(start + 1).slice(2)}`;
}

// --- Sorting ------------------------------------------------------------------------------

export const ITEMS = '$items';
export const ADDED = '$added';

const collator = new Intl.Collator('en-IN', { numeric: true, sensitivity: 'base' });

function sortValue(doc: DocumentRecord, key: string, defs: Map<string, FieldDef>): string | number | null {
  if (key === ITEMS) return doc.lineItems.length;
  if (key === ADDED) return doc.updatedAt;
  const raw = (doc.fields[key]?.value ?? '').trim();
  if (!raw) return null;
  const type = defs.get(key)?.type;
  return type === 'currency' || type === 'number' ? parseAmount(raw) ?? null : raw;
}

/** Empty values always sort last, whichever direction; text compares naturally ("INV-2" < "INV-10"). */
export function compareDocs(a: DocumentRecord, b: DocumentRecord, key: string, dir: 1 | -1, defs: Map<string, FieldDef>): number {
  const x = sortValue(a, key, defs);
  const y = sortValue(b, key, defs);
  if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
  const c = typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y));
  return c * dir;
}

// --- URL state ----------------------------------------------------------------------------

export function parseFilters(raw: string | null): Filter[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((f): f is Filter => !!f && typeof f.key === 'string' && typeof f.op === 'string')
      : [];
  } catch {
    return [];
  }
}

export function isPeriod(v: string | null): v is Period {
  return PERIODS.some((p) => p.value === v);
}
