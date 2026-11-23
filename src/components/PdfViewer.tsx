import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { Box, Match } from '../lib/locate';

interface Props {
  doc: PDFDocumentProxy;
  highlight: Match | null;
}

const NO_BOXES: Box[] = [];
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export function PdfViewer({ doc, highlight }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  const [zoomIndex, setZoomIndex] = useState(2);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setAvailable(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const zoom = ZOOMS[zoomIndex];
  const pageWidth = Math.max(240, Math.min(available - 48, 1000)) * zoom;

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-200/70">
      <div className="flex items-center justify-between border-b border-slate-300 bg-white px-4 py-2 text-sm text-slate-600">
        <span>
          {doc.numPages} page{doc.numPages === 1 ? '' : 's'}
        </span>
        <div className="flex items-center gap-1">
          <button className="btn-icon" onClick={() => setZoomIndex((i) => Math.max(0, i - 1))} disabled={zoomIndex === 0} aria-label="Zoom out">
            −
          </button>
          <button className="w-14 text-center tabular-nums hover:text-slate-900" onClick={() => setZoomIndex(2)} title="Fit width">
            {Math.round(zoom * 100)}%
          </button>
          <button className="btn-icon" onClick={() => setZoomIndex((i) => Math.min(ZOOMS.length - 1, i + 1))} disabled={zoomIndex === ZOOMS.length - 1} aria-label="Zoom in">
            +
          </button>
        </div>
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
        {available > 0 && (
          <div className="mx-auto flex flex-col gap-4 p-6" style={{ width: pageWidth + 48 }}>
            {Array.from({ length: doc.numPages }, (_, i) => (
              <PdfPage
                key={i}
                doc={doc}
                pageNumber={i + 1}
                width={pageWidth}
                boxes={highlight?.page === i + 1 ? highlight.boxes : NO_BOXES}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface PageProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  width: number;
  boxes: Box[];
}

function PdfPage({ doc, pageNumber, width, boxes }: PageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const highlightRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let task: ReturnType<PDFPageProxy['render']> | undefined;
    doc.getPage(pageNumber).then((page) => {
      if (cancelled || !canvasRef.current) return;
      const base = page.getViewport({ scale: 1 });
      setSize({ w: base.width, h: base.height });
      const viewport = page.getViewport({ scale: (width / base.width) * (window.devicePixelRatio || 1) });
      const canvas = canvasRef.current;
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      task = page.render({ canvasContext: ctx, viewport });
      task.promise.catch(() => undefined); // cancelled renders reject
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, pageNumber, width]);

  useEffect(() => {
    if (boxes.length) highlightRef.current?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
  }, [boxes]);

  const height = size ? (width * size.h) / size.w : width * 1.414;

  return (
    <div className="relative bg-white shadow-md" style={{ width, height }}>
      <canvas ref={canvasRef} style={{ width, height }} className="block" />
      {size &&
        boxes.map((b, i) => (
          <div
            key={i}
            ref={i === 0 ? highlightRef : undefined}
            className="pointer-events-none absolute animate-[pulse-in_0.35s_ease-out] rounded-[3px] bg-amber-300/35 outline-2 outline-offset-2 outline-amber-500"
            style={{
              left: `${(b.x / size.w) * 100}%`,
              top: `${(b.y / size.h) * 100}%`,
              width: `${(b.w / size.w) * 100}%`,
              height: `${(b.h / size.h) * 100}%`,
            }}
          />
        ))}
      <span className="absolute -bottom-5 right-0 text-xs text-slate-500">{pageNumber}</span>
    </div>
  );
}
