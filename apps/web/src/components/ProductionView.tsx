import React, { useEffect, useState } from 'react';
import { hasPermission } from '@jps/shared';
import {
  Factory,
  Plus,
  Trash2,
  Recycle,
  FileSpreadsheet,
  BadgeCheck,
  Gauge,
} from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';
import {
  ErpBanner,
  ErpField,
  ErpFormFooter,
  ErpFormSection,
  ErpFormShell,
  ErpInput,
  ErpSearchSelect,
  ErpSelect,
} from './erp/ErpFormKit';
import { ERP_STICKY_THEAD_CLS, ErpExcelButton, ErpTableCard, usePagination } from './erp/ErpTableKit';
import { downloadExcelWorkbook, getExportDateStamp } from '../lib/excelExport';

type ProdTab = 'overview' | 'new_job' | 'party_kp' | 'wastage';

const JOB_TYPES = [
  { code: 'EXTRUSION_TAPES', label: 'Extrusion Tapes', hint: 'Granules → Tapes/Strips', targetCats: ['TAPES_STRIPS'] },
  { code: 'LOOM_FABRIC', label: 'Loom Unlam Fabric', hint: 'Tapes/Granules → Unlam Fabric', targetCats: ['UNLAM_FABRIC'] },
  { code: 'LAMINATION', label: 'PP Lamination', hint: 'Unlam Fabric → Lam Fabric', targetCats: ['LAM_FABRIC'] },
  { code: 'FILM_LAMINATION', label: 'Film Lamination', hint: 'Fabric + Film + Ink → Film Lam', targetCats: ['FILM_LAM_FABRIC'] },
  { code: 'ROTO_PRINTING', label: 'Roto Gravure Printing', hint: 'Plain Film + Ink → Printed Film WIP', targetCats: ['FILM_LAM_FABRIC'] },
  { code: 'METAL_LAMINATION', label: 'Met-PET Film Lamination', hint: 'Printed Film + Met-PET → Duplex WIP', targetCats: ['FILM_LAM_FABRIC'] },
  { code: 'PAPER_LAMINATION', label: 'Paper Lamination', hint: 'Fabric + Paper → Paper Lam', targetCats: ['PAPER_LAM_FABRIC'] },
  { code: 'PARTY_KP_LAMINATION', label: 'Party KP Lamination', hint: 'Fabric + Party Kraft Paper', targetCats: ['LAMINATED_FABRIC_PARTY_KP'] },
  { code: 'LAMINATION_ON_KP', label: 'Lamination On KP', hint: 'Coating directly on Kraft Paper', targetCats: ['LAMINATION_ON_KP'] },
] as const;

interface AnalyticsData {
  summary: {
    jobCount: number;
    totalInputKg: number;
    totalOutputKg: number;
    totalWastageKg: number;
    avgYieldPercent: number;
    avgWastagePercent: number;
  };
  byJobType: Array<{ jobType: string; jobCount: number; outputKg: number; wastageKg: number; avgYield: number }>;
  wastageByType: Array<{ wastageType: string; totalKg: number; reprocessableKg: number }>;
}

interface ProductionJobRow {
  id: string;
  jobCode: string;
  jobType: string;
  jobDate: string;
  shift: string;
  machineNo: string | null;
  jobName: string;
  status: 'COMPLETED' | 'VERIFIED';
  totalInputKg: string;
  totalOutputKg: string;
  totalWastageKg: string;
  yieldPercent: string;
  wastagePercent: string;
  party: { id: string; name: string } | null;
}

interface WastageRow {
  id: string;
  wastageType: string;
  kg: string;
  reprocessable: boolean;
  job: { jobCode: string; jobDate: string; jobName: string };
  stockUnit: { rollNo: string } | null;
}

interface ActiveUnitOption {
  id: string;
  rollNo: string;
  remainingNetKg: string;
  item: { id: string; skuCode: string; displayName: string; category: { code: string; name: string } };
}

interface ItemOption {
  id: string;
  skuCode: string;
  displayName: string;
  category: { code: string; name: string; group: string };
}

interface PartyOption {
  id: string;
  name: string;
  partyCode: string;
}

export function ProductionView({ user }: { user: SessionUser }) {
  const [tab, setTab] = useState<ProdTab>('overview');
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [jobs, setJobs] = useState<ProductionJobRow[]>([]);
  const [wastages, setWastages] = useState<WastageRow[]>([]);
  const [activeUnits, setActiveUnits] = useState<ActiveUnitOption[]>([]);
  const [allItems, setAllItems] = useState<ItemOption[]>([]);
  const [parties, setParties] = useState<PartyOption[]>([]);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // New Job Form State
  const [jobType, setJobType] = useState<string>('FILM_LAMINATION');
  const [jobDate, setJobDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [shift, setShift] = useState<'DAY' | 'NIGHT'>('DAY');
  const [machineNo, setMachineNo] = useState('');
  const [jobName, setJobName] = useState('');
  const [partyId, setPartyId] = useState('');
  const [remarks, setRemarks] = useState('');

  const [inputs, setInputs] = useState<Array<{ stockUnitId: string; consumeKg: string; consumeMtr: string }>>([
    { stockUnitId: '', consumeKg: '', consumeMtr: '' },
  ]);
  const [outputs, setOutputs] = useState<Array<{ itemId: string; rollNo: string; grossKg: string; coreKg: string; mtr: string }>>([
    { itemId: '', rollNo: '', grossKg: '', coreKg: '', mtr: '' },
  ]);
  const [wasteRows, setWasteRows] = useState<Array<{ wastageType: string; kg: string; reprocessable: boolean }>>([]);

  const canCreate = hasPermission(user, 'PRODUCTION_CREATE');
  const canVerify = hasPermission(user, 'PRODUCTION_VERIFY');
  const partyKpJobs = jobs.filter((j) => j.jobType === 'PARTY_KP_LAMINATION' || j.jobType === 'LAMINATION_ON_KP');
  const jobsPagination = usePagination(jobs, 25);
  const kpPagination = usePagination(partyKpJobs, 25);
  const wastagePagination = usePagination(wastages, 25);

  async function loadAll() {
    try {
      const [anaRes, jobsRes, wastRes] = await Promise.all([
        apiFetch<AnalyticsData>('/api/v1/production/analytics'),
        apiFetch<{ jobs: ProductionJobRow[] }>('/api/v1/production/jobs?limit=500'),
        apiFetch<{ wastages: WastageRow[] }>('/api/v1/production/wastages'),
      ]);
      setAnalytics(anaRes);
      setJobs(jobsRes.jobs);
      setWastages(wastRes.wastages);
    } catch (e) {
      setBanner({ type: 'err', text: e instanceof Error ? e.message : 'Failed to load production data' });
    }
  }

  async function loadFormDeps() {
    try {
      const [uRes, iRes, pRes] = await Promise.all([
        apiFetch<{ units: ActiveUnitOption[] }>('/api/v1/inventory/units?status=ACTIVE&limit=400'),
        apiFetch<{ items: ItemOption[] }>('/api/v1/items?limit=500'),
        apiFetch<{ parties: PartyOption[] }>('/api/v1/parties'),
      ]);
      setActiveUnits(uRes.units);
      setAllItems(iRes.items);
      setParties(pRes.parties);
    } catch {
      // handled on submit
    }
  }

  useEffect(() => {
    loadAll();
    loadFormDeps();
  }, []);

  const currentTypeDef = JOB_TYPES.find((j) => j.code === jobType) ?? JOB_TYPES[0];
  const suggestedOutputItems = allItems.filter((i) =>
    (currentTypeDef.targetCats as readonly string[]).includes(i.category.code)
  );
  const outputCatalog = suggestedOutputItems.length > 0 ? suggestedOutputItems : allItems.filter((i) => i.category.group !== 'RM');

  const inputRollOptions = activeUnits.map((u) => ({
    value: u.id,
    label: `[${u.rollNo}] ${u.item.displayName}`,
    sublabel: `${Number(u.remainingNetKg)} kg avail`,
  }));

  const outputItemOptions = outputCatalog.map((i) => ({
    value: i.id,
    label: i.displayName,
    sublabel: `${i.category.name} • ${i.skuCode}`,
  }));

  const partyOptions = parties.map((p) => ({
    value: p.id,
    label: p.name,
    sublabel: p.partyCode,
  }));

  const sumInputKg = inputs.reduce((s, r) => s + (Number(r.consumeKg) || 0), 0);
  const sumOutputKg = outputs.reduce((s, r) => s + Math.max(0, (Number(r.grossKg) || 0) - (Number(r.coreKg) || 0)), 0);
  const sumWasteKg = wasteRows.reduce((s, r) => s + (Number(r.kg) || 0), 0);
  const estYield = sumInputKg > 0 ? ((sumOutputKg / sumInputKg) * 100).toFixed(1) : '0.0';
  const estWastePct = sumInputKg > 0 ? ((sumWasteKg / sumInputKg) * 100).toFixed(1) : '0.0';

  function resetForm() {
    setInputs([{ stockUnitId: '', consumeKg: '', consumeMtr: '' }]);
    setOutputs([{ itemId: '', rollNo: '', grossKg: '', coreKg: '', mtr: '' }]);
    setWasteRows([]);
    setJobName('');
    setMachineNo('');
    setRemarks('');
  }

  async function submitJob(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ job: ProductionJobRow }>('/api/v1/production/jobs', {
        method: 'POST',
        body: JSON.stringify({
          jobType,
          jobDate,
          shift,
          machineNo,
          jobName,
          partyId: partyId || null,
          remarks,
          inputs: inputs.map((i) => ({
            stockUnitId: i.stockUnitId,
            consumeKg: Number(i.consumeKg),
            consumeMtr: Number(i.consumeMtr) || 0,
            consumeNos: 0,
          })),
          outputs: outputs.map((o) => ({
            itemId: o.itemId,
            rollNo: o.rollNo,
            grossKg: Number(o.grossKg),
            coreKg: Number(o.coreKg) || 0,
            mtr: Number(o.mtr) || 0,
            nosCount: 1,
          })),
          wastages: wasteRows
            .filter((w) => Number(w.kg) > 0)
            .map((w) => ({
              wastageType: w.wastageType,
              kg: Number(w.kg),
              reprocessable: w.reprocessable,
            })),
        }),
      });

      setBanner({
        type: 'ok',
        text: `Job ${res.job.jobCode} logged! Output: ${res.job.totalOutputKg} kg (Yield ${res.job.yieldPercent}%)`,
      });
      resetForm();
      await Promise.all([loadAll(), loadFormDeps()]);
      setTab('overview');
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to log production run' });
    } finally {
      setSubmitting(false);
    }
  }

  async function verifyJob(id: string) {
    try {
      await apiFetch(`/api/v1/production/jobs/${id}/verify`, { method: 'POST' });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Verification failed' });
    }
  }

  return (
    <div className={tab === 'new_job' ? 'space-y-4 pb-6' : 'h-full min-h-0 flex flex-col gap-2.5'}>
      <div className="shrink-0 grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {[
          { id: 'overview' as const, label: 'Production & Yield', sub: 'All Jobs & Machine Output', icon: Gauge, active: 'border-indigo-600 bg-indigo-50/70 text-indigo-900' },
          { id: 'new_job' as const, label: '+ Log Production Run', sub: 'Consume → Produce + Wastage', icon: Factory, active: 'border-emerald-600 bg-emerald-50/70 text-emerald-900' },
          { id: 'party_kp' as const, label: 'Party KP Jobwork', sub: 'Party Kraft Paper Lam Logs', icon: FileSpreadsheet, active: 'border-sky-600 bg-sky-50/70 text-sky-900' },
          { id: 'wastage' as const, label: 'Wastage & Reprocess', sub: 'Film, Fabric & Paper Scrap', icon: Recycle, active: 'border-amber-600 bg-amber-50/70 text-amber-900' },
        ].map((t) => {
          const Icon = t.icon;
          const act = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => {
                setBanner(null);
                setTab(t.id);
              }}
              className={`text-left rounded-xl border py-2 px-3 transition-all cursor-pointer ${
                act ? `${t.active} ring-2 ring-slate-900/5` : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs sm:text-sm font-bold truncate">{t.label}</span>
                <Icon className="w-4 h-4 opacity-80 shrink-0" />
              </div>
              <div className="text-[11px] opacity-75 mt-0.5 truncate">{t.sub}</div>
            </button>
          );
        })}
      </div>

      <ErpBanner banner={banner} />

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2.5">
          {analytics && (
            <div className="shrink-0 grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="bg-white rounded-xl border border-slate-200/90 py-2 px-3">
                <div className="text-[11px] text-slate-500">Total Production Runs</div>
                <div className="text-base font-bold tabular-nums mt-0.5">{analytics.summary.jobCount}</div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200/90 py-2 px-3">
                <div className="text-[11px] text-slate-500">Total Output Produced</div>
                <div className="text-base font-bold tabular-nums text-emerald-700 mt-0.5">
                  {analytics.summary.totalOutputKg.toLocaleString()} kg
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200/90 py-2 px-3">
                <div className="text-[11px] text-slate-500">Average Yield %</div>
                <div className="text-base font-bold tabular-nums text-indigo-700 mt-0.5">
                  {analytics.summary.avgYieldPercent}%
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200/90 py-2 px-3">
                <div className="text-[11px] text-slate-500">Total Scrap / Wastage</div>
                <div className="text-base font-bold tabular-nums text-amber-700 mt-0.5">
                  {analytics.summary.totalWastageKg.toLocaleString()} kg ({analytics.summary.avgWastagePercent}%)
                </div>
              </div>
            </div>
          )}

          <ErpTableCard
            pagination={jobsPagination}
            itemLabel="production jobs"
            header={
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">Production &amp; Lamination Jobs ({jobs.length})</h3>
                <div className="flex items-center gap-2">
                  <ErpExcelButton
                    compact
                    disabled={jobs.length === 0}
                    onClick={() =>
                      downloadExcelWorkbook({
                        fileName: `JPS_Production_Runs_${getExportDateStamp()}.xlsx`,
                        sheets: [
                          {
                            name: 'Production Runs',
                            title: 'JPS Cloud ERP — Looms, Lamination & Extrusion Runs',
                            subtitle: `Exported: ${getExportDateStamp()} · Total Runs: ${jobs.length}`,
                            headers: ['S/N', 'Job Code', 'Date', 'Shift', 'Stage / Type', 'Machine', 'Job Name', 'Party', 'Input (kg)', 'Output (kg)', 'Wastage (kg)', 'Yield %', 'Wastage %', 'Status'],
                            rows: jobs.map((j, i) => [
                              i + 1,
                              j.jobCode,
                              j.jobDate.slice(0, 10),
                              j.shift,
                              j.jobType.replace(/_/g, ' '),
                              j.machineNo || '',
                              j.jobName,
                              j.party?.name || '',
                              Number(j.totalInputKg || 0),
                              Number(j.totalOutputKg || 0),
                              Number(j.totalWastageKg || 0),
                              Number(j.yieldPercent || 0),
                              Number(j.wastagePercent || 0),
                              j.status,
                            ]),
                          },
                        ],
                      })
                    }
                  />
                  {canCreate && (
                    <button
                      onClick={() => setTab('new_job')}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                    >
                      <Plus className="w-3.5 h-3.5" /> New Run
                    </button>
                  )}
                </div>
              </div>
            }
          >
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead className={ERP_STICKY_THEAD_CLS}>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 px-3 font-semibold">Job Code &amp; Date</th>
                  <th className="py-2.5 px-3 font-semibold">Stage &amp; Machine</th>
                  <th className="py-2.5 px-3 font-semibold">Job / Party</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Input (kg)</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Output (kg)</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Wastage</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Yield %</th>
                  <th className="py-2.5 px-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobsPagination.pagedItems.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      Abhi koi production run log nahi hua hai. "+ Log Production Run" par click karke pehli job chalayein!
                    </td>
                  </tr>
                ) : (
                  jobsPagination.pagedItems.map((j) => (
                    <tr key={j.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3">
                        <div className="font-mono text-xs font-bold text-indigo-700">{j.jobCode}</div>
                        <div className="text-[11px] text-slate-400">{j.jobDate.slice(0, 10)} • {j.shift}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900">{j.jobType.replace(/_/g, ' ')}</div>
                        <div className="text-[11px] text-slate-500">{j.machineNo || '—'}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-800">{j.jobName}</div>
                        {j.party && <div className="text-[11px] text-sky-700">{j.party.name}</div>}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{Number(j.totalInputKg).toLocaleString()}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 tabular-nums">{Number(j.totalOutputKg).toLocaleString()}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-amber-700 tabular-nums">{Number(j.totalWastageKg).toLocaleString()} kg</td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">{j.yieldPercent}%</td>
                      <td className="py-2.5 px-3">
                        {j.status === 'VERIFIED' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                            <BadgeCheck className="w-3 h-3" /> Verified
                          </span>
                        ) : canVerify ? (
                          <button
                            onClick={() => verifyJob(j.id)}
                            className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold"
                          >
                            Verify
                          </button>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold">Completed</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </ErpTableCard>
        </div>
      )}

      {/* TAB 2: UNIFIED ERP PRODUCTION RUN FORM */}
      {tab === 'new_job' &&
        (!canCreate ? (
          <div className="p-8 text-center text-sm text-amber-800 bg-amber-50 rounded-2xl border border-amber-200">Production create permission required.</div>
        ) : (
          <ErpFormShell
            title="Log Production / Lamination Run"
            subtitle="Atomically consumes store inputs, generates WIP/FG rolls, and tracks scrap & yield %"
            badge={currentTypeDef.label}
            onSubmit={submitJob}
          >
            <ErpFormSection step={1} title="Select Stage & Shift Metadata">
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                {JOB_TYPES.map((jt) => (
                  <button
                    key={jt.code}
                    type="button"
                    onClick={() => {
                      setJobType(jt.code);
                      setOutputs([{ itemId: '', rollNo: '', grossKg: '', coreKg: '', mtr: '' }]);
                    }}
                    className={`text-left p-2.5 rounded-xl border transition-all ${
                      jobType === jt.code
                        ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="text-xs font-bold">{jt.label}</div>
                    <div className="text-[10px] opacity-75 mt-0.5 leading-tight">{jt.hint}</div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-1">
                <ErpField label="Job Date" required>
                  <ErpInput type="date" required value={jobDate} onChange={(e) => setJobDate(e.target.value)} />
                </ErpField>
                <ErpField label="Shift">
                  <ErpSelect value={shift} onChange={(e) => setShift(e.target.value as 'DAY' | 'NIGHT')}>
                    <option value="DAY">DAY</option>
                    <option value="NIGHT">NIGHT</option>
                  </ErpSelect>
                </ErpField>
                <ErpField label="Machine / Loom No">
                  <ErpInput type="text" value={machineNo} onChange={(e) => setMachineNo(e.target.value)} placeholder="e.g. Lam-01 / Loom-04" />
                </ErpField>
                <ErpField label="Job / Brand Name" required>
                  <ErpInput type="text" required value={jobName} onChange={(e) => setJobName(e.target.value)} placeholder="e.g. ADANI / KAKU JI" />
                </ErpField>
                <ErpField label="Party (For KP / Branded)">
                  <ErpSearchSelect options={partyOptions} value={partyId} placeholder="In-House / Select Party" onChange={setPartyId} />
                </ErpField>
              </div>
            </ErpFormSection>

            <ErpFormSection
              step={2}
              title="Consume Input Rolls / Lots (From Store Stock)"
              rightSlot={
                <button
                  type="button"
                  onClick={() => setInputs([...inputs, { stockUnitId: '', consumeKg: '', consumeMtr: '' }])}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Input Roll
                </button>
              }
            >
              <div className="space-y-2.5">
                {inputs.map((inp, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <ErpField label={idx === 0 ? 'Input Roll / Lot' : ''} className="sm:col-span-6">
                      <ErpSearchSelect
                        required
                        options={inputRollOptions}
                        value={inp.stockUnitId}
                        placeholder="Search active roll or lot..."
                        onChange={(val) => {
                          const next = [...inputs];
                          next[idx].stockUnitId = val;
                          setInputs(next);
                        }}
                      />
                    </ErpField>
                    <ErpField label={idx === 0 ? 'Consume Weight' : ''} className="sm:col-span-3">
                      <ErpInput
                        type="number"
                        step="0.001"
                        required
                        unit="Kg"
                        placeholder="0.00"
                        value={inp.consumeKg}
                        onChange={(e) => {
                          const next = [...inputs];
                          next[idx].consumeKg = e.target.value;
                          setInputs(next);
                        }}
                      />
                    </ErpField>
                    <ErpField label={idx === 0 ? 'Length' : ''} className="sm:col-span-2">
                      <ErpInput
                        type="number"
                        step="0.01"
                        unit="Mtr"
                        placeholder="0"
                        value={inp.consumeMtr}
                        onChange={(e) => {
                          const next = [...inputs];
                          next[idx].consumeMtr = e.target.value;
                          setInputs(next);
                        }}
                      />
                    </ErpField>
                    <div className="sm:col-span-1 text-right pb-1">
                      {inputs.length > 1 && (
                        <button type="button" onClick={() => setInputs(inputs.filter((_, i) => i !== idx))} className="p-2 text-red-500 hover:bg-red-50 rounded-lg">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </ErpFormSection>

            <ErpFormSection
              step={3}
              title="Output WIP / Finished Rolls Produced"
              rightSlot={
                <button
                  type="button"
                  onClick={() => setOutputs([...outputs, { itemId: '', rollNo: '', grossKg: '', coreKg: '', mtr: '' }])}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Output Roll
                </button>
              }
            >
              <div className="space-y-2.5">
                {outputs.map((out, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <ErpField label={idx === 0 ? 'Output WIP / FG Item' : ''} className="sm:col-span-4">
                      <ErpSearchSelect
                        required
                        options={outputItemOptions}
                        value={out.itemId}
                        placeholder="Select output item..."
                        onChange={(val) => {
                          const next = [...outputs];
                          next[idx].itemId = val;
                          setOutputs(next);
                        }}
                      />
                    </ErpField>
                    <ErpField label={idx === 0 ? 'Roll No (Auto)' : ''} className="sm:col-span-2">
                      <ErpInput
                        type="text"
                        placeholder="Auto"
                        value={out.rollNo}
                        onChange={(e) => {
                          const next = [...outputs];
                          next[idx].rollNo = e.target.value;
                          setOutputs(next);
                        }}
                        className="font-mono uppercase"
                      />
                    </ErpField>
                    <ErpField label={idx === 0 ? 'Gross Weight' : ''} className="sm:col-span-2">
                      <ErpInput
                        type="number"
                        step="0.001"
                        required
                        unit="Kg"
                        placeholder="0.00"
                        value={out.grossKg}
                        onChange={(e) => {
                          const next = [...outputs];
                          next[idx].grossKg = e.target.value;
                          setOutputs(next);
                        }}
                      />
                    </ErpField>
                    <ErpField label={idx === 0 ? 'Core' : ''} className="sm:col-span-1">
                      <ErpInput
                        type="number"
                        step="0.001"
                        placeholder="0"
                        value={out.coreKg}
                        onChange={(e) => {
                          const next = [...outputs];
                          next[idx].coreKg = e.target.value;
                          setOutputs(next);
                        }}
                      />
                    </ErpField>
                    <ErpField label={idx === 0 ? 'Meters' : ''} className="sm:col-span-2">
                      <ErpInput
                        type="number"
                        step="0.01"
                        unit="Mtr"
                        placeholder="0"
                        value={out.mtr}
                        onChange={(e) => {
                          const next = [...outputs];
                          next[idx].mtr = e.target.value;
                          setOutputs(next);
                        }}
                      />
                    </ErpField>
                    <div className="sm:col-span-1 text-right pb-1">
                      {outputs.length > 1 && (
                        <button type="button" onClick={() => setOutputs(outputs.filter((_, i) => i !== idx))} className="p-2 text-red-500 hover:bg-red-50 rounded-lg">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </ErpFormSection>

            <ErpFormSection
              step={4}
              title="Wastage & Scrap Logging"
              tinted
              rightSlot={
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono font-bold">
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200">In: {sumInputKg.toFixed(2)} kg</span>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800">Out: {sumOutputKg.toFixed(2)} kg ({estYield}%)</span>
                  <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800">Waste: {sumWasteKg.toFixed(2)} kg ({estWastePct}%)</span>
                </div>
              }
            >
              {wasteRows.map((w, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                  <div className="sm:col-span-4">
                    <ErpSelect
                      value={w.wastageType}
                      onChange={(e) => {
                        const next = [...wasteRows];
                        next[idx].wastageType = e.target.value;
                        setWasteRows(next);
                      }}
                    >
                      <option value="FILM_WASTAGE">FILM WASTAGE</option>
                      <option value="FABRIC_WASTAGE">FABRIC WASTAGE</option>
                      <option value="PAPER_WASTAGE">PAPER WASTAGE</option>
                      <option value="PAPER_CUTTING">PAPER CUTTING</option>
                    </ErpSelect>
                  </div>
                  <div className="sm:col-span-3">
                    <ErpInput
                      type="number"
                      step="0.001"
                      unit="Kg"
                      placeholder="Wastage Kg"
                      value={w.kg}
                      onChange={(e) => {
                        const next = [...wasteRows];
                        next[idx].kg = e.target.value;
                        setWasteRows(next);
                      }}
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 px-2">
                      <input
                        type="checkbox"
                        checked={w.reprocessable}
                        onChange={(e) => {
                          const next = [...wasteRows];
                          next[idx].reprocessable = e.target.checked;
                          setWasteRows(next);
                        }}
                      />
                      Reprocessable Granules Scrap
                    </label>
                  </div>
                  <div className="sm:col-span-1 text-right">
                    <button type="button" onClick={() => setWasteRows(wasteRows.filter((_, i) => i !== idx))} className="p-2 text-red-500 hover:bg-red-50 rounded-lg">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setWasteRows([...wasteRows, { wastageType: 'FABRIC_WASTAGE', kg: '', reprocessable: true }])}
                  className="inline-flex items-center gap-1 h-9 px-3 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Wastage Entry
                </button>
                <div className="flex-1 min-w-[220px]">
                  <ErpInput type="text" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Shift / operator notes (optional)" />
                </div>
              </div>
            </ErpFormSection>

            <ErpFormFooter
              onReset={resetForm}
              submitLabel="Save Production Run & Update Stock"
              submitting={submitting}
            />
          </ErpFormShell>
        ))}

      {/* TAB 3: PARTY KP */}
      {tab === 'party_kp' && (
        <ErpTableCard
          pagination={kpPagination}
          itemLabel="party KP jobs"
          header={
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Party Kraft Paper (KP) Lamination Jobwork ({partyKpJobs.length})</h3>
                <p className="text-xs text-slate-500">Covers "Laminated Fabric With Party KP" &amp; "Lamination On KP" modules</p>
              </div>
              <div className="flex items-center gap-2">
                <ErpExcelButton
                  compact
                  disabled={partyKpJobs.length === 0}
                  onClick={() =>
                    downloadExcelWorkbook({
                      fileName: `JPS_Party_KP_Jobwork_${getExportDateStamp()}.xlsx`,
                      sheets: [
                        {
                          name: 'Party KP Jobwork',
                          title: 'JPS Cloud ERP — Party KP Lamination Jobwork',
                          subtitle: `Exported: ${getExportDateStamp()} · Total: ${partyKpJobs.length}`,
                          headers: ['S/N', 'Job Code', 'Date', 'Party', 'Job Name', 'Type', 'Input (kg)', 'Output (kg)', 'Wastage (kg)', 'Yield %', 'Status'],
                          rows: partyKpJobs.map((j, i) => [
                            i + 1,
                            j.jobCode,
                            j.jobDate.slice(0, 10),
                            j.party?.name || 'Walk-in Party',
                            j.jobName,
                            j.jobType.replace(/_/g, ' '),
                            Number(j.totalInputKg || 0),
                            Number(j.totalOutputKg || 0),
                            Number(j.totalWastageKg || 0),
                            Number(j.yieldPercent || 0),
                            j.status,
                          ]),
                        },
                      ],
                    })
                  }
                />
                {canCreate && (
                  <button
                    onClick={() => {
                      setJobType('PARTY_KP_LAMINATION');
                      setTab('new_job');
                    }}
                    className="h-8 px-3 rounded-lg bg-sky-600 text-white text-xs font-semibold"
                  >
                    + New Party KP Run
                  </button>
                )}
              </div>
            </div>
          }
        >
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead className={ERP_STICKY_THEAD_CLS}>
              <tr className="bg-slate-50 border-b text-xs text-slate-500">
                <th className="py-2.5 px-3 font-semibold">Job Code</th>
                <th className="py-2.5 px-3 font-semibold">Party &amp; Job Name</th>
                <th className="py-2.5 px-3 font-semibold">Type</th>
                <th className="py-2.5 px-3 font-semibold text-right">Input Kg</th>
                <th className="py-2.5 px-3 font-semibold text-right">Output Kg</th>
                <th className="py-2.5 px-3 font-semibold text-right">Yield %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {kpPagination.pagedItems.length === 0 ? (
                <tr><td colSpan={6} className="py-8 text-center text-slate-400">No Party KP jobwork runs logged yet.</td></tr>
              ) : (
                kpPagination.pagedItems.map((j) => (
                  <tr key={j.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono text-xs font-bold text-sky-700">{j.jobCode}</td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{j.party?.name || 'Walk-in Party'}</div>
                      <div className="text-[11px] text-slate-500">{j.jobName}</div>
                    </td>
                    <td className="py-2.5 px-3 text-xs">{j.jobType.replace(/_/g, ' ')}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{j.totalInputKg} kg</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">{j.totalOutputKg} kg</td>
                    <td className="py-2.5 px-3 text-right font-mono">{j.yieldPercent}%</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </ErpTableCard>
      )}

      {/* TAB 4: WASTAGE */}
      {tab === 'wastage' && (
        <div className="flex-1 min-h-0 flex flex-col gap-4">
          {analytics && analytics.wastageByType.length > 0 && (
            <div className="shrink-0 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {analytics.wastageByType.map((w) => (
                <div key={w.wastageType} className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-1">
                  <div className="text-xs font-bold text-amber-800">{w.wastageType.replace(/_/g, ' ')}</div>
                  <div className="text-lg font-bold tabular-nums">{w.totalKg.toLocaleString()} kg</div>
                  <div className="text-[11px] text-emerald-700">Reprocessable: {w.reprocessableKg.toLocaleString()} kg</div>
                </div>
              ))}
            </div>
          )}

          <ErpTableCard
            pagination={wastagePagination}
            itemLabel="wastage entries"
            header={
              <div className="px-4 py-3 border-b flex items-center justify-between gap-2 text-sm font-bold text-slate-900">
                <span>Wastage &amp; Scrap Register ({wastages.length})</span>
                <ErpExcelButton
                  compact
                  disabled={wastages.length === 0}
                  onClick={() =>
                    downloadExcelWorkbook({
                      fileName: `JPS_Wastage_Register_${getExportDateStamp()}.xlsx`,
                      sheets: [
                        {
                          name: 'Wastage & Scrap',
                          title: 'JPS Cloud ERP — Wastage & Reprocess Register',
                          subtitle: `Exported: ${getExportDateStamp()} · Total Entries: ${wastages.length}`,
                          headers: ['S/N', 'Job Code', 'Job Date', 'Job Name', 'Wastage Type', 'Scrap Roll No', 'Weight (kg)', 'Reprocessable'],
                          rows: wastages.map((w, i) => [
                            i + 1,
                            w.job.jobCode,
                            w.job.jobDate.slice(0, 10),
                            w.job.jobName,
                            w.wastageType.replace(/_/g, ' '),
                            w.stockUnit?.rollNo || '',
                            Number(w.kg || 0),
                            w.reprocessable ? 'Yes' : 'No',
                          ]),
                        },
                      ],
                    })
                  }
                />
              </div>
            }
          >
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead className={ERP_STICKY_THEAD_CLS}>
                <tr className="bg-slate-50 border-b text-xs text-slate-500">
                  <th className="py-2.5 px-3 font-semibold">Date &amp; Job</th>
                  <th className="py-2.5 px-3 font-semibold">Wastage Type</th>
                  <th className="py-2.5 px-3 font-semibold">Scrap Roll No</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Weight (kg)</th>
                  <th className="py-2.5 px-3 font-semibold">Reprocessable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {wastagePagination.pagedItems.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-slate-400">No wastage entries logged yet.</td></tr>
                ) : (
                  wastagePagination.pagedItems.map((w) => (
                    <tr key={w.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3">
                        <div className="font-mono text-xs font-bold text-slate-800">{w.job.jobCode}</div>
                        <div className="text-[11px] text-slate-500">{w.job.jobDate.slice(0, 10)} • {w.job.jobName}</div>
                      </td>
                      <td className="py-2.5 px-3 text-xs font-semibold text-amber-800">{w.wastageType}</td>
                      <td className="py-2.5 px-3 font-mono text-xs">{w.stockUnit?.rollNo || '—'}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums">{Number(w.kg).toLocaleString()} kg</td>
                      <td className="py-2.5 px-3">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          w.reprocessable ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                        }`}>
                          {w.reprocessable ? 'Yes (Reprocess)' : 'Scrap'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </ErpTableCard>
        </div>
      )}
    </div>
  );
}
