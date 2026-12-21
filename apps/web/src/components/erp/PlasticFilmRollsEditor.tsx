import React from 'react';
import { Boxes, Plus, Ruler, Scale, Tag, Trash2 } from 'lucide-react';
import { ErpInput } from './ErpFormKit';

export interface FilmRollDraft {
  rollNo: string;
  netKg: string;
  mtr: string;
}

export function calcFilmRollMtr(netKg: number, gmsPerMtr: number): string {
  if (!Number.isFinite(netKg) || !Number.isFinite(gmsPerMtr) || netKg <= 0 || gmsPerMtr <= 0) {
    return '';
  }
  return String(Number(((netKg * 1000) / gmsPerMtr).toFixed(2)));
}

interface PlasticFilmRollsEditorProps {
  rolls: FilmRollDraft[];
  onChange: (next: FilmRollDraft[]) => void;
  minRolls?: number;
  gmsPerMtr?: number;
  autoCalcMtr?: boolean;
  lockMtr?: boolean;
  rollNoPrefix?: string;
}

/**
 * Reusable roll bifurcation editor for Plastic Film (Net Weight + Auto Length per roll, without Gross/Core).
 */
export function PlasticFilmRollsEditor({
  rolls,
  onChange,
  minRolls = 0,
  gmsPerMtr = 0,
  autoCalcMtr = false,
  lockMtr = false,
  rollNoPrefix = 'OP',
}: PlasticFilmRollsEditorProps) {
  const canAutoMtr = gmsPerMtr > 0;
  const isAuto = autoCalcMtr && canAutoMtr;
  const totalNet = Number(
    rolls.reduce((sum, r) => sum + (Number(r.netKg) || 0), 0).toFixed(3)
  );
  const totalMtr = Number(
    rolls
      .reduce((sum, r) => {
        const net = Number(r.netKg) || 0;
        const mtrVal = isAuto && net > 0 ? Number(calcFilmRollMtr(net, gmsPerMtr)) : Number(r.mtr) || 0;
        return sum + mtrVal;
      }, 0)
      .toFixed(2)
  );

  function setRollCount(targetCountRaw: string) {
    const parsed = Math.max(minRolls, Math.min(50, Math.floor(Number(targetCountRaw) || 0)));
    if (parsed === rolls.length) return;
    if (parsed > rolls.length) {
      const extra: FilmRollDraft[] = Array.from({ length: parsed - rolls.length }, () => ({
        rollNo: '',
        netKg: '',
        mtr: '',
      }));
      onChange([...rolls, ...extra]);
    } else {
      onChange(rolls.slice(0, parsed));
    }
  }

  function updateRoll(index: number, patch: Partial<FilmRollDraft>) {
    onChange(
      rolls.map((r, i) => {
        if (i !== index) return r;
        const next = { ...r, ...patch };
        if (isAuto && patch.netKg !== undefined) {
          next.mtr = calcFilmRollMtr(Number(patch.netKg) || 0, gmsPerMtr);
        }
        return next;
      })
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 whitespace-nowrap">
            Rolls
          </span>
          <div className="w-20">
            <ErpInput
              type="number"
              min={minRolls}
              max={50}
              icon={<Boxes className="w-3.5 h-3.5" />}
              value={String(rolls.length)}
              onChange={(e) => setRollCount(e.target.value)}
              className="!h-8 !text-xs !bg-white font-mono !pr-2"
            />
          </div>
          <button
            type="button"
            onClick={() => onChange([...rolls, { rollNo: '', netKg: '', mtr: '' }])}
            className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add Roll
          </button>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 text-xs font-mono justify-end">
          {isAuto && (
            <span className="hidden md:inline-flex px-2 py-1 rounded-lg bg-indigo-50/80 border border-indigo-200/80 text-indigo-700 font-semibold whitespace-nowrap">
              Auto @ {gmsPerMtr} g/m
            </span>
          )}
          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold whitespace-nowrap">
            Total Net: {totalNet.toLocaleString()} kg
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold whitespace-nowrap">
            Total Length: {totalMtr.toLocaleString()} m
          </span>
        </div>
      </div>

      {rolls.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white/80 px-3.5 py-2.5 text-xs text-slate-500 flex items-center justify-between gap-2">
          <span>
            No opening rolls added yet — leave empty to save SKU master only, or enter{' '}
            <strong>Rolls</strong> / click <strong>Add Roll</strong> to enter Roll 1, Roll 2 (Net Kg &amp; Length).
          </span>
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <div className="sm:col-span-2">Roll</div>
            <div className="sm:col-span-3">Roll / Lot No (Optional)</div>
            <div className="sm:col-span-3">
              Net Weight <span className="text-rose-500">*</span>
            </div>
            <div className="sm:col-span-3">
              Length {isAuto ? '(Auto Mtr)' : ''}
            </div>
            <div className="sm:col-span-1" />
          </div>
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
            {rolls.map((roll, idx) => {
              const netNum = Number(roll.netKg) || 0;
              const displayedMtr =
                isAuto && lockMtr && netNum > 0
                  ? calcFilmRollMtr(netNum, gmsPerMtr)
                  : roll.mtr;

              return (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2 rounded-xl bg-white border border-slate-200/90 shadow-2xs"
                >
                  <div className="sm:col-span-2 flex items-center gap-1.5">
                    <span className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200/80 text-indigo-700 text-xs font-mono font-bold">
                      Roll #{idx + 1}
                    </span>
                  </div>
                  <div className="sm:col-span-3">
                    <ErpInput
                      type="text"
                      icon={<Tag className="w-3.5 h-3.5" />}
                      value={roll.rollNo}
                      onChange={(e) => updateRoll(idx, { rollNo: e.target.value })}
                      placeholder={`Auto: ${rollNoPrefix}-R${idx + 1}`}
                      className="!h-9 !text-xs font-mono uppercase placeholder:normal-case"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <ErpInput
                      type="number"
                      step="0.001"
                      min="0.001"
                      required
                      icon={<Scale className="w-3.5 h-3.5" />}
                      unit="Kg"
                      value={roll.netKg}
                      onChange={(e) => updateRoll(idx, { netKg: e.target.value })}
                      placeholder={idx === 0 ? 'e.g. 100' : 'e.g. 200'}
                      className="!h-9 !text-xs font-mono"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <ErpInput
                      type="number"
                      step="0.01"
                      min="0"
                      icon={<Ruler className="w-3.5 h-3.5" />}
                      unit="Mtr"
                      disabled={isAuto && lockMtr}
                      value={displayedMtr}
                      onChange={(e) => updateRoll(idx, { mtr: e.target.value })}
                      placeholder={isAuto ? 'Auto from Net Kg' : idx === 0 ? 'e.g. 4000' : 'e.g. 8000'}
                      className={`!h-9 !text-xs font-mono ${isAuto && !lockMtr && netNum > 0 ? '!bg-indigo-50/40' : ''}`}
                    />
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    {rolls.length > minRolls && (
                      <button
                        type="button"
                        onClick={() => onChange(rolls.filter((_, i) => i !== idx))}
                        title={`Remove Roll #${idx + 1}`}
                        className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
