// Pure text-layout helpers, kept free of pdf.js runtime imports so they run in Node tests.

/** A run of text on a page, in page units (scale 1) with a top-left origin. */
export interface TextBox {
  str: string;
  x: number;
  /** Top edge. */
  y: number;
  w: number;
  h: number;
  /** Baseline, used to group items into lines. */
  base: number;
}

export interface PageText {
  /** 1-based. */
  page: number;
  width: number;
  height: number;
  items: TextBox[];
}

export interface TextLine {
  page: number;
  text: string;
  x: number;
  base: number;
}

interface RawTextItem {
  str: string;
  transform: number[];
  width: number;
}

/** Multiplies two PDF transform matrices (same as pdfjs Util.transform). */
function multiply(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

/** Converts pdf.js text content (at viewport scale 1) into top-left-origin boxes. */
export function buildPageText(
  page: number,
  viewport: { width: number; height: number; transform: number[] },
  rawItems: readonly object[],
): PageText {
  const items: TextBox[] = [];
  for (const raw of rawItems) {
    if (!('str' in raw)) continue;
    const item = raw as RawTextItem;
    if (!item.str.trim()) continue;
    const tx = multiply(viewport.transform, item.transform);
    const fontHeight = Math.hypot(tx[2], tx[3]);
    items.push({
      str: item.str,
      x: tx[4],
      y: tx[5] - fontHeight * 0.9,
      w: item.width,
      h: fontHeight * 1.15,
      base: tx[5],
    });
  }
  return { page, width: viewport.width, height: viewport.height, items };
}

/**
 * Groups text items into visual lines, top to bottom. With `splitGap`, a line
 * is further split wherever the horizontal gap exceeds it, so "Invoice No: 12"
 * in a right-hand column is not glued to unrelated text on the left.
 */
export function groupLines(page: PageText, splitGap = Infinity): TextLine[] {
  const rows: TextBox[][] = [];
  for (const item of [...page.items].sort((a, b) => a.base - b.base)) {
    const row = rows.find((r) => Math.abs(r[0].base - item.base) < Math.min(r[0].h, item.h) * 0.4);
    if (row) row.push(item);
    else rows.push([item]);
  }

  const lines: TextLine[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    let current: TextBox[] = [];
    const flush = () => {
      if (!current.length) return;
      let text = '';
      current.forEach((it, i) => {
        const prev = current[i - 1];
        if (prev) text += it.x - (prev.x + prev.w) > it.h * 0.15 ? ' ' : '';
        text += it.str;
      });
      lines.push({ page: page.page, text: text.replace(/\s+/g, ' ').trim(), x: current[0].x, base: current[0].base });
      current = [];
    };
    for (const item of row) {
      const prev = current[current.length - 1];
      if (prev && item.x - (prev.x + prev.w) > splitGap) flush();
      current.push(item);
    }
    flush();
  }
  return lines;
}
