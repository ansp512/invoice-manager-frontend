import { describe, expect, it } from 'vitest';
import type { DocumentRecord, ExtractedValue, FieldDef } from '../api/types';
import { compareDocs, describe as describeFilter, fyLabel, isComplete, matches, parseFilters, periodRange, type Filter } from './tableFilters';

const def = (key: string, type: FieldDef['type'], label = key): FieldDef => ({ key, label, type, required: false });
const NAME = def('vendor_name', 'text', 'Vendor name');
const TOTAL = def('total', 'currency', 'Total');
const DATE = def('invoice_date', 'date', 'Invoice date');
const NUM = def('invoice_number', 'text', 'Invoice number');
const defs = new Map([NAME, TOTAL, DATE, NUM].map((d) => [d.key, d]));

function doc(id: string, values: Record<string, string | null>, corrected: string[] = []): DocumentRecord {
  const fields: Record<string, ExtractedValue> = {};
  for (const [k, v] of Object.entries(values)) {
    fields[k] = { value: v, confidence: 0.9, ...(corrected.includes(k) ? { originalValue: 'old' } : {}) };
  }
  return {
    id, fileName: `${id}.pdf`, fileSize: 1, templateId: 't', templateName: 'T', status: 'approved',
    uploadedAt: '2026-01-01T00:00:00Z', updatedAt: `2026-01-0${id.length}T00:00:00Z`, fields, lineItems: [],
  };
}

const acme = doc('a', { vendor_name: 'Acme Cloud', total: '86140.00', invoice_date: '2026-03-15', invoice_number: 'INV-10' }, ['vendor_name']);
const shree = doc('bb', { vendor_name: 'Shree Ganesh', total: '18844.60', invoice_date: '2026-04-02', invoice_number: 'INV-2' });
const blank = doc('ccc', { vendor_name: null, total: null, invoice_date: null, invoice_number: null });

describe('matches', () => {
  it('matches text case-insensitively', () => {
    expect(matches(acme, { key: 'vendor_name', op: 'contains', value: 'CLOUD' }, NAME)).toBe(true);
    expect(matches(acme, { key: 'vendor_name', op: 'is', value: 'acme cloud ' }, NAME)).toBe(true);
    expect(matches(acme, { key: 'vendor_name', op: 'is', value: 'acme' }, NAME)).toBe(false);
  });

  it('compares amounts numerically, including Indian-formatted input', () => {
    expect(matches(acme, { key: 'total', op: 'gte', value: '50,000' }, TOTAL)).toBe(true);
    expect(matches(shree, { key: 'total', op: 'gte', value: '50000' }, TOTAL)).toBe(false);
    expect(matches(shree, { key: 'total', op: 'between', value: '10000', value2: '20000' }, TOTAL)).toBe(true);
    expect(matches(shree, { key: 'total', op: 'between', value: '', value2: '10000' }, TOTAL)).toBe(false);
    expect(matches(blank, { key: 'total', op: 'lte', value: '1' }, TOTAL)).toBe(false);
  });

  it('filters dates by an inclusive range with optional ends', () => {
    expect(matches(acme, { key: 'invoice_date', op: 'between', value: '2026-03-15', value2: '2026-03-31' }, DATE)).toBe(true);
    expect(matches(shree, { key: 'invoice_date', op: 'between', value: '2026-04-01' }, DATE)).toBe(true);
    expect(matches(acme, { key: 'invoice_date', op: 'between', value2: '2026-03-01' }, DATE)).toBe(false);
  });

  it('finds empty, filled-in and corrected values', () => {
    expect(matches(blank, { key: 'vendor_name', op: 'empty' }, NAME)).toBe(true);
    expect(matches(acme, { key: 'vendor_name', op: 'notEmpty' }, NAME)).toBe(true);
    expect(matches(acme, { key: 'vendor_name', op: 'corrected' }, NAME)).toBe(true);
    expect(matches(shree, { key: 'vendor_name', op: 'corrected' }, NAME)).toBe(false);
  });
});

describe('describe', () => {
  it('reads like a sentence', () => {
    expect(describeFilter({ key: 'total', op: 'gte', value: '10000' }, TOTAL)).toBe('Total is at least ₹10,000.00');
    expect(describeFilter({ key: 'invoice_date', op: 'between', value: '2026-04-01' }, DATE)).toBe('Invoice date is on or after 1 Apr 2026');
    expect(describeFilter({ key: 'vendor_name', op: 'contains', value: 'acme' }, NAME)).toBe('Vendor name contains “acme”');
    expect(describeFilter({ key: 'vendor_name', op: 'corrected' }, NAME)).toBe('Vendor name was corrected by a reviewer');
  });

  it('needs at least one value before a filter applies', () => {
    expect(isComplete({ key: 'total', op: 'gte', value: ' ' })).toBe(false);
    expect(isComplete({ key: 'total', op: 'between', value2: '5' })).toBe(true);
    expect(isComplete({ key: 'total', op: 'empty' })).toBe(true);
  });
});

describe('periodRange', () => {
  const dec3 = new Date(2026, 11, 3);
  const feb10 = new Date(2027, 1, 10);

  it('uses April-to-March financial years', () => {
    expect(periodRange('this-fy', dec3)).toEqual({ from: '2026-04-01', to: '2027-03-31' });
    expect(periodRange('this-fy', feb10)).toEqual({ from: '2026-04-01', to: '2027-03-31' });
    expect(periodRange('last-fy', dec3)).toEqual({ from: '2025-04-01', to: '2026-03-31' });
    expect(fyLabel(periodRange('this-fy', dec3)!)).toBe('FY 2026–27');
  });

  it('covers whole calendar months, across year boundaries', () => {
    expect(periodRange('this-month', dec3)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(periodRange('last-month', new Date(2027, 0, 5))).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(periodRange('last-3-months', new Date(2027, 0, 5))).toEqual({ from: '2026-11-01', to: '2027-01-31' });
    expect(periodRange('this-month', new Date(2028, 1, 10))).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(periodRange('all', dec3)).toBeNull();
  });
});

describe('compareDocs', () => {
  const sorted = (key: string, dir: 1 | -1) => [blank, acme, shree].sort((a, b) => compareDocs(a, b, key, dir, defs)).map((d) => d.id);

  it('puts empty values last in both directions', () => {
    expect(sorted('total', 1)).toEqual(['bb', 'a', 'ccc']);
    expect(sorted('total', -1)).toEqual(['a', 'bb', 'ccc']);
  });

  it('orders numbers inside text naturally', () => {
    expect(sorted('invoice_number', 1)).toEqual(['bb', 'a', 'ccc']); // INV-2 before INV-10
  });
});

describe('parseFilters', () => {
  it('ignores malformed URL state', () => {
    const ok: Filter[] = [{ key: 'total', op: 'gte', value: '5' }];
    expect(parseFilters(JSON.stringify(ok))).toEqual(ok);
    expect(parseFilters('not json')).toEqual([]);
    expect(parseFilters('[{"op":"gte"}, 3]')).toEqual([]);
    expect(parseFilters(null)).toEqual([]);
  });
});
