import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { FIELD_TYPES, LINE_ITEMS_SOURCE, MONEY_FLOWS, type FieldDef, type FieldType, type MoneyFlow, type SumRule, type TemplateInput } from '../api/types';
import { Stepper } from '../components/Stepper';
import { ErrorNote, PageHeader, Spinner } from '../components/ui';
import { cx, slugify } from '../lib/format';
import { useLoad } from '../lib/hooks';

const KEY_PATTERN = /^[a-z][a-z0-9_]*$/;
const isNumeric = (t: FieldType) => t === 'currency' || t === 'number';

/** The editor's working copy: a new type starts with no money flow, so the user has to choose one. */
type Draft = Omit<TemplateInput, 'moneyFlow'> & { moneyFlow: MoneyFlow | null };

function blankTemplate(): Draft {
  return {
    name: '',
    description: '',
    fields: [{ key: '', label: '', type: 'text', required: true }],
    lineItems: {
      enabled: false,
      columns: [
        { key: 'description', label: 'Description', type: 'text', required: true },
        { key: 'quantity', label: 'Qty', type: 'number', required: false },
        { key: 'amount', label: 'Amount', type: 'currency', required: true },
      ],
      amountColumn: 'amount',
    },
    rules: { sumRules: [], duplicateKeys: [], tolerance: 1 },
    moneyFlow: null,
  };
}

function validateTemplate(t: Draft): string[] {
  const errors: string[] = [];
  if (!t.name.trim()) errors.push('Give the document type a name.');
  if (!t.fields.length) errors.push('Add at least one field.');
  if (!t.moneyFlow) errors.push('Choose whether this type counts as expenditure, earning, or neither.');
  if (t.moneyFlow && t.moneyFlow !== 'none' && !t.fields.some((f) => f.type === 'currency')) {
    errors.push('An expenditure or earning type needs an amount field to count towards totals.');
  }

  const checkDefs = (defs: FieldDef[], where: string) => {
    const seen = new Set<string>();
    defs.forEach((f, i) => {
      if (!f.label.trim()) errors.push(`${where} ${i + 1} needs a label.`);
      else if (!KEY_PATTERN.test(f.key)) errors.push(`${where} "${f.label}" needs a key of lowercase letters, digits and underscores.`);
      else if (seen.has(f.key)) errors.push(`${where} key "${f.key}" is used twice.`);
      seen.add(f.key);
    });
  };
  checkDefs(t.fields, 'Field');

  if (t.lineItems.enabled) {
    if (!t.lineItems.columns.length) errors.push('Add at least one line-item column, or turn line items off.');
    checkDefs(t.lineItems.columns, 'Column');
    const amount = t.lineItems.columns.find((c) => c.key === t.lineItems.amountColumn);
    const usesLineItems = t.rules.sumRules.some((r) => r.sources.includes(LINE_ITEMS_SOURCE));
    if (usesLineItems && (!amount || !isNumeric(amount.type))) errors.push('Pick a numeric amount column for the line-item sum check.');
  }

  const fieldKeys = new Set(t.fields.map((f) => f.key));
  t.rules.sumRules.forEach((r, i) => {
    if (!fieldKeys.has(r.target)) errors.push(`Sum check ${i + 1} needs a total field.`);
    if (!r.sources.length) errors.push(`Sum check ${i + 1} needs at least one field to add up.`);
  });
  return errors;
}

/** Drop rule references to fields that no longer exist. */
function pruneRules(t: Draft): Draft {
  const keys = new Set(t.fields.map((f) => f.key));
  const sourceOk = (s: string) => keys.has(s) || (s === LINE_ITEMS_SOURCE && t.lineItems.enabled);
  return {
    ...t,
    rules: {
      ...t.rules,
      duplicateKeys: t.rules.duplicateKeys.filter((k) => keys.has(k)),
      sumRules: t.rules.sumRules.map((r) => ({ ...r, sources: r.sources.filter(sourceOk) })),
    },
  };
}

export function TemplateEditorPage() {
  const { id } = useParams();
  const loaded = useLoad(async () => (id ? await api.getTemplate(id) : blankTemplate()), [id]);
  if (loaded.error) return <div className="p-8"><ErrorNote>{loaded.error}</ErrorNote></div>;
  if (!loaded.data) return <Spinner />;
  return <Editor key={id ?? 'new'} initial={loaded.data} isNew={!id} />;
}

function Editor({ initial, isNew }: { initial: Draft; isNew: boolean }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Only allow in-app paths, never an external URL.
  const returnTo = params.get('returnTo')?.startsWith('/') ? params.get('returnTo')! : null;
  const backTo = returnTo ?? '/templates';
  const [t, setT] = useState<Draft>(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const patch = (p: Partial<Draft>) => setT((prev) => pruneRules({ ...prev, ...p }));
  const setRules = (p: Partial<Draft['rules']>) => setT((prev) => ({ ...prev, rules: { ...prev.rules, ...p } }));

  const save = async () => {
    const cleaned = pruneRules(t);
    const problems = validateTemplate(cleaned);
    setErrors(problems);
    if (problems.length) return;
    setSaving(true);
    try {
      const saved = await api.saveTemplate({ ...cleaned, moneyFlow: cleaned.moneyFlow! });
      navigate(returnTo ? `${returnTo}?selected=${saved.id}` : '/templates');
    } catch (e) {
      setErrors([errorMessage(e)]);
      setSaving(false);
    }
  };

  const numericFields = t.fields.filter((f) => f.key && isNumeric(f.type));
  const amountCol = t.lineItems.columns.find((c) => c.key === t.lineItems.amountColumn);
  const sumSources = [
    ...numericFields.map((f) => ({ key: f.key, label: f.label })),
    ...(t.lineItems.enabled && amountCol ? [{ key: LINE_ITEMS_SOURCE, label: `Line items (${amountCol.label})` }] : []),
  ];

  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      {returnTo ? (
        <Stepper current={0} className="mb-4" />
      ) : (
        <Link to="/templates" className="text-xs text-slate-500 hover:text-slate-800">
          ← Document types
        </Link>
      )}
      <PageHeader title={isNew ? 'New document type' : `Edit ${initial.name}`} subtitle="The field labels and hints go to the model as the extraction schema." />

      <div className="space-y-8">
        <Card title="Basics">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="label">Name</span>
              <input className="input mt-1" value={t.name} placeholder="e.g. Offer letter" onChange={(e) => patch({ name: e.target.value })} />
            </label>
            <label className="block">
              <span className="label">Description</span>
              <input className="input mt-1" value={t.description} placeholder="What documents of this type look like" onChange={(e) => patch({ description: e.target.value })} />
            </label>
          </div>
          <fieldset className="mt-5">
            <legend className="label">Counts as</legend>
            <p className="text-xs text-slate-500">Decides where this type's amounts appear on the dashboard.</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {MONEY_FLOWS.map((f) => (
                <label
                  key={f.value}
                  className={cx(
                    'flex cursor-pointer gap-2.5 rounded-lg border p-3',
                    t.moneyFlow === f.value ? 'border-indigo-500 bg-indigo-50/50 ring-1 ring-indigo-500' : 'border-slate-200 hover:border-slate-300',
                  )}
                >
                  <input type="radio" name="moneyFlow" className="mt-1" checked={t.moneyFlow === f.value} onChange={() => patch({ moneyFlow: f.value })} />
                  <span>
                    <span className="flex items-center gap-1.5 text-sm font-medium text-slate-900">
                      <span className="size-2 rounded-full" style={{ background: f.color }} aria-hidden />
                      {f.label}
                    </span>
                    <span className="mt-0.5 block text-xs text-slate-500">{f.description}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </Card>

        <Card title="Fields" subtitle="One value per document, such as an invoice number or joining date.">
          <FieldsEditor defs={t.fields} onChange={(fields) => patch({ fields })} addLabel="Add field" />
        </Card>

        <Card
          title="Line items"
          subtitle="A repeating table, such as invoice rows."
          action={
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={t.lineItems.enabled} onChange={(e) => patch({ lineItems: { ...t.lineItems, enabled: e.target.checked } })} />
              Extract a table
            </label>
          }
        >
          {t.lineItems.enabled ? (
            <>
              <FieldsEditor defs={t.lineItems.columns} onChange={(columns) => patch({ lineItems: { ...t.lineItems, columns } })} addLabel="Add column" />
              <label className="mt-4 flex items-center gap-2 text-sm">
                <span className="text-slate-600">Amount column</span>
                <select
                  className="input w-48"
                  value={t.lineItems.amountColumn ?? ''}
                  onChange={(e) => patch({ lineItems: { ...t.lineItems, amountColumn: e.target.value || undefined } })}
                >
                  <option value="">None</option>
                  {t.lineItems.columns.filter((c) => c.key && isNumeric(c.type)).map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : (
            <p className="text-sm text-slate-500">Turned off.</p>
          )}
        </Card>

        <Card title="Validation checks" subtitle="Checks the model can't be trusted with. They run live on the review screen.">
          <h3 className="label">Sum checks</h3>
          <div className="mt-2 space-y-2">
            {t.rules.sumRules.map((rule, i) => (
              <SumRuleRow
                key={i}
                rule={rule}
                targets={numericFields}
                sources={sumSources}
                onChange={(r) => setRules({ sumRules: t.rules.sumRules.map((x, j) => (j === i ? r : x)) })}
                onRemove={() => setRules({ sumRules: t.rules.sumRules.filter((_, j) => j !== i) })}
              />
            ))}
            <button
              className="btn-secondary"
              disabled={!numericFields.length}
              title={numericFields.length ? undefined : 'Add an amount or number field first'}
              onClick={() => setRules({ sumRules: [...t.rules.sumRules, { target: numericFields[0]?.key ?? '', sources: [] }] })}
            >
              + Add sum check
            </button>
            <label className="ml-4 inline-flex items-center gap-2 text-sm text-slate-600">
              Allowed rounding difference ₹
              <input
                type="number"
                min={0}
                step={0.5}
                className="input w-20"
                value={t.rules.tolerance}
                onChange={(e) => setRules({ tolerance: Math.max(0, Number(e.target.value) || 0) })}
              />
            </label>
          </div>

          <h3 className="label mt-6">Duplicate detection</h3>
          <p className="text-xs text-slate-500">Warn when another document has the same values for all of these.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {t.fields.filter((f) => f.key).map((f) => (
              <Chip
                key={f.key}
                on={t.rules.duplicateKeys.includes(f.key)}
                onClick={() =>
                  setRules({
                    duplicateKeys: t.rules.duplicateKeys.includes(f.key)
                      ? t.rules.duplicateKeys.filter((k) => k !== f.key)
                      : [...t.rules.duplicateKeys, f.key],
                  })
                }
              >
                {f.label}
              </Chip>
            ))}
          </div>
          <p className="mt-4 text-xs text-slate-500">GSTIN fields are always checked for format and check character, and dates and amounts for type.</p>
        </Card>

        {errors.length > 0 && (
          <ErrorNote>
            <ul className="list-inside list-disc">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </ErrorNote>
        )}

        <div className="flex justify-end gap-2">
          <Link to={backTo} className="btn-secondary">
            Cancel
          </Link>
          <button className="btn-primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : isNew ? (returnTo ? 'Create and go back' : 'Create document type') : 'Save changes'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Card({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cx(
        'rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset',
        on ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-600 ring-slate-300 hover:ring-slate-400',
      )}
    >
      {children}
    </button>
  );
}

function FieldsEditor({ defs, onChange, addLabel }: { defs: FieldDef[]; onChange: (defs: FieldDef[]) => void; addLabel: string }) {
  const set = (i: number, p: Partial<FieldDef>) => onChange(defs.map((d, j) => (j === i ? { ...d, ...p } : d)));
  const move = (i: number, dir: -1 | 1) => {
    const next = [...defs];
    [next[i], next[i + dir]] = [next[i + dir], next[i]];
    onChange(next);
  };

  return (
    <div>
      <div className="hidden grid-cols-[1.3fr_1fr_8rem_4.5rem_1.5fr_4.5rem] gap-2 px-1 pb-1 text-xs font-medium text-slate-500 md:grid">
        <span>Label</span>
        <span>Key</span>
        <span>Type</span>
        <span>Required</span>
        <span>Hint for the model</span>
        <span />
      </div>
      <div className="space-y-2">
        {defs.map((d, i) => (
          <div key={i} className="grid grid-cols-2 items-center gap-2 rounded-md bg-slate-50 p-2 md:grid-cols-[1.3fr_1fr_8rem_4.5rem_1.5fr_4.5rem] md:bg-transparent md:p-0">
            <input
              className="input"
              placeholder="Label"
              aria-label="Label"
              value={d.label}
              // Keep the key in step with the label until someone edits the key by hand.
              onChange={(e) => set(i, { label: e.target.value, ...(d.key === slugify(d.label) ? { key: slugify(e.target.value) } : {}) })}
            />
            <input className="input font-mono text-xs" placeholder="key" aria-label="Key" value={d.key} onChange={(e) => set(i, { key: e.target.value })} />
            <select className="input" aria-label="Type" value={d.type} onChange={(e) => set(i, { type: e.target.value as FieldType })}>
              {FIELD_TYPES.map((ft) => (
                <option key={ft.value} value={ft.value}>
                  {ft.label}
                </option>
              ))}
            </select>
            <label className="flex items-center justify-center gap-1 text-xs text-slate-600">
              <input type="checkbox" checked={d.required} onChange={(e) => set(i, { required: e.target.checked })} />
              <span className="md:hidden">Required</span>
            </label>
            <input className="input" placeholder="Optional" aria-label="Hint" value={d.hint ?? ''} onChange={(e) => set(i, { hint: e.target.value || undefined })} />
            <div className="flex justify-end gap-0.5">
              <button className="btn-icon" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">
                ↑
              </button>
              <button className="btn-icon" disabled={i === defs.length - 1} onClick={() => move(i, 1)} aria-label="Move down">
                ↓
              </button>
              <button className="btn-icon hover:text-rose-600" onClick={() => onChange(defs.filter((_, j) => j !== i))} aria-label="Remove">
                ×
              </button>
            </div>
          </div>
        ))}
      </div>
      <button className="btn-secondary mt-3" onClick={() => onChange([...defs, { key: '', label: '', type: 'text', required: false }])}>
        + {addLabel}
      </button>
    </div>
  );
}

interface SumRuleRowProps {
  rule: SumRule;
  targets: FieldDef[];
  sources: { key: string; label: string }[];
  onChange: (rule: SumRule) => void;
  onRemove: () => void;
}

function SumRuleRow({ rule, targets, sources, onChange, onRemove }: SumRuleRowProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-slate-50 p-2 text-sm">
      <select className="input w-44" value={rule.target} onChange={(e) => onChange({ target: e.target.value, sources: rule.sources.filter((s) => s !== e.target.value) })}>
        {targets.map((f) => (
          <option key={f.key} value={f.key}>
            {f.label}
          </option>
        ))}
      </select>
      <span className="text-slate-500">must equal the sum of</span>
      {sources
        .filter((s) => s.key !== rule.target)
        .map((s) => (
          <Chip
            key={s.key}
            on={rule.sources.includes(s.key)}
            onClick={() =>
              onChange({ ...rule, sources: rule.sources.includes(s.key) ? rule.sources.filter((x) => x !== s.key) : [...rule.sources, s.key] })
            }
          >
            {s.label}
          </Chip>
        ))}
      <button className="btn-icon ml-auto hover:text-rose-600" onClick={onRemove} aria-label="Remove sum check">
        ×
      </button>
    </div>
  );
}
