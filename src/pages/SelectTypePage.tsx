import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { MoneyFlowBadge } from '../components/MoneyFlowBadge';
import { Stepper } from '../components/Stepper';
import { ErrorNote, Spinner } from '../components/ui';
import { cx } from '../lib/format';
import { useLoad } from '../lib/hooks';

/** Step 1 of "add data": pick what kind of document this is, or define a new kind. */
export function SelectTypePage() {
  const [params] = useSearchParams();
  const justCreated = params.get('selected');
  const templates = useLoad(() => api.listTemplates(), []);
  const createdRef = useRef<HTMLAnchorElement>(null);
  const created = templates.data?.find((t) => t.id === justCreated);

  useEffect(() => {
    createdRef.current?.focus();
  }, [created]);

  return (
    <div className="mx-auto max-w-5xl px-6 py-8">
      <Stepper current={0} />
      <h1 className="mt-6 text-xl font-semibold text-slate-900">What are you adding?</h1>
      <p className="mt-1 text-sm text-slate-500">The type decides which fields are extracted and which checks run.</p>

      {created && (
        <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          ✓ <span className="font-medium">{created.name}</span> was created. Select it below to continue.
        </div>
      )}

      {templates.error && <div className="mt-6"><ErrorNote>{templates.error}</ErrorNote></div>}
      {!templates.data && !templates.error && <Spinner />}

      {templates.data && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {templates.data.map((t) => {
            const isNew = t.id === justCreated;
            return (
              <Link
                key={t.id}
                ref={isNew ? createdRef : undefined}
                to={`/new/${t.id}`}
                className={cx(
                  'group flex flex-col rounded-xl border bg-white p-5 text-left transition hover:border-indigo-400 hover:shadow-md focus-visible:outline-2 focus-visible:outline-indigo-600',
                  isNew ? 'border-emerald-400 ring-2 ring-emerald-200' : 'border-slate-200',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold text-slate-900">{t.name}</h2>
                  {isNew ? (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800">New</span>
                  ) : (
                    <MoneyFlowBadge flow={t.moneyFlow} />
                  )}
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-slate-500">{t.description || 'No description'}</p>
                <div className="mt-3 flex flex-wrap gap-1">
                  {t.fields.slice(0, 5).map((f) => (
                    <span key={f.key} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">
                      {f.label}
                    </span>
                  ))}
                  {t.fields.length > 5 && <span className="px-1 text-xs text-slate-400">+{t.fields.length - 5}</span>}
                </div>
                <div className="mt-auto flex items-center justify-between pt-4 text-xs text-slate-500">
                  <span>
                    {t.fields.length} fields{t.lineItems.enabled ? ' · line items' : ''}
                  </span>
                  <span className="font-medium text-indigo-600 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">Select →</span>
                </div>
              </Link>
            );
          })}

          <Link
            to="/templates/new?returnTo=/new"
            className="flex min-h-40 flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 p-5 text-center text-slate-500 transition hover:border-indigo-400 hover:bg-indigo-50/40 hover:text-indigo-700"
          >
            <span className="text-2xl leading-none">+</span>
            <span className="mt-2 text-sm font-medium">Add a new type</span>
            <span className="mt-1 text-xs">Offer letter, KYC form, anything else: define its fields</span>
          </Link>
        </div>
      )}
    </div>
  );
}
