import type { ReactNode } from 'react';
import { CONFIDENCE_THRESHOLD, type DocumentStatus, type ExtractedValue } from '../api/types';
import { cx } from '../lib/format';

const STATUS: Record<DocumentStatus, { label: string; className: string }> = {
  extracting: { label: 'Extracting', className: 'bg-sky-50 text-sky-700 ring-sky-200' },
  needs_review: { label: 'Needs review', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
  approved: { label: 'Approved', className: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  failed: { label: 'Failed', className: 'bg-rose-50 text-rose-700 ring-rose-200' },
};

export function StatusBadge({ status }: { status: DocumentStatus }) {
  const s = STATUS[status];
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', s.className)}>
      {status === 'extracting' && <span className="size-1.5 animate-pulse rounded-full bg-sky-500" />}
      {s.label}
    </span>
  );
}

export function ConfidenceBadge({ ev }: { ev: ExtractedValue | undefined }) {
  if (!ev) return null;
  if (ev.originalValue !== undefined) return <Pill className="bg-indigo-50 text-indigo-700">Edited</Pill>;
  if (ev.reviewed) return <Pill className="bg-emerald-50 text-emerald-700">✓ Checked</Pill>;
  const pct = Math.round(ev.confidence * 100);
  const tone =
    ev.confidence >= CONFIDENCE_THRESHOLD
      ? 'bg-slate-100 text-slate-600'
      : ev.confidence >= 0.5
        ? 'bg-amber-100 text-amber-800'
        : 'bg-rose-100 text-rose-700';
  return (
    <Pill className={tone} title="Model confidence">
      {ev.value === null && ev.confidence >= CONFIDENCE_THRESHOLD ? 'Not on document' : `${pct}%`}
    </Pill>
  );
}

function Pill({ className, children, title }: { className: string; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={cx('rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums', className)}>
      {children}
    </span>
  );
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 p-12 text-sm text-slate-500">
      <span className="size-4 animate-spin rounded-full border-2 border-slate-300 border-t-indigo-600" />
      {label}
    </div>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{children}</div>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  );
}
