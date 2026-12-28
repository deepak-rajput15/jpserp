import { useEffect, useState } from 'react';
import { Package, Users, Layers, Scale } from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';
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

const KPI_CARDS = [
  {
    key: 'items',
    label: 'Master Products',
    icon: Package,
    cardCls:
      'bg-gradient-to-br from-indigo-600 via-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/20',
    iconBoxCls: 'bg-white/20 text-white',
    labelCls: 'text-indigo-100',
  },
  {
    key: 'netKg',
    label: 'Live Net Stock',
    icon: Scale,
    cardCls:
      'bg-gradient-to-br from-emerald-600 via-teal-500 to-cyan-600 text-white shadow-md shadow-emerald-500/20',
    iconBoxCls: 'bg-white/20 text-white',
    labelCls: 'text-emerald-50',
  },
  {
    key: 'parties',
    label: 'Parties & Vendors',
    icon: Users,
    cardCls:
      'bg-gradient-to-br from-sky-600 via-blue-500 to-indigo-500 text-white shadow-md shadow-sky-500/20',
    iconBoxCls: 'bg-white/20 text-white',
    labelCls: 'text-sky-100',
  },
  {
    key: 'liners',
    label: 'Party Liner Specs',
    icon: Layers,
    cardCls:
      'bg-gradient-to-br from-amber-500 via-orange-500 to-rose-500 text-white shadow-md shadow-amber-500/20',
    iconBoxCls: 'bg-white/20 text-white',
    labelCls: 'text-amber-50',
  },
] as const;

const MODULE_GRADIENTS = [
  {
    box: 'bg-gradient-to-br from-blue-50 via-indigo-50/70 to-sky-100/80 border-blue-200/80 hover:border-blue-400',
    keyBadge: 'bg-blue-600/10 text-blue-700 border-blue-200/70',
    stockText: 'text-blue-700',
  },
  {
    box: 'bg-gradient-to-br from-violet-50 via-purple-50/70 to-fuchsia-100/80 border-purple-200/80 hover:border-purple-400',
    keyBadge: 'bg-purple-600/10 text-purple-700 border-purple-200/70',
    stockText: 'text-purple-700',
  },
  {
    box: 'bg-gradient-to-br from-cyan-50 via-sky-50/70 to-teal-100/80 border-cyan-200/80 hover:border-cyan-400',
    keyBadge: 'bg-cyan-600/10 text-cyan-800 border-cyan-200/70',
    stockText: 'text-cyan-800',
  },
  {
    box: 'bg-gradient-to-br from-emerald-50 via-teal-50/70 to-green-100/80 border-emerald-200/80 hover:border-emerald-400',
    keyBadge: 'bg-emerald-600/10 text-emerald-700 border-emerald-200/70',
    stockText: 'text-emerald-700',
  },
  {
    box: 'bg-gradient-to-br from-amber-50 via-orange-50/70 to-yellow-100/80 border-amber-200/80 hover:border-amber-400',
    keyBadge: 'bg-amber-600/10 text-amber-800 border-amber-200/70',
    stockText: 'text-amber-800',
  },
  {
    box: 'bg-gradient-to-br from-rose-50 via-pink-50/70 to-orange-100/70 border-rose-200/80 hover:border-rose-400',
    keyBadge: 'bg-rose-600/10 text-rose-700 border-rose-200/70',
    stockText: 'text-rose-700',
  },
  {
    box: 'bg-gradient-to-br from-indigo-50 via-slate-50 to-violet-100/80 border-indigo-200/80 hover:border-indigo-400',
    keyBadge: 'bg-indigo-600/10 text-indigo-700 border-indigo-200/70',
    stockText: 'text-indigo-700',
  },
  {
    box: 'bg-gradient-to-br from-teal-50 via-emerald-50/70 to-lime-100/70 border-teal-200/80 hover:border-teal-400',
    keyBadge: 'bg-teal-600/10 text-teal-800 border-teal-200/70',
    stockText: 'text-teal-800',
  },
] as const;

export function DashboardView({
  user,
  onOpenCategory,
  onOpenTab,
}: {
  user: SessionUser;
  onOpenCategory: (code: string) => void;
  onOpenTab?: (tab: string) => void;
}) {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<DashboardSummary>('/api/v1/dashboard/summary')
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="p-4 rounded-xl bg-red-50 text-red-700 text-sm">{error}</div>;
  if (!data) return <div className="p-8 text-center text-sm text-slate-500">Loading factory summary...</div>;

  const kpiValues: Record<(typeof KPI_CARDS)[number]['key'], string> = {
    items: String(data.totals.items),
    netKg: `${data.totals.openingNetKg.toLocaleString()} kg`,
    parties: String(data.totals.parties),
    liners: String(data.totals.linerSpecs),
  };

  const groups: Array<{
    key: 'RM' | 'WIP' | 'FG';
    title: string;
    badge: string;
    accentBar: string;
    offset: number;
  }> = [
    {
      key: 'RM',
      title: 'Raw Material Store (KEY 1–8)',
      badge: 'bg-gradient-to-r from-blue-50 to-indigo-50 text-blue-700 border-blue-200',
      accentBar: 'bg-gradient-to-b from-blue-500 to-indigo-600',
      offset: 0,
    },
    {
      key: 'WIP',
      title: 'WIP & Semi-Finished (KEY 9, 13–17)',
      badge: 'bg-gradient-to-r from-amber-50 to-orange-50 text-amber-800 border-amber-200',
      accentBar: 'bg-gradient-to-b from-amber-500 to-orange-600',
      offset: 4,
    },
    {
      key: 'FG',
      title: 'Finished Goods & Jobwork (KEY 10–12, 18–21)',
      badge: 'bg-gradient-to-r from-emerald-50 to-teal-50 text-emerald-700 border-emerald-200',
      accentBar: 'bg-gradient-to-b from-emerald-500 to-teal-600',
      offset: 2,
    },
  ];

  return (
    <div className="space-y-6 pb-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {KPI_CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.key} className={`rounded-2xl p-4 flex items-center gap-3.5 transition-transform hover:-translate-y-0.5 ${card.cardCls}`}>
              <div className={`p-3 rounded-xl backdrop-blur-xs shrink-0 ${card.iconBoxCls}`}>
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className={`text-xs font-medium ${card.labelCls}`}>{card.label}</div>
                <div className="text-xl font-extrabold tabular-nums truncate">{kpiValues[card.key]}</div>
              </div>
            </div>
          );
        })}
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
            <div key={grp.key} className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className={`w-1.5 h-5 rounded-full ${grp.accentBar}`} />
                  <h2 className="text-sm font-bold text-slate-900">{grp.title}</h2>
                </div>
                <span className={`text-xs px-2.5 py-0.5 rounded-full border font-semibold ${grp.badge}`}>{cats.length} Modules</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {cats.map((cat, idx) => {
                  const palette = MODULE_GRADIENTS[(idx + grp.offset) % MODULE_GRADIENTS.length];
                  return (
                    <button
                      key={cat.code}
                      onClick={() => onOpenCategory(cat.code)}
                      className={`text-left p-3.5 rounded-xl border shadow-2xs hover:shadow-md hover:-translate-y-0.5 transition-all ${palette.box}`}
                    >
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className={`px-2 py-0.5 rounded-md border font-bold ${palette.keyBadge}`}>
                          {cat.group}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-white/80 text-slate-600 font-semibold text-[11px] shadow-2xs">
                          {cat.itemCount} items
                        </span>
                      </div>
                      <div className="text-sm font-bold text-slate-900 mt-2 truncate">{cat.name}</div>
                      <div
                        className={`text-xs mt-1 tabular-nums font-semibold ${
                          cat.netKg > 0 ? palette.stockText : 'text-slate-500 font-normal'
                        }`}
                      >
                        {cat.netKg > 0 ? `${cat.netKg.toLocaleString()} kg net` : 'No live stock'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
