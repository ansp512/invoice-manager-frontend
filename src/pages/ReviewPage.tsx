import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import {
  cellKey,
  isFlagged,
  parseCellKey,
  type DocumentRecord,
  type DocumentTemplate,
  type ExtractedValue,
  type FieldDef,
  type FieldType,
  type LineItem,
} from '../api/types';
import { PdfViewer } from '../components/PdfViewer';
import { Stepper } from '../components/Stepper';
import { ConfidenceBadge, ErrorNote, Spinner, StatusBadge } from '../components/ui';
import { cx, formatINR } from '../lib/format';
import { useInterval, useLoad, usePdf } from '../lib/hooks';
import { locate } from '../lib/locate';
import { isValidIsoDate, parseAmount, validateDocument, type Issue } from '../lib/validation';

interface Loaded {
  doc: DocumentRecord;
  docs: DocumentRecord[];
  template: DocumentTemplate;
  file?: Blob;
}

export function ReviewPage() {
  const { id = '' } = useParams();
  const data = useLoad<Loaded>(async () => {
    const [doc, docs] = await Promise.all([api.getDocument(id), api.listDocuments()]);
    const ready = doc.status === 'needs_review' || doc.status === 'approved';
    const [template, file] = await Promise.all([api.getTemplate(doc.templateId), ready ? api.getDocumentFile(id).catch(() => undefined) : undefined]);
    return { doc, docs, template, file };
  }, [id]);
  const status = data.data?.doc.status;
  useInterval(data.reload, 1200, status === 'extracting');

  if (data.error) return <div className="p-8"><ErrorNote>{data.error}</ErrorNote></div>;
  if (!data.data || data.data.doc.id !== id) return <Spinner />;

  const { doc } = data.data;
  if (doc.status === 'extracting') return <Spinner label="Extracting fields… this page updates automatically." />;
  if (doc.status === 'failed') {
    return (
      <div className="mx-auto max-w-lg space-y-4 p-10">
        <ErrorNote>Extraction failed for {doc.fileName}: {doc.error}</ErrorNote>
        <button className="btn-primary" onClick={() => api.retryExtraction(doc.id).then(data.reload)}>
          Retry extraction
        </button>
      </div>
    );
  }
  return <ReviewWorkspace key={doc.id} {...data.data} />;
}

const inputId = (key: string) => `input-${key}`;

function editValue(ev: ExtractedValue | undefined, raw: string): ExtractedValue {
  const cur = ev ?? { value: null, confidence: 1 };
  const value = raw.trim() === '' ? null : raw;
  const originalValue = cur.originalValue !== undefined ? cur.originalValue : cur.value;
  const next: ExtractedValue = { value, confidence: cur.confidence, source: cur.source, reviewed: true };
  if (value !== originalValue) next.originalValue = originalValue;
  return next;
}

/** The model's source text only describes the value it returned, not a reviewer's edit. */
const sourceOf = (ev: ExtractedValue | undefined) => (ev && ev.originalValue === undefined ? ev.source : undefined);

function ReviewWorkspace({ doc, docs, template, file }: Loaded) {
  const navigate = useNavigate();
  const pdf = usePdf(file);
  const [fields, setFields] = useState(doc.fields);
  const [lineItems, setLineItems] = useState(doc.lineItems);
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [onlyToCheck, setOnlyToCheck] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const leavingRef = useRef(false);

  const columns = useMemo(() => (template.lineItems.enabled ? template.lineItems.columns : []), [template]);
  const descColumn = columns.find((c) => c.type === 'text') ?? columns[0];
  const others = useMemo(() => docs.filter((d) => d.id !== doc.id), [docs, doc.id]);

  const issues = useMemo(
    () => validateDocument({ id: doc.id, templateId: doc.templateId, fields, lineItems }, template, others),
    [doc.id, doc.templateId, fields, lineItems, template, others],
  );
  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.length - errorCount;
  const issueKeys = useMemo(() => new Set(issues.flatMap((i) => i.keys)), [issues]);

  const toCheck = useMemo(
    () => [
      ...template.fields.filter((f) => isFlagged(fields[f.key])).map((f) => f.key),
      ...lineItems.flatMap((li) => columns.filter((c) => isFlagged(li.cells[c.key])).map((c) => cellKey(li.id, c.key))),
    ],
    [template.fields, fields, lineItems, columns],
  );

  // Click-to-source: find the selected value in the PDF text layer.
  const highlight = useMemo(() => {
    if (!selected || !pdf.pages) return null;
    const cell = parseCellKey(selected);
    if (!cell) {
      const def = template.fields.find((f) => f.key === selected);
      const ev = fields[selected];
      return def ? locate(pdf.pages, ev?.value, def.type, sourceOf(ev)) : null;
    }
    const item = lineItems.find((li) => li.id === cell.itemId);
    const col = columns.find((c) => c.key === cell.column);
    if (!item || !col) return null;
    const desc = item.cells[descColumn.key];
    const row = col.key === descColumn.key ? null : locate(pdf.pages, desc?.value, 'text', sourceOf(desc));
    const ev = item.cells[col.key];
    return locate(pdf.pages, ev?.value, col.type, sourceOf(ev), row);
  }, [selected, pdf.pages, template.fields, fields, lineItems, columns, descColumn]);

  const update = (key: string, fn: (ev: ExtractedValue | undefined) => ExtractedValue) => {
    const cell = parseCellKey(key);
    if (cell) {
      setLineItems((items) =>
        items.map((li) => (li.id === cell.itemId ? { ...li, cells: { ...li.cells, [cell.column]: fn(li.cells[cell.column]) } } : li)),
      );
    } else {
      setFields((prev) => ({ ...prev, [key]: fn(prev[key]) }));
    }
    setDirty(true);
    setNotice(null);
  };
  const setValue = (key: string, raw: string) => update(key, (ev) => editValue(ev, raw));
  const confirm = (key: string) => update(key, (ev) => ({ ...(ev ?? { value: null, confidence: 1 }), reviewed: true }));
  const revert = (key: string) =>
    update(key, (ev) => ({ value: ev?.originalValue ?? null, confidence: ev?.confidence ?? 1, source: ev?.source, reviewed: true }));

  const focusKey = (key: string) => {
    setSelected(key);
    requestAnimationFrame(() => {
      const el = document.getElementById(inputId(key));
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  };

  const goToNext = (after: string | null = selected) => {
    const remaining = toCheck.filter((k) => k !== after);
    if (!remaining.length) return;
    const start = after ? toCheck.indexOf(after) : -1;
    const next = toCheck.slice(start + 1).find((k) => k !== after) ?? remaining[0];
    focusKey(next);
  };

  /** Enter in a field: accept it and move to the next one that needs checking. */
  const acceptAndNext = (key: string) => {
    confirm(key);
    goToNext(key);
  };

  const addRow = () => {
    const id = crypto.randomUUID().slice(0, 8);
    const cells = Object.fromEntries(columns.map((c) => [c.key, { value: null, confidence: 1, reviewed: true } as ExtractedValue]));
    setLineItems((items) => [...items, { id, cells }]);
    setDirty(true);
    focusKey(cellKey(id, columns[0].key));
  };
  const removeRow = (id: string) => {
    setLineItems((items) => items.filter((li) => li.id !== id));
    setDirty(true);
  };

  // Guard unsaved work, both in-app navigation and tab close.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => dirty && !leavingRef.current && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('You have unsaved changes. Leave without saving?')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [dirty]);

  const alreadyApproved = doc.status === 'approved';
  const save = async (approve: boolean) => {
    if (approve) {
      const problems = [
        errorCount && `${errorCount} validation error${errorCount === 1 ? '' : 's'}`,
        toCheck.length && `${toCheck.length} low-confidence value${toCheck.length === 1 ? '' : 's'} nobody checked`,
      ].filter(Boolean);
      if (problems.length && !window.confirm(`This document still has ${problems.join(' and ')}. Add it to the dataset anyway?`)) return;
    }
    setSaving(true);
    setNotice(null);
    try {
      await api.saveReview(doc.id, { fields, lineItems, approve });
      setDirty(false);
      if (approve && !alreadyApproved) {
        leavingRef.current = true;
        navigate(`/data?type=${doc.templateId}&added=${doc.id}`);
      } else {
        setNotice({ ok: true, text: 'Saved' });
      }
    } catch (e) {
      setNotice({ ok: false, text: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  };

  const visibleFields = template.fields.filter((f) => !onlyToCheck || isFlagged(fields[f.key]) || issueKeys.has(f.key));
  const locatedState = (key: string) => (selected === key && pdf.pages ? highlight !== null : null);

  return (
    <div className="grid h-full min-h-0 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_540px]">
      <section className="h-[55vh] min-h-0 border-slate-200 lg:h-full lg:border-r">
        {pdf.error ? (
          <div className="p-8"><ErrorNote>Could not open the PDF: {pdf.error}</ErrorNote></div>
        ) : !file ? (
          <div className="grid h-full place-items-center p-8 text-center text-sm text-slate-500">
            <div>
              <p className="font-medium text-slate-700">No PDF attached</p>
              <p className="mt-1">This is a demo record, so there is no original to show or highlight.</p>
            </div>
          </div>
        ) : pdf.doc ? (
          <PdfViewer doc={pdf.doc} highlight={highlight} />
        ) : (
          <Spinner label="Opening PDF…" />
        )}
      </section>

      <aside className="flex min-h-0 flex-col bg-white">
        <header className="border-b border-slate-200 px-5 py-4">
          {alreadyApproved ? (
            <Link to={`/data?type=${doc.templateId}`} className="text-xs text-slate-500 hover:text-slate-800">
              ← Data
            </Link>
          ) : (
            <Stepper current={2} className="mb-3" />
          )}
          <div className="mt-1 flex items-center gap-2">
            <h1 className="truncate font-semibold text-slate-900" title={doc.fileName}>{doc.fileName}</h1>
            <StatusBadge status={doc.status} />
          </div>
          <p className="text-xs text-slate-500">{template.name}</p>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            {toCheck.length ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">{toCheck.length} to check</span>
            ) : (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">Nothing flagged</span>
            )}
            {errorCount > 0 && <span className="rounded-full bg-rose-100 px-2 py-0.5 font-medium text-rose-700">{errorCount} error{errorCount === 1 ? '' : 's'}</span>}
            {warningCount > 0 && <span className="rounded-full bg-orange-100 px-2 py-0.5 font-medium text-orange-800">{warningCount} warning{warningCount === 1 ? '' : 's'}</span>}
            <div className="ml-auto flex items-center gap-3">
              <label className="flex cursor-pointer items-center gap-1.5 text-slate-600">
                <input type="checkbox" checked={onlyToCheck} onChange={(e) => setOnlyToCheck(e.target.checked)} />
                Only what needs attention
              </label>
              <button className="btn-secondary" onClick={() => goToNext()} disabled={!toCheck.length}>
                Next to check →
              </button>
            </div>
          </div>
        </header>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4">
          {issues.length > 0 && (
            <section className="space-y-1.5">
              {issues.map((issue) => (
                <IssueRow key={issue.id} issue={issue} onSelect={() => issue.keys[0] && focusKey(issue.keys[0])} />
              ))}
            </section>
          )}

          <section>
            <h2 className="section-title">Fields</h2>
            <div className="mt-2 space-y-2">
              {visibleFields.map((def) => (
                <FieldRow
                  key={def.key}
                  def={def}
                  ev={fields[def.key]}
                  selected={selected === def.key}
                  located={locatedState(def.key)}
                  issues={issues.filter((i) => i.keys[0] === def.key)}
                  inIssue={issueKeys.has(def.key)}
                  onSelect={() => setSelected(def.key)}
                  onChange={(raw) => setValue(def.key, raw)}
                  onConfirm={() => confirm(def.key)}
                  onRevert={() => revert(def.key)}
                  onEnter={() => acceptAndNext(def.key)}
                />
              ))}
              {!visibleFields.length && <p className="text-sm text-slate-500">All fields look fine.</p>}
            </div>
          </section>

          {template.lineItems.enabled && (
            <LineItemsTable
              columns={columns}
              items={lineItems}
              amountColumn={template.lineItems.amountColumn}
              selected={selected}
              located={selected && parseCellKey(selected) && pdf.pages ? highlight !== null : null}
              issueKeys={issueKeys}
              onSelect={setSelected}
              onChange={setValue}
              onEnter={acceptAndNext}
              onAdd={addRow}
              onRemove={removeRow}
            />
          )}
        </div>

        <footer className="flex items-center gap-3 border-t border-slate-200 px-5 py-3">
          <span className={cx('text-xs', notice ? (notice.ok ? 'text-emerald-700' : 'text-rose-700') : 'text-slate-400')}>
            {notice?.text ?? (dirty ? 'Unsaved changes' : 'Enter accepts a field and jumps to the next one to check')}
          </span>
          <div className="ml-auto flex gap-2">
            {!alreadyApproved && (
              <button className="btn-secondary" disabled={!dirty || saving} onClick={() => save(false)}>
                Save draft
              </button>
            )}
            <button className="btn-primary" disabled={saving || (alreadyApproved && !dirty)} onClick={() => save(true)}>
              {alreadyApproved ? 'Save changes' : 'Add to dataset'}
            </button>
          </div>
        </footer>
      </aside>
    </div>
  );
}

function IssueRow({ issue, onSelect }: { issue: Issue; onSelect: () => void }) {
  return (
    <div
      className={cx(
        'flex items-start gap-2 rounded-md px-3 py-2 text-xs',
        issue.severity === 'error' ? 'bg-rose-50 text-rose-800' : 'bg-orange-50 text-orange-900',
      )}
    >
      <span aria-hidden>{issue.severity === 'error' ? '●' : '▲'}</span>
      <button className="flex-1 text-left hover:underline" onClick={onSelect}>
        {issue.message}
      </button>
      {issue.relatedDocumentId && (
        <Link to={`/documents/${issue.relatedDocumentId}`} className="shrink-0 font-medium underline">
          Open other
        </Link>
      )}
    </div>
  );
}

interface ValueInputProps {
  id: string;
  type: FieldType;
  value: string | null;
  className: string;
  onChange: (raw: string) => void;
  onFocus: () => void;
  onEnter: () => void;
}

function ValueInput({ id, type, value, className, onChange, onFocus, onEnter }: ValueInputProps) {
  // Fall back to a text box if the model returned something that isn't ISO,
  // otherwise the date picker would silently show it as empty.
  const asDate = type === 'date' && (!value || isValidIsoDate(value));
  const numeric = type === 'currency' || type === 'number';
  return (
    <input
      id={id}
      type={asDate ? 'date' : 'text'}
      inputMode={numeric ? 'decimal' : undefined}
      spellCheck={false}
      autoComplete="off"
      value={value ?? ''}
      placeholder="—"
      className={cx(className, numeric && 'tabular-nums', type === 'gstin' && 'font-mono uppercase')}
      onChange={(e) => onChange(type === 'gstin' ? e.target.value.toUpperCase() : e.target.value)}
      onFocus={onFocus}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onEnter();
        }
      }}
    />
  );
}

interface FieldRowProps {
  def: FieldDef;
  ev: ExtractedValue | undefined;
  selected: boolean;
  located: boolean | null;
  issues: Issue[];
  inIssue: boolean;
  onSelect: () => void;
  onChange: (raw: string) => void;
  onConfirm: () => void;
  onRevert: () => void;
  onEnter: () => void;
}

function FieldRow({ def, ev, selected, located, issues, inIssue, onSelect, onChange, onConfirm, onRevert, onEnter }: FieldRowProps) {
  const flagged = isFlagged(ev);
  return (
    <div
      onClick={onSelect}
      className={cx(
        'rounded-lg border px-3 py-2.5 transition-colors',
        selected
          ? 'border-indigo-400 bg-indigo-50/50 ring-1 ring-indigo-400'
          : flagged
            ? 'border-amber-300 bg-amber-50/70'
            : inIssue
              ? 'border-rose-200'
              : 'border-slate-200 hover:border-slate-300',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId(def.key)} className="text-xs font-medium text-slate-600">
          {def.label}
          {def.required && <span className="text-rose-500"> *</span>}
        </label>
        <div className="flex items-center gap-2">
          {flagged && (
            <button
              className="text-[11px] font-medium text-amber-800 hover:underline"
              onClick={(e) => {
                e.stopPropagation();
                onConfirm();
              }}
            >
              Mark correct
            </button>
          )}
          <ConfidenceBadge ev={ev} />
        </div>
      </div>
      <ValueInput
        id={inputId(def.key)}
        type={def.type}
        value={ev?.value ?? null}
        className="input mt-1"
        onChange={onChange}
        onFocus={onSelect}
        onEnter={onEnter}
      />
      {ev?.originalValue !== undefined && (
        <p className="mt-1 text-xs text-slate-500">
          Model read <span className="font-mono text-slate-700">{ev.originalValue ?? '(nothing)'}</span> ·{' '}
          <button className="text-indigo-600 hover:underline" onClick={onRevert}>
            Revert
          </button>
        </p>
      )}
      {issues.map((i) => (
        <p key={i.id} className={cx('mt-1 text-xs', i.severity === 'error' ? 'text-rose-700' : 'text-orange-800')}>
          {i.message}
        </p>
      ))}
      {located === false && ev?.value && (
        <p className="mt-1 text-xs text-slate-500">Not found in the PDF text, so check this one by eye.</p>
      )}
    </div>
  );
}

interface LineItemsTableProps {
  columns: FieldDef[];
  items: LineItem[];
  amountColumn?: string;
  selected: string | null;
  located: boolean | null;
  issueKeys: Set<string>;
  onSelect: (key: string) => void;
  onChange: (key: string, raw: string) => void;
  onEnter: (key: string) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
}

function LineItemsTable({ columns, items, amountColumn, selected, located, issueKeys, onSelect, onChange, onEnter, onAdd, onRemove }: LineItemsTableProps) {
  const sum = amountColumn ? items.reduce((s, li) => s + (parseAmount(li.cells[amountColumn]?.value) ?? 0), 0) : null;
  return (
    <section>
      <div className="flex items-center justify-between">
        <h2 className="section-title">
          Line items <span className="font-normal text-slate-400">{items.length}</span>
        </h2>
        <button className="btn-secondary" onClick={onAdd}>
          + Add row
        </button>
      </div>
      <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              {columns.map((c, i) => (
                <th key={c.key} className={cx('px-2 py-1.5 font-medium', i === 0 ? 'min-w-44' : 'min-w-20', c.type !== 'text' && 'text-right')}>
                  {c.label}
                </th>
              ))}
              <th className="w-6" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((li) => (
              <tr key={li.id} className="group">
                {columns.map((c) => {
                  const key = cellKey(li.id, c.key);
                  const ev = li.cells[c.key];
                  const flagged = isFlagged(ev);
                  const isSelected = selected === key;
                  return (
                    <td key={c.key} className="p-0.5">
                      <div
                        title={
                          isSelected && located === false && ev?.value
                            ? 'Not found in the PDF text'
                            : ev && !ev.reviewed ? `Confidence ${Math.round(ev.confidence * 100)}%` : undefined
                        }
                        className={cx(
                          'rounded',
                          isSelected ? 'ring-2 ring-indigo-400' : flagged ? 'bg-amber-50 ring-1 ring-amber-300' : issueKeys.has(key) && 'ring-1 ring-rose-300',
                          ev?.originalValue !== undefined && 'bg-indigo-50/60',
                        )}
                      >
                        <ValueInput
                          id={inputId(key)}
                          type={c.type}
                          value={ev?.value ?? null}
                          className={cx('w-full rounded bg-transparent px-1.5 py-1 outline-none', c.type !== 'text' && 'text-right')}
                          onChange={(raw) => onChange(key, raw)}
                          onFocus={() => onSelect(key)}
                          onEnter={() => onEnter(key)}
                        />
                      </div>
                    </td>
                  );
                })}
                <td className="pr-1 text-center">
                  <button
                    className="invisible rounded px-1 text-slate-400 group-hover:visible hover:text-rose-600 focus:visible"
                    onClick={() => onRemove(li.id)}
                    aria-label="Remove row"
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
            {!items.length && (
              <tr>
                <td colSpan={columns.length + 1} className="px-3 py-4 text-center text-slate-500">
                  No line items were found.
                </td>
              </tr>
            )}
          </tbody>
          {sum !== null && items.length > 0 && (
            <tfoot className="bg-slate-50">
              <tr>
                <td colSpan={columns.length} className="px-2 py-1.5 text-right text-slate-600">
                  Sum of {columns.find((c) => c.key === amountColumn)?.label ?? amountColumn}:{' '}
                  <span className="font-medium tabular-nums text-slate-900">{formatINR(sum)}</span>
                </td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </section>
  );
}
