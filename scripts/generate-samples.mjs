// Generates text-based sample GST invoices plus ground-truth JSON in ../samples.
// These seed the accuracy suite; add Kaggle/real documents alongside them later.
//
//   node scripts/generate-samples.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'samples');
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function gstin(first14) {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = CHARS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return first14 + CHARS[(36 - (sum % 36)) % 36];
}

const money = (n) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fixed = (n) => n.toFixed(2);

const BLUEFIN = { name: 'Bluefin Retail LLP', address: 'Unit 12, Marol Industrial Area, Andheri East, Mumbai, Maharashtra 400069', gstin: gstin('27AAQFB7310K1Z') };
const ACME = { name: 'Acme Cloud Services Pvt Ltd', address: '4th Floor, Prestige Tech Park, Bengaluru, Karnataka 560103', gstin: gstin('29AAKCA4821M1Z') };

const acmeInvoice = {
  vendor: ACME,
  buyer: BLUEFIN,
  number: 'INV-2024-0117',
  date: { printed: '15/03/2024', iso: '2024-03-15' },
  due: { printed: '14/04/2024', iso: '2024-04-14' },
  placeOfSupply: 'Maharashtra (27)',
  items: [
    { description: 'Cloud hosting - March 2024', hsn: '998315', qty: 1, rate: 45000 },
    { description: 'Managed backup (per TB)', hsn: '998315', qty: 4, rate: 2500 },
    { description: 'Support hours', hsn: '998313', qty: 12, rate: 1500 },
  ],
  tax: 'igst',
};

const SAMPLES = [
  { file: 'invoice-001-acme', ...acmeInvoice },
  {
    file: 'invoice-002-shree-ganesh',
    vendor: { name: 'Shree Ganesh Traders', address: '221 Laxmi Road, Pune, Maharashtra 411002', gstin: gstin('27ABCPG5521R1Z') },
    buyer: BLUEFIN,
    number: 'SGT/23-24/0892',
    date: { printed: '02-Feb-2024', iso: '2024-02-02' },
    placeOfSupply: 'Maharashtra (27)',
    items: [
      { description: 'A4 Copier Paper 75 GSM (ream)', hsn: '4802', qty: 50, rate: 245 },
      { description: 'Stapler HD-10', hsn: '8472', qty: 10, rate: 180 },
      { description: 'Whiteboard Marker (box of 10)', hsn: '9608', qty: 6, rate: 320 },
    ],
    tax: 'cgst+sgst',
  },
  // Same vendor + invoice number as 001: should be flagged as a duplicate.
  { file: 'invoice-003-acme-resent', ...acmeInvoice },
  {
    // Printed total is off by ₹100 and the vendor GSTIN has a bad check
    // character: both should be caught by validation, not by the model.
    file: 'invoice-004-northwind-errors',
    vendor: { name: 'Northwind Logistics', address: '88 Anna Salai, Chennai, Tamil Nadu 600002', gstin: '33AAGCN6612D1ZQ' },
    buyer: BLUEFIN,
    number: 'NWL-5531',
    date: { printed: 'March 28, 2024', iso: '2024-03-28' },
    due: { printed: 'April 27, 2024', iso: '2024-04-27' },
    placeOfSupply: 'Maharashtra (27)',
    items: [
      { description: 'Full truck load Chennai to Mumbai', hsn: '996511', qty: 2, rate: 38500 },
      { description: 'Loading and unloading', hsn: '996719', qty: 2, rate: 2200 },
    ],
    tax: 'igst',
    totalError: 100,
  },
];

async function render(s) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Tax invoice ${s.number}`);
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const grey = rgb(0.35, 0.35, 0.4);

  const text = (str, x, top, { size = 9, f = font, color = rgb(0.1, 0.1, 0.12), align = 'left' } = {}) => {
    const w = f.widthOfTextAtSize(str, size);
    page.drawText(str, { x: align === 'right' ? x - w : x, y: 842 - top, size, font: f, color });
  };
  const rule = (top) => page.drawLine({ start: { x: 50, y: 842 - top }, end: { x: 545, y: 842 - top }, thickness: 0.6, color: rgb(0.8, 0.8, 0.85) });

  text(s.vendor.name, 50, 60, { size: 16, f: bold });
  text('TAX INVOICE', 545, 60, { size: 13, f: bold, align: 'right', color: rgb(0.25, 0.3, 0.7) });
  text(s.vendor.address, 50, 78, { color: grey });
  text(`GSTIN: ${s.vendor.gstin}`, 50, 92);
  text(`Invoice No: ${s.number}`, 380, 92);
  text(`Invoice Date: ${s.date.printed}`, 380, 106);
  if (s.due) text(`Due Date: ${s.due.printed}`, 380, 120);

  text('Bill To:', 50, 150, { f: bold });
  text(`Place of Supply: ${s.placeOfSupply}`, 380, 150);
  text(s.buyer.name, 50, 164);
  text(s.buyer.address, 50, 178, { color: grey });
  text(`GSTIN: ${s.buyer.gstin}`, 50, 192);

  rule(218);
  const cols = { desc: 50, hsn: 290, qty: 385, rate: 460, amount: 545 };
  text('Description', cols.desc, 232, { f: bold });
  text('HSN/SAC', cols.hsn, 232, { f: bold });
  text('Qty', cols.qty, 232, { f: bold, align: 'right' });
  text('Rate', cols.rate, 232, { f: bold, align: 'right' });
  text('Amount (INR)', cols.amount, 232, { f: bold, align: 'right' });
  rule(240);

  let top = 256;
  let subtotal = 0;
  for (const it of s.items) {
    const amount = it.qty * it.rate;
    subtotal += amount;
    text(it.description, cols.desc, top);
    text(it.hsn, cols.hsn, top);
    text(String(it.qty), cols.qty, top, { align: 'right' });
    text(money(it.rate), cols.rate, top, { align: 'right' });
    text(money(amount), cols.amount, top, { align: 'right' });
    top += 18;
  }
  rule(top - 6);

  const taxes = s.tax === 'igst' ? { igst: subtotal * 0.18 } : { cgst: subtotal * 0.09, sgst: subtotal * 0.09 };
  const total = subtotal + Object.values(taxes).reduce((a, b) => a + b, 0) + (s.totalError ?? 0);
  top += 10;
  const summary = [
    ['Subtotal', subtotal],
    ...(taxes.cgst !== undefined ? [['CGST @ 9%', taxes.cgst], ['SGST @ 9%', taxes.sgst]] : [['IGST @ 18%', taxes.igst]]),
  ];
  for (const [label, value] of summary) {
    text(label, 380, top);
    text(money(value), cols.amount, top, { align: 'right' });
    top += 16;
  }
  text('Grand Total', 380, top + 4, { size: 11, f: bold });
  text(money(total), cols.amount, top + 4, { size: 11, f: bold, align: 'right' });
  text('Thank you for your business. Payment by NEFT to the account on file.', 50, 780, { size: 8, color: grey });

  const expected = {
    template: 'tpl-invoice-gst',
    fields: {
      vendor_name: s.vendor.name,
      vendor_gstin: s.vendor.gstin,
      buyer_name: s.buyer.name,
      buyer_gstin: s.buyer.gstin,
      invoice_number: s.number,
      invoice_date: s.date.iso,
      due_date: s.due?.iso ?? null,
      place_of_supply: s.placeOfSupply,
      subtotal: fixed(subtotal),
      cgst: taxes.cgst !== undefined ? fixed(taxes.cgst) : null,
      sgst: taxes.sgst !== undefined ? fixed(taxes.sgst) : null,
      igst: taxes.igst !== undefined ? fixed(taxes.igst) : null,
      total: fixed(total),
    },
    lineItems: s.items.map((it) => ({
      description: it.description,
      hsn_sac: it.hsn,
      quantity: String(it.qty),
      unit_price: fixed(it.rate),
      amount: fixed(it.qty * it.rate),
    })),
  };
  return { bytes: await pdf.save(), expected };
}

await mkdir(OUT, { recursive: true });
for (const s of SAMPLES) {
  const { bytes, expected } = await render(s);
  await writeFile(join(OUT, `${s.file}.pdf`), bytes);
  await writeFile(join(OUT, `${s.file}.expected.json`), JSON.stringify(expected, null, 2) + '\n');
  console.log(`wrote samples/${s.file}.pdf`);
}
