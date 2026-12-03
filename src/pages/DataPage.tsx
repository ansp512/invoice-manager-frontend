import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import type { DocumentRecord, DocumentTemplate, FieldDef } from '../api/types';
import { AddFilter } from '../components/AddFilter';
import { ErrorNote, PageHeader, Spinner } from '../components/ui';
import { cx, formatDate, formatINR, formatRelative } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { summaryKeys } from '../lib/insights';
import {
  ADDED,
  compareDocs,
  describe,
  fyLabel,
  isComplete,
  isPeriod,
  ITEMS,
  matches,
  parseFilters,
  periodRange,
  PERIODS,
  type Filter,
  type Period,
} from '../lib/tableFilters';
import { parseAmount } from '../lib/validation';

function display(def: FieldDef, value: string | null | undefined): string {
  if (value == null || value === '') return '';
  if (def.type === 'currency') {
    const n = parseAmount(value);
    return n === null ? value : formatINR(n);
  }
  if (def.type === 'date') return formatDate(value);
  return value;
}

function toCsv(template: DocumentTemplate, docs: DocumentRecord[]): string {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const header = [...template.fields.map((f) => f.label), 'Line items', 'File', 'Verified at'];
  const rows = docs.map((d) => [...template.fields.map((f) => d.fields[f.key]?.value ?? ''), String(d.lineItems.length), d.fileName, d.updatedAt]);
  return [header, ...rows].map((r) => r.map(esc).join(',')).join('\n');
}

export function DataPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const data = useLoad(async () => {
    const [docs, templates] = await Promise.all([api.listDocuments(), api.listTemplates()]);
    return { docs, templates };
  }, []);

  // All view state lives in the URL, so it survives opening a document and coming back,
  // and a filtered view can be bookmarked or shared.
  const query = params.get('q') ?? '';
  const sortKey = params.get('sort') ?? ADDED;
  const sortDir: 1 | -1 = params.get('dir') === 'asc' ? 1 : params.get('dir') === 'desc' ? -1 : sortKey === ADDED ? -1 : 1;
  const period: Period = isPeriod(params.get('period')) ? (params.get('period') as Period) : 'all';
  const filtersParam = params.get('f');
  const filters = useMemo(() => parseFilters(filtersParam), [filtersParam]);

  /** Merge changes into the URL; `null` removes a key. Typing replaces history instead of adding to it. */
  const update = (changes: Record<string, string | null>, replace = false) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('added');
        for (const [k, v] of Object.entries(changes)) {
          if (v === null || v === '') next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace },
    );
  const setFilters = (next: Filter[]) => update({ f: next.length ? JSON.stringify(next) : null });

  const approved = useMemo(() => data.data?.docs.filter((d) => d.status === 'approved') ?? [], [data.data]);
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    approved.forEach((d) => c.set(d.templateId, (c.get(d.templateId) ?? 0) + 1));
    return c;
  }, [approved]);

  const templates = data.data?.templates ?? [];
  const typeId = params.get('type') ?? templates.find((t) => counts.get(t.id))?.id ?? templates[0]?.id;
  const template = templates.find((t) => t.id === typeId);
  const addedId = params.get('added');
  const added = addedId ? approved.find((d) => d.id === addedId) : undefined;
  const pending = data.data?.docs.filter((d) => d.status === 'needs_review') ?? [];

  const defs = useMemo(() => new Map(template?.fields.map((f) => [f.key, f]) ?? []), [template]);
  const dateKey = template ? summaryKeys(template).date : undefined;
  const dateDef = dateKey ? defs.get(dateKey) : undefined;
  const range = dateDef ? periodRange(period, new Date()) : null;
  // Filters for fields this type doesn't have (e.g. after a type was edited) are ignored.
  const activeFilters = filters.filter((f) => defs.has(f.key) && isComplete(f));

  const ofType = useMemo(() => (template ? approved.filter((d) => d.templateId === template.id) : []), [approved, template]);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ofType
      .filter((d) => !q || d.fileName.toLowerCase().includes(q) || Object.values(d.fields).some((v) => v.value?.toLowerCase().includes(q)))
      .filter((d) => {
        if (!range || !dateKey) return true;
        const v = d.fields[dateKey]?.value ?? '';
        return v >= range.from && v <= range.to;
      })
      .filter((d) => activeFilters.every((f) => matches(d, f, defs.get(f.key)!)))
      .sort((a, b) => compareDocs(a, b, sortKey, sortDir, defs));
  }, [ofType, query, range, dateKey, activeFilters, sortKey, sortDir, defs]);

  const totals = useMemo(() => {
    const t = new Map<string, number>();
    template?.fields.filter((f) => f.type === 'currency').forEach((f) => t.set(f.key, rows.reduce((s, d) => s + (parseAmount(d.fields[f.key]?.value) ?? 0), 0)));
    return t;
  }, [rows, template]);

  /** Distinct values of a text column, most common first, for filter suggestions. */
  const suggestions = (key: string) => {
    const seen = new Map<string, number>();
    ofType.forEach((d) => {
      const v = d.fields[key]?.value?.trim();
      if (v) seen.set(v, (seen.get(v) ?? 0) + 1);
    });
    return [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 50).map(([v]) => v);
  };

  const exportCsv = () => {
    if (!template) return;
    const url = URL.createObjectURL(new Blob([toCsv(template, rows)], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${template.name.toLowerCase().replace(/\W+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (data.error) return <div className="p-8"><ErrorNote>{data.error}</ErrorNote></div>;
  if (!data.data) return <Spinner />;

  const narrowed = !!query.trim() || !!range || activeFilters.length > 0;
  const clearAll = () => update({ q: null, period: null, f: null });

  const sortBy = (key: string) => {
    // First click: ascending (newest first for "Verified"); next click flips.
    const dir = sortKey === key ? (sortDir === 1 ? 'desc' : 'asc') : key === ADDED ? 'desc' : 'asc';
    update({ sort: key === ADDED ? null : key, dir: key === ADDED && dir === 'desc' ? null : dir });
  };

  const header = (k: string, label: string, numeric?: boolean) => (
    <th
      key={k}
      className={cx('whitespace-nowrap px-3 py-2.5 font-medium', numeric && 'text-right')}
      aria-sort={sortKey === k ? (sortDir === 1 ? 'ascending' : 'descending') : 'none'}
    >
      <button
        className={cx('group inline-flex items-center gap-1 uppercase hover:text-slate-800', sortKey === k && 'text-slate-800')}
        onClick={() => sortBy(k)}
        title={`Sort by ${label.toLowerCase()}`}
      >
        {label}
        <span className={cx('text-[10px]', sortKey === k ? 'text-slate-700' : 'text-transparent group-hover:text-slate-300')}>
          {sortKey === k && sortDir === -1 ? '▼' : '▲'}
        </span>
      </button>
    </th>
  );

  return (
    <div className="mx-auto max-w-[1400px] px-6 py-8">
      <PageHeader
        title="Data"
        subtitle="Verified documents, one table per document type."
        actions={
          <>
            <button className="btn-secondary !px-3 !py-1.5 !text-sm" onClick={exportCsv} disabled={!rows.length} title={narrowed ? 'Exports the filtered rows' : undefined}>
              Export CSV{narrowed && rows.length ? ` (${rows.length})` : ''}
            </button>
            <Link to="/new" className="btn-primary">
              + Add data
            </Link>
          </>
        }
      />

      {added && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span>
            ✓ <span className="font-medium">{added.fileName}</span> was added to the dataset.
          </span>
          {pending.length > 0 ? (
            <Link to={`/documents/${pending[0].id}`} className="btn-secondary ml-auto">
              Verify next ({pending.length} waiting)
            </Link>
          ) : (
            <Link to="/new" className="btn-secondary ml-auto">
              Add another
            </Link>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {templates.map((t) => (
          <button
            key={t.id}
            // Switching type starts a clean view: filters refer to the old type's fields.
            onClick={() => setParams({ type: t.id })}
            className={cx(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium',
              t.id === typeId ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800',
            )}
          >
            {t.name}
            <span className="ml-1.5 text-xs text-slate-400">{counts.get(t.id) ?? 0}</span>
          </button>
        ))}
      </div>

      {template && ofType.length > 0 && (
        <div className="mt-4 space-y-3">
          {/* One row of filters above the table. */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              className="input w-56"
              placeholder="Search this table…"
              value={query}
              onChange={(e) => update({ q: e.target.value }, true)}
              aria-label="Search"
            />
            {dateDef && (
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <span className="whitespace-nowrap">{dateDef.label}</span>
                <select className="input w-auto" value={period} onChange={(e) => update({ period: e.target.value === 'all' ? null : e.target.value })}>
                  {PERIODS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
                {range && (period === 'this-fy' || period === 'last-fy') && <span className="whitespace-nowrap text-xs text-slate-500">{fyLabel(range)}</span>}
              </label>
            )}
            <AddFilter key={template.id} fields={template.fields} suggestions={suggestions} onAdd={(f) => setFilters([...filters, f])} />
            <span className="ml-auto text-xs text-slate-500" aria-live="polite">
              {narrowed ? `Showing ${rows.length} of ${ofType.length}` : `${ofType.length} rows`}
            </span>
            {narrowed && (
              <button className="text-xs font-medium text-indigo-600 hover:underline" onClick={clearAll}>
                Clear all
              </button>
            )}
          </div>

          {activeFilters.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Active filters">
              {activeFilters.map((f, i) => (
                <li key={i} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 py-0.5 pl-3 pr-1 text-xs text-indigo-900 ring-1 ring-indigo-200 ring-inset">
                  {describe(f, defs.get(f.key)!)}
                  <button
                    className="grid size-5 place-items-center rounded-full text-indigo-500 hover:bg-indigo-100 hover:text-indigo-800"
                    onClick={() => setFilters(filters.filter((x) => x !== f))}
                    aria-label={`Remove filter: ${describe(f, defs.get(f.key)!)}`}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!template ? (
        <p className="py-16 text-center text-sm text-slate-500">No document types yet.</p>
      ) : !ofType.length ? (
        <p className="py-16 text-center text-sm text-slate-500">
          No verified {template.name} documents yet.{' '}
          <Link to={`/new/${template.id}`} className="text-indigo-600 hover:underline">
            Add one
          </Link>
        </p>
      ) : !rows.length ? (
        <div className="py-16 text-center text-sm text-slate-500">
          No rows match{' '}
          {!range && !activeFilters.length ? 'your search' : activeFilters.length + (range ? 1 : 0) + (query.trim() ? 1 : 0) > 1 ? 'these filters' : 'this filter'}.{' '}
          <button className="font-medium text-indigo-600 hover:underline" onClick={clearAll}>
            Clear all
          </button>
        </div>
      ) : (
        <>
          <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs tracking-wide text-slate-500">
                <tr>
                  {template.fields.map((f) => header(f.key, f.label, f.type === 'currency' || f.type === 'number'))}
                  {header(ITEMS, 'Items', true)}
                  {header(ADDED, 'Verified')}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((d) => (
                  <tr
                    key={d.id}
                    onClick={() => navigate(`/documents/${d.id}`)}
                    className={cx('cursor-pointer hover:bg-slate-50', d.id === addedId && 'bg-emerald-50/60')}
                  >
                    {template.fields.map((f) => {
                      const ev = d.fields[f.key];
                      const numeric = f.type === 'currency' || f.type === 'number';
                      return (
                        <td key={f.key} className={cx('whitespace-nowrap px-3 py-2 text-slate-700', numeric && 'text-right tabular-nums', f.type === 'gstin' && 'font-mono text-xs')}>
                          {display(f, ev?.value)}
                          {ev?.originalValue !== undefined && (
                            <span
                              className="ml-1 inline-block size-1.5 rounded-full bg-indigo-500 align-middle"
                              title={`Corrected by a reviewer. The model read: ${ev.originalValue ?? '(nothing)'}`}
                              aria-label="corrected"
                            />
                          )}
                        </td>
                      );
                    })}
                    <td className="px-3 py-2 text-right tabular-nums text-slate-500">{d.lineItems.length}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500" title={new Date(d.updatedAt).toLocaleString()}>
                      {formatRelative(d.updatedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-slate-200 bg-slate-50 text-xs">
                <tr>
                  {template.fields.map((f, i) => (
                    <td key={f.key} className={cx('whitespace-nowrap px-3 py-2', totals.has(f.key) ? 'text-right font-medium tabular-nums text-slate-900' : 'text-slate-500')}>
                      {totals.has(f.key) ? formatINR(totals.get(f.key)!) : i === 0 ? `${rows.length} rows${narrowed ? ' (filtered)' : ''}` : ''}
                    </td>
                  ))}
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
            <span className="inline-block size-1.5 rounded-full bg-indigo-500" /> value corrected by a reviewer (hover to see what the model read)
          </p>
        </>
      )}
    </div>
  );
}
