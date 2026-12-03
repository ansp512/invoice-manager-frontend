import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { FieldDef } from '../api/types';
import { isComplete, opsFor, valueCount, type Filter, type FilterOp } from '../lib/tableFilters';

interface Props {
  fields: FieldDef[];
  onAdd: (filter: Filter) => void;
  /** Existing values of a text column, offered as suggestions. */
  suggestions: (key: string) => string[];
}

/** "+ Filter" button with a small form: field, then a condition that fits its type, then value(s). */
export function AddFilter({ fields, onAdd, suggestions }: Props) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(fields[0]?.key ?? '');
  const def = fields.find((f) => f.key === key) ?? fields[0];
  const [op, setOp] = useState<FilterOp>(def ? opsFor(def.type)[0].op : 'contains');
  const [value, setValue] = useState('');
  const [value2, setValue2] = useState('');
  const panelRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onClick = (e: MouseEvent) => panelRef.current && !panelRef.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  if (!def) return null;

  const chooseField = (next: string) => {
    const nextDef = fields.find((f) => f.key === next);
    setKey(next);
    // Keep the condition if the new field supports it, otherwise use its first one.
    if (nextDef && !opsFor(nextDef.type).some((o) => o.op === op)) setOp(opsFor(nextDef.type)[0].op);
    setValue('');
    setValue2('');
  };

  const filter: Filter = { key: def.key, op, value: value.trim() || undefined, value2: value2.trim() || undefined };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!isComplete(filter)) return;
    onAdd(filter);
    setOpen(false);
    setValue('');
    setValue2('');
  };

  const numeric = def.type === 'currency' || def.type === 'number';
  const inputProps = {
    className: 'input',
    type: def.type === 'date' ? 'date' : 'text',
    inputMode: numeric ? ('decimal' as const) : undefined,
    list: !numeric && def.type !== 'date' ? listId : undefined,
    placeholder: numeric ? (def.type === 'currency' ? 'e.g. 10,000' : 'e.g. 5') : def.type === 'date' ? undefined : 'Value',
  };
  const count = valueCount(op);

  return (
    <div className="relative" ref={panelRef}>
      <button type="button" className="btn-secondary !py-1.5" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        + Filter
      </button>
      {open && (
        <form
          onSubmit={submit}
          className="absolute left-0 top-full z-20 mt-2 w-80 space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-lg"
          aria-label="Add a filter"
        >
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Field</span>
            <select className="input mt-1" value={def.key} onChange={(e) => chooseField(e.target.value)} autoFocus>
              {fields.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Condition</span>
            <select className="input mt-1" value={op} onChange={(e) => setOp(e.target.value as FilterOp)}>
              {opsFor(def.type).map((o) => (
                <option key={o.op} value={o.op}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          {count === 1 && <input {...inputProps} aria-label="Value" value={value} onChange={(e) => setValue(e.target.value)} />}
          {count === 2 && (
            <div className="grid grid-cols-2 gap-2">
              <input {...inputProps} aria-label={def.type === 'date' ? 'From' : 'Minimum'} placeholder={def.type === 'date' ? undefined : 'From'} value={value} onChange={(e) => setValue(e.target.value)} />
              <input {...inputProps} aria-label={def.type === 'date' ? 'To' : 'Maximum'} placeholder={def.type === 'date' ? undefined : 'To'} value={value2} onChange={(e) => setValue2(e.target.value)} />
            </div>
          )}
          {count === 2 && <p className="text-[11px] text-slate-500">Leave one end empty for “at least” or “at most”.</p>}
          <datalist id={listId}>
            {suggestions(def.key).map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary !py-1 !text-xs" disabled={!isComplete(filter)}>
              Apply
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
