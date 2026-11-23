import {
  cellKey,
  LINE_ITEMS_SOURCE,
  type DocumentRecord,
  type DocumentTemplate,
  type ExtractedValue,
  type FieldDef,
} from '../api/types';
import { formatINR } from './format';

export type Severity = 'error' | 'warning';

export interface Issue {
  id: string;
  severity: Severity;
  message: string;
  /** Field keys (or line-item cell keys) the issue is about. */
  keys: string[];
  relatedDocumentId?: string;
}

/** Parses "₹1,18,000.50", "Rs. 500", "(250.00)" and so on. Returns null if not a number. */
export function parseAmount(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  let s = raw.trim().replace(/₹|\brs\.?|\binr\b/gi, '').replace(/[,\s]/g, '');
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return negative ? -n : n;
}

export function isValidIsoDate(raw: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** The 15th GSTIN character: a base-36 checksum over the first 14. */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = GSTIN_CHARS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36];
}

/** Returns a description of what is wrong, or null if the GSTIN is valid. */
export function checkGstin(raw: string): string | null {
  const s = raw.trim().toUpperCase();
  if (s.length !== 15) return `must be 15 characters (got ${s.length})`;
  if (!GSTIN_PATTERN.test(s)) return 'does not match the GSTIN format (2 digits, PAN, entity code, Z, check character)';
  const state = Number(s.slice(0, 2));
  if (!((state >= 1 && state <= 38) || state === 97 || state === 99)) return `has an unknown state code ${s.slice(0, 2)}`;
  if (gstinCheckChar(s.slice(0, 14)) !== s[14]) return 'has a wrong check character, so a character was probably misread';
  return null;
}

function checkValue(def: FieldDef, v: ExtractedValue | undefined): string | null {
  const value = v?.value?.trim();
  if (!value) return def.required ? 'is required' : null;
  switch (def.type) {
    case 'currency':
    case 'number':
      return parseAmount(value) === null ? 'is not a number' : null;
    case 'date':
      return isValidIsoDate(value) ? null : 'is not a valid date (YYYY-MM-DD)';
    case 'gstin':
      return checkGstin(value);
    default:
      return null;
  }
}

const normalizeKey = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, '').toLowerCase();

type Validatable = Pick<DocumentRecord, 'id' | 'templateId' | 'fields' | 'lineItems'>;

export function validateDocument(doc: Validatable, template: DocumentTemplate, others: DocumentRecord[]): Issue[] {
  const issues: Issue[] = [];
  const labelOf = (key: string) =>
    key === LINE_ITEMS_SOURCE ? 'Line items' : template.fields.find((f) => f.key === key)?.label ?? key;

  // 1. Per-field type and required checks.
  for (const def of template.fields) {
    const problem = checkValue(def, doc.fields[def.key]);
    if (problem) issues.push({ id: `field:${def.key}`, severity: 'error', message: `${def.label} ${problem}`, keys: [def.key] });
  }
  if (template.lineItems.enabled) {
    doc.lineItems.forEach((item, row) => {
      for (const col of template.lineItems.columns) {
        const problem = checkValue(col, item.cells[col.key]);
        const key = cellKey(item.id, col.key);
        if (problem) issues.push({ id: `cell:${key}`, severity: 'error', message: `Row ${row + 1} ${col.label} ${problem}`, keys: [key] });
      }
    });
  }

  // 2. Arithmetic: things the model cannot be trusted to get right.
  const amount = (key: string): number => {
    if (key === LINE_ITEMS_SOURCE) {
      const col = template.lineItems.amountColumn;
      return col ? doc.lineItems.reduce((sum, li) => sum + (parseAmount(li.cells[col]?.value) ?? 0), 0) : 0;
    }
    return parseAmount(doc.fields[key]?.value) ?? 0;
  };
  for (const rule of template.rules.sumRules) {
    const target = parseAmount(doc.fields[rule.target]?.value);
    if (target === null) continue;
    if (rule.sources.includes(LINE_ITEMS_SOURCE) && !doc.lineItems.length) continue;
    const expected = rule.sources.reduce((sum, key) => sum + amount(key), 0);
    const diff = target - expected;
    if (Math.abs(diff) > template.rules.tolerance) {
      issues.push({
        id: `sum:${rule.target}`,
        severity: 'error',
        message: `${labelOf(rule.target)} is ${formatINR(target)} but ${rule.sources.map(labelOf).join(' + ')} = ${formatINR(expected)} (off by ${formatINR(Math.abs(diff))})`,
        keys: [rule.target, ...rule.sources.filter((s) => s !== LINE_ITEMS_SOURCE)],
      });
    }
  }

  // 3. Duplicates: same values for every duplicate key on another document of this type.
  const dupKeys = template.rules.duplicateKeys;
  if (dupKeys.length && dupKeys.every((k) => normalizeKey(doc.fields[k]?.value))) {
    const dup = others.find(
      (o) =>
        o.id !== doc.id &&
        o.templateId === doc.templateId &&
        o.status !== 'failed' &&
        dupKeys.every((k) => normalizeKey(o.fields[k]?.value) === normalizeKey(doc.fields[k]?.value)),
    );
    if (dup) {
      issues.push({
        id: 'duplicate',
        severity: 'warning',
        message: `Possible duplicate of ${dup.fileName} (same ${dupKeys.map(labelOf).join(' + ')})`,
        keys: dupKeys,
        relatedDocumentId: dup.id,
      });
    }
  }

  return issues;
}
