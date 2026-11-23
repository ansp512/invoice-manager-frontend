import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import type { DocumentRecord, DocumentTemplate, FieldDef } from '../api/types';
import { ErrorNote, PageHeader, Spinner } from '../components/ui';
import { cx, formatDate, formatINR, formatRelative } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { parseAmount } from '../lib/validation';

type SortKey = string; // a field key, or one of the extra columns below
const ITEMS = '$items';
const ADDED = '$added';

function display(def: FieldDef, value: string | null | undefined): string {
  if (value == null || value === '') return '';
  if (def.type === 'currency') {
    const n = parseAmount(value);
    return n === null ? value : formatINR(n);
  }
  if (def.type === 'date') return formatDate(value);
  return value;
}

function sortValue(doc: DocumentRecord, key: SortKey, defs: Map<string, FieldDef>): string | number {
  if (key === ITEMS) return doc.lineItems.length;
  if (key === ADDED) return doc.updatedAt;
  const def = defs.get(key);
  const v = doc.fields[key]?.value ?? '';
  if (def && (def.type === 'currency' || def.type === 'number')) return parseAmount(v) ?? -Infinity;
  return v.toLowerCase();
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
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: ADDED, dir: -1 });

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
  const rows = useMemo(() => {
    if (!template) return [];
    const q = query.trim().toLowerCase();
    return approved
      .filter((d) => d.templateId === template.id)
      .filter((d) => !q || d.fileName.toLowerCase().includes(q) || Object.values(d.fields).some((v) => v.value?.toLowerCase().includes(q)))
      .sort((a, b) => {
        const x = sortValue(a, sort.key, defs);
        const y = sortValue(b, sort.key, defs);
        return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
      });
  }, [approved, template, query, sort, defs]);

  const totals = useMemo(() => {
    const t = new Map<string, number>();
    template?.fields.filter((f) => f.type === 'currency').forEach((f) => t.set(f.key, rows.reduce((s, d) => s + (parseAmount(d.fields[f.key]?.value) ?? 0), 0)));
    return t;
  }, [rows, template]);

  const exportCsv = () => {
    if (!template) return;
    const url = URL.createObjectURL(new Blob([toCsv(template, rows)], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${template.name.toLowerCase().replace(/\W+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sortBy = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }));

  if (data.error) return <div className="p-8"><ErrorNote>{data.error}</ErrorNote></div>;
  if (!data.data) return <Spinner />;

  const header = (k: SortKey, label: string, numeric?: boolean) => (
    <th key={k}
      className={cx('whitespace-nowrap px-3 py-2.5 font-medium', numeric && 'text-right')} aria-sort={sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button className="inline-flex items-center gap-1 uppercase hover:text-slate-800" onClick={() => sortBy(k)}>
        {label}
        <span className={cx('text-[10px]', sort.key === k ? 'text-slate-700' : 'text-transparent')}>{sort.dir === 1 ? '▲' : '▼'}</span>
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
            <button className="btn-secondary !px-3 !py-1.5 !text-sm" onClick={exportCsv} disabled={!rows.length}>
              Export CSV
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

      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200">
        <div className="flex flex-wrap gap-1">
          {templates.map((t) => (
            <button
              key={t.id}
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
        <input type="search" className="input mb-2 ml-auto w-64" placeholder="Search this table…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search" />
      </div>

      {!template ? (
        <p className="py-16 text-center text-sm text-slate-500">No document types yet.</p>
      ) : !rows.length ? (
        <p className="py-16 text-center text-sm text-slate-500">
          {query ? 'No rows match your search.' : `No verified ${template.name} documents yet. `}
          {!query && <Link to={`/new/${template.id}`} className="text-indigo-600 hover:underline">Add one</Link>}
        </p>
      ) : (
        <>
          <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-white">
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
                      {totals.has(f.key) ? formatINR(totals.get(f.key)!) : i === 0 ? `${rows.length} rows` : ''}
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
