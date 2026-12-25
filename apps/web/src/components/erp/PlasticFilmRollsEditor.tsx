import React from 'react';
import { CATEGORY_BY_CODE, round2 } from '@jps/shared';
import { Boxes, Copy, Divide, Plus, Ruler, Scale, Tag, Trash2 } from 'lucide-react';
import { ErpInput } from './ErpFormKit';

export interface FilmRollDraft {
  rollNo: string;
  grossKg?: string;
  coreKg?: string;
  netKg: string;
  mtr: string;
}

export function calcFilmRollMtr(netKg: number, gmsPerMtr: number): string {
  if (!Number.isFinite(netKg) || !Number.isFinite(gmsPerMtr) || netKg <= 0 || gmsPerMtr <= 0) {
    return '';
  }
  return String(Number(((netKg * 1000) / gmsPerMtr).toFixed(2)));
}

export interface CategoryUnitMeta {
  singular: string;
  plural: string;
  shortTag: string;
  showGrossCore: boolean;
  showMtr: boolean;
}

const ROLL_METER_UOMS = new Set(['ROLL', 'MTR', 'REEL']);

export function getCategoryUnitMeta(categoryCode?: string): CategoryUnitMeta {
  const code = (categoryCode || '').toUpperCase();
  const cat = CATEGORY_BY_CODE.get(code);
  const sec = cat?.secondaryUom || 'ROLL';
  const showMtr = ROLL_METER_UOMS.has(sec);
  const showGrossCore = code !== 'PLASTIC_FILM';

  if (code === 'INK') {
    return { singular: 'Drum', plural: 'Drums / Buckets', shortTag: 'D', showGrossCore, showMtr: false };
  }
  if (sec === 'DRUM') {
    return { singular: 'Drum', plural: 'Drums', shortTag: 'D', showGrossCore, showMtr: false };
  }
  if (sec === 'BAG') {
    return { singular: 'Bag', plural: 'Bags', shortTag: 'B', showGrossCore, showMtr: false };
  }
  if (sec === 'CONE') {
    return { singular: 'Cone', plural: 'Cones', shortTag: 'C', showGrossCore, showMtr: false };
  }
  if (sec === 'REEL') {
    return { singular: 'Reel', plural: 'Reels', shortTag: 'R', showGrossCore, showMtr: true };
  }
  if (sec === 'PCS') {
    return { singular: 'Piece', plural: 'Pieces / Lots', shortTag: 'P', showGrossCore, showMtr };
  }
  if (sec === 'BOBBIN') {
    return { singular: 'Bobbin', plural: 'Bobbins', shortTag: 'B', showGrossCore, showMtr: false };
  }
  if (sec === 'ROLL') {
    return { singular: 'Roll', plural: 'Rolls', shortTag: 'R', showGrossCore, showMtr: true };
  }
  return { singular: 'Unit', plural: 'Units', shortTag: 'U', showGrossCore, showMtr };
}

export function resolveDraftRowNetKg(row: FilmRollDraft): number {
  const n = Number(row.netKg) || 0;
  if (n > 0) return Number(n.toFixed(3));
  const g = Number(row.grossKg) || 0;
  const c = Number(row.coreKg) || 0;
  return g > c ? Number((g - c).toFixed(3)) : 0;
}

interface PlasticFilmRollsEditorProps {
  rolls: FilmRollDraft[];
  onChange: (next: FilmRollDraft[]) => void;
  categoryCode?: string;
  minRolls?: number;
  maxRolls?: number;
  gmsPerMtr?: number;
  autoCalcMtr?: boolean;
  lockMtr?: boolean;
  defaultUnitWeightKg?: number;
  rollNoPrefix?: string;
}

/**
 * Unified multi-unit bifurcation editor (Rolls, Drums, Bags, Cones, Reels) across Master Onboarding, Inward GRN, and Balance Return.
 */
export function PlasticFilmRollsEditor({
  rolls,
  onChange,
  categoryCode = 'PLASTIC_FILM',
  minRolls = 0,
  maxRolls = 200,
  gmsPerMtr = 0,
  autoCalcMtr = false,
  lockMtr = false,
  defaultUnitWeightKg = 0,
  rollNoPrefix = 'OP',
}: PlasticFilmRollsEditorProps) {
  const unitMeta = getCategoryUnitMeta(categoryCode);
  const canAutoMtr = gmsPerMtr > 0 && unitMeta.showMtr;
  const isAuto = autoCalcMtr && canAutoMtr;

  const totalNet = Number(
    rolls.reduce((sum, r) => sum + resolveDraftRowNetKg(r), 0).toFixed(3)
  );
  const totalGross = Number(
    rolls
      .reduce((sum, r) => {
        const g = Number(r.grossKg) || 0;
        const n = resolveDraftRowNetKg(r);
        return sum + (g > 0 ? g : n);
      }, 0)
      .toFixed(3)
  );
  const totalMtr = Number(
    rolls
      .reduce((sum, r) => {
        const net = resolveDraftRowNetKg(r);
        const mtrVal = isAuto && net > 0 ? Number(calcFilmRollMtr(net, gmsPerMtr)) : Number(r.mtr) || 0;
        return sum + mtrVal;
      }, 0)
      .toFixed(2)
  );

  function buildSeedRow(): FilmRollDraft {
    const defWt = defaultUnitWeightKg > 0 ? String(round2(defaultUnitWeightKg)) : '';
    const autoMtr = isAuto && defaultUnitWeightKg > 0 ? calcFilmRollMtr(defaultUnitWeightKg, gmsPerMtr) : '';
    return {
      rollNo: '',
      grossKg: '',
      coreKg: '',
      netKg: defWt,
      mtr: autoMtr,
    };
  }

  function setRollCount(targetCountRaw: string) {
    const parsed = Math.max(minRolls, Math.min(maxRolls, Math.floor(Number(targetCountRaw) || 0)));
    if (parsed === rolls.length) return;
    if (parsed > rolls.length) {
      const next = rolls.map((r) => {
        if (defaultUnitWeightKg > 0 && resolveDraftRowNetKg(r) <= 0 && !(r.grossKg || '').trim()) {
          return {
            ...r,
            netKg: String(round2(defaultUnitWeightKg)),
            mtr: isAuto ? calcFilmRollMtr(defaultUnitWeightKg, gmsPerMtr) : r.mtr,
          };
        }
        return r;
      });
      const extra: FilmRollDraft[] = Array.from({ length: parsed - rolls.length }, buildSeedRow);
      onChange([...next, ...extra]);
    } else {
      onChange(rolls.slice(0, parsed));
    }
  }

  function updateRoll(index: number, patch: Partial<FilmRollDraft>) {
    onChange(
      rolls.map((r, i) => {
        if (i !== index) return r;
        const next = { ...r, ...patch };
        if (patch.grossKg !== undefined || patch.coreKg !== undefined) {
          const g = Number(next.grossKg) || 0;
          const c = Number(next.coreKg) || 0;
          if ((next.grossKg ?? '').trim() !== '' && g >= c) {
            const derived = Number((g - c).toFixed(3));
            next.netKg = derived > 0 ? String(derived) : '';
            if (isAuto) {
              next.mtr = derived > 0 ? calcFilmRollMtr(derived, gmsPerMtr) : '';
            }
          }
        } else if (patch.netKg !== undefined) {
          const n = Number(patch.netKg) || 0;
          if (isAuto) {
            next.mtr = calcFilmRollMtr(n, gmsPerMtr);
          }
        }
        return next;
      })
    );
  }

  function applyRow1WeightToAll() {
    if (rolls.length < 2) return;
    const first = rolls[0];
    const net1 = resolveDraftRowNetKg(first);
    if (net1 <= 0) return;
    onChange(
      rolls.map((r, idx) =>
        idx === 0
          ? r
          : {
              ...r,
              grossKg: first.grossKg || '',
              coreKg: first.coreKg || '',
              netKg: String(net1),
              mtr: isAuto ? calcFilmRollMtr(net1, gmsPerMtr) : first.mtr || r.mtr,
            }
      )
    );
  }

  function divideRow1WeightAcrossAll() {
    if (rolls.length < 2) return;
    const first = rolls[0];
    const total = resolveDraftRowNetKg(first);
    if (total <= 0) return;
    const n = rolls.length;
    const each = Number((total / n).toFixed(3));
    onChange(
      rolls.map((r, idx) => {
        const w = idx === n - 1 ? Number((total - each * (n - 1)).toFixed(3)) : each;
        return {
          ...r,
          grossKg: '',
          coreKg: '',
          netKg: String(w),
          mtr: isAuto ? calcFilmRollMtr(w, gmsPerMtr) : '',
        };
      })
    );
  }

  const firstNet = rolls[0] ? resolveDraftRowNetKg(rolls[0]) : 0;
  const hasRestBlank =
    rolls.length > 1 && firstNet > 0 && rolls.slice(1).every((r) => resolveDraftRowNetKg(r) <= 0);
  const showCopyAll = rolls.length > 1 && firstNet > 0;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 whitespace-nowrap">
            {unitMeta.plural}
          </span>
          <div className="w-20">
            <ErpInput
              type="number"
              min={minRolls}
              max={maxRolls}
              icon={<Boxes className="w-3.5 h-3.5" />}
              value={String(rolls.length)}
              onChange={(e) => setRollCount(e.target.value)}
              className="!h-8 !text-xs !bg-white font-mono !pr-2"
            />
          </div>
          <button
            type="button"
            onClick={() => onChange([...rolls, buildSeedRow()])}
            className="h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1 shadow-2xs whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add {unitMeta.singular}
          </button>

          {showCopyAll && (
            <button
              type="button"
              onClick={applyRow1WeightToAll}
              title={`Copy ${unitMeta.singular} #1 weight (${firstNet} kg) into all ${rolls.length} rows`}
              className="h-7 px-2 rounded-lg border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-[11px] font-semibold text-indigo-700 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Copy className="w-3 h-3" /> Same {firstNet} kg All
            </button>
          )}
          {hasRestBlank && (
            <button
              type="button"
              onClick={divideRow1WeightAcrossAll}
              title={`Divide ${firstNet} kg evenly across all ${rolls.length} ${unitMeta.plural.toLowerCase()}`}
              className="h-7 px-2 rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Divide className="w-3 h-3" /> Split {firstNet} ÷ {rolls.length}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono justify-end">
          {isAuto && (
            <span className="hidden md:inline-flex px-2 py-1 rounded-lg bg-indigo-50/80 border border-indigo-200/80 text-indigo-700 font-semibold whitespace-nowrap">
              Auto @ {gmsPerMtr} g/m
            </span>
          )}
          {unitMeta.showGrossCore && totalGross > totalNet && (
            <span className="px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-semibold whitespace-nowrap">
              Gross: {totalGross.toLocaleString()} kg
            </span>
          )}
          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold whitespace-nowrap">
            Total Net: {totalNet.toLocaleString()} kg
          </span>
          {unitMeta.showMtr && (
            <span className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold whitespace-nowrap">
              Total Length: {totalMtr.toLocaleString()} m
            </span>
          )}
        </div>
      </div>

      {rolls.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white/80 px-3.5 py-2.5 text-xs text-slate-500 flex items-center justify-between gap-2">
          <span>
            No opening {unitMeta.plural.toLowerCase()} added yet — leave at 0 to save SKU master only, or enter{' '}
            <strong>{unitMeta.plural}</strong> count (e.g. 10) / click <strong>Add {unitMeta.singular}</strong> to fill each {unitMeta.singular.toLowerCase()} separately.
          </span>
        </div>
      ) : (
        <div className="space-y-1.5">
          {/* Column Header */}
          <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <div className="sm:col-span-2">{unitMeta.singular}</div>
            <div className={unitMeta.showGrossCore && unitMeta.showMtr ? 'sm:col-span-2' : 'sm:col-span-3'}>
              {unitMeta.singular} / Lot # (Opt)
            </div>
            {unitMeta.showGrossCore && (
              <>
                <div className="sm:col-span-2">Gross (Kg)</div>
                <div className="sm:col-span-2">Core (Kg)</div>
              </>
            )}
            <div className={unitMeta.showGrossCore ? 'sm:col-span-2' : 'sm:col-span-3'}>
              Net Weight <span className="text-rose-500">*</span>
            </div>
            {unitMeta.showMtr && (
              <div className={unitMeta.showGrossCore ? 'sm:col-span-2' : 'sm:col-span-3'}>
                Length {isAuto ? '(Auto)' : '(Mtr)'}
              </div>
            )}
            {!unitMeta.showMtr && unitMeta.showGrossCore && <div className="sm:col-span-1" />}
            {!unitMeta.showGrossCore && <div className="sm:col-span-1" />}
          </div>

          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
            {rolls.map((roll, idx) => {
              const netNum = resolveDraftRowNetKg(roll);
              const displayedMtr =
                isAuto && lockMtr && netNum > 0
                  ? calcFilmRollMtr(netNum, gmsPerMtr)
                  : roll.mtr;

              return (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2 rounded-xl bg-white border border-slate-200/90 shadow-2xs"
                >
                  <div className="sm:col-span-2 flex items-center justify-between sm:justify-start gap-1.5">
                    <span className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200/80 text-indigo-700 text-xs font-mono font-bold whitespace-nowrap">
                      {unitMeta.singular} #{idx + 1}
                    </span>
                  </div>

                  <div className={unitMeta.showGrossCore && unitMeta.showMtr ? 'sm:col-span-2' : 'sm:col-span-3'}>
                    <ErpInput
                      type="text"
                      icon={<Tag className="w-3.5 h-3.5" />}
                      value={roll.rollNo}
                      onChange={(e) => updateRoll(idx, { rollNo: e.target.value })}
                      placeholder={`Auto: ${rollNoPrefix}-${unitMeta.shortTag}${idx + 1}`}
                      className="!h-9 !text-xs font-mono uppercase placeholder:normal-case"
                    />
                  </div>

                  {unitMeta.showGrossCore && (
                    <>
                      <div className="sm:col-span-2">
                        <ErpInput
                          type="number"
                          step="0.001"
                          min="0"
                          unit="Kg"
                          value={roll.grossKg ?? ''}
                          onChange={(e) => updateRoll(idx, { grossKg: e.target.value })}
                          placeholder="Gross"
                          className="!h-9 !text-xs font-mono !pr-11"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <ErpInput
                          type="number"
                          step="0.001"
                          min="0"
                          unit="Kg"
                          value={roll.coreKg ?? ''}
                          onChange={(e) => updateRoll(idx, { coreKg: e.target.value })}
                          placeholder="Core"
                          className="!h-9 !text-xs font-mono !pr-11"
                        />
                      </div>
                    </>
                  )}

                  <div className={unitMeta.showGrossCore ? 'sm:col-span-2' : 'sm:col-span-3'}>
                    <ErpInput
                      type="number"
                      step="0.001"
                      min="0.001"
                      required
                      icon={unitMeta.showGrossCore ? undefined : <Scale className="w-3.5 h-3.5" />}
                      unit="Kg"
                      value={roll.netKg}
                      onChange={(e) => updateRoll(idx, { netKg: e.target.value })}
                      placeholder={defaultUnitWeightKg > 0 ? String(defaultUnitWeightKg) : idx === 0 ? 'e.g. 210' : 'Kg'}
                      className="!h-9 !text-xs font-mono font-bold !pr-11"
                    />
                  </div>

                  {unitMeta.showMtr && (
                    <div className={unitMeta.showGrossCore ? 'sm:col-span-2 flex items-center gap-1' : 'sm:col-span-3'}>
                      <div className="flex-1 min-w-0">
                        <ErpInput
                          type="number"
                          step="0.01"
                          min="0"
                          icon={unitMeta.showGrossCore ? undefined : <Ruler className="w-3.5 h-3.5" />}
                          unit="m"
                          disabled={isAuto && lockMtr}
                          value={displayedMtr}
                          onChange={(e) => updateRoll(idx, { mtr: e.target.value })}
                          placeholder={isAuto ? 'Auto' : 'Mtr'}
                          className={`!h-9 !text-xs font-mono !pr-10 ${isAuto && !lockMtr && netNum > 0 ? '!bg-indigo-50/40' : ''}`}
                        />
                      </div>
                      {unitMeta.showGrossCore && rolls.length > minRolls && (
                        <button
                          type="button"
                          onClick={() => onChange(rolls.filter((_, i) => i !== idx))}
                          title={`Remove ${unitMeta.singular} #${idx + 1}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}

                  {!(unitMeta.showGrossCore && unitMeta.showMtr) && (
                    <div className="sm:col-span-1 flex justify-end">
                      {rolls.length > minRolls && (
                        <button
                          type="button"
                          onClick={() => onChange(rolls.filter((_, i) => i !== idx))}
                          title={`Remove ${unitMeta.singular} #${idx + 1}`}
                          className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
