import { clear, del, get, set, update } from 'idb-keyval';
import type { Api } from './client';
import { loadPdfText } from '../lib/pdf';
import { buildDemoDocuments, demoTemplates } from './demoData';
import { extractFromPages } from './mockExtractor';
import { seedTemplates } from './seed';
import type { DocumentRecord, DocumentTemplate } from './types';

/**
 * In-browser stand-in for the backend. Data lives in IndexedDB, so it survives
 * reloads but stays on this machine. Extraction runs in the background, like
 * the real job queue will.
 */
const TEMPLATES = 'templates';
const DOCUMENTS = 'documents';
const fileKey = (id: string) => `file:${id}`;
const MAX_FILE_BYTES = 20 * 1024 * 1024;

const now = () => new Date().toISOString();
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const newId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

export function createMockApi(): Api {
  const running = new Set<string>();

  async function loadTemplates(): Promise<DocumentTemplate[]> {
    const stored = await get<DocumentTemplate[]>(TEMPLATES);
    // Types saved before money flow existed: the built-in invoice is an expense, the rest aren't counted.
    if (stored) return stored.map((t) => ({ ...t, moneyFlow: t.moneyFlow ?? (t.id === 'tpl-invoice-gst' ? 'expense' : 'none') }));
    const seeded = seedTemplates();
    await set(TEMPLATES, seeded);
    return seeded;
  }

  async function loadDocuments(): Promise<DocumentRecord[]> {
    return (await get<DocumentRecord[]>(DOCUMENTS)) ?? [];
  }

  async function findDocument(id: string): Promise<DocumentRecord> {
    const doc = (await loadDocuments()).find((d) => d.id === id);
    if (!doc) throw new Error('Document not found');
    return doc;
  }

  async function findTemplate(id: string): Promise<DocumentTemplate> {
    const tpl = (await loadTemplates()).find((t) => t.id === id);
    if (!tpl) throw new Error('Template not found');
    return tpl;
  }

  async function updateDocument(id: string, fn: (d: DocumentRecord) => DocumentRecord): Promise<DocumentRecord> {
    const out: { doc?: DocumentRecord } = {};
    await update<DocumentRecord[]>(DOCUMENTS, (docs = []) =>
      docs.map((d) => (d.id === id ? (out.doc = fn(d)) : d)),
    );
    if (!out.doc) throw new Error('Document not found');
    return out.doc;
  }

  async function extract(id: string): Promise<void> {
    if (running.has(id)) return;
    running.add(id);
    try {
      const doc = await findDocument(id);
      const tpl = await findTemplate(doc.templateId).catch(() => {
        throw new Error('The template for this document was deleted');
      });
      const file = await get<Blob>(fileKey(id));
      if (!file) throw new Error('The uploaded file is missing');
      await delay(700 + Math.random() * 1300); // feel like a model call
      const result = extractFromPages(await loadPdfText(file), tpl);
      await updateDocument(id, (d) => ({ ...d, ...result, status: 'needs_review', error: undefined, updatedAt: now() }));
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      await updateDocument(id, (d) => ({ ...d, status: 'failed', error, updatedAt: now() })).catch(() => undefined);
    } finally {
      running.delete(id);
    }
  }

  return {
    async listTemplates() {
      return loadTemplates();
    },

    getTemplate: findTemplate,

    async saveTemplate(input) {
      await loadTemplates(); // make sure seeds exist before updating
      const ts = now();
      const out: { tpl?: DocumentTemplate } = {};
      await update<DocumentTemplate[]>(TEMPLATES, (list = []) => {
        if (input.id) {
          return list.map((t) => (t.id === input.id ? (out.tpl = { ...t, ...input, id: t.id, updatedAt: ts }) : t));
        }
        out.tpl = { ...input, id: newId('tpl'), createdAt: ts, updatedAt: ts };
        return [...list, out.tpl];
      });
      if (!out.tpl) throw new Error('Template not found');
      return out.tpl;
    },

    async deleteTemplate(id) {
      const inUse = (await loadDocuments()).filter((d) => d.templateId === id).length;
      if (inUse) throw new Error(`${inUse} document(s) use this template. Delete them first.`);
      await update<DocumentTemplate[]>(TEMPLATES, (list = []) => list.filter((t) => t.id !== id));
    },

    async listDocuments() {
      const docs = await loadDocuments();
      // Resume extractions interrupted by a page reload.
      docs.filter((d) => d.status === 'extracting' && !running.has(d.id)).forEach((d) => void extract(d.id));
      return [...docs].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
    },

    getDocument: findDocument,

    async getDocumentFile(id) {
      const file = await get<Blob>(fileKey(id));
      if (!file) throw new Error('File not found');
      return file;
    },

    async uploadDocument(file, templateId) {
      if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
        throw new Error('Only PDF files are supported');
      }
      if (file.size > MAX_FILE_BYTES) throw new Error('File is larger than 20 MB');
      const tpl = await findTemplate(templateId);
      const ts = now();
      const doc: DocumentRecord = {
        id: newId('doc'),
        fileName: file.name,
        fileSize: file.size,
        templateId: tpl.id,
        templateName: tpl.name,
        status: 'extracting',
        uploadedAt: ts,
        updatedAt: ts,
        fields: {},
        lineItems: [],
      };
      await set(fileKey(doc.id), file);
      await update<DocumentRecord[]>(DOCUMENTS, (docs = []) => [...docs, doc]);
      void extract(doc.id);
      return doc;
    },

    async retryExtraction(id) {
      const doc = await updateDocument(id, (d) => ({ ...d, status: 'extracting', error: undefined, updatedAt: now() }));
      void extract(id);
      return doc;
    },

    async saveReview(id, { fields, lineItems, approve }) {
      return updateDocument(id, (d) => ({
        ...d,
        fields,
        lineItems,
        status: approve ? 'approved' : 'needs_review',
        updatedAt: now(),
      }));
    },

    async deleteDocument(id) {
      await update<DocumentRecord[]>(DOCUMENTS, (docs = []) => docs.filter((d) => d.id !== id));
      await del(fileKey(id));
    },
  };
}

/** Adds demo documents (no PDFs) so the dashboard has data. Mock API only. */
export async function loadDemoData(): Promise<void> {
  const templates = (await get<DocumentTemplate[]>(TEMPLATES)) ?? [];
  const missing = [...seedTemplates(), ...demoTemplates()].filter((s) => !templates.some((t) => t.id === s.id));
  await set(TEMPLATES, [...templates, ...missing]);
  const demo = buildDemoDocuments();
  await update<DocumentRecord[]>(DOCUMENTS, (docs = []) => [...docs.filter((d) => !d.id.startsWith('demo-')), ...demo]);
}

/** Wipes every template, document and file stored by the mock API. */
export async function clearAllData(): Promise<void> {
  await clear();
}

const DEMO_SEEDED = 'demo-seeded';

/** First visit to the demo: fill it with demo data so the dashboard isn't empty. Runs once per browser. */
export async function ensureDemoData(): Promise<void> {
  if (await get<boolean>(DEMO_SEEDED)) return;
  await loadDemoData();
  await set(DEMO_SEEDED, true);
}

/** Back to a fresh demo: wipe everything, then reload the demo data. */
export async function resetDemo(): Promise<void> {
  await clearAllData();
  await loadDemoData();
  await set(DEMO_SEEDED, true);
}
