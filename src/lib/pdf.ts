import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { buildPageText, type PageText } from './textLayout';

export type { PageText, TextBox, TextLine } from './textLayout';
export { groupLines } from './textLayout';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export async function openPdf(file: Blob): Promise<PDFDocumentProxy> {
  const data = new Uint8Array(await file.arrayBuffer());
  return pdfjs.getDocument({ data }).promise;
}

export async function getPageText(page: PDFPageProxy): Promise<PageText> {
  const content = await page.getTextContent();
  return buildPageText(page.pageNumber, page.getViewport({ scale: 1 }), content.items);
}

export async function readAllText(doc: PDFDocumentProxy): Promise<PageText[]> {
  const pages: PageText[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    pages.push(await getPageText(await doc.getPage(i)));
  }
  return pages;
}

export async function loadPdfText(file: Blob): Promise<PageText[]> {
  const doc = await openPdf(file);
  try {
    return await readAllText(doc);
  } finally {
    void doc.destroy();
  }
}
