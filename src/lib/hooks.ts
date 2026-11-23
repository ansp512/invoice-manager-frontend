import { useCallback, useEffect, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { errorMessage } from '../api/client';
import { openPdf, readAllText, type PageText } from './pdf';

interface LoadState<T> {
  data?: T;
  error?: string;
  loading: boolean;
}

/** Runs an async loader whenever `deps` change; `reload()` re-runs it without clearing data. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<LoadState<T>>({ loading: true });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    load().then(
      (data) => !cancelled && setState({ data, loading: false }),
      (e) => !cancelled && setState({ error: errorMessage(e), loading: false }),
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}

/** Opens a PDF and reads the text layer of every page. */
export function usePdf(file: Blob | undefined) {
  const [state, setState] = useState<{ doc?: PDFDocumentProxy; pages?: PageText[]; error?: string }>({});

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    let doc: PDFDocumentProxy | undefined;
    (async () => {
      try {
        const opened = await openPdf(file);
        if (cancelled) {
          void opened.destroy();
          return;
        }
        doc = opened;
        const pages = await readAllText(opened);
        if (!cancelled) setState({ doc: opened, pages });
      } catch (e) {
        if (!cancelled) setState({ error: errorMessage(e) });
      }
    })();
    return () => {
      cancelled = true;
      void doc?.destroy();
    };
  }, [file]);

  return state;
}

/** Calls `fn` every `ms` while `active` is true. */
export function useInterval(fn: () => void, ms: number, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const id = setInterval(fn, ms);
    return () => clearInterval(id);
  }, [fn, ms, active]);
}
