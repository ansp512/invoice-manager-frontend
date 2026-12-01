import { describe, expect, it } from 'vitest';
import { buildDemoDocuments, demoTemplates } from '../api/demoData';
import { seedTemplates } from '../api/seed';
import type { DocumentRecord } from '../api/types';
import { computeInsights } from './insights';
import { parseAmount, validateDocument } from './validation';

const templates = [...seedTemplates(), ...demoTemplates()];
const docs = buildDemoDocuments(new Date('2026-11-19T10:00:00Z'));
const approved = docs.filter((d) => d.status === 'approved');
const sum = (ds: DocumentRecord[], key: string) => ds.reduce((s, d) => s + (parseAmount(d.fields[key]?.value) ?? 0), 0);
const ofType = (id: string) => approved.filter((d) => d.templateId === id);

describe('demo data', () => {
  it('passes every validation rule, so the demo never shows bogus errors', () => {
    for (const doc of docs) {
      const template = templates.find((t) => t.id === doc.templateId)!;
      const issues = validateDocument(doc, template, []).filter((i) => i.severity === 'error');
      expect(issues, doc.fileName).toEqual([]);
    }
  });

  it('includes a few documents waiting for verification, and both directions of money', () => {
    expect(docs.filter((d) => d.status === 'needs_review').length).toBe(3);
    expect(ofType('tpl-sales-invoice').length).toBeGreaterThan(10);
    expect(ofType('tpl-invoice-gst').length).toBeGreaterThan(10);
  });
});

describe('computeInsights', () => {
  const insights = computeInsights(docs, templates);

  it('totals expenditure and earnings by the type of each document', () => {
    expect(insights.expense).toBeCloseTo(sum(ofType('tpl-invoice-gst'), 'total'), 2);
    expect(insights.income).toBeCloseTo(sum(ofType('tpl-sales-invoice'), 'total'), 2);
    expect(insights.net).toBeCloseTo(insights.income - insights.expense, 2);
    expect(insights.hasExpense && insights.hasIncome).toBe(true);
  });

  it('leaves purchase orders out of the money totals but still counts them as documents', () => {
    expect(ofType('tpl-purchase-order').length).toBeGreaterThan(0);
    const withoutPOs = computeInsights(docs.filter((d) => d.templateId !== 'tpl-purchase-order'), templates);
    expect(withoutPOs.expense).toBeCloseTo(insights.expense, 2);
    expect(insights.byType.find((b) => b.key === 'tpl-purchase-order')?.value).toBe(ofType('tpl-purchase-order').length);
  });

  it('splits GST into input credit (paid) and output tax (collected)', () => {
    const gst = (ds: DocumentRecord[]) => sum(ds, 'cgst') + sum(ds, 'sgst') + sum(ds, 'igst');
    expect(insights.gstPaid).toBeCloseTo(gst(ofType('tpl-invoice-gst')), 2);
    expect(insights.gstCollected).toBeCloseTo(gst(ofType('tpl-sales-invoice')), 2);
  });

  it('ranks vendors on spending and customers on earnings', () => {
    expect(insights.topVendors.map((v) => v.label)).not.toContain('Bluefin Retail LLP');
    expect(insights.topCustomers.length).toBeGreaterThan(0);
    expect(insights.topCustomers.map((c) => c.label)).not.toContain('Bluefin Retail LLP');
    const values = insights.topCustomers.map((c) => c.value);
    expect(values).toEqual([...values].sort((a, b) => b - a));
  });

  it('buckets twelve consecutive months that add up to both totals', () => {
    expect(insights.monthly).toHaveLength(12);
    expect(insights.monthly.at(-1)!.key).toBe('2026-11');
    expect(insights.monthly.reduce((s, m) => s + m.expense, 0)).toBeCloseTo(insights.expense, 2);
    expect(insights.monthly.reduce((s, m) => s + m.income, 0)).toBeCloseTo(insights.income, 2);
  });

  it('reports field accuracy as the share of values accepted unchanged', () => {
    const { rate, checked, unchanged } = insights.accuracy;
    expect(checked).toBeGreaterThan(0);
    expect(rate).toBeCloseTo(unchanged / checked);
    expect(rate!).toBeGreaterThan(0.85);
    expect(rate!).toBeLessThan(1);
  });

  it('ranks the most-corrected fields first, merging the same label across types', () => {
    const rates = insights.corrections.map((c) => c.value);
    expect(rates).toEqual([...rates].sort((a, b) => b - a));
    expect(new Set(insights.corrections.map((c) => c.label)).size).toBe(insights.corrections.length);
  });

  it('treats a type without a money flow as not counted', () => {
    const legacy = templates.map((t) => ({ ...t, moneyFlow: undefined as never }));
    const result = computeInsights(docs, legacy);
    expect(result.expense).toBe(0);
    expect(result.income).toBe(0);
    expect(result.approvedCount).toBe(approved.length);
  });

  it('ignores documents that are not verified yet', () => {
    expect(computeInsights(docs.filter((d) => d.status !== 'approved'), templates).approvedCount).toBe(0);
  });
});
