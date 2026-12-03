import { useState } from 'react';
import { resetDemo } from '../api/mockApi';
import { repoUrl } from '../config';

/** Thin bar on every page of the demo build saying what's real and what isn't. */
export function DemoBanner() {
  const [busy, setBusy] = useState(false);
  const reset = async () => {
    if (!window.confirm('Reset the demo? This removes anything you added and restores the sample data.')) return;
    setBusy(true);
    await resetDemo().catch(() => undefined);
    window.location.assign('/');
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-950">
      <span className="rounded bg-amber-200 px-1.5 py-0.5 font-semibold uppercase tracking-wide">Demo</span>
      <span className="hidden sm:inline">
        Extraction runs in your browser with a simple rule-based parser; the full app uses Claude and checks every value
        against the PDF. Anything you add stays in this browser.
      </span>
      <span className="sm:hidden">Runs in your browser with a simple parser; the full app uses Claude.</span>
      <span className="ml-auto flex gap-3 whitespace-nowrap">
        {repoUrl && (
          <a className="font-medium underline-offset-2 hover:underline" href={repoUrl} target="_blank" rel="noreferrer">
            Code on GitHub
          </a>
        )}
        <button className="font-medium underline-offset-2 hover:underline disabled:opacity-50" onClick={reset} disabled={busy}>
          {busy ? 'Resetting…' : 'Reset demo'}
        </button>
      </span>
    </div>
  );
}
