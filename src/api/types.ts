// Shared API types. These mirror the DTOs the Spring Boot backend will expose,
// so keep them in sync when the backend lands.

export type FieldType = 'text' | 'number' | 'currency' | 'date' | 'gstin';

export const FIELD_TYPES: { value: FieldType; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'currency', label: 'Amount (₹)' },
  { value: 'date', label: 'Date' },
  { value: 'gstin', label: 'GSTIN' },
];

export interface FieldDef {
  /** Stable machine key, e.g. `invoice_number`. */
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  /** Extra guidance passed to the LLM, e.g. "Seller's legal name, not the brand". */
  hint?: string;
}

export interface LineItemsDef {
  enabled: boolean;
  columns: FieldDef[];
  /** Column summed when a sum rule uses LINE_ITEMS_SOURCE. */
  amountColumn?: string;
}

/** Source key in a SumRule that means "sum of the line items' amount column". */
export const LINE_ITEMS_SOURCE = '$lineItems';

/** `target` must equal the sum of `sources` (field keys or LINE_ITEMS_SOURCE). */
export interface SumRule {
  target: string;
  sources: string[];
}

export interface TemplateRules {
  sumRules: SumRule[];
  /** Two documents with equal values for all of these keys are flagged as duplicates. */
  duplicateKeys: string[];
  /** Allowed rounding difference for sum rules, in currency units. */
  tolerance: number;
}

/** Which way a document type moves money; drives the dashboard's spend and earnings insights. */
export type MoneyFlow = 'expense' | 'income' | 'none';

export const MONEY_FLOWS: { value: MoneyFlow; label: string; description: string; color: string }[] = [
  { value: 'expense', label: 'Expenditure', description: 'Money going out: bills and invoices from suppliers.', color: '#2a78d6' },
  { value: 'income', label: 'Earning', description: 'Money coming in: invoices you issue to customers, receipts.', color: '#eb6834' },
  { value: 'none', label: 'Not counted', description: 'Commitments like purchase orders, or forms like KYC.', color: '#94a3b8' },
];

export function moneyFlowInfo(flow: MoneyFlow | undefined) {
  return MONEY_FLOWS.find((f) => f.value === flow) ?? MONEY_FLOWS[2];
}

export interface DocumentTemplate {
  id: string;
  name: string;
  description: string;
  fields: FieldDef[];
  lineItems: LineItemsDef;
  rules: TemplateRules;
  moneyFlow: MoneyFlow;
  createdAt: string;
  updatedAt: string;
}

export type TemplateInput = Omit<DocumentTemplate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };

/** Where the model says a value came from: the verbatim text and its 1-based page. */
export interface SourceRef {
  page: number;
  text: string;
}

export interface ExtractedValue {
  /** Normalised value: ISO dates (YYYY-MM-DD), plain decimals for amounts. */
  value: string | null;
  /** 0..1 */
  confidence: number;
  source?: SourceRef;
  /** Set when a reviewer changed the value; holds what the model returned. */
  originalValue?: string | null;
  /** A reviewer edited or explicitly confirmed this value. */
  reviewed?: boolean;
}

export interface LineItem {
  id: string;
  cells: Record<string, ExtractedValue>;
}

export type DocumentStatus = 'extracting' | 'needs_review' | 'approved' | 'failed';

export interface DocumentRecord {
  id: string;
  fileName: string;
  fileSize: number;
  templateId: string;
  templateName: string;
  status: DocumentStatus;
  uploadedAt: string;
  updatedAt: string;
  fields: Record<string, ExtractedValue>;
  lineItems: LineItem[];
  error?: string;
}

export interface ReviewUpdate {
  fields: Record<string, ExtractedValue>;
  lineItems: LineItem[];
  approve: boolean;
}

/** Values below this confidence are flagged for the reviewer. */
export const CONFIDENCE_THRESHOLD = 0.8;

export function isFlagged(v: ExtractedValue | undefined): boolean {
  return !!v && !v.reviewed && v.confidence < CONFIDENCE_THRESHOLD;
}

/** Selection / issue key for a line-item cell. */
export function cellKey(itemId: string, column: string): string {
  return `li:${itemId}:${column}`;
}

export function parseCellKey(key: string): { itemId: string; column: string } | null {
  const m = /^li:([^:]+):(.+)$/.exec(key);
  return m ? { itemId: m[1], column: m[2] } : null;
}
