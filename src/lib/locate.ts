import type { FieldType, SourceRef } from '../api/types';
import type { PageText, TextBox } from './textLayout';
import { parseAmount } from './validation';

/** Rectangle in page units (scale 1, top-left origin). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Match {
  page: number;
  boxes: Box[];
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** The ways a normalised value might be printed on the page. */
export function valueVariants(value: string, type: FieldType): string[] {
  const v = value.trim();
  if (!v) return [];
  const out = [v];

  if (type === 'currency' || type === 'number') {
    const n = parseAmount(v);
    if (n !== null) {
      const fmt = (locale: string, digits: number) =>
        n.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
      out.push(fmt('en-IN', 2), fmt('en-US', 2), n.toFixed(2));
      if (Number.isInteger(n)) out.push(fmt('en-IN', 0), fmt('en-US', 0), String(n));
    }
  }

  if (type === 'date') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    const full = m ? MONTHS[Number(m[2]) - 1] : undefined;
    if (m && full) {
      const [, y, mo, d] = m;
      const day = Number(d);
      const short = full.slice(0, 3);
      out.push(
        `${d}/${mo}/${y}`, `${d}-${mo}-${y}`, `${d}.${mo}.${y}`, `${day}/${Number(mo)}/${y}`, `${d}/${mo}/${y.slice(2)}`,
        `${d} ${short} ${y}`, `${day} ${short} ${y}`, `${d}-${short}-${y}`, `${day}-${short}-${y}`,
        `${d} ${full} ${y}`, `${day} ${full} ${y}`, `${short} ${day}, ${y}`, `${full} ${day}, ${y}`,
      );
    }
  }
  return [...new Set(out)];
}

/** Lower-cased, whitespace-free page text, with a pointer back to each character's item. */
interface CharIndex {
  text: string;
  refs: { item: number; offset: number }[];
  /** breaks[i]: whitespace or an item boundary comes right before char i. */
  breaks: boolean[];
}

const indexCache = new WeakMap<PageText, CharIndex>();

function indexPage(page: PageText): CharIndex {
  const cached = indexCache.get(page);
  if (cached) return cached;
  let text = '';
  const refs: CharIndex['refs'] = [];
  const breaks: boolean[] = [];
  page.items.forEach((it, item) => {
    let pendingBreak = true;
    for (let offset = 0; offset < it.str.length; offset++) {
      const ch = it.str[offset];
      if (/\s/.test(ch)) {
        pendingBreak = true;
        continue;
      }
      const lower = ch.toLowerCase();
      text += lower.length === 1 ? lower : ch;
      refs.push({ item, offset });
      breaks.push(pendingBreak);
      pendingBreak = false;
    }
  });
  breaks.push(true);
  const index = { text, refs, breaks };
  indexCache.set(page, index);
  return index;
}

const normalize = (s: string) => s.replace(/\s+/g, '').toLowerCase();
const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';

/**
 * Start offsets of `needle` in the page text. Numeric needles must not be part
 * of a longer number, so "500" won't match inside "1,500.00" or "5000".
 */
function findAll({ text, breaks }: CharIndex, needle: string): number[] {
  const hits: number[] = [];
  const startsDigit = isDigit(needle[0]);
  const endsDigit = isDigit(needle[needle.length - 1]);
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + 1)) {
    const b1 = text[i - 1];
    const b2 = text[i - 2];
    const a1 = text[i + needle.length];
    const a2 = text[i + needle.length + 1];
    if (startsDigit && !breaks[i] && (isDigit(b1) || ((b1 === ',' || b1 === '.') && isDigit(b2)))) continue;
    if (endsDigit && !breaks[i + needle.length] && (isDigit(a1) || ((a1 === ',' || a1 === '.') && isDigit(a2)))) continue;
    hits.push(i);
  }
  return hits;
}

function boxesFor(page: PageText, index: CharIndex, start: number, length: number): Box[] {
  const spans = new Map<number, { min: number; max: number }>();
  for (let k = start; k < start + length; k++) {
    const { item, offset } = index.refs[k];
    const span = spans.get(item);
    if (span) span.max = Math.max(span.max, offset);
    else spans.set(item, { min: offset, max: offset });
  }
  return [...spans].map(([i, { min, max }]) => {
    const it: TextBox = page.items[i];
    const n = it.str.length || 1;
    return { x: it.x + (it.w * min) / n, y: it.y, w: (it.w * (max - min + 1)) / n, h: it.h };
  });
}

const centerY = (m: Match) => m.boxes[0].y + m.boxes[0].h / 2;

/**
 * Finds where a value appears in the document by searching the page text.
 *
 * Search order: the model's verbatim `source.text` first, then printed variants
 * of the value. With several hits, prefer the closest one vertically to `near`
 * (used for line-item cells, anchored to their row) or else the model's page.
 */
export function locate(
  pages: PageText[],
  value: string | null | undefined,
  type: FieldType,
  source?: SourceRef,
  near?: Match | null,
): Match | null {
  const needles = [...new Set([...(source?.text ? [source.text] : []), ...(value ? valueVariants(value, type) : [])].map(normalize))].filter(Boolean);

  for (const needle of needles) {
    const matches: Match[] = [];
    for (const page of pages) {
      const index = indexPage(page);
      for (const start of findAll(index, needle)) {
        matches.push({ page: page.page, boxes: boxesFor(page, index, start, needle.length) });
      }
    }
    if (!matches.length) continue;
    if (near) {
      const samePage = matches.filter((m) => m.page === near.page);
      if (samePage.length) {
        return samePage.reduce((best, m) => (Math.abs(centerY(m) - centerY(near)) < Math.abs(centerY(best) - centerY(near)) ? m : best));
      }
    }
    return matches.find((m) => m.page === source?.page) ?? matches[0];
  }
  return null;
}
