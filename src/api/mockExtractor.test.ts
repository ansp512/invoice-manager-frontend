// Runs the mock extractor over every sample PDF in ../samples and compares the
// result with its ground truth. It's an early version of the accuracy suite,
// which will run against the real LLM extractor once the backend exists.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { buildPageText, type PageText } from '../lib/textLayout';
import { extractFromPages } from './mockExtractor';
import { seedTemplates } from './seed';

const SAMPLES = join(__dirname, '..', '..', '..', 'samples');
const template = seedTemplates()[0];

interface Expected {
  fields: Record<string, string | null>;
  lineItems: Record<string, string>[];
}

async function readPages(path: string): Promise<PageText[]> {
  const doc = await getDocument({ data: new Uint8Array(readFileSync(path)) }).promise;
  const pages: PageText[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    pages.push(buildPageText(i, page.getViewport({ scale: 1 }), (await page.getTextContent()).items));
  }
  await doc.destroy();
  return pages;
}

const samples = readdirSync(SAMPLES).filter((f) => f.endsWith('.expected.json'));

describe.runIf(samples.length > 0)('mock extractor on sample invoices', () => {
  it.each(samples)('%s', async (name) => {
    const expected = JSON.parse(readFileSync(join(SAMPLES, name), 'utf8')) as Expected;
    const result = extractFromPages(await readPages(join(SAMPLES, name.replace('.expected.json', '.pdf'))), template);

    const fields = Object.fromEntries(Object.entries(result.fields).map(([k, v]) => [k, v.value]));
    expect(fields).toEqual(expected.fields);
    const rows = result.lineItems.map((li) => Object.fromEntries(Object.entries(li.cells).map(([k, v]) => [k, v.value])));
    expect(rows).toEqual(expected.lineItems);
  });
});
