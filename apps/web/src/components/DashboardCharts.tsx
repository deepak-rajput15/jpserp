import { useState } from 'react';

export interface DashboardChartsData {
  topFabrics: Array<{ skuCode: string; displayName: string; netKg: number; mtr: number }>;
  fabricMix: Array<{ polymer: string; form: string; itemCount: number; netKg: number }>;
  inkByMfd: Array<{ manufacturer: string; itemCount: number; netKg: number; drums: number }>;
}

interface CategoryItem {
  group: string;
  itemCount: number;
  netKg: number;
}

export function DashboardCharts({
  charts,
  categories,
  staffByTier,
}: {
  charts: DashboardChartsData;
  categories: CategoryItem[];
  staffByTier: Array<{ tier: string; count: number }>;
}) {
  const [hoveredFabric, setHoveredFabric] = useState<string | null>(null);

  // 1. Group Donut (RM vs WIP vs FG)
  const rmCount = categories.filter((c) => c.group === 'RM').reduce((a, b) => a + b.itemCount, 0);
  const wipCount = categories.filter((c) => c.group === 'WIP').reduce((a, b) => a + b.itemCount, 0);
  const fgCount = categories.filter((c) => c.group === 'FG').reduce((a, b) => a + b.itemCount, 0);
  const totalCount = Math.max(rmCount + wipCount + fgCount, 1);

  const donutSegments = [
    { label: 'Raw Materials (RM)', count: rmCount, color: '#4f46e5', bg: 'bg-indigo-600' },
    { label: 'WIP & Fabrics', count: wipCount, color: '#10b981', bg: 'bg-emerald-500' },
    { label: 'Finished Goods (FG)', count: fgCount, color: '#f59e0b', bg: 'bg-amber-500' },
  ];

  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let cumulative = 0;

  // 2. Top Fabrics Bar max
  const maxFabricKg = Math.max(...charts.topFabrics.map((f) => f.netKg), 1);

  // 3. Polymer & Form Mix (PP vs HD)
  const totalMixKg = Math.max(charts.fabricMix.reduce((a, b) => a + b.netKg, 0), 1);

  // 4. Ink by Manufacturer max
  const maxInkKg = Math.max(...charts.inkByMfd.map((i) => i.netKg), 1);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Chart 1: Top 8 Unlam Fabric Specs by Net Kg */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Top Unlam Fabric Stock (Net Kg)</h3>
            <p className="text-xs text-slate-500">Highest 8 fabric specs by live Store stock</p>
          </div>
          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-xs font-semibold">Live SQL</span>
        </div>

        <div className="space-y-2.5 pt-1">
          {charts.topFabrics.map((f, idx) => {
            const pct = Math.max(4, (f.netKg / maxFabricKg) * 100);
            const active = hoveredFabric === f.skuCode;
            return (
              <div
                key={f.skuCode}
                onMouseEnter={() => setHoveredFabric(f.skuCode)}
                onMouseLeave={() => setHoveredFabric(null)}
                className="space-y-1 cursor-default"
              >
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="font-medium text-slate-700 truncate">
                    {idx + 1}. {f.displayName}
                  </span>
                  <span className="font-mono tabular-nums text-slate-900 shrink-0 font-semibold">
                    {f.netKg.toLocaleString()} kg
                    {active && <span className="text-slate-400 font-normal"> ({f.mtr.toLocaleString()} m)</span>}
                  </span>
                </div>
                <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      active ? 'bg-indigo-600' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Chart 2: Catalog Distribution Donut + Polymer Mix */}
      <div className="grid grid-cols-1 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Catalog Mix by Category Group</h3>
            <p className="text-xs text-slate-500">{rmCount + wipCount + fgCount} total items split across RM, WIP &amp; FG</p>
          </div>
          <div className="flex flex-col sm:flex-row items-center gap-6">
            <div className="relative w-32 h-32 shrink-0">
              <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
                {donutSegments.map((seg) => {
                  const len = (seg.count / totalCount) * circumference;
                  const dashArray = `${len} ${circumference - len}`;
                  const dashOffset = -cumulative;
                  cumulative += len;
                  return (
                    <circle
                      key={seg.label}
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="transparent"
                      stroke={seg.color}
                      strokeWidth="18"
                      strokeDasharray={dashArray}
                      strokeDashoffset={dashOffset}
                    />
                  );
                })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-lg font-bold text-slate-900 tabular-nums">{rmCount + wipCount + fgCount}</span>
                <span className="text-[11px] text-slate-500">Items</span>
              </div>
            </div>

            <div className="flex-1 w-full space-y-2.5 text-xs">
              {donutSegments.map((seg) => {
                const pct = Math.round((seg.count / totalCount) * 100);
                return (
                  <div key={seg.label} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`w-3 h-3 rounded-sm shrink-0 ${seg.bg}`} />
                      <span className="font-medium text-slate-700">{seg.label}</span>
                    </div>
                    <span className="font-mono tabular-nums text-slate-900 font-semibold">
                      {seg.count} ({pct}%)
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Chart 3: Polymer & Form Mix (PP vs HD, Tube vs Flat) */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Fabric Stock by Polymer &amp; Form</h3>
              <p className="text-xs text-slate-500">PP vs HD &amp; Tube vs Flat weight split</p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {charts.fabricMix
              .filter((m) => m.netKg > 0 || m.itemCount > 2)
              .slice(0, 4)
              .map((m) => {
                const share = Math.round((m.netKg / totalMixKg) * 100);
                return (
                  <div key={`${m.polymer}-${m.form}`} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                    <div className="text-xs font-bold text-indigo-700">
                      {m.polymer} • {m.form}
                    </div>
                    <div className="text-sm font-bold tabular-nums text-slate-900">
                      {m.netKg.toLocaleString()} kg
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {m.itemCount} specs ({share}%)
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      </div>

      {/* Chart 4: Ink Stock by Manufacturer */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Ink Inventory by Manufacturer</h3>
          <p className="text-xs text-slate-500">
            {Math.round(charts.inkByMfd.reduce((a, b) => a + b.netKg, 0)).toLocaleString()} kg live stock across ink brands
          </p>
        </div>
        <div className="space-y-2.5">
          {charts.inkByMfd.map((k) => {
            const pct = k.netKg > 0 ? Math.max(6, (k.netKg / maxInkKg) * 100) : 2;
            return (
              <div key={k.manufacturer} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    {k.manufacturer} <span className="text-slate-400 font-normal">({k.itemCount} items)</span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {k.netKg.toLocaleString()} kg {k.drums > 0 ? `• ${k.drums} drums` : ''}
                  </span>
                </div>
                <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full rounded-full bg-sky-500" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Chart 5: Staff Role Distribution */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Staff Role Distribution</h3>
          <p className="text-xs text-slate-500">Active onboarded accounts by factory role</p>
        </div>
        <div className="grid grid-cols-3 gap-3 pt-2">
          {[
            { tier: 'TIER_1', label: 'Owner / Admin', color: 'bg-indigo-600', light: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
            { tier: 'TIER_2', label: 'Managers', color: 'bg-emerald-500', light: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
            { tier: 'TIER_3', label: 'Operators', color: 'bg-amber-500', light: 'bg-amber-50 text-amber-700 border-amber-200' },
          ].map((t) => {
            const cnt = staffByTier.find((s) => s.tier === t.tier)?.count ?? 0;
            const maxCnt = Math.max(...staffByTier.map((s) => s.count), 1);
            const hPct = Math.max(18, Math.round((cnt / maxCnt) * 100));
            return (
              <div key={t.tier} className="flex flex-col items-center gap-2">
                <div className="w-full h-28 bg-slate-50 rounded-lg border border-slate-200 flex items-end justify-center p-2">
                  <div
                    className={`w-10 rounded-t-md ${t.color} flex items-start justify-center pt-1 text-white text-xs font-bold tabular-nums`}
                    style={{ height: `${hPct}%` }}
                  >
                    {cnt}
                  </div>
                </div>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border text-center ${t.light}`}>
                  {t.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
