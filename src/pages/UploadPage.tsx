import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import type { DocumentStatus } from '../api/types';
import { Dropzone } from '../components/Dropzone';
import { isDemo } from '../config';
import { SamplePicker } from '../demo/SamplePicker';
import { Stepper } from '../components/Stepper';
import { ErrorNote, Spinner } from '../components/ui';
import { cx, formatBytes } from '../lib/format';
import { useInterval, useLoad } from '../lib/hooks';

interface Upload {
  key: string;
  name: string;
  size: number;
  id?: string;
  status: 'uploading' | 'rejected' | DocumentStatus;
  error?: string;
}

/** Step 2 of "add data": upload the PDF(s), wait for extraction, then go verify. */
export function UploadPage() {
  const { templateId = '' } = useParams();
  const navigate = useNavigate();
  const template = useLoad(() => api.getTemplate(templateId), [templateId]);
  const [uploads, setUploads] = useState<Upload[]>([]);

  const patch = (key: string, p: Partial<Upload>) => setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...p } : u)));

  const onFiles = async (files: File[]) => {
    const batch = files.map((f) => ({ key: crypto.randomUUID(), name: f.name, size: f.size, status: 'uploading' as const }));
    setUploads((list) => [...list, ...batch]);
    await Promise.all(
      files.map(async (file, i) => {
        try {
          const doc = await api.uploadDocument(file, templateId);
          patch(batch[i].key, { id: doc.id, status: doc.status });
        } catch (e) {
          patch(batch[i].key, { status: 'rejected', error: errorMessage(e) });
        }
      }),
    );
  };

  const poll = useCallback(async () => {
    const waiting = uploads.filter((u) => u.id && u.status === 'extracting');
    const docs = await Promise.all(waiting.map((u) => api.getDocument(u.id!).catch(() => null)));
    docs.forEach((d, i) => d && d.status !== 'extracting' && patch(waiting[i].key, { status: d.status, error: d.error }));
  }, [uploads]);
  useInterval(poll, 800, uploads.some((u) => u.status === 'extracting'));

  // A single upload goes straight to verification once it's parsed.
  const only = uploads.length === 1 ? uploads[0] : null;
  useEffect(() => {
    if (only?.status === 'needs_review' && only.id) navigate(`/documents/${only.id}`);
  }, [only?.status, only?.id, navigate]);

  if (template.error) return <div className="p-8"><ErrorNote>{template.error}</ErrorNote></div>;
  if (!template.data) return <Spinner />;
  const t = template.data;
  const busy = uploads.some((u) => u.status === 'uploading' || u.status === 'extracting');
  const ready = uploads.filter((u) => u.status === 'needs_review');

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <Stepper current={1} />
      <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Upload {t.name} PDFs</h1>
          <p className="mt-1 text-sm text-slate-500">We'll read the document and pull out these fields for you to check.</p>
        </div>
        <Link to="/new" className="text-sm text-indigo-600 hover:underline">
          Change type
        </Link>
      </div>

      <div className="mt-4 flex flex-wrap gap-1">
        {t.fields.map((f) => (
          <span key={f.key} className="rounded bg-white px-1.5 py-0.5 text-xs text-slate-600 ring-1 ring-slate-200">
            {f.label}
            {f.required && <span className="text-rose-500">*</span>}
          </span>
        ))}
        {t.lineItems.enabled && <span className="rounded bg-white px-1.5 py-0.5 text-xs text-slate-600 ring-1 ring-slate-200">+ line items table</span>}
      </div>

      <div className="mt-6">
        <Dropzone onFiles={onFiles} title={uploads.length ? 'Add more PDFs' : undefined} />
      </div>

      {isDemo && !uploads.length && <SamplePicker templateId={t.id} onPick={onFiles} />}

      {uploads.length > 0 && (
        <ul className="mt-6 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
          {uploads.map((u) => (
            <li key={u.key} className="flex items-center gap-4 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-slate-800">{u.name}</div>
                <div className="text-xs text-slate-500">{formatBytes(u.size)}</div>
                {u.error && <div className="mt-0.5 text-xs text-rose-700">{u.error}</div>}
              </div>
              <Progress status={u.status} />
              {u.status === 'needs_review' && u.id && (
                <Link to={`/documents/${u.id}`} className="btn-primary !py-1 !text-xs">
                  Verify →
                </Link>
              )}
              {u.status === 'failed' && u.id && (
                <button className="btn-secondary" onClick={() => api.retryExtraction(u.id!).then(() => patch(u.key, { status: 'extracting', error: undefined }))}>
                  Retry
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {uploads.length > 1 && !busy && ready.length > 0 && (
        <div className="mt-4 flex justify-end">
          <Link to={`/documents/${ready[0].id}`} className="btn-primary">
            Verify {ready.length} document{ready.length === 1 ? '' : 's'} →
          </Link>
        </div>
      )}
    </div>
  );
}

const PHASES = ['Uploading', 'Extracting', 'Ready'] as const;

function Progress({ status }: { status: Upload['status'] }) {
  if (status === 'rejected' || status === 'failed') {
    return <span className="text-xs font-medium text-rose-700">{status === 'rejected' ? 'Not uploaded' : 'Extraction failed'}</span>;
  }
  const phase = status === 'uploading' ? 0 : status === 'extracting' ? 1 : 2;
  return (
    <div className="flex items-center gap-2 text-xs" aria-label={PHASES[phase]}>
      {PHASES.map((p, i) => (
        <span key={p} className={cx('flex items-center gap-1', i < phase ? 'text-slate-400' : i === phase ? 'font-medium text-slate-800' : 'text-slate-300')}>
          {i < phase || phase === 2 ? (
            <span className="text-emerald-600">✓</span>
          ) : i === phase ? (
            <span className="size-3 animate-spin rounded-full border-2 border-slate-300 border-t-indigo-600" />
          ) : (
            <span className="size-1.5 rounded-full bg-slate-300" />
          )}
          {i === 1 && phase === 1 ? 'Reading the PDF…' : p}
        </span>
      ))}
    </div>
  );
}
