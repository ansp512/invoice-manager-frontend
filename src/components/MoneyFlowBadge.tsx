import { moneyFlowInfo, type MoneyFlow } from '../api/types';

/** "● Expenditure" / "● Earning" / "● Not counted"; the dot matches the dashboard's chart colours. */
export function MoneyFlowBadge({ flow }: { flow: MoneyFlow | undefined }) {
  const info = moneyFlowInfo(flow);
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600" title={info.description}>
      <span className="size-1.5 rounded-full" style={{ background: info.color }} aria-hidden />
      {info.label}
    </span>
  );
}
