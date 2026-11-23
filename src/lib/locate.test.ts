import { describe, expect, it } from 'vitest';
import { locate, valueVariants } from './locate';
import type { PageText, TextBox } from './textLayout';

function item(str: string, x: number, y: number, w = str.length * 5): TextBox {
  return { str, x, y, w, h: 10, base: y + 9 };
}

const page1: PageText = {
  page: 1,
  width: 600,
  height: 800,
  items: [
    item('Invoice No: INV-2024-0117', 370, 90),
    item('Invoice Date: 15/03/2024', 370, 104),
    item('Cloud hosting', 50, 250),
    item('1', 360, 250),
    item('45,000.00', 420, 250),
    item('45,000.00', 500, 250),
    item('Support hours', 50, 268),
    item('12', 355, 268),
    item('1,500.00', 420, 268),
    item('18,000.00', 500, 268),
    item('Grand Total', 370, 400),
    item('86,140.00', 500, 400),
  ],
};
const page2: PageText = { page: 2, width: 600, height: 800, items: [item('Terms: payment within 30 days', 50, 50)] };
const pages = [page1, page2];

describe('valueVariants', () => {
  it('formats amounts the Indian and Western way', () => {
    expect(valueVariants('118000', 'currency')).toEqual(expect.arrayContaining(['1,18,000.00', '118,000.00', '118000.00']));
  });

  it('formats ISO dates as commonly printed', () => {
    const variants = valueVariants('2024-03-05', 'date').map((s) => s.toLowerCase());
    expect(variants).toEqual(expect.arrayContaining(['05/03/2024', '5 mar 2024', 'march 5, 2024']));
  });
});

describe('locate', () => {
  it('finds a normalised amount printed with grouping separators', () => {
    const m = locate(pages, '86140.00', 'currency');
    expect(m?.page).toBe(1);
    expect(m?.boxes[0]).toMatchObject({ x: 500, y: 400 });
  });

  it('finds an ISO date printed as dd/mm/yyyy and highlights only the value', () => {
    const m = locate(pages, '2024-03-15', 'date');
    expect(m?.boxes).toHaveLength(1);
    const box = m!.boxes[0];
    expect(box.x).toBeGreaterThan(370); // starts after "Invoice Date: "
    expect(box.w).toBeCloseTo(10 * 5);
  });

  it('prefers the verbatim source text from the model', () => {
    const m = locate(pages, 'something else', 'text', { page: 1, text: 'INV-2024-0117' });
    expect(m?.boxes[0].y).toBe(90);
  });

  it('does not match a number inside a longer number', () => {
    expect(locate(pages, '500', 'number')).toBeNull();
    expect(locate(pages, '5000', 'number')).toBeNull();
  });

  it('uses the row anchor to pick between repeated values', () => {
    const row2 = locate(pages, 'Support hours', 'text');
    const m = locate(pages, '12', 'number', undefined, row2);
    expect(m?.boxes[0]).toMatchObject({ x: 355, y: 268 });

    const row1 = locate(pages, 'Cloud hosting', 'text');
    const amount = locate(pages, '45000', 'currency', undefined, row1);
    expect(amount?.boxes[0].y).toBe(250);
  });

  it('searches every page and returns null when the value is absent', () => {
    expect(locate(pages, '30 days', 'text')?.page).toBe(2);
    expect(locate(pages, 'nowhere', 'text')).toBeNull();
    expect(locate(pages, null, 'text')).toBeNull();
  });
});
