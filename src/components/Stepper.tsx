import { cx } from '../lib/format';

const STEPS = ['Choose type', 'Upload PDF', 'Verify & add'];

/** Progress through the "add data" flow. */
export function Stepper({ current, className }: { current: 0 | 1 | 2; className?: string }) {
  return (
    <ol className={cx('flex items-center gap-2 text-xs', className)} aria-label="Add data progress">
      {STEPS.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} className="flex items-center gap-2" aria-current={active ? 'step' : undefined}>
            {i > 0 && <span className={cx('h-px w-6', done || active ? 'bg-indigo-400' : 'bg-slate-300')} aria-hidden />}
            <span
              className={cx(
                'grid size-5 place-items-center rounded-full text-[11px] font-semibold',
                done ? 'bg-indigo-600 text-white' : active ? 'bg-indigo-100 text-indigo-700 ring-1 ring-indigo-400' : 'bg-slate-100 text-slate-400',
              )}
            >
              {done ? '✓' : i + 1}
            </span>
            <span className={cx('font-medium', active ? 'text-slate-900' : done ? 'text-slate-600' : 'text-slate-400')}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}
