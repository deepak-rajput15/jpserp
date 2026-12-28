import React, { useMemo } from 'react';
import { computeBagBomMetrics } from '@jps/shared';
import { Lock, Sparkles } from 'lucide-react';
import { ErpField, ErpInput, ErpSearchSelect, ErpSelect } from './ErpFormKit';

export const BOPP_SKU_PACK_SIZES = [5, 10, 20, 26, 30, 50] as const;

export const BOPP_COST_METHODS = [
  { value: 'PER_BAG', label: 'Per Bag (₹ / PCS)' },
  { value: 'PER_KG', label: 'Per Kg (₹ / KG)' },
  { value: 'CONVERSION_PLUS_RM', label: 'RM + Conversion Cost' },
  { value: 'JOBWORK', label: 'Jobwork Rate' },
  { value: 'EX_WORKS', label: 'Ex-Works Factory' },
  { value: 'FOR_DELIVERY', label: 'FOR Delivered (Incl. Freight)' },
] as const;

export interface BoppCustomerOption {
  id: string;
  partyCode: string;
  name: string;
  city?: string | null;
}

export interface BoppUnlamFabricOption {
  id: string;
  skuCode: string;
  displayName: string;
  attributes?: Record<string, string | number | boolean | null>;
}

export interface BoppBagDraft {
  partyId: string;
  brandGroup: 'FORTUNE' | 'KB' | 'DAAWAT' | 'MISC' | 'GENERAL';
  buyerItemCode: string;
  packSizeKg: string;
  bagWeightKg: string;
  // 4) Fabric -> Detailed -> Linked
  unlamFabricItemId: string;
  fabWidthInch: string;
  fabHeightInch: string;
  fabDenier: string;
  fabMesh: string;
  fabColor: string;
  fabSpecNote: string;
  // 5) Film -> Detailed -> GSM - Size -> Height
  filmType: 'MATT' | 'GLOSSY' | 'WINDOW' | 'PET' | 'NONE';
  metalType: 'M' | 'PET' | 'W' | 'NONE';
  widthMm: string;
  heightMm: string;
  coil: string;
  layer1Gsm: string;
  inkGsm: string;
  layer2Gsm: string;
  layer3Gsm: string;
  // 6) Lamination -> Detailed -> Size -> Gauge -> Colour
  lamSizeMm: string;
  lamGaugeGsm: string;
  adh1Gsm: string;
  adh2Gsm: string;
  lamColour: string;
  // 7) Nivad, 8) Thread, 9) LDPE Liner
  nivadSpec: string;
  threadColor: string;
  linerSize: string;
  linerWeightGms: string;
  // 10) Cylinder - Detailed
  cylinderSpec: string;
  cylinderCount: string;
  cylinderStatus: 'READY' | 'PENDING' | 'NEW_ENGRAVING' | 'CORRECTION';
  // 11) Centre Seal, 12) Pinch Bottom, 13) Gusset, 14) Stitching Top/Bottom
  centreSeal: boolean;
  centreSealSpec: string;
  pinchBottom: boolean;
  pinchBottomSpec: string;
  gussetSpec: string;
  stitchingTop: string;
  stitchingBottom: string;
  // 15) Freight, 16) Over Head, 17) Discount, 18) Cost Method
  freightCost: string;
  overheadCost: string;
  discountPct: string;
  costMethod: string;
  // PO Spec & Tolerance
  poTolerancePct: string;
  poRefBatch: string;
  // Total WIP (Result / Slitting & Floor Stages)
  wipPntKg: string;
  wipMetPetKg: string;
  wipLamMtr: string;
  wipCsPcs: string;
  wipPbPcs: string;
}

export function createDefaultBoppBagDraft(): BoppBagDraft {
  return {
    partyId: '',
    brandGroup: 'GENERAL',
    buyerItemCode: '',
    packSizeKg: '26',
    bagWeightKg: '0.095',
    unlamFabricItemId: '',
    fabWidthInch: '19',
    fabHeightInch: '32',
    fabDenier: '800',
    fabMesh: '10',
    fabColor: 'MILKY',
    fabSpecNote: '',
    filmType: 'MATT',
    metalType: 'NONE',
    widthMm: '500',
    heightMm: '810',
    coil: '1',
    layer1Gsm: '13.65',
    inkGsm: '1.5',
    layer2Gsm: '0',
    layer3Gsm: '0',
    lamSizeMm: '500',
    lamGaugeGsm: '18',
    adh1Gsm: '0',
    adh2Gsm: '15',
    lamColour: 'Natural',
    nivadSpec: '',
    threadColor: 'White',
    linerSize: '',
    linerWeightGms: '0',
    cylinderSpec: '',
    cylinderCount: '6',
    cylinderStatus: 'READY',
    centreSeal: true,
    centreSealSpec: 'Back Seam Overlap',
    pinchBottom: false,
    pinchBottomSpec: '',
    gussetSpec: 'None',
    stitchingTop: 'Open / Single Fold',
    stitchingBottom: 'Single Fold + Stitch',
    freightCost: '',
    overheadCost: '',
    discountPct: '',
    costMethod: 'PER_BAG',
    poTolerancePct: '10',
    poRefBatch: '',
    wipPntKg: '0',
    wipMetPetKg: '0',
    wipLamMtr: '0',
    wipCsPcs: '0',
    wipPbPcs: '0',
  };
}

export interface BoppBomSourceLike {
  brandGroup?: string | null;
  partyId?: string | null;
  buyerItemCode?: string | null;
  packSizeKg?: string | number | null;
  bagWeightKg?: string | number | null;
  unlamFabricItemId?: string | null;
  fabWidthInch?: string | number | null;
  fabHeightInch?: string | number | null;
  fabDenier?: string | number | null;
  fabMesh?: string | number | null;
  fabColor?: string | null;
  fabSpecNote?: string | null;
  filmType?: string | null;
  metalType?: string | null;
  widthMm?: string | number | null;
  heightMm?: string | number | null;
  coil?: string | number | null;
  layer1Gsm?: string | number | null;
  inkGsm?: string | number | null;
  adh1Gsm?: string | number | null;
  layer2Gsm?: string | number | null;
  adh2Gsm?: string | number | null;
  layer3Gsm?: string | number | null;
  lamSizeMm?: string | number | null;
  lamGaugeGsm?: string | number | null;
  lamColour?: string | null;
  nivadSpec?: string | null;
  threadColor?: string | null;
  linerSize?: string | null;
  linerWeightGms?: string | number | null;
  cylinderSpec?: string | null;
  cylinderCount?: number | null;
  cylinderStatus?: string | null;
  centreSeal?: boolean | null;
  centreSealSpec?: string | null;
  pinchBottom?: boolean | null;
  pinchBottomSpec?: string | null;
  gussetSpec?: string | null;
  stitchingTop?: string | null;
  stitchingBottom?: string | null;
  freightCost?: string | number | null;
  overheadCost?: string | number | null;
  discountPct?: string | number | null;
  costMethod?: string | null;
  poTolerancePct?: string | number | null;
  poRefBatch?: string | null;
  wipPntKg?: string | number | null;
  wipMetPetKg?: string | number | null;
  wipLamMtr?: string | number | null;
  wipCsPcs?: number | null;
  wipPbPcs?: number | null;
}

export function boppBagDraftFromSpec(
  bom?: BoppBomSourceLike | null,
  wip?: {
    wipPntKg?: number;
    wipMetPetKg?: number;
    wipLamMtr?: number;
    wipCsPcs?: number;
    wipPbPcs?: number;
  }
): BoppBagDraft {
  const base = createDefaultBoppBagDraft();
  if (!bom) return base;
  const s = (v: unknown, fallback = '') => (v === null || v === undefined ? fallback : String(v));
  return {
    partyId: s(bom.partyId),
    brandGroup: (['FORTUNE', 'KB', 'DAAWAT', 'MISC', 'GENERAL'].includes(String(bom.brandGroup))
      ? String(bom.brandGroup)
      : 'GENERAL') as BoppBagDraft['brandGroup'],
    buyerItemCode: s(bom.buyerItemCode),
    packSizeKg: s(bom.packSizeKg, ''),
    bagWeightKg: s(bom.bagWeightKg, '0'),
    unlamFabricItemId: s(bom.unlamFabricItemId),
    fabWidthInch: s(bom.fabWidthInch, '0'),
    fabHeightInch: s(bom.fabHeightInch, '0'),
    fabDenier: s(bom.fabDenier, '0'),
    fabMesh: s(bom.fabMesh, '10'),
    fabColor: s(bom.fabColor),
    fabSpecNote: s(bom.fabSpecNote),
    filmType: (['MATT', 'GLOSSY', 'WINDOW', 'PET', 'NONE'].includes(String(bom.filmType))
      ? String(bom.filmType)
      : 'MATT') as BoppBagDraft['filmType'],
    metalType: (['M', 'PET', 'W', 'NONE'].includes(String(bom.metalType))
      ? String(bom.metalType)
      : 'NONE') as BoppBagDraft['metalType'],
    widthMm: s(bom.widthMm, '0'),
    heightMm: s(bom.heightMm, '0'),
    coil: s(bom.coil, '1'),
    layer1Gsm: s(bom.layer1Gsm, '13.65'),
    inkGsm: s(bom.inkGsm, '1'),
    layer2Gsm: s(bom.layer2Gsm, '0'),
    layer3Gsm: s(bom.layer3Gsm, '0'),
    lamSizeMm: s(bom.lamSizeMm, s(bom.widthMm, '')),
    lamGaugeGsm: s(bom.lamGaugeGsm, ''),
    adh1Gsm: s(bom.adh1Gsm, '0'),
    adh2Gsm: s(bom.adh2Gsm, '0'),
    lamColour: s(bom.lamColour, 'Natural'),
    nivadSpec: s(bom.nivadSpec),
    threadColor: s(bom.threadColor),
    linerSize: s(bom.linerSize),
    linerWeightGms: s(bom.linerWeightGms, '0'),
    cylinderSpec: s(bom.cylinderSpec),
    cylinderCount: s(bom.cylinderCount, '0'),
    cylinderStatus: (['READY', 'PENDING', 'NEW_ENGRAVING', 'CORRECTION'].includes(String(bom.cylinderStatus))
      ? String(bom.cylinderStatus)
      : 'PENDING') as BoppBagDraft['cylinderStatus'],
    centreSeal: Boolean(bom.centreSeal),
    centreSealSpec: s(bom.centreSealSpec),
    pinchBottom: Boolean(bom.pinchBottom),
    pinchBottomSpec: s(bom.pinchBottomSpec),
    gussetSpec: s(bom.gussetSpec),
    stitchingTop: s(bom.stitchingTop),
    stitchingBottom: s(bom.stitchingBottom),
    freightCost: s(bom.freightCost),
    overheadCost: s(bom.overheadCost),
    discountPct: s(bom.discountPct),
    costMethod: s(bom.costMethod, 'PER_BAG'),
    poTolerancePct: s(bom.poTolerancePct, '10'),
    poRefBatch: s(bom.poRefBatch),
    wipPntKg: s(wip?.wipPntKg ?? bom.wipPntKg, '0'),
    wipMetPetKg: s(wip?.wipMetPetKg ?? bom.wipMetPetKg, '0'),
    wipLamMtr: s(wip?.wipLamMtr ?? bom.wipLamMtr, '0'),
    wipCsPcs: s(wip?.wipCsPcs ?? bom.wipCsPcs, '0'),
    wipPbPcs: s(wip?.wipPbPcs ?? bom.wipPbPcs, '0'),
  };
}

export function boppBagDraftToPayload(d: BoppBagDraft, canViewRates: boolean) {
  const numOrNull = (val: string) => (val.trim() === '' ? null : Number(val));
  return {
    brandGroup: d.brandGroup,
    partyId: d.partyId || null,
    buyerItemCode: d.buyerItemCode.trim() || null,
    packSizeKg: numOrNull(d.packSizeKg),
    bagWeightKg: Number(d.bagWeightKg) || 0,
    widthMm: Number(d.widthMm) || 0,
    heightMm: Number(d.heightMm) || 0,
    coil: Math.max(1, Number(d.coil) || 1),
    filmType: d.filmType,
    metalType: d.metalType,
    layer1Gsm: Number(d.layer1Gsm) || 0,
    inkGsm: Number(d.inkGsm) || 0,
    adh1Gsm: Number(d.adh1Gsm) || 0,
    layer2Gsm: Number(d.layer2Gsm) || 0,
    adh2Gsm: Number(d.adh2Gsm) || 0,
    layer3Gsm: Number(d.layer3Gsm) || 0,
    lamSizeMm: numOrNull(d.lamSizeMm),
    lamGaugeGsm: numOrNull(d.lamGaugeGsm),
    lamColour: d.lamColour.trim() || null,
    unlamFabricItemId: d.unlamFabricItemId || null,
    fabWidthInch: Number(d.fabWidthInch) || 0,
    fabHeightInch: Number(d.fabHeightInch) || 0,
    fabDenier: Number(d.fabDenier) || 0,
    fabMesh: Number(d.fabMesh) || 0,
    fabColor: d.fabColor.trim() || null,
    fabSpecNote: d.fabSpecNote.trim() || null,
    nivadSpec: d.nivadSpec.trim() || null,
    threadColor: d.threadColor.trim() || null,
    linerSize: d.linerSize.trim() || null,
    linerWeightGms: Number(d.linerWeightGms) || 0,
    cylinderSpec: d.cylinderSpec.trim() || null,
    cylinderCount: Math.max(0, Math.round(Number(d.cylinderCount) || 0)),
    cylinderStatus: d.cylinderStatus,
    centreSeal: d.centreSeal,
    centreSealSpec: d.centreSealSpec.trim() || null,
    pinchBottom: d.pinchBottom,
    pinchBottomSpec: d.pinchBottomSpec.trim() || null,
    gussetSpec: d.gussetSpec.trim() || null,
    stitchingTop: d.stitchingTop.trim() || null,
    stitchingBottom: d.stitchingBottom.trim() || null,
    costMethod: (d.costMethod || null) as
      | 'PER_BAG'
      | 'PER_KG'
      | 'CONVERSION_PLUS_RM'
      | 'JOBWORK'
      | 'EX_WORKS'
      | 'FOR_DELIVERY'
      | null,
    poTolerancePct: Number(d.poTolerancePct) || 10,
    poRefBatch: d.poRefBatch.trim() || null,
    wipPntKg: Math.max(0, Number(d.wipPntKg) || 0),
    wipMetPetKg: Math.max(0, Number(d.wipMetPetKg) || 0),
    wipLamMtr: Math.max(0, Number(d.wipLamMtr) || 0),
    wipCsPcs: Math.max(0, Math.round(Number(d.wipCsPcs) || 0)),
    wipPbPcs: Math.max(0, Math.round(Number(d.wipPbPcs) || 0)),
    ...(canViewRates
      ? {
          freightCost: numOrNull(d.freightCost),
          overheadCost: numOrNull(d.overheadCost),
          discountPct: numOrNull(d.discountPct),
        }
      : {}),
  };
}

export function boppBagDraftToAttributes(
  d: BoppBagDraft,
  customers: BoppCustomerOption[],
  fabrics: BoppUnlamFabricOption[],
  defineCode?: string
): Record<string, string | number> {
  const partyName = customers.find((c) => c.id === d.partyId)?.name;
  const fabricName = fabrics.find((f) => f.id === d.unlamFabricItemId)?.displayName;
  const out: Record<string, string | number> = {
    bagSize: `${d.widthMm || d.fabWidthInch} x ${d.heightMm || d.fabHeightInch}`,
    bagWeightGms: Math.round((Number(d.bagWeightKg) || 0) * 1000),
  };
  if (defineCode) out.defineCode = defineCode;
  if (partyName) out.partyName = partyName;
  if (d.packSizeKg) out.packSizeKg = Number(d.packSizeKg);
  if (fabricName) out.linkedFabric = fabricName;
  if (d.filmType !== 'NONE') out.filmType = `${d.filmType} ${d.layer1Gsm}gsm`;
  if (d.lamColour) out.lamination = `${d.lamSizeMm || d.widthMm}mm ${d.lamGaugeGsm || d.adh2Gsm}g ${d.lamColour}`;
  if (d.nivadSpec.trim()) out.nivad = d.nivadSpec.trim();
  if (d.threadColor.trim()) out.thread = d.threadColor.trim();
  if (d.linerSize.trim()) out.ldpeLiner = `${d.linerSize.trim()} (${d.linerWeightGms}g)`;
  if (d.cylinderSpec.trim()) out.cylinder = d.cylinderSpec.trim();
  if (d.centreSeal) out.centreSeal = d.centreSealSpec.trim() || 'Yes';
  if (d.pinchBottom) out.pinchBottom = d.pinchBottomSpec.trim() || 'Yes';
  if (d.gussetSpec.trim() && d.gussetSpec !== 'None') out.gusset = d.gussetSpec.trim();
  if (d.stitchingTop.trim() || d.stitchingBottom.trim()) {
    out.stitching = `Top: ${d.stitchingTop || '—'} / Bot: ${d.stitchingBottom || '—'}`;
  }
  if (d.costMethod) out.costMethod = d.costMethod;
  out.poTolerancePct = Number(d.poTolerancePct) || 10;
  return out;
}

export function BoppBagSpecForm({
  draft,
  onChange,
  customers,
  fabrics,
  nivadSuggestions = [],
  threadSuggestions = [],
  linerSuggestions = [],
  canViewRates,
  showWipInputs = true,
  readyFgPcs,
}: {
  draft: BoppBagDraft;
  onChange: (next: BoppBagDraft) => void;
  customers: BoppCustomerOption[];
  fabrics: BoppUnlamFabricOption[];
  nivadSuggestions?: string[];
  threadSuggestions?: string[];
  linerSuggestions?: string[];
  canViewRates: boolean;
  showWipInputs?: boolean;
  readyFgPcs?: number;
}) {
  const patch = (p: Partial<BoppBagDraft>) => onChange({ ...draft, ...p });

  const customerSearchOpts = useMemo(
    () =>
      customers.map((c) => ({
        value: c.id,
        label: c.name,
        sublabel: [c.partyCode, c.city].filter(Boolean).join(' · '),
      })),
    [customers]
  );

  const fabricSearchOpts = useMemo(
    () =>
      fabrics.map((f) => ({
        value: f.id,
        label: f.displayName,
        sublabel: f.skuCode,
      })),
    [fabrics]
  );

  const liveMetrics = useMemo(
    () =>
      computeBagBomMetrics({
        widthMm: Number(draft.widthMm) || 0,
        heightMm: Number(draft.heightMm) || 0,
        coil: Math.max(1, Number(draft.coil) || 1),
        layer1Gsm: Number(draft.layer1Gsm) || 0,
        inkGsm: Number(draft.inkGsm) || 0,
        adh1Gsm: Number(draft.adh1Gsm) || 0,
        layer2Gsm: Number(draft.layer2Gsm) || 0,
        adh2Gsm: Number(draft.adh2Gsm) || 0,
        layer3Gsm: Number(draft.layer3Gsm) || 0,
        fabWidthInch: Number(draft.fabWidthInch) || 0,
        fabHeightInch: Number(draft.fabHeightInch) || 0,
        fabDenier: Number(draft.fabDenier) || 0,
        fabMesh: Number(draft.fabMesh) || 0,
      }),
    [draft]
  );

  const wipPrintNos = liveMetrics.ptdGm > 0 ? Math.round(((Number(draft.wipPntKg) || 0) * 1000) / liveMetrics.ptdGm) : 0;
  const wipMetNos = liveMetrics.metGm > 0 ? Math.round(((Number(draft.wipMetPetKg) || 0) * 1000) / liveMetrics.metGm) : 0;
  const wipLamNos = (Number(draft.heightMm) || 0) > 0 ? Math.round(((Number(draft.wipLamMtr) || 0) * 1000) / (Number(draft.heightMm) || 1)) : 0;
  const totalWipNos = wipPrintNos + wipMetNos + wipLamNos + (Number(draft.wipCsPcs) || 0) + (Number(draft.wipPbPcs) || 0) + (readyFgPcs ?? 0);

  function handleSelectFabric(fabId: string) {
    const f = fabrics.find((x) => x.id === fabId);
    if (!f) {
      patch({ unlamFabricItemId: fabId });
      return;
    }
    const a = f.attributes ?? {};
    patch({
      unlamFabricItemId: fabId,
      ...(a.widthInch != null ? { fabWidthInch: String(a.widthInch) } : {}),
      ...(a.styleColor ? { fabColor: String(a.styleColor) } : {}),
      ...(a.denier ? { fabDenier: String(a.denier) } : {}),
      fabSpecNote: f.displayName,
    });
  }

  return (
    <div className="space-y-3.5 text-xs">
      {/* 1) Party, 2) Brand/Buyer Ref, 3) SKU Pack Size (5,10,20,26,30,50) + PO Tolerance */}
      <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
          <span className="font-bold text-slate-900">Party, Pack Size (SKU) &amp; PO Tolerance</span>
          <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full">
            BOPP Bags Master Spec
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-2">
            <ErpField label="Party (Customer)">
              <ErpSearchSelect
                options={customerSearchOpts}
                value={draft.partyId}
                onChange={(val) => patch({ partyId: val })}
                placeholder="Select Customer / Party..."
              />
            </ErpField>
          </div>
          <ErpField label="Brand Tab Group">
            <ErpSelect
              value={draft.brandGroup}
              onChange={(e) => patch({ brandGroup: e.target.value as BoppBagDraft['brandGroup'] })}
            >
              <option value="FORTUNE">FORTUNE</option>
              <option value="KB">KB</option>
              <option value="DAAWAT">DAAWAT</option>
              <option value="MISC">MISC</option>
              <option value="GENERAL">GENERAL</option>
            </ErpSelect>
          </ErpField>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-700">
              SKU Capacity / Pack Size (KG): <b className="text-indigo-700">5, 10, 20, 26, 30, 50</b>
            </span>
            <div className="flex flex-wrap gap-1">
              {BOPP_SKU_PACK_SIZES.map((sz) => {
                const active = Number(draft.packSizeKg) === sz;
                return (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => patch({ packSizeKg: String(sz) })}
                    className={`px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-indigo-50'
                    }`}
                  >
                    {sz} KG
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <ErpField label="Pack KG">
              <ErpInput
                type="number"
                step="0.5"
                min={0}
                value={draft.packSizeKg}
                onChange={(e) => patch({ packSizeKg: e.target.value })}
                placeholder="26"
              />
            </ErpField>
            <ErpField label="Bag Weight (Kg)">
              <ErpInput
                type="number"
                step="0.001"
                min={0}
                value={draft.bagWeightKg}
                onChange={(e) => patch({ bagWeightKg: e.target.value })}
              />
            </ErpField>
            <ErpField label="Buyer Code">
              <ErpInput
                value={draft.buyerItemCode}
                onChange={(e) => patch({ buyerItemCode: e.target.value })}
                placeholder="Customer code"
              />
            </ErpField>
            <ErpField label="PO Tolerance (±%)">
              <ErpInput
                type="number"
                step="1"
                min={0}
                max={100}
                value={draft.poTolerancePct}
                onChange={(e) => patch({ poTolerancePct: e.target.value })}
              />
            </ErpField>
            <ErpField label="PO Ref / Dated Batch">
              <ErpInput
                value={draft.poRefBatch}
                onChange={(e) => patch({ poRefBatch: e.target.value })}
                placeholder="PO Batch / Date"
              />
            </ErpField>
          </div>
        </div>
      </div>

      {/* 4) Fabric -> Detailed -> Linked */}
      <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 space-y-2.5">
        <div className="font-bold text-slate-900 border-b border-slate-100 pb-1.5">
          Fabric → Detailed &amp; Linked (Unlam Fabric)
        </div>
        <ErpField label="Linked Unlaminated Fabric SKU">
          <ErpSearchSelect
            options={fabricSearchOpts}
            value={draft.unlamFabricItemId}
            onChange={handleSelectFabric}
            placeholder="Link Unlaminated Fabric roll from Store..."
          />
        </ErpField>
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
          <ErpField label="Width (in)">
            <ErpInput type="number" step="0.1" value={draft.fabWidthInch} onChange={(e) => patch({ fabWidthInch: e.target.value })} />
          </ErpField>
          <ErpField label="Height (in)">
            <ErpInput type="number" step="0.1" value={draft.fabHeightInch} onChange={(e) => patch({ fabHeightInch: e.target.value })} />
          </ErpField>
          <ErpField label="Denier">
            <ErpInput type="number" step="1" value={draft.fabDenier} onChange={(e) => patch({ fabDenier: e.target.value })} />
          </ErpField>
          <ErpField label="Mesh">
            <ErpInput type="number" step="1" value={draft.fabMesh} onChange={(e) => patch({ fabMesh: e.target.value })} />
          </ErpField>
          <ErpField label="Fabric Colour">
            <ErpInput value={draft.fabColor} onChange={(e) => patch({ fabColor: e.target.value })} placeholder="MILKY" />
          </ErpField>
          <ErpField label="Detail Note">
            <ErpInput value={draft.fabSpecNote} onChange={(e) => patch({ fabSpecNote: e.target.value })} placeholder="Tubular / Flat" />
          </ErpField>
        </div>
      </div>

      {/* 5) Film -> Detailed -> GSM - Size -> Height  &  6) Lamination -> Detailed -> Size -> Gauge -> Colour */}
      <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
          <span className="font-bold text-slate-900">Film &amp; Lamination Detailed Specs</span>
          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-lg">
            <Sparkles className="w-3 h-3" /> PTD {liveMetrics.ptdGm}g · MET {liveMetrics.metGm}g · LAM {liveMetrics.lamGm}g · Fab {liveMetrics.fabMtrPerBag}m/bag
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <ErpField label="Film Type">
            <ErpSelect value={draft.filmType} onChange={(e) => patch({ filmType: e.target.value as BoppBagDraft['filmType'] })}>
              <option value="MATT">MATT BOPP</option>
              <option value="GLOSSY">GLOSSY BOPP</option>
              <option value="WINDOW">WINDOW BOPP</option>
              <option value="PET">PET FILM</option>
              <option value="NONE">NONE</option>
            </ErpSelect>
          </ErpField>
          <ErpField label="Film GSM (L1)">
            <ErpInput type="number" step="0.05" value={draft.layer1Gsm} onChange={(e) => patch({ layer1Gsm: e.target.value })} />
          </ErpField>
          <ErpField label="Film Size (Width mm)">
            <ErpInput type="number" step="1" value={draft.widthMm} onChange={(e) => patch({ widthMm: e.target.value })} />
          </ErpField>
          <ErpField label="Bag Height (mm)">
            <ErpInput type="number" step="1" value={draft.heightMm} onChange={(e) => patch({ heightMm: e.target.value })} />
          </ErpField>
          <ErpField label="Coil">
            <ErpInput type="number" min={1} step="1" value={draft.coil} onChange={(e) => patch({ coil: e.target.value })} />
          </ErpField>
          <ErpField label="Ink GSM">
            <ErpInput type="number" step="0.1" value={draft.inkGsm} onChange={(e) => patch({ inkGsm: e.target.value })} />
          </ErpField>
          <ErpField label="2nd Layer (Metal/Window)">
            <ErpSelect value={draft.metalType} onChange={(e) => patch({ metalType: e.target.value as BoppBagDraft['metalType'] })}>
              <option value="NONE">Single Layer</option>
              <option value="M">Metalized (M)</option>
              <option value="PET">PET / MPET</option>
              <option value="W">Window (W)</option>
            </ErpSelect>
          </ErpField>
          <ErpField label="2nd Film GSM (L2)">
            <ErpInput type="number" step="0.1" value={draft.layer2Gsm} onChange={(e) => patch({ layer2Gsm: e.target.value })} />
          </ErpField>
          <ErpField label="Layer 3 GSM">
            <ErpInput type="number" step="0.1" value={draft.layer3Gsm} onChange={(e) => patch({ layer3Gsm: e.target.value })} />
          </ErpField>
          <ErpField label="Adh-1 GSM">
            <ErpInput type="number" step="0.1" value={draft.adh1Gsm} onChange={(e) => patch({ adh1Gsm: e.target.value })} />
          </ErpField>
        </div>

        <div className="pt-2 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-2">
          <ErpField label="Lam Size (mm)">
            <ErpInput type="number" step="1" value={draft.lamSizeMm} onChange={(e) => patch({ lamSizeMm: e.target.value })} placeholder="500" />
          </ErpField>
          <ErpField label="Lam Gauge / Coating GSM">
            <ErpInput type="number" step="0.5" value={draft.lamGaugeGsm} onChange={(e) => patch({ lamGaugeGsm: e.target.value })} placeholder="18" />
          </ErpField>
          <ErpField label="Adh-2 / Extrusion GSM">
            <ErpInput type="number" step="0.5" value={draft.adh2Gsm} onChange={(e) => patch({ adh2Gsm: e.target.value })} placeholder="15" />
          </ErpField>
          <ErpField label="Lam Colour">
            <ErpInput value={draft.lamColour} onChange={(e) => patch({ lamColour: e.target.value })} placeholder="Natural / Milky / Clear" />
          </ErpField>
        </div>
      </div>

      {/* 7) Nivad, 8) Thread, 9) LDPE Liner, 10) Cylinder - Detailed */}
      <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 space-y-2.5">
        <div className="font-bold text-slate-900 border-b border-slate-100 pb-1.5">
          Nivad, Thread, LDPE Liner &amp; Cylinder
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <ErpField label="Nivad">
            <ErpInput
              list="jps-bopp-nivad-list"
              value={draft.nivadSpec}
              onChange={(e) => patch({ nivadSpec: e.target.value })}
              placeholder="e.g. Orange 20mm"
            />
            <datalist id="jps-bopp-nivad-list">
              {nivadSuggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </ErpField>
          <ErpField label="Thread">
            <ErpInput
              list="jps-bopp-thread-list"
              value={draft.threadColor}
              onChange={(e) => patch({ threadColor: e.target.value })}
              placeholder="e.g. White PP / Red"
            />
            <datalist id="jps-bopp-thread-list">
              {threadSuggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </ErpField>
          <ErpField label="LDPE Liner Size / Gauge">
            <ErpInput
              list="jps-bopp-liner-list"
              value={draft.linerSize}
              onChange={(e) => patch({ linerSize: e.target.value })}
              placeholder="e.g. 19x33 LD 150G"
            />
            <datalist id="jps-bopp-liner-list">
              {linerSuggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </ErpField>
          <ErpField label="LDPE Liner Wt (gms)">
            <ErpInput
              type="number"
              step="0.5"
              min={0}
              value={draft.linerWeightGms}
              onChange={(e) => patch({ linerWeightGms: e.target.value })}
            />
          </ErpField>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-1">
          <div className="sm:col-span-2">
            <ErpField label="Cylinder — Detailed Spec">
              <ErpInput
                value={draft.cylinderSpec}
                onChange={(e) => patch({ cylinderSpec: e.target.value })}
                placeholder="e.g. 810mm Circum x 510mm Width · Engraved"
              />
            </ErpField>
          </div>
          <ErpField label="No. of Cylinders">
            <ErpInput
              type="number"
              min={0}
              max={20}
              value={draft.cylinderCount}
              onChange={(e) => patch({ cylinderCount: e.target.value })}
            />
          </ErpField>
          <ErpField label="Cylinder Status">
            <ErpSelect
              value={draft.cylinderStatus}
              onChange={(e) => patch({ cylinderStatus: e.target.value as BoppBagDraft['cylinderStatus'] })}
            >
              <option value="READY">READY</option>
              <option value="PENDING">PENDING</option>
              <option value="NEW_ENGRAVING">NEW ENGRAVING</option>
              <option value="CORRECTION">CORRECTION</option>
            </ErpSelect>
          </ErpField>
        </div>
      </div>

      {/* 11) Centre Seal, 12) Pinch Bottom, 13) Gusset, 14) Stitching Top/Bottom */}
      <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 space-y-2.5">
        <div className="font-bold text-slate-900 border-b border-slate-100 pb-1.5">
          Centre Seal, Pinch Bottom, Gusset &amp; Stitching
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex items-end gap-2">
            <label className="flex items-center gap-1.5 h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer shrink-0 font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={draft.centreSeal}
                onChange={(e) => patch({ centreSeal: e.target.checked })}
                className="rounded accent-indigo-600"
              />
              Centre Seal (Back Seam)
            </label>
            <div className="flex-1">
              <ErpInput
                value={draft.centreSealSpec}
                onChange={(e) => patch({ centreSealSpec: e.target.value })}
                placeholder="Overlap / Fin / Back Seam mm"
                disabled={!draft.centreSeal}
              />
            </div>
          </div>

          <div className="flex items-end gap-2">
            <label className="flex items-center gap-1.5 h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer shrink-0 font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={draft.pinchBottom}
                onChange={(e) => patch({ pinchBottom: e.target.checked })}
                className="rounded accent-indigo-600"
              />
              Pinch Bottom
            </label>
            <div className="flex-1">
              <ErpInput
                value={draft.pinchBottomSpec}
                onChange={(e) => patch({ pinchBottomSpec: e.target.value })}
                placeholder="Hot-Melt / Step-Cut fold spec"
                disabled={!draft.pinchBottom}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <ErpField label="Gusset">
            <ErpInput
              list="jps-bopp-gusset-list"
              value={draft.gussetSpec}
              onChange={(e) => patch({ gussetSpec: e.target.value })}
              placeholder="e.g. Side Gusset 90mm / None"
            />
            <datalist id="jps-bopp-gusset-list">
              <option value="None" />
              <option value="Side Gusset 80mm" />
              <option value="Side Gusset 100mm" />
              <option value="M-Gusset" />
              <option value="K-Gusset" />
            </datalist>
          </ErpField>
          <ErpField label="Stitching → TOP">
            <ErpInput
              list="jps-bopp-stitch-top"
              value={draft.stitchingTop}
              onChange={(e) => patch({ stitchingTop: e.target.value })}
              placeholder="Open / Hemmed / EZ-Open / Handle"
            />
            <datalist id="jps-bopp-stitch-top">
              <option value="Open / Plain Cut" />
              <option value="Hemmed Top" />
              <option value="D-Cut Handle" />
              <option value="Loop Handle + Stitch" />
              <option value="Single Fold Stitch (Mouth Open)" />
            </datalist>
          </ErpField>
          <ErpField label="Stitching → Bottom">
            <ErpInput
              list="jps-bopp-stitch-bot"
              value={draft.stitchingBottom}
              onChange={(e) => patch({ stitchingBottom: e.target.value })}
              placeholder="Single / Double Fold / Pinch"
            />
            <datalist id="jps-bopp-stitch-bot">
              <option value="Single Fold + Stitch" />
              <option value="Single Fold + Double Stitch" />
              <option value="Double Fold + Double Stitch" />
              <option value="Pinch Bottom (Hot Melt)" />
            </datalist>
          </ErpField>
        </div>
      </div>

      {/* 15) Freight, 16) Over Head, 17) Discount, 18) Cost Method */}
      <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 space-y-2.5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
          <span className="font-bold text-slate-900">Commercial Costing &amp; Cost Method</span>
          {!canViewRates && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
              <Lock className="w-3 h-3" /> Freight / Overhead / Discount Restricted
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {canViewRates && (
            <>
              <ErpField label="Freight (₹)">
                <ErpInput
                  type="number"
                  step="0.01"
                  min={0}
                  value={draft.freightCost}
                  onChange={(e) => patch({ freightCost: e.target.value })}
                  placeholder="0.00"
                />
              </ErpField>
              <ErpField label="Over Head (₹)">
                <ErpInput
                  type="number"
                  step="0.01"
                  min={0}
                  value={draft.overheadCost}
                  onChange={(e) => patch({ overheadCost: e.target.value })}
                  placeholder="0.00"
                />
              </ErpField>
              <ErpField label="Discount (%)">
                <ErpInput
                  type="number"
                  step="0.1"
                  min={0}
                  max={100}
                  value={draft.discountPct}
                  onChange={(e) => patch({ discountPct: e.target.value })}
                  placeholder="0"
                />
              </ErpField>
            </>
          )}
          <div className={canViewRates ? '' : 'col-span-full sm:col-span-2'}>
            <ErpField label="Cost Method">
              <ErpSelect value={draft.costMethod} onChange={(e) => patch({ costMethod: e.target.value })}>
                {BOPP_COST_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </ErpSelect>
            </ErpField>
          </div>
        </div>
      </div>

      {/* Bottom Total WIP - (Result) matching handwritten floor stages */}
      {showWipInputs && (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1.5">
            <span className="font-bold text-slate-900">
              Total WIP — (Result) Floor Stages &amp; Packaging Ready
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 font-bold text-[11px]">
              Total WIP + Ready: {totalWipNos.toLocaleString('en-IN')} PCS
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
            <ErpField label="Printed Film kg (Slitting Feed)" hint={`${wipPrintNos.toLocaleString()} pcs`}>
              <ErpInput type="number" step="0.01" min={0} value={draft.wipPntKg} onChange={(e) => patch({ wipPntKg: e.target.value })} className="!bg-white" />
            </ErpField>
            <ErpField label="Metalized 2-Layer kg" hint={`${wipMetNos.toLocaleString()} pcs`}>
              <ErpInput type="number" step="0.01" min={0} value={draft.wipMetPetKg} onChange={(e) => patch({ wipMetPetKg: e.target.value })} className="!bg-white" />
            </ErpField>
            <ErpField label="Laminated Film mtr" hint={`${wipLamNos.toLocaleString()} pcs`}>
              <ErpInput type="number" step="0.1" min={0} value={draft.wipLamMtr} onChange={(e) => patch({ wipLamMtr: e.target.value })} className="!bg-white" />
            </ErpField>
            <ErpField label="Centre Seal (CS PCS)">
              <ErpInput type="number" step="1" min={0} value={draft.wipCsPcs} onChange={(e) => patch({ wipCsPcs: e.target.value })} className="!bg-white" />
            </ErpField>
            <ErpField label="Pinch Bottom (PB PCS)">
              <ErpInput type="number" step="1" min={0} value={draft.wipPbPcs} onChange={(e) => patch({ wipPbPcs: e.target.value })} className="!bg-white" />
            </ErpField>
            <ErpField label="Packaging & Ready">
              <ErpInput value={readyFgPcs != null ? `${readyFgPcs.toLocaleString()} PCS` : 'From Store Bales'} disabled />
            </ErpField>
          </div>
        </div>
      )}
    </div>
  );
}
