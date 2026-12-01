import { useState, type ReactNode } from 'react';
import { cx } from '../lib/format';

/*
 * Small dependency-free charts. Series colours come from a validated categorical pair
 * (blue, orange: ≥3:1 on white, CVD ΔE 24.7), assigned by entity, never by rank.
 * Marks: ≤24px bars, 4px rounded data end, square at the baseline, 2px gap between neighbours.
 */
const SERIES = '#2a78d6';

export interface Datum {
  key: string;
  label: string;
  value: number;
  /** Extra line in the tooltip, e.g. "12 documents". */
  detail?: string;
}

export interface Series {
  key: string;
  label: string;
  color: string;
}

export interface GroupDatum {
  key: string;
  label: string;
  /** One value per series, in series order. */
  values: number[];
  detail?: string;
}

/** Rounds up to a 1/2/2.5/5 × 10ⁿ step so axis ticks are clean numbers. */
function niceStep(raw: number): number {
  if (raw <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 2.5, 5, 10].find((m) => m * pow >= raw) ?? 10) * pow;
}

export function Legend({ series }: { series: Series[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      {series.map((s) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
          {s.label}
        </span>
      ))}
    </div>
  );
}

interface ColumnChartProps {
  series: Series[];
  data: GroupDatum[];
  format: (n: number) => string;
  formatTick: (n: number) => string;
  height?: number;
}

/** Columns over time; one series is a plain column chart, several are grouped side by side. */
export function ColumnChart({ series, data, format, formatTick, height = 200 }: ColumnChartProps) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(0, ...data.flatMap((d) => d.values));
  const step = niceStep(max / 4);
  const top = step * 4;
  const ticks = [0, 1, 2, 3, 4].map((i) => i * step);
  const single = series.length === 1;
  // One series: label the latest non-empty column. Several: the legend and tooltip carry the values.
  const labelled = single ? data.findLastIndex((d) => d.values[0] > 0) : -1;
  const tallest = (d: GroupDatum) => (top ? (Math.max(0, ...d.values) / top) * height : 0);

  return (
    <div>
      {!single && (
        <div className="mb-3">
          <Legend series={series} />
        </div>
      )}
      <div className="flex gap-2" style={{ height: height + 24 }}>
        <div className="relative w-12 shrink-0 text-right text-[11px] text-slate-500" style={{ height }} aria-hidden>
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2 tabular-nums" style={{ top: height - (t / top) * height }}>
              {formatTick(t)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="absolute inset-x-0 top-0" style={{ height }} aria-hidden>
            {ticks.map((t) => (
              <div key={t} className={cx('absolute inset-x-0 border-t', t === 0 ? 'border-slate-300' : 'border-slate-100')} style={{ top: height - (t / top) * height }} />
            ))}
          </div>
          <div className="relative flex h-full" role="list">
            {data.map((d, i) => {
              const h = tallest(d);
              return (
                <div
                  key={d.key}
                  role="listitem"
                  tabIndex={0}
                  aria-label={`${d.label}: ${series.map((s, j) => `${s.label} ${format(d.values[j])}`).join(', ')}${d.detail ? `, ${d.detail}` : ''}`}
                  className="group relative flex min-w-0 flex-1 flex-col items-center outline-none"
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                >
                  {/* hit target spans the full column slot, not just the bars */}
                  <div className={cx('relative flex w-full justify-center rounded-t-sm', hover === i && 'bg-slate-100/70')} style={{ height }}>
                    <div className={cx('absolute bottom-0 flex items-end gap-[2px]', single ? 'w-[60%] max-w-6' : 'w-[80%] max-w-[50px]')}>
                      {series.map((s, j) => {
                        const v = d.values[j];
                        return (
                          <div
                            key={s.key}
                            className="min-w-0 flex-1 rounded-t"
                            style={{
                              height: v > 0 ? Math.max(top ? (v / top) * height : 0, 2) : 0,
                              background: s.color,
                              opacity: hover === null || hover === i ? 1 : 0.55,
                            }}
                          />
                        );
                      })}
                    </div>
                    {i === labelled && hover === null && (
                      <span className="absolute -translate-y-full whitespace-nowrap pb-1 text-[11px] font-medium text-slate-700" style={{ bottom: h }}>
                        {formatTick(d.values[0])}
                      </span>
                    )}
                  </div>
                  <span className={cx('mt-1.5 truncate text-[11px] text-slate-500', i % 3 !== 0 && i !== data.length - 1 && 'max-sm:invisible')}>{d.label}</span>
                  {hover === i && (
                    <div
                      className="pointer-events-none absolute z-10 -translate-y-full whitespace-nowrap rounded-md bg-slate-900 px-2.5 py-1.5 text-xs text-white shadow-lg"
                      style={{ bottom: 24 + h + 8 }}
                      role="tooltip"
                    >
                      <div className="font-medium">{d.label}</div>
                      {series.map((s, j) => (
                        <div key={s.key} className="flex items-center gap-1.5 tabular-nums">
                          {!single && <span className="size-2 rounded-sm" style={{ background: s.color }} aria-hidden />}
                          {!single && <span className="text-slate-300">{s.label}</span>}
                          <span className="ml-auto pl-2">{format(d.values[j])}</span>
                        </div>
                      ))}
                      {d.detail && <div className="text-slate-300">{d.detail}</div>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Horizontal bars with the value at the tip, for ranked lists. */
export function BarList({ data, format, max, color = SERIES }: { data: Datum[]; format: (n: number) => string; max?: number; color?: string }) {
  const top = max ?? Math.max(0, ...data.map((d) => d.value));
  return (
    <ul className="space-y-3">
      {data.map((d) => (
        <li key={d.key} className="group" title={d.detail ? `${d.label}: ${format(d.value)} · ${d.detail}` : undefined}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate text-slate-700">{d.label}</span>
            <span className="shrink-0 font-medium tabular-nums text-slate-900">{format(d.value)}</span>
          </div>
          <div className="mt-1 flex items-center gap-2">
            <div className="h-2 flex-1 rounded-r-full bg-slate-100">
              <div className="h-2 rounded-r-full group-hover:opacity-80" style={{ width: `${top ? Math.max((d.value / top) * 100, 1) : 0}%`, background: color }} />
            </div>
            {d.detail && <span className="w-24 shrink-0 text-right text-[11px] text-slate-500">{d.detail}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

interface ChartCardProps {
  title: string;
  /** Replaces the plain title, e.g. with tabs; `title` is still used as the accessible name. */
  titleSlot?: ReactNode;
  subtitle?: string;
  /** Same data as a table, for screen readers and anyone who prefers numbers. */
  table?: { columns: string[]; rows: (string | number)[][] };
  className?: string;
  children: ReactNode;
}

export function ChartCard({ title, titleSlot, subtitle, table, className, children }: ChartCardProps) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={cx('min-w-0 rounded-xl border border-slate-200 bg-white p-5', className)}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          {titleSlot ?? <h2 className="text-sm font-semibold text-slate-900">{title}</h2>}
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
        {table && (
          <div className="flex rounded-md bg-slate-100 p-0.5 text-[11px] font-medium" role="group" aria-label="View as">
            {(['Chart', 'Table'] as const).map((v) => (
              <button
                key={v}
                aria-pressed={asTable === (v === 'Table')}
                onClick={() => setAsTable(v === 'Table')}
                className={cx('rounded px-2 py-0.5', asTable === (v === 'Table') ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500')}
              >
                {v}
              </button>
            ))}
          </div>
        )}
      </div>
      {asTable && table ? (
        <div className="max-h-64 overflow-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-slate-500">
              <tr>
                {table.columns.map((c, i) => (
                  <th key={c} className={cx('pb-1.5 font-medium', i > 0 && 'text-right')}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {table.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((cell, j) => (
                    <td key={j} className={cx('py-1.5', j > 0 && 'text-right tabular-nums')}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        children
      )}
    </section>
  );
}

export function StatTile({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: 'attention' }) {
  return (
    <div className={cx('rounded-xl border bg-white p-4', tone === 'attention' ? 'border-amber-300' : 'border-slate-200')}>
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-slate-900">{value}</div>
      {note && <div className="mt-1 text-xs text-slate-500">{note}</div>}
    </div>
  );
}
