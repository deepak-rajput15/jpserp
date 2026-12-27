export interface RollTooltipEntry {
  id: string;
  rollNo: string;
  remainingNetKg: number | string;
  remainingMtr?: number | string | null;
  remainingNos?: number | null;
}

/** Displays roll count / length summary with an on-hover dark tabular breakdown of individual rolls. */
export function RollsDetailsTooltip({
  rolls,
  primaryText,
  secondaryText,
  unitLabel = 'Roll',
  totalKg,
  totalMtr = 0,
  rowIdx,
}: {
  rolls?: RollTooltipEntry[];
  primaryText?: string;
  secondaryText?: string;
  unitLabel?: string;
  totalKg: number;
  totalMtr?: number;
  rowIdx: number;
}) {
  const list = rolls ?? [];
  const hasRolls = list.length > 0;
  const hasAnyMtr = list.some((u) => Number(u.remainingMtr || 0) > 0);
  const titleText = hasRolls
    ? list
        .map((u, idx) => {
          const m = Number(u.remainingMtr || 0);
          const nos = Number(u.remainingNos || 0);
          const extra = m > 0 ? ` • ${m.toLocaleString()} m` : nos > 0 ? ` • ${nos} nos` : '';
          return `R${idx + 1} (${u.rollNo}): ${Number(u.remainingNetKg).toLocaleString()} kg${extra}`;
        })
        .join('\n')
    : undefined;

  if (!primaryText && !secondaryText) {
    return <span className="text-slate-400">—</span>;
  }

  return (
    <div
      title={titleText}
      className={`relative inline-block text-right ${hasRolls ? 'group cursor-help' : ''}`}
    >
      <div className="space-y-0.5">
        {primaryText && (
          <div
            className={`font-semibold text-slate-800 whitespace-nowrap inline-block ${
              hasRolls ? 'border-b border-dashed border-indigo-400' : ''
            }`}
          >
            {primaryText}
          </div>
        )}
        {secondaryText && (
          <div className="text-indigo-700 font-medium whitespace-nowrap">
            {secondaryText}
          </div>
        )}
      </div>

      {hasRolls && (
        <div
          className={`absolute right-full mr-2 ${
            rowIdx < 3 ? 'top-0' : 'bottom-0'
          } w-80 p-2.5 rounded-xl bg-slate-900 text-white shadow-xl border border-slate-700/80 z-30 opacity-0 invisible pointer-events-none group-hover:opacity-100 group-hover:visible transition-all text-left`}
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-300 pb-1.5 mb-1.5 border-b border-slate-700/80 flex items-center justify-between gap-2">
            <span>{unitLabel} Details ({list.length})</span>
            <span className="font-mono text-emerald-300 whitespace-nowrap">
              {totalKg.toLocaleString()} kg
              {totalMtr > 0 ? ` • ${totalMtr.toLocaleString()} m` : ''}
            </span>
          </div>
          <div className="max-h-56 overflow-y-auto">
            <table className="w-full text-[11px] font-mono border-collapse">
              <thead>
                <tr className="text-[9.5px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                  <th className="py-1 pr-1.5 text-left font-semibold">#</th>
                  <th className="py-1 px-1.5 text-left font-semibold">{unitLabel} No</th>
                  <th className="py-1 px-1.5 text-right font-semibold">Net Wt</th>
                  <th className="py-1 pl-1.5 text-right font-semibold">
                    {hasAnyMtr ? 'Length' : 'Nos'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {list.map((u, rIdx) => {
                  const m = Number(u.remainingMtr || 0);
                  const nos = Number(u.remainingNos || 0);
                  return (
                    <tr key={u.id}>
                      <td className="py-1 pr-1.5 text-indigo-300 font-bold">{rIdx + 1}</td>
                      <td className="py-1 px-1.5 text-slate-200 max-w-[110px] truncate">{u.rollNo}</td>
                      <td className="py-1 px-1.5 text-right font-bold text-emerald-300 whitespace-nowrap">
                        {Number(u.remainingNetKg).toLocaleString()} kg
                      </td>
                      <td className="py-1 pl-1.5 text-right text-sky-300 whitespace-nowrap">
                        {m > 0 ? `${m.toLocaleString()} m` : nos > 0 ? `${nos} nos` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
