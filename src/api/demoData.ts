import { gstinCheckChar } from '../lib/validation';
import { seedTemplates } from './seed';
import type { DocumentRecord, DocumentTemplate, ExtractedValue, LineItem } from './types';

/**
 * Plausible approved invoices and purchase orders spread over the last nine
 * months, so the dashboard and data table have something to show. Demo records
 * have no PDF attached. About 1 in 15 values carries a reviewer correction, so
 * the accuracy insights look realistic.
 */

type ItemSpec = [description: string, hsn: string, minRate: number, maxRate: number];
interface Vendor {
  name: string;
  pan: string;
  state: number;
  prefix: string;
  items: ItemSpec[];
}

const BUYER = { name: 'Bluefin Retail LLP', gstin: '27AAQFB7310K1Z' };
const VENDORS: Vendor[] = [
  { name: 'Acme Cloud Services Pvt Ltd', pan: 'AAKCA4821M', state: 29, prefix: 'INV-2026-', items: [['Cloud hosting', '998315', 32000, 58000], ['Managed backup (per TB)', '998315', 2200, 2800], ['Support hours', '998313', 1200, 1800]] },
  { name: 'Shree Ganesh Traders', pan: 'ABCPG5521R', state: 27, prefix: 'SGT/26/', items: [['A4 Copier Paper 75 GSM (ream)', '4802', 230, 260], ['Stapler HD-10', '8472', 160, 200], ['Whiteboard Marker (box of 10)', '9608', 300, 340]] },
  { name: 'Northwind Logistics', pan: 'AAGCN6612D', state: 33, prefix: 'NWL-', items: [['Full truck load Chennai to Mumbai', '996511', 36000, 41000], ['Loading and unloading', '996719', 2000, 2500]] },
  { name: 'Kaveri Facility Management', pan: 'AAFCK2201H', state: 27, prefix: 'KFM-', items: [['Housekeeping services', '998533', 42000, 46000], ['Pest control', '998531', 3500, 4200]] },
  { name: 'Indus Power Solutions', pan: 'AADCI9031L', state: 24, prefix: 'IPS/', items: [['UPS maintenance contract', '998714', 8000, 9500], ['Battery replacement 12V', '8507', 6400, 7200]] },
  { name: 'Lotus Print House', pan: 'AAJFL4410Q', state: 27, prefix: 'LPH', items: [['Shelf labels (1000 pcs)', '4821', 1800, 2400], ['Promotional standees', '4911', 4500, 6000]] },
  { name: 'Vertex Software India Pvt Ltd', pan: 'AAECV7781B', state: 29, prefix: 'VX-', items: [['POS licence (per terminal)', '997331', 4200, 4800], ['Implementation services', '998314', 15000, 22000]] },
  { name: 'Gupta Electricals', pan: 'AHVPG3390K', state: 7, prefix: 'GE-', items: [['LED panel light 40W', '9405', 950, 1150], ['Electrical rewiring', '995461', 12000, 18000]] },
];

function prng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

const gstinOf = (state: number, pan: string) => {
  const first14 = `${String(state).padStart(2, '0')}${pan}1Z`;
  return first14 + gstinCheckChar(first14);
};

/** What a plausible model mistake on this field looks like. */
function misread(key: string, value: string | null, rand: () => number): string | null {
  if (value === null) return rand() < 0.5 ? null : '2026-01-01';
  switch (key) {
    case 'buyer_name':
    case 'vendor_name':
    case 'supplier_name':
      return value.replace(/ (Pvt Ltd|LLP)$/, '');
    case 'invoice_number':
    case 'po_number':
      return value.replace(/0/, 'O');
    case 'place_of_supply':
      return 'Maharashtra';
    case 'hsn_sac':
      return value.slice(0, 4);
    case 'due_date':
      return null;
    default:
      return value.replace(/\.00$/, '0.00');
  }
}

const ERROR_RATE: Record<string, number> = { buyer_name: 0.22, due_date: 0.18, place_of_supply: 0.14, hsn_sac: 0.1, vendor_name: 0.09, invoice_number: 0.06 };

export function buildDemoDocuments(now = new Date()): DocumentRecord[] {
  const rand = prng(42);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const between = (a: number, b: number) => Math.round(a + rand() * (b - a));
  const docs: DocumentRecord[] = [];

  const value = (key: string, v: string | null, approved: boolean): ExtractedValue => {
    // Pending documents get more low-confidence values, so verifying them has something to do.
    const wrong = rand() < (ERROR_RATE[key] ?? 0.02) * (approved ? 1 : 2.5);
    const ev: ExtractedValue = { value: v, confidence: wrong ? 0.55 + rand() * 0.25 : 0.86 + rand() * 0.13 };
    if (approved) {
      ev.reviewed = true;
      if (wrong) {
        const original = misread(key, v, rand);
        if (original !== v) ev.originalValue = original;
      }
    }
    return ev;
  };

  const TOTAL = 46;
  for (let i = 0; i < TOTAL; i++) {
    const vendor = pick(VENDORS);
    const isPo = i % 7 === 6;
    const pendingReview = i >= TOTAL - 3;
    const approved = !pendingReview;
    // Older documents are sparser, so the monthly chart has a rising trend.
    const daysAgo = pendingReview ? between(0, 3) : Math.floor(Math.pow(rand(), 1.4) * 270);
    const date = new Date(now.getTime() - daysAgo * 86400000);
    const iso = date.toISOString().slice(0, 10);
    const due = new Date(date.getTime() + 30 * 86400000).toISOString().slice(0, 10);
    const number = `${vendor.prefix}${isPo ? 'PO' : ''}${String(1000 + i * 7).padStart(4, '0')}`;

    const lineItems: LineItem[] = [];
    let subtotal = 0;
    const count = between(1, vendor.items.length);
    for (const [description, hsn, lo, hi] of vendor.items.slice(0, count)) {
      const qty = description.includes('hosting') || description.includes('contract') || description.includes('services') ? 1 : between(1, 20);
      const rate = between(lo, hi);
      const amount = qty * rate;
      subtotal += amount;
      const cells: Record<string, ExtractedValue> = {
        description: value('description', description, approved),
        quantity: value('quantity', String(qty), approved),
        unit_price: value('unit_price', rate.toFixed(2), approved),
        amount: value('amount', amount.toFixed(2), approved),
      };
      if (!isPo) cells.hsn_sac = value('hsn_sac', hsn, approved);
      lineItems.push({ id: `demo${i}-${lineItems.length}`, cells });
    }

    const intraState = vendor.state === 27;
    const cgst = intraState ? subtotal * 0.09 : null;
    const igst = intraState ? null : subtotal * 0.18;
    const total = subtotal + (cgst ?? 0) * 2 + (igst ?? 0);
    const vendorGstin = gstinOf(vendor.state, vendor.pan);

    const raw: Record<string, string | null> = isPo
      ? // POs are raised before tax, so their total is just the line items.
        { po_number: number, po_date: iso, supplier_name: vendor.name, supplier_gstin: vendorGstin, delivery_date: due, total: subtotal.toFixed(2) }
      : {
          vendor_name: vendor.name,
          vendor_gstin: vendorGstin,
          buyer_name: BUYER.name,
          buyer_gstin: BUYER.gstin + gstinCheckChar(BUYER.gstin),
          invoice_number: number,
          invoice_date: iso,
          due_date: rand() < 0.7 ? due : null,
          place_of_supply: 'Maharashtra (27)',
          subtotal: subtotal.toFixed(2),
          cgst: cgst?.toFixed(2) ?? null,
          sgst: cgst?.toFixed(2) ?? null,
          igst: igst?.toFixed(2) ?? null,
          total: total.toFixed(2),
        };
    if (isPo) lineItems.forEach((li) => delete li.cells.hsn_sac);

    const uploaded = new Date(date.getTime() + between(1, 4) * 86400000);
    const uploadedAt = (uploaded > now ? now : uploaded).toISOString();
    docs.push({
      id: `demo-${String(i).padStart(3, '0')}`,
      fileName: `${vendor.name.split(' ')[0].toLowerCase()}-${number.replace(/[/]/g, '-')}.pdf`,
      fileSize: between(38000, 260000),
      templateId: isPo ? 'tpl-purchase-order' : 'tpl-invoice-gst',
      templateName: isPo ? 'Purchase Order' : 'GST Invoice',
      status: approved ? 'approved' : 'needs_review',
      uploadedAt,
      updatedAt: uploadedAt,
      fields: Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, value(k, v, approved)])),
      lineItems,
    });
  }
  return [...docs, ...buildSalesInvoices(now)];
}

/**
 * Demo-only "Sales Invoice" type: the same GST invoice format as the purchase one, but money
 * coming in. Direction belongs to the type, so issued and received invoices are two types.
 */
export function demoTemplates(): DocumentTemplate[] {
  const invoice = seedTemplates()[0];
  return [
    {
      ...invoice,
      id: 'tpl-sales-invoice',
      name: 'Sales Invoice',
      description: 'GST tax invoices you issued to customers.',
      moneyFlow: 'income',
      fields: invoice.fields.map((f) =>
        f.key === 'vendor_name'
          ? { ...f, hint: 'Your company, as the seller' }
          : f.key === 'buyer_name'
            ? { ...f, required: true, hint: 'The customer being billed' }
            : f,
      ),
    },
  ];
}

const SELLER = { name: 'Bluefin Retail LLP', gstin: '27AAQFB7310K1Z' };
const CUSTOMERS = [
  { name: 'Sunrise Mart Pvt Ltd', pan: 'AAHCS4410P', state: 27 },
  { name: 'Urban Basket Stores LLP', pan: 'AAJFU2231K', state: 27 },
  { name: 'Coastal Supermarkets Pvt Ltd', pan: 'AADCC7781M', state: 32 },
  { name: 'Metro Wholesale Club', pan: 'AAKFM5520Q', state: 29 },
  { name: 'Green Valley Organics', pan: 'ABDPG9087L', state: 24 },
];
const PRODUCTS: ItemSpec[] = [
  ['Basmati rice 25 kg bag', '1006', 1850, 2100],
  ['Sunflower oil 15 L tin', '1512', 2300, 2600],
  ['Toor dal 30 kg bag', '0713', 3600, 4100],
  ['Wheat atta 10 kg bag', '1101', 420, 480],
];

/** Invoices the demo company issued: groceries at 5% GST, split CGST/SGST within Maharashtra. */
function buildSalesInvoices(now: Date): DocumentRecord[] {
  const rand = prng(7); // separate stream, so the purchase-side demo data stays unchanged
  const between = (a: number, b: number) => Math.round(a + rand() * (b - a));
  const value = (key: string, v: string | null): ExtractedValue => {
    const wrong = rand() < (ERROR_RATE[key] ?? 0.02);
    const ev: ExtractedValue = { value: v, confidence: wrong ? 0.55 + rand() * 0.25 : 0.86 + rand() * 0.13, reviewed: true };
    if (wrong) {
      const original = misread(key, v, rand);
      if (original !== v) ev.originalValue = original;
    }
    return ev;
  };
  const sellerGstin = SELLER.gstin + gstinCheckChar(SELLER.gstin);
  const docs: DocumentRecord[] = [];

  for (let i = 0; i < 26; i++) {
    const customer = CUSTOMERS[Math.floor(rand() * CUSTOMERS.length)];
    const daysAgo = Math.floor(Math.pow(rand(), 1.2) * 270);
    const date = new Date(now.getTime() - daysAgo * 86400000);
    const iso = date.toISOString().slice(0, 10);
    const number = `BRL/26/${String(101 + i).padStart(3, '0')}`;

    const lineItems: LineItem[] = [];
    let subtotal = 0;
    for (const [description, hsn, lo, hi] of PRODUCTS.slice(0, between(2, PRODUCTS.length))) {
      const qty = between(10, 50);
      const rate = between(lo, hi);
      subtotal += qty * rate;
      lineItems.push({
        id: `sale${i}-${lineItems.length}`,
        cells: {
          description: value('description', description),
          hsn_sac: value('hsn_sac', hsn),
          quantity: value('quantity', String(qty)),
          unit_price: value('unit_price', rate.toFixed(2)),
          amount: value('amount', (qty * rate).toFixed(2)),
        },
      });
    }
    const intraState = customer.state === 27;
    const half = intraState ? subtotal * 0.025 : null;
    const igst = intraState ? null : subtotal * 0.05;
    const total = subtotal + (half ?? 0) * 2 + (igst ?? 0);
    const customerGstin = gstinOf(customer.state, customer.pan);
    const raw: Record<string, string | null> = {
      vendor_name: SELLER.name,
      vendor_gstin: sellerGstin,
      buyer_name: customer.name,
      buyer_gstin: customerGstin,
      invoice_number: number,
      invoice_date: iso,
      due_date: new Date(date.getTime() + 15 * 86400000).toISOString().slice(0, 10),
      place_of_supply: `State ${customer.state}`,
      subtotal: subtotal.toFixed(2),
      cgst: half?.toFixed(2) ?? null,
      sgst: half?.toFixed(2) ?? null,
      igst: igst?.toFixed(2) ?? null,
      total: total.toFixed(2),
    };
    const uploaded = new Date(Math.min(now.getTime(), date.getTime() + between(0, 2) * 86400000)).toISOString();
    docs.push({
      id: `demo-s-${String(i).padStart(3, '0')}`,
      fileName: `bluefin-${number.replace(/\//g, '-')}.pdf`,
      fileSize: between(30000, 120000),
      templateId: 'tpl-sales-invoice',
      templateName: 'Sales Invoice',
      status: 'approved',
      uploadedAt: uploaded,
      updatedAt: uploaded,
      fields: Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, value(k, v)])),
      lineItems,
    });
  }
  return docs;
}
