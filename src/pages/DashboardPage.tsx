import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage, usingMockApi } from '../api/client';
import { clearAllData, loadDemoData } from '../api/mockApi';
import { BarList, ChartCard, ColumnChart, StatTile } from '../components/charts';
import { ErrorNote, PageHeader, Spinner } from '../components/ui';
import { formatCompactINR, formatINR, formatRelative } from '../lib/format';
import { useInterval, useLoad } from '../lib/hooks';
import { computeInsights } from '../lib/insights';

const pct = (n: number) => `${(n * 100).toFixed(n >= 0.995 || n < 0.1 ? 0 : 1)}%`;
const plural = (n: number, word: string) => `${n.toLocaleString('en-IN')} ${word}${n === 1 ? '' : 's'}`;

export function DashboardPage() {
  const data = useLoad(async () => {
    const [docs, templates] = await Promise.all([api.listDocuments(), api.listTemplates()]);
    return { docs, templates };
  }, []);
  const insights = useMemo(() => (data.data ? computeInsights(data.data.docs, data.data.templates) : null), [data.data]);
  useInterval(data.reload, 2000, !!insights?.extractingCount);

  const addData = (
    <Link to="/new" className="btn-primary">
      + Add data
    </Link>
  );

  if (data.error) return <div className="p-8"><ErrorNote>{data.error}</ErrorNote></div>;
  if (!insights) return <Spinner />;

  const { pending } = insights;

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PageHeader title="Dashboard" subtitle="What's in your dataset so far." actions={addData} />

      {pending.length > 0 && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm">
          <span className="font-medium text-amber-900">{plural(pending.length, 'document')} waiting to be verified</span>
          <span className="text-amber-800">Nothing is added to the dataset until someone checks it.</span>
          <Link to={`/documents/${pending[0].id}`} className="btn-primary ml-auto">
            Verify now
          </Link>
        </div>
      )}

      {insights.approvedCount === 0 ? (
        <EmptyState onDemoLoaded={data.reload} />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr_1fr]">
            <div className="rounded-xl border border-slate-200 bg-white p-5 lg:row-span-2">
              <div className="text-sm text-slate-500">Total value in dataset</div>
              <div className="mt-2 text-5xl font-semibold tracking-tight text-slate-900">{formatINR(insights.totalValue)}</div>
              <div className="mt-2 text-sm text-slate-500">
                across {plural(insights.approvedCount, 'verified document')} of {plural(insights.typeCount, 'type')}
              </div>
              <div className="mt-6 border-t border-slate-100 pt-4">
                <div className="text-xs text-slate-500">GST in the dataset</div>
                <div className="mt-1 text-lg font-semibold text-slate-900">{formatINR(insights.totalTax)}</div>
              </div>
            </div>
            <StatTile label="Verified documents" value={insights.approvedCount.toLocaleString('en-IN')} note={<Link className="text-indigo-600 hover:underline" to="/data">View the data →</Link>} />
            <StatTile
              label="Waiting to be verified"
              value={pending.length}
              tone={pending.length ? 'attention' : undefined}
              note={
                pending.length ? (
                  <Link className="text-indigo-600 hover:underline" to={`/documents/${pending[0].id}`}>Verify the next one →</Link>
                ) : insights.failedCount ? (
                  <Link className="text-rose-700 hover:underline" to="/documents">{insights.failedCount} failed to extract</Link>
                ) : insights.extractingCount ? (
                  `${insights.extractingCount} extracting now`
                ) : (
                  'All caught up'
                )
              }
            />
            <StatTile
              label="Field accuracy"
              value={insights.accuracy.rate === null ? '—' : pct(insights.accuracy.rate)}
              note={`${insights.accuracy.unchanged.toLocaleString('en-IN')} of ${insights.accuracy.checked.toLocaleString('en-IN')} values accepted unchanged`}
            />
            <StatTile label="Document types in use" value={insights.typeCount} note={<Link className="text-indigo-600 hover:underline" to="/templates">Manage types →</Link>} />
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            <ChartCard
              className="lg:col-span-2"
              title="Value by month"
              subtitle="Total of verified documents, by document date"
              table={{ columns: ['Month', 'Documents', 'Value'], rows: insights.monthly.map((m) => [m.label, m.count, formatINR(m.value)]) }}
            >
              <ColumnChart
                data={insights.monthly.map((m) => ({ ...m, detail: plural(m.count, 'document') }))}
                format={formatINR}
                formatTick={formatCompactINR}
              />
            </ChartCard>

            <ChartCard
              title="Top vendors"
              subtitle="By total value"
              table={{ columns: ['Vendor', 'Documents', 'Value'], rows: insights.topParties.map((p) => [p.label, p.count, formatINR(p.value)]) }}
            >
              <BarList data={insights.topParties.map((p) => ({ ...p, detail: plural(p.count, 'doc') }))} format={formatCompactINR} />
            </ChartCard>
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            <ChartCard
              title="Where the model needs help"
              subtitle="Fields reviewers corrected most often"
              table={{ columns: ['Field', 'Corrections', 'Rate'], rows: insights.corrections.map((c) => [c.label, c.count, pct(c.value)]) }}
            >
              {insights.corrections.length ? (
                <BarList data={insights.corrections.map((c) => ({ ...c, detail: plural(c.count, 'fix') }))} format={pct} max={Math.max(...insights.corrections.map((c) => c.value))} />
              ) : (
                <p className="text-sm text-slate-500">No corrections yet. Every value was accepted as extracted.</p>
              )}
            </ChartCard>

            <ChartCard title="By document type" table={{ columns: ['Type', 'Documents'], rows: insights.byType.map((t) => [t.label, t.value]) }}>
              <BarList data={insights.byType} format={(n) => n.toLocaleString('en-IN')} />
            </ChartCard>

            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Recently added</h2>
                <Link to="/data" className="text-xs text-indigo-600 hover:underline">
                  All data
                </Link>
              </div>
              <ul className="divide-y divide-slate-100">
                {insights.recent.map(({ doc, amount, party }) => (
                  <li key={doc.id}>
                    <Link to={`/documents/${doc.id}`} className="-mx-2 flex items-center gap-3 rounded px-2 py-2 hover:bg-slate-50">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm text-slate-800">{party ?? doc.fileName}</div>
                        <div className="text-xs text-slate-500">
                          {doc.templateName} · {formatRelative(doc.updatedAt)}
                        </div>
                      </div>
                      {amount !== null && <span className="text-sm font-medium tabular-nums text-slate-900">{formatCompactINR(amount)}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          {usingMockApi && <MockControls onChange={data.reload} />}
        </div>
      )}
    </div>
  );
}

function EmptyState({ onDemoLoaded }: { onDemoLoaded: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
      <h2 className="text-lg font-semibold text-slate-900">Your dataset is empty</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
        Add your first document: choose what kind it is, upload the PDF, and check the extracted values. Insights show up here once something is verified.
      </p>
      <div className="mt-6 flex justify-center gap-3">
        <Link to="/new" className="btn-primary">
          + Add data
        </Link>
        {usingMockApi && (
          <button
            className="btn-secondary !px-3 !py-1.5 !text-sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await loadDemoData();
                onDemoLoaded();
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Loading…' : 'Load demo data'}
          </button>
        )}
      </div>
      {error && <div className="mx-auto mt-4 max-w-md"><ErrorNote>{error}</ErrorNote></div>}
    </div>
  );
}

function MockControls({ onChange }: { onChange: () => void }) {
  return (
    <div className="flex justify-end gap-2 pt-4 text-xs text-slate-400">
      <span>Mock API:</span>
      <button className="hover:text-slate-700 hover:underline" onClick={() => loadDemoData().then(onChange)}>
        Reload demo data
      </button>
      <span>·</span>
      <button
        className="hover:text-rose-700 hover:underline"
        onClick={() => window.confirm('Delete every document and document type stored in this browser?') && clearAllData().then(onChange)}
      >
        Reset everything
      </button>
    </div>
  );
}
