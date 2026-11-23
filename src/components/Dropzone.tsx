import { useRef, useState, type DragEvent } from 'react';
import { cx } from '../lib/format';

interface Props {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
  title?: string;
  hint?: string;
}

export function Dropzone({ onFiles, disabled, title = 'Drop PDFs here, or click to browse', hint = 'Text-based PDFs up to 20 MB. You can add several at once.' }: Props) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const open = () => !disabled && inputRef.current?.click();

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!disabled) onFiles([...e.dataTransfer.files]);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-disabled={disabled}
      onClick={open}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && open()}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={cx(
        'flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-14 text-center transition-colors',
        disabled ? 'cursor-default border-slate-200 bg-slate-50' : 'cursor-pointer',
        !disabled && (dragging ? 'border-indigo-500 bg-indigo-50' : 'border-slate-300 bg-white hover:border-indigo-400 hover:bg-indigo-50/30'),
      )}
    >
      <svg viewBox="0 0 24 24" className="size-9 text-slate-400" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden>
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <path d="M14 3v5h5M12 18v-6M9.5 14.5 12 12l2.5 2.5" />
      </svg>
      <p className="mt-3 text-sm font-medium text-slate-800">{title}</p>
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        hidden
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
    </div>
  );
}
