import { useState } from 'react';
import { Link } from 'react-router-dom';
import { SAMPLE_TEMPLATE_ID, SAMPLES, type Sample } from './samples';

/** "No PDF handy? Try a sample" on the upload step of the demo. */
export function SamplePicker({ templateId, onPick }: { templateId: string; onPick: (files: File[]) => void }) {
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (templateId !== SAMPLE_TEMPLATE_ID) {
    return (
      <p className="mt-6 text-sm text-slate-500">
        The sample invoices are GST purchase invoices.{' '}
        <Link to={`/new/${SAMPLE_TEMPLATE_ID}`} className="font-medium text-indigo-600 hover:underline">
          Try them with the GST Invoice type
        </Link>
        .
      </p>
    );
  }

  const pick = async (s: Sample) => {
    setLoading(s.file);
    setError(null);
    try {
      const res = await fetch(s.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      onPick([new File([await res.blob()], s.file, { type: 'application/pdf' })]);
    } catch {
      setError(`Couldn't load ${s.file}. Try again.`);
    } finally {
      setLoading(null);
    }
  };

  return (
    <section className="mt-8">
      <h2 className="text-sm font-semibold text-slate-900">No PDF handy? Try a sample invoice</h2>
      <p className="mt-0.5 text-xs text-slate-500">Each one shows a different part of the review screen.</p>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {SAMPLES.map((s) => (
          <li key={s.file} className="flex flex-col rounded-lg border border-slate-200 bg-white p-4">
            <div className="text-sm font-medium text-slate-900">{s.title}</div>
            <p className="mt-1 flex-1 text-xs text-slate-500">{s.shows}</p>
            <div className="mt-3 flex items-center justify-between gap-2">
              <a href={s.url} target="_blank" rel="noreferrer" className="text-xs text-slate-500 hover:text-slate-800 hover:underline">
                View PDF
              </a>
              <button className="btn-secondary" onClick={() => pick(s)} disabled={loading !== null}>
                {loading === s.file ? 'Loading…' : 'Try it →'}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {error && <p className="mt-2 text-xs text-rose-700">{error}</p>}
    </section>
  );
}
