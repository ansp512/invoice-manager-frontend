import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { MoneyFlowBadge } from '../components/MoneyFlowBadge';
import { ErrorNote, PageHeader, Spinner } from '../components/ui';
import { formatRelative } from '../lib/format';
import { useLoad } from '../lib/hooks';

export function TemplatesPage() {
  const templates = useLoad(() => api.listTemplates(), []);
  const [error, setError] = useState<string | null>(null);

  const remove = async (id: string, name: string) => {
    if (!window.confirm(`Delete the "${name}" document type?`)) return;
    setError(null);
    try {
      await api.deleteTemplate(id);
    } catch (e) {
      setError(errorMessage(e));
    }
    templates.reload();
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PageHeader
        title="Document types"
        subtitle="Each type is a name plus the fields to extract. Add a new one to handle new documents without code changes."
        actions={
          <Link to="/templates/new" className="btn-primary">
            New document type
          </Link>
        }
      />
      {error && <div className="mb-4"><ErrorNote>{error}</ErrorNote></div>}
      {templates.error && <ErrorNote>{templates.error}</ErrorNote>}
      {!templates.data && !templates.error && <Spinner />}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {templates.data?.map((t) => (
          <div key={t.id} className="flex flex-col rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-semibold text-slate-900">{t.name}</h2>
              <MoneyFlowBadge flow={t.moneyFlow} />
            </div>
            <p className="mt-1 line-clamp-2 text-sm text-slate-500">{t.description || 'No description'}</p>
            <div className="mt-3 flex flex-wrap gap-1">
              {t.fields.slice(0, 6).map((f) => (
                <span key={f.key} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">
                  {f.label}
                </span>
              ))}
              {t.fields.length > 6 && <span className="px-1 text-xs text-slate-400">+{t.fields.length - 6} more</span>}
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-2 text-xs text-slate-500">
              <div>
                <dt>Fields</dt>
                <dd className="font-medium text-slate-800">{t.fields.length}</dd>
              </div>
              <div>
                <dt>Line items</dt>
                <dd className="font-medium text-slate-800">{t.lineItems.enabled ? `${t.lineItems.columns.length} cols` : 'No'}</dd>
              </div>
              <div>
                <dt>Checks</dt>
                <dd className="font-medium text-slate-800">{t.rules.sumRules.length + (t.rules.duplicateKeys.length ? 1 : 0)}</dd>
              </div>
            </dl>
            <div className="mt-auto flex items-center gap-2 pt-5">
              <Link to={`/templates/${t.id}`} className="btn-secondary">
                Edit
              </Link>
              <button className="rounded px-2 py-1 text-xs text-slate-400 hover:bg-rose-50 hover:text-rose-700" onClick={() => remove(t.id, t.name)}>
                Delete
              </button>
              <span className="ml-auto text-xs text-slate-400">Updated {formatRelative(t.updatedAt)}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
