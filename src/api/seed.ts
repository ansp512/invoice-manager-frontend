import { LINE_ITEMS_SOURCE, type DocumentTemplate } from './types';

const CREATED = '2026-11-17T00:00:00.000Z';

export function seedTemplates(): DocumentTemplate[] {
  return [
    {
      id: 'tpl-invoice-gst',
      name: 'GST Invoice',
      description: 'Indian tax invoice with GSTINs, CGST/SGST/IGST and line items.',
      fields: [
        { key: 'vendor_name', label: 'Vendor name', type: 'text', required: true, hint: 'Legal name of the seller issuing the invoice' },
        { key: 'vendor_gstin', label: 'Vendor GSTIN', type: 'gstin', required: true },
        { key: 'buyer_name', label: 'Buyer name', type: 'text', required: false, hint: 'The "Bill To" party' },
        { key: 'buyer_gstin', label: 'Buyer GSTIN', type: 'gstin', required: false },
        { key: 'invoice_number', label: 'Invoice number', type: 'text', required: true },
        { key: 'invoice_date', label: 'Invoice date', type: 'date', required: true },
        { key: 'due_date', label: 'Due date', type: 'date', required: false },
        { key: 'place_of_supply', label: 'Place of supply', type: 'text', required: false },
        { key: 'subtotal', label: 'Taxable value', type: 'currency', required: true, hint: 'Total before tax' },
        { key: 'cgst', label: 'CGST', type: 'currency', required: false },
        { key: 'sgst', label: 'SGST', type: 'currency', required: false },
        { key: 'igst', label: 'IGST', type: 'currency', required: false },
        { key: 'total', label: 'Invoice total', type: 'currency', required: true, hint: 'Grand total including tax' },
      ],
      lineItems: {
        enabled: true,
        columns: [
          { key: 'description', label: 'Description', type: 'text', required: true },
          { key: 'hsn_sac', label: 'HSN/SAC', type: 'text', required: false },
          { key: 'quantity', label: 'Qty', type: 'number', required: false },
          { key: 'unit_price', label: 'Rate', type: 'currency', required: false },
          { key: 'amount', label: 'Amount', type: 'currency', required: true },
        ],
        amountColumn: 'amount',
      },
      rules: {
        sumRules: [
          { target: 'subtotal', sources: [LINE_ITEMS_SOURCE] },
          { target: 'total', sources: ['subtotal', 'cgst', 'sgst', 'igst'] },
        ],
        duplicateKeys: ['vendor_gstin', 'invoice_number'],
        tolerance: 1,
      },
      moneyFlow: 'expense',
      createdAt: CREATED,
      updatedAt: CREATED,
    },
    {
      id: 'tpl-purchase-order',
      name: 'Purchase Order',
      description: 'Purchase order raised to a supplier.',
      fields: [
        { key: 'po_number', label: 'PO number', type: 'text', required: true },
        { key: 'po_date', label: 'PO date', type: 'date', required: true },
        { key: 'supplier_name', label: 'Supplier name', type: 'text', required: true },
        { key: 'supplier_gstin', label: 'Supplier GSTIN', type: 'gstin', required: false },
        { key: 'delivery_date', label: 'Delivery date', type: 'date', required: false },
        { key: 'total', label: 'Order total', type: 'currency', required: true },
      ],
      lineItems: {
        enabled: true,
        columns: [
          { key: 'description', label: 'Description', type: 'text', required: true },
          { key: 'quantity', label: 'Qty', type: 'number', required: false },
          { key: 'unit_price', label: 'Rate', type: 'currency', required: false },
          { key: 'amount', label: 'Amount', type: 'currency', required: true },
        ],
        amountColumn: 'amount',
      },
      rules: {
        sumRules: [{ target: 'total', sources: [LINE_ITEMS_SOURCE] }],
        duplicateKeys: ['supplier_name', 'po_number'],
        tolerance: 1,
      },
      // A PO is a commitment; the spend arrives later as the supplier's invoice. Counting both would double-count.
      moneyFlow: 'none',
      createdAt: CREATED,
      updatedAt: CREATED,
    },
  ];
}
