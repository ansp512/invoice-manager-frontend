import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage, usingMockApi } from '../api/client';
import { clearAllData, loadDemoData } from '../api/mockApi';
import { BarList, ChartCard, ColumnChart, StatTile } from '../components/charts';
import { ErrorNote, PageHeader, Spinner } from '../components/ui';
import { formatCompactINR, formatINR, formatRelative } from '../lib/format';
import { useInterval, useLoad } from '../lib/hooks';
import { computeInsights, type Insights } from '../lib/insights';
import { moneyFlowInfo } from '../api/types';
import { cx } from '../lib/format';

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
            <MoneyHero insights={insights} />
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
            <MonthlyCard insights={insights} />
            <PartiesCard insights={insights} />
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
                {insights.recent.map(({ doc, amount, party, flow }) => (
                  <li key={doc.id}>
                    <Link to={`/documents/${doc.id}`} className="-mx-2 flex items-center gap-3 rounded px-2 py-2 hover:bg-slate-50">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm text-slate-800">{party ?? doc.fileName}</div>
                        <div className="text-xs text-slate-500">
                          {doc.templateName} · {formatRelative(doc.updatedAt)}
                        </div>
                      </div>
                      {amount !== null && (
                        <span
                          className={cx('text-sm tabular-nums', flow === 'none' ? 'text-slate-400' : 'font-medium text-slate-900')}
                          title={flow === 'none' ? 'Not counted in totals' : moneyFlowInfo(flow).label}
                        >
                          {flow === 'income' ? '+' : flow === 'expense' ? '−' : ''}
                          {formatCompactINR(amount)}
                        </span>
                      )}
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

const SPEND = moneyFlowInfo('expense');
const EARN = moneyFlowInfo('income');

function signedINR(n: number): string {
  return n < 0 ? `−${formatINR(-n)}` : formatINR(n);
}

/** A labelled amount; the coloured dot ties it to the chart series of the same name. */
function Figure({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div>
      <dt className="flex items-center gap-1.5 text-xs text-slate-500">
        {color && <span className="size-2 rounded-full" style={{ background: color }} aria-hidden />}
        {label}
      </dt>
      <dd className="mt-0.5 text-lg font-semibold text-slate-900">{value}</dd>
    </div>
  );
}

/** The one hero figure: net position when there are earnings, otherwise total expenditure. */
function MoneyHero({ insights: i }: { insights: Insights }) {
  const gstNet = i.gstCollected - i.gstPaid;
  const counted = i.hasExpense || i.hasIncome;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 lg:row-span-2">
      {i.hasIncome ? (
        <>
          <div className="text-sm text-slate-500">Net position · earnings minus expenditure</div>
          <div className="mt-2 text-5xl font-semibold tracking-tight text-slate-900">{signedINR(i.net)}</div>
          <dl className="mt-4 grid grid-cols-2 gap-3">
            <Figure label="Earnings" value={formatINR(i.income)} color={EARN.color} />
            <Figure label="Expenditure" value={formatINR(i.expense)} color={SPEND.color} />
          </dl>
        </>
      ) : (
        <>
          <div className="text-sm text-slate-500">Total expenditure</div>
          <div className="mt-2 text-5xl font-semibold tracking-tight text-slate-900">{formatINR(i.expense)}</div>
          <p className="mt-2 text-sm text-slate-500">
            {counted ? (
              <>
                No earnings yet. Mark a type as <span className="font-medium text-slate-700">Earning</span> in{' '}
                <Link className="text-indigo-600 hover:underline" to="/templates">Document types</Link> to see your net position.
              </>
            ) : (
              <>
                None of your verified documents are counted as expenditure or earning. Set that per type in{' '}
                <Link className="text-indigo-600 hover:underline" to="/templates">Document types</Link>.
              </>
            )}
          </p>
        </>
      )}
      <dl className="mt-6 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3">
        <Figure label="GST paid (input credit)" value={formatINR(i.gstPaid)} />
        {i.hasIncome && <Figure label="GST collected" value={formatINR(i.gstCollected)} />}
        {i.hasIncome && <Figure label={gstNet >= 0 ? 'Net GST payable' : 'Net GST credit'} value={formatINR(Math.abs(gstNet))} />}
      </dl>
    </div>
  );
}

function MonthlyCard({ insights: i }: { insights: Insights }) {
  const series = [
    ...(i.hasExpense ? [{ key: 'expense', label: SPEND.label, color: SPEND.color }] : []),
    ...(i.hasIncome ? [{ key: 'income', label: EARN.label, color: EARN.color }] : []),
  ];
  const valueOf = (m: Insights['monthly'][number], key: string) => (key === 'expense' ? m.expense : m.income);
  const title = series.length === 2 ? 'Money in and out by month' : series.length ? `${series[0].label} by month` : 'Value by month';
  return (
    <ChartCard
      className="lg:col-span-2"
      title={title}
      subtitle="Verified documents, by document date"
      table={{
        columns: ['Month', 'Documents', ...series.map((s) => s.label)],
        rows: i.monthly.map((m) => [m.label, m.count, ...series.map((s) => formatINR(valueOf(m, s.key)))]),
      }}
    >
      {series.length ? (
        <ColumnChart
          series={series}
          data={i.monthly.map((m) => ({ key: m.key, label: m.label, values: series.map((s) => valueOf(m, s.key)), detail: plural(m.count, 'document') }))}
          format={formatINR}
          formatTick={formatCompactINR}
        />
      ) : (
        <p className="py-10 text-center text-sm text-slate-500">No expenditure or earning documents verified yet.</p>
      )}
    </ChartCard>
  );
}

/** Top vendors (who you pay) and top customers (who pays you), one at a time. */
function PartiesCard({ insights: i }: { insights: Insights }) {
  const [view, setView] = useState<'vendors' | 'customers'>(i.hasExpense || !i.hasIncome ? 'vendors' : 'customers');
  const both = i.hasExpense && i.hasIncome;
  const rows = view === 'vendors' ? i.topVendors : i.topCustomers;
  const flow = view === 'vendors' ? SPEND : EARN;
  const noun = view === 'vendors' ? 'Vendor' : 'Customer';
  const tabs = (
    <div className="flex gap-3" role="tablist" aria-label="Show">
      {(['vendors', 'customers'] as const).map((v) => (
        <button
          key={v}
          role="tab"
          aria-selected={view === v}
          onClick={() => setView(v)}
          className={cx('-mb-px border-b-2 pb-0.5 text-sm font-semibold', view === v ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-400 hover:text-slate-700')}
        >
          Top {v}
        </button>
      ))}
    </div>
  );
  return (
    <ChartCard
      title={`Top ${view}`}
      titleSlot={both ? tabs : undefined}
      subtitle={view === 'vendors' ? 'Who you spend the most with' : 'Who you earn the most from'}
      table={{ columns: [noun, 'Documents', 'Value'], rows: rows.map((p) => [p.label, p.count, formatINR(p.value)]) }}
    >
      {rows.length ? (
        <BarList data={rows.map((p) => ({ ...p, detail: plural(p.count, 'doc') }))} format={formatCompactINR} color={flow.color} />
      ) : (
        <p className="text-sm text-slate-500">Nothing to rank yet.</p>
      )}
    </ChartCard>
  );
}
