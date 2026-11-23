import { describe, expect, it } from 'vitest';
import { buildDemoDocuments } from '../api/demoData';
import { seedTemplates } from '../api/seed';
import { computeInsights } from './insights';
import { parseAmount, validateDocument } from './validation';

const templates = seedTemplates();
const docs = buildDemoDocuments(new Date('2026-11-19T10:00:00Z'));

describe('demo data', () => {
  it('passes every validation rule, so the demo never shows bogus errors', () => {
    for (const doc of docs) {
      const template = templates.find((t) => t.id === doc.templateId)!;
      const issues = validateDocument(doc, template, []).filter((i) => i.severity === 'error');
      expect(issues, doc.fileName).toEqual([]);
    }
  });

  it('includes a few documents waiting for verification', () => {
    expect(docs.filter((d) => d.status === 'needs_review').length).toBe(3);
  });
});

describe('computeInsights', () => {
  const insights = computeInsights(docs, templates);
  const approved = docs.filter((d) => d.status === 'approved');

  it('totals the amount field of every verified document', () => {
    const expected = approved.reduce((s, d) => s + (parseAmount(d.fields.total?.value) ?? 0), 0);
    expect(insights.approvedCount).toBe(approved.length);
    expect(insights.totalValue).toBeCloseTo(expected, 2);
  });

  it('buckets twelve consecutive months that sum to the total', () => {
    expect(insights.monthly).toHaveLength(12);
    expect(insights.monthly.at(-1)!.key).toBe('2026-11');
    expect(insights.monthly.reduce((s, m) => s + m.value, 0)).toBeCloseTo(insights.totalValue, 2);
  });

  it('reports field accuracy as the share of values accepted unchanged', () => {
    const { rate, checked, unchanged } = insights.accuracy;
    expect(checked).toBeGreaterThan(0);
    expect(rate).toBeCloseTo(unchanged / checked);
    expect(rate!).toBeGreaterThan(0.85);
    expect(rate!).toBeLessThan(1);
  });

  it('ranks the most-corrected fields first', () => {
    const rates = insights.corrections.map((c) => c.value);
    expect(rates).toEqual([...rates].sort((a, b) => b - a));
    expect(insights.corrections[0].label).toBe('Buyer name');
  });

  it('ignores documents that are not verified yet', () => {
    expect(computeInsights(docs.filter((d) => d.status !== 'approved'), templates).approvedCount).toBe(0);
  });
});
