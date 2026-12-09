import { useEffect, useState } from 'react';
import { Package, Users, Layers, Scale } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { DashboardCharts, type DashboardChartsData } from './DashboardCharts';

interface DashboardSummary {
  totals: {
    items: number;
    parties: number;
    linerSpecs: number;
    openingStockItems: number;
    openingGrossKg: number;
    openingNetKg: number;
    openingMtr: number;
  };
  staffByTier: Array<{ tier: string; count: number }>;
  categories: Array<{
    keyNumber: number;
    code: string;
    name: string;
    group: string;
    itemCount: number;
    netKg: number;
  }>;
  charts?: DashboardChartsData;
}

export function DashboardView({ onOpenCategory }: { onOpenCategory: (code: string) => void }) {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<DashboardSummary>('/api/v1/dashboard/summary')
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="p-4 rounded-xl bg-red-50 text-red-700 text-sm">{error}</div>;
  if (!data) return <div className="p-8 text-center text-sm text-slate-500">Loading factory summary...</div>;

  const groups: Array<{ key: 'RM' | 'WIP' | 'FG'; title: string; badge: string }> = [
    { key: 'RM', title: 'Raw Material Store (KEY 1–8)', badge: 'bg-blue-50 text-blue-700 border-blue-200' },
    { key: 'WIP', title: 'WIP & Semi-Finished (KEY 9, 13–17)', badge: 'bg-amber-50 text-amber-700 border-amber-200' },
    { key: 'FG', title: 'Finished Goods & Jobwork (KEY 10–12, 18–21)', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-indigo-50 text-indigo-600"><Package className="w-5 h-5" /></div>
          <div>
            <div className="text-xs text-slate-500">Master Products</div>
            <div className="text-xl font-bold tabular-nums">{data.totals.items}</div>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-600"><Scale className="w-5 h-5" /></div>
          <div>
            <div className="text-xs text-slate-500">Opening Net Stock</div>
            <div className="text-xl font-bold tabular-nums">{data.totals.openingNetKg.toLocaleString()} kg</div>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-sky-50 text-sky-600"><Users className="w-5 h-5" /></div>
          <div>
            <div className="text-xs text-slate-500">Parties &amp; Vendors</div>
            <div className="text-xl font-bold tabular-nums">{data.totals.parties}</div>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-amber-50 text-amber-600"><Layers className="w-5 h-5" /></div>
          <div>
            <div className="text-xs text-slate-500">Party Liner Specs</div>
            <div className="text-xl font-bold tabular-nums">{data.totals.linerSpecs}</div>
          </div>
        </div>
      </div>

      {/* Live Analytics Charts */}
      {data.charts && (
        <DashboardCharts
          charts={data.charts}
          categories={data.categories}
          staffByTier={data.staffByTier}
        />
      )}

      <div className="space-y-5">
        {groups.map((grp) => {
          const cats = data.categories.filter((c) => c.group === grp.key);
          return (
            <div key={grp.key} className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-800">{grp.title}</h2>
                <span className={`text-xs px-2.5 py-0.5 rounded-full border font-medium ${grp.badge}`}>{cats.length} Modules</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {cats.map((cat) => (
                  <button
                    key={cat.code}
                    onClick={() => onOpenCategory(cat.code)}
                    className="text-left p-3 rounded-lg border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/30 transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-400 font-mono">
                      <span>#{String(cat.keyNumber).padStart(2, '0')}</span>
                      <span>{cat.itemCount} items</span>
                    </div>
                    <div className="text-sm font-semibold text-slate-800 mt-1 truncate">{cat.name}</div>
                    <div className="text-xs text-slate-500 mt-1 tabular-nums">
                      {cat.netKg > 0 ? `${cat.netKg.toLocaleString()} kg net` : 'No opening stock'}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
