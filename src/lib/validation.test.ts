import { describe, expect, it } from 'vitest';
import { seedTemplates } from '../api/seed';
import type { DocumentRecord, ExtractedValue } from '../api/types';
import { checkGstin, gstinCheckChar, isValidIsoDate, parseAmount, validateDocument } from './validation';

const invoiceTemplate = seedTemplates()[0];
const v = (value: string | null): ExtractedValue => ({ value, confidence: 0.95 });

function makeDoc(overrides: Partial<Record<string, string | null>> = {}, id = 'doc-1'): DocumentRecord {
  const values: Record<string, string | null> = {
    vendor_name: 'Acme Cloud Services Pvt Ltd',
    vendor_gstin: '29AAKCA4821M1Z' + gstinCheckChar('29AAKCA4821M1Z'),
    invoice_number: 'INV-1',
    invoice_date: '2024-03-15',
    subtotal: '1000.00',
    igst: '180.00',
    total: '1180.00',
    ...overrides,
  };
  return {
    id,
    fileName: `${id}.pdf`,
    fileSize: 1,
    templateId: invoiceTemplate.id,
    templateName: invoiceTemplate.name,
    status: 'needs_review',
    uploadedAt: '',
    updatedAt: '',
    fields: Object.fromEntries(Object.entries(values).map(([k, val]) => [k, v(val ?? null)])),
    lineItems: [
      { id: 'a', cells: { description: v('Hosting'), amount: v('600.00') } },
      { id: 'b', cells: { description: v('Support'), amount: v('400.00') } },
    ],
  };
}

describe('parseAmount', () => {
  it.each([
    ['1,18,000.50', 118000.5],
    ['₹ 500', 500],
    ['Rs. 1,234.00', 1234],
    ['(250.00)', -250],
    ['INR 99', 99],
  ])('parses %s', (raw, expected) => expect(parseAmount(raw)).toBe(expected));

  it.each(['', 'abc', '12abc', null])('rejects %s', (raw) => expect(parseAmount(raw)).toBeNull());
});

describe('GSTIN', () => {
  it('accepts a GSTIN with a correct check character', () => {
    const first14 = '27AAPFU0939F1Z';
    expect(checkGstin(first14 + gstinCheckChar(first14))).toBeNull();
  });

  it('rejects a wrong check character', () => {
    const first14 = '27AAPFU0939F1Z';
    const wrong = gstinCheckChar(first14) === 'A' ? 'B' : 'A';
    expect(checkGstin(first14 + wrong)).toMatch(/check character/);
  });

  it('rejects bad shapes and state codes', () => {
    expect(checkGstin('27AAPFU0939F1Z')).toMatch(/15 characters/);
    expect(checkGstin('27AAPFU0939F1X5')).toMatch(/format/);
    expect(checkGstin('00AAPFU0939F1Z5')).toMatch(/state code/);
  });
});

describe('isValidIsoDate', () => {
  it('validates real calendar dates', () => {
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2023-02-29')).toBe(false);
    expect(isValidIsoDate('15/03/2024')).toBe(false);
  });
});

describe('validateDocument', () => {
  it('passes a consistent invoice', () => {
    expect(validateDocument(makeDoc(), invoiceTemplate, [])).toEqual([]);
  });

  it('flags line items that do not add up to the taxable value', () => {
    const issues = validateDocument(makeDoc({ subtotal: '1100.00', total: '1280.00' }), invoiceTemplate, []);
    expect(issues.map((i) => i.id)).toEqual(['sum:subtotal']);
    expect(issues[0].message).toContain('off by ₹100.00');
  });

  it('flags a total that does not equal subtotal plus taxes', () => {
    const issues = validateDocument(makeDoc({ total: '1200.00' }), invoiceTemplate, []);
    expect(issues.map((i) => i.id)).toEqual(['sum:total']);
  });

  it('tolerates rounding within the template tolerance', () => {
    expect(validateDocument(makeDoc({ total: '1180.60' }), invoiceTemplate, [])).toEqual([]);
  });

  it('reports missing required fields and bad types', () => {
    const issues = validateDocument(makeDoc({ invoice_number: null, invoice_date: '15/03/2024' }), invoiceTemplate, []);
    expect(issues.map((i) => i.id).sort()).toEqual(['field:invoice_date', 'field:invoice_number']);
  });

  it('warns about a duplicate invoice number from the same vendor', () => {
    const earlier = makeDoc({}, 'doc-0');
    const issues = validateDocument(makeDoc({ invoice_number: 'inv-1 ' }), invoiceTemplate, [earlier]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ id: 'duplicate', severity: 'warning', relatedDocumentId: 'doc-0' });
  });

  it('ignores same invoice number from a different vendor', () => {
    const other = makeDoc({ vendor_gstin: '27AAPFU0939F1Z' + gstinCheckChar('27AAPFU0939F1Z') }, 'doc-0');
    expect(validateDocument(makeDoc(), invoiceTemplate, [other])).toEqual([]);
  });
});
