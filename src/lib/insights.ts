import type { DocumentRecord, DocumentTemplate, MoneyFlow } from '../api/types';
import { parseAmount } from './validation';

const VENDOR_KEY = /vendor|supplier|seller|company|employer|party/;
const CUSTOMER_KEY = /buyer|customer|client|bill_to|payer/;

/** Which fields of a template play the generic "amount / date / counterparty" roles on the dashboard. */
export function summaryKeys(t: DocumentTemplate) {
  const currency = t.fields.filter((f) => f.type === 'currency');
  const text = t.fields.filter((f) => f.type === 'text');
  // The counterparty is whoever is on the other side of the money: the vendor for a bill, the customer for a sale.
  const preferred = t.moneyFlow === 'income' ? CUSTOMER_KEY : VENDOR_KEY;
  return {
    amount: currency.find((f) => f.key === 'total')?.key ?? t.rules.sumRules[0]?.target ?? currency[0]?.key,
    date: t.fields.find((f) => f.type === 'date')?.key,
    party: text.find((f) => preferred.test(f.key))?.key ?? text.find((f) => VENDOR_KEY.test(f.key))?.key ?? text[0]?.key,
    tax: ['cgst', 'sgst', 'igst'].filter((k) => t.fields.some((f) => f.key === k)),
  };
}

export interface Bucket {
  key: string;
  label: string;
  value: number;
  count: number;
}

export interface MonthBucket {
  key: string;
  label: string;
  expense: number;
  income: number;
  count: number;
}

export interface Insights {
  approvedCount: number;
  pending: DocumentRecord[];
  failedCount: number;
  extractingCount: number;
  /** Money out: verified documents of Expenditure types. */
  expense: number;
  /** Money in: verified documents of Earning types. */
  income: number;
  /** income - expense */
  net: number;
  hasExpense: boolean;
  hasIncome: boolean;
  /** GST on expenditure: claimable as input tax credit. */
  gstPaid: number;
  /** GST on earnings: output tax owed to the government. */
  gstCollected: number;
  typeCount: number;
  /** Share of extracted values reviewers accepted without changing. */
  accuracy: { checked: number; unchanged: number; rate: number | null };
  monthly: MonthBucket[];
  topVendors: Bucket[];
  topCustomers: Bucket[];
  byType: Bucket[];
  /** Fields reviewers corrected most often: value = correction rate 0..1. */
  corrections: Bucket[];
  recent: { doc: DocumentRecord; amount: number | null; party: string | null; flow: MoneyFlow }[];
}

const MONTH = new Intl.DateTimeFormat('en-IN', { month: 'short' });
const MONTH_YEAR = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric' });

function addTo(map: Map<string, Bucket>, key: string, amount: number) {
  const b = map.get(key) ?? { key, label: key, value: 0, count: 0 };
  b.value += amount;
  b.count++;
  map.set(key, b);
}

export function computeInsights(docs: DocumentRecord[], templates: DocumentTemplate[]): Insights {
  const templatesById = new Map(templates.map((t) => [t.id, t]));
  const approved = docs.filter((d) => d.status === 'approved' && templatesById.has(d.templateId));

  let expense = 0;
  let income = 0;
  let gstPaid = 0;
  let gstCollected = 0;
  let hasExpense = false;
  let hasIncome = false;
  let checked = 0;
  let unchanged = 0;
  const months = new Map<string, MonthBucket>();
  const vendors = new Map<string, Bucket>();
  const customers = new Map<string, Bucket>();
  const types = new Map<string, Bucket>();
  const fieldStats = new Map<string, { seen: number; corrected: number }>();
  const recent: Insights['recent'] = [];

  for (const doc of approved) {
    const t = templatesById.get(doc.templateId)!;
    const flow: MoneyFlow = t.moneyFlow ?? 'none';
    const keys = summaryKeys(t);
    const amount = keys.amount ? parseAmount(doc.fields[keys.amount]?.value) : null;
    const party = keys.party ? doc.fields[keys.party]?.value ?? null : null;

    if (flow !== 'none') {
      const value = amount ?? 0;
      const tax = keys.tax.reduce((s, k) => s + (parseAmount(doc.fields[k]?.value) ?? 0), 0);
      const date = (keys.date && doc.fields[keys.date]?.value) || doc.uploadedAt.slice(0, 10);
      const monthKey = date.slice(0, 7);
      const m = months.get(monthKey) ?? { key: monthKey, label: monthKey, expense: 0, income: 0, count: 0 };
      m.count++;
      if (flow === 'expense') {
        hasExpense = true;
        expense += value;
        gstPaid += tax;
        m.expense += value;
        if (party) addTo(vendors, party, value);
      } else {
        hasIncome = true;
        income += value;
        gstCollected += tax;
        m.income += value;
        if (party) addTo(customers, party, value);
      }
      months.set(monthKey, m);
    }

    const ty = types.get(t.id) ?? { key: t.id, label: t.name, value: 0, count: 0 };
    ty.value++;
    ty.count++;
    types.set(t.id, ty);

    // Grouped by label, so "Buyer name" on purchase and sales invoices counts as one field.
    const tally = (label: string, corrected: boolean) => {
      const s = fieldStats.get(label) ?? { seen: 0, corrected: 0 };
      s.seen++;
      if (corrected) s.corrected++;
      fieldStats.set(label, s);
      checked++;
      if (!corrected) unchanged++;
    };
    for (const f of t.fields) {
      const ev = doc.fields[f.key];
      if (ev) tally(f.label, ev.originalValue !== undefined);
    }
    for (const li of doc.lineItems) {
      for (const c of t.lineItems.columns) {
        const ev = li.cells[c.key];
        if (ev) tally(`Line item ${c.label}`, ev.originalValue !== undefined);
      }
    }
    recent.push({ doc, amount, party, flow });
  }

  const ranked = (m: Map<string, Bucket>) => [...m.values()].sort((a, b) => b.value - a.value).slice(0, 6);

  return {
    approvedCount: approved.length,
    pending: docs.filter((d) => d.status === 'needs_review'),
    failedCount: docs.filter((d) => d.status === 'failed').length,
    extractingCount: docs.filter((d) => d.status === 'extracting').length,
    expense,
    income,
    net: income - expense,
    hasExpense,
    hasIncome,
    gstPaid,
    gstCollected,
    typeCount: types.size,
    accuracy: { checked, unchanged, rate: checked ? unchanged / checked : null },
    monthly: lastTwelveMonths(months),
    topVendors: ranked(vendors),
    topCustomers: ranked(customers),
    byType: [...types.values()].sort((a, b) => b.value - a.value),
    corrections: [...fieldStats.entries()]
      .filter(([, s]) => s.corrected > 0)
      .map(([label, s]) => ({ key: label, label, value: s.corrected / s.seen, count: s.corrected }))
      .sort((a, b) => b.value - a.value || b.count - a.count)
      .slice(0, 5),
    recent: recent.sort((a, b) => b.doc.updatedAt.localeCompare(a.doc.updatedAt)).slice(0, 6),
  };
}

/** The 12 months ending at the latest month that has data, with empty months filled in. */
function lastTwelveMonths(months: Map<string, MonthBucket>): MonthBucket[] {
  if (!months.size) return [];
  const latest = [...months.keys()].sort().at(-1)!;
  const [y, m] = latest.split('-').map(Number);
  const out: MonthBucket[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    const key = d.toISOString().slice(0, 7);
    const b = months.get(key);
    out.push({
      key,
      label: i === 11 || d.getUTCMonth() === 0 ? MONTH_YEAR.format(d) : MONTH.format(d),
      expense: b?.expense ?? 0,
      income: b?.income ?? 0,
      count: b?.count ?? 0,
    });
  }
  return out;
}
