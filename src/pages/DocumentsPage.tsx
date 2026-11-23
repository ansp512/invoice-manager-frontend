import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { isFlagged, type DocumentRecord, type DocumentStatus } from '../api/types';
import { ErrorNote, PageHeader, Spinner, StatusBadge } from '../components/ui';
import { cx, formatBytes, formatRelative } from '../lib/format';
import { useInterval, useLoad } from '../lib/hooks';

type Filter = 'all' | DocumentStatus;
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'needs_review', label: 'Needs review' },
  { value: 'approved', label: 'Approved' },
  { value: 'extracting', label: 'Extracting' },
  { value: 'failed', label: 'Failed' },
];

function flaggedCount(doc: DocumentRecord): number {
  return Object.values(doc.fields).filter(isFlagged).length + doc.lineItems.flatMap((li) => Object.values(li.cells)).filter(isFlagged).length;
}

export function DocumentsPage() {
  const docs = useLoad(() => api.listDocuments(), []);
  const [filter, setFilter] = useState<Filter>('all');
  const [actionError, setActionError] = useState<string | null>(null);
  const navigate = useNavigate();

  const anyExtracting = !!docs.data?.some((d) => d.status === 'extracting');
  useInterval(docs.reload, 1200, anyExtracting);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: docs.data?.length ?? 0 };
    docs.data?.forEach((d) => (c[d.status] = (c[d.status] ?? 0) + 1));
    return c;
  }, [docs.data]);
  const visible = docs.data?.filter((d) => filter === 'all' || d.status === filter) ?? [];

  const run = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await fn();
    } catch (e) {
      setActionError(errorMessage(e));
    }
    docs.reload();
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PageHeader
        title="Uploads"
        subtitle="Every uploaded PDF and where it is in processing. Verified ones also appear under Data."
        actions={
          <Link to="/new" className="btn-primary">
            + Add data
          </Link>
        }
      />

      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            onClick={() => setFilter(f.value)}
            className={cx(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium',
              filter === f.value ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800',
            )}
          >
            {f.label}
            <span className="ml-1.5 text-xs text-slate-400">{counts[f.value] ?? 0}</span>
          </button>
        ))}
      </div>

      {actionError && <div className="mt-4"><ErrorNote>{actionError}</ErrorNote></div>}
      {docs.error && <div className="mt-4"><ErrorNote>{docs.error}</ErrorNote></div>}
      {!docs.data && !docs.error && <Spinner />}

      {docs.data && visible.length === 0 && (
        <p className="py-16 text-center text-sm text-slate-500">
          {docs.data.length === 0 ? 'Nothing uploaded yet. Use Add data to upload your first PDF.' : 'Nothing in this view.'}
        </p>
      )}

      {visible.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5">File</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">To check</th>
                <th className="px-4 py-2.5">Uploaded</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((d) => {
                const reviewable = d.status === 'needs_review' || d.status === 'approved';
                const flagged = reviewable ? flaggedCount(d) : 0;
                return (
                  <tr
                    key={d.id}
                    className={cx(reviewable && 'cursor-pointer hover:bg-slate-50')}
                    onClick={() => reviewable && navigate(`/documents/${d.id}`)}
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{d.fileName}</div>
                      <div className="text-xs text-slate-500">{formatBytes(d.fileSize)}</div>
                      {d.error && <div className="mt-1 text-xs text-rose-700">{d.error}</div>}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{d.templateName}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={d.status} />
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {d.status === 'needs_review' ? (
                        flagged ? <span className="font-medium text-amber-700">{flagged} field{flagged === 1 ? '' : 's'}</span> : <span className="text-slate-400">None</span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-500" title={new Date(d.uploadedAt).toLocaleString()}>
                      {formatRelative(d.uploadedAt)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      {reviewable && (
                        <Link to={`/documents/${d.id}`} className="btn-secondary">
                          {d.status === 'approved' ? 'Open' : 'Verify'}
                        </Link>
                      )}
                      {d.status === 'failed' && (
                        <button className="btn-secondary" onClick={() => run(() => api.retryExtraction(d.id))}>
                          Retry
                        </button>
                      )}
                      <button
                        className="ml-1 rounded px-2 py-1 text-xs text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                        onClick={() => window.confirm(`Delete ${d.fileName}?`) && run(() => api.deleteDocument(d.id))}
                        aria-label={`Delete ${d.fileName}`}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
