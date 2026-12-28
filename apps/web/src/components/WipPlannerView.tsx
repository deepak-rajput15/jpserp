import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Factory,
  Film,
  Layers,
  Lock,
  PackageCheck,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  hasPermission,
  type BagBomComputedMetrics,
  type BagRmCapResult,
  type BagWipCascadeResult,
  type FabricConsolidateComputed,
  type WipFgChainPair,
} from '@jps/shared';
import { apiFetch, type SessionUser } from '../lib/api';
import {
  ErpBanner,
  ErpField,
  ErpFormModal,
  ErpFormSection,
  ErpInput,
  ErpSearchSelect,
  ErpSelect,
} from './erp/ErpFormKit';
import {
  ERP_STICKY_THEAD_CLS,
  ERP_THEAD_TR_CLS,
  ErpExcelButton,
  ErpTableCard,
  usePagination,
} from './erp/ErpTableKit';
import { downloadExcelWorkbook, getExportDateStamp } from '../lib/excelExport';
import {
  BoppBagSpecForm,
  boppBagDraftFromSpec,
  boppBagDraftToPayload,
  createDefaultBoppBagDraft,
  type BoppBagDraft,
  type BoppCustomerOption,
  type BoppUnlamFabricOption,
} from './erp/BoppBagSpecForm';

type WipTab = 'flow' | 'new_wip' | 'fabric' | 'bopp_summary' | 'bopp_schedule';

interface ChainOverviewItem extends WipFgChainPair {
  wipStats: { skuCount: number; stockUnits: number; netKg: number; mtr: number; nos: number };
  fgStats: {
    skuCount: number;
    stockUnits: number;
    netKg: number;
    readyPcs: number;
    orderBalPcs: number;
    wipPlusReadyPcs: number;
    pendingProducePcs: number;
  };
}

interface SecondaryKeyOverview {
  keyNumber: number;
  code: string;
  label: string;
  group: 'WIP, FG' | 'FG';
  note: string;
  skuCount: number;
  stockUnits: number;
  netKg: number;
  mtr: number;
  nos: number;
}

interface RmPoolsSummary {
  totalFilmKg: number;
  totalUnlamFabricMtr: number;
  totalGranulesKg: number;
  totalPaperKg: number;
  granulesByPolymer: Record<string, number>;
  granuleNeedTotals: {
    kgMake: number;
    granuleKg: number;
    modKg: number;
    ahKg: number;
    bpKg: number;
    tptKg: number;
    elastoKg: number;
    storeStockKg: number;
    deficitKg: number;
  };
}

interface OverviewPayload {
  kpis: {
    totalBomSpecs: number;
    activeOrderRows: number;
    totalAutoOrderPcs: number;
    totalOrderBalPcs: number;
    totalWipAndReadyPcs: number;
    totalMakePetKg: number;
    totalMakeMpetKg: number;
    totalMakeFabMtr: number;
    totalFabricToMakeMtr: number;
    manualOverrideBagCount: number;
    manualOverrideFabCount: number;
  };
  chains: ChainOverviewItem[];
  secondaryKeys: SecondaryKeyOverview[];
  rmPools: RmPoolsSummary;
}

interface WipMatrixRow {
  itemId: string;
  skuCode: string;
  displayName: string;
  categoryCode: string;
  categoryName: string;
  brandGroup: string;
  serialNo: number | null;
  partyId: string | null;
  partyName: string | null;
  buyerItemCode: string | null;
  packSizeKg: number | null;
  bagWeightKg: number;
  unlamFabricItemId: string | null;
  unlamFabricName: string | null;
  unlamFabricSku: string | null;
  poNumbers: string[];
  bom: {
    widthMm: number;
    heightMm: number;
    coil: number;
    filmType: string;
    metalType: string;
    layer1Gsm: number;
    inkGsm: number;
    adh1Gsm: number;
    layer2Gsm: number;
    adh2Gsm: number;
    layer3Gsm: number;
    lamSizeMm: number | null;
    lamGaugeGsm: number | null;
    lamColour: string | null;
    fabWidthInch: number;
    fabHeightInch: number;
    fabDenier: number;
    fabMesh: number;
    fabColor: string | null;
    fabSpecNote: string | null;
    nivadSpec: string | null;
    threadColor: string | null;
    pattaColor: string | null;
    linerSize: string | null;
    linerWeightGms: number;
    cylinderSpec: string | null;
    cylinderCount: number;
    cylinderStatus: string;
    centreSeal: boolean;
    centreSealSpec: string | null;
    pinchBottom: boolean;
    pinchBottomSpec: string | null;
    gussetSpec: string | null;
    stitchingTop: string | null;
    stitchingBottom: string | null;
    freightCost: number | null;
    overheadCost: number | null;
    discountPct: number | null;
    costMethod: string | null;
    poTolerancePct: number;
    poRefBatch: string | null;
  };
  wipRaw: {
    wipPntKg: number;
    wipMetPetKg: number;
    wipLamMtr: number;
    wipCsPcs: number;
    wipPbPcs: number;
    readyFgPcs: number;
  };
  override: {
    isManualOverride: boolean;
    manualOrderPcs: number | null;
    extraBufferPcs: number;
    overrideReason: string | null;
    autoOrderSnapshotPcs: number;
    overrideByName: string | null;
    overrideByCode: string | null;
    overrideAt: string | null;
  };
  cascade: BagWipCascadeResult & { metrics?: BagBomComputedMetrics };
  rmCap: BagRmCapResult;
}

interface OrdersMatrixResponse {
  totalMatched: number;
  totals: {
    autoOrderBalPcs: number;
    effectiveTargetPcs: number;
    totalWipAndReadyNos: number;
    readyFgPcs: number;
    wipPntKg: number;
    wipMetPetKg: number;
    wipLamMtr: number;
    makePetKg: number;
    makeMpetKg: number;
    makeFabMtr: number;
    makePrintMtr: number;
  };
  rmPools: RmPoolsSummary;
  rows: WipMatrixRow[];
}

interface FabricConsolidateRow {
  itemId: string;
  skuCode: string;
  displayName: string;
  serialNo: number | null;
  keyBadge: string | null;
  partyLabel: string | null;
  planningMode: string;
  status: string;
  personName: string | null;
  remark: string | null;
  widthInch: number;
  polymer: string;
  qlty: number;
  color: string;
  form: string;
  presentGrossKg: number;
  presentCoreKg: number;
  presentNetKg: number;
  presentMtr: number;
  orderReqMtr: number;
  excelRefManualMtr: number | null;
  excelRefExtraMtr: number | null;
  override: {
    isManualOverride: boolean;
    manualReqMtr: number | null;
    extraBufferMtr: number;
    overrideReason: string | null;
    autoOrderSnapshotMtr: number;
    overrideByName: string | null;
    overrideByCode: string | null;
    overrideAt: string | null;
  };
  runLooms: number;
  loomCapacityMtrPerDay: number;
  recipe: {
    pctGranule: number;
    pctMod: number;
    pctAh: number;
    pctBp: number;
    pctTpt: number;
    pctElasto: number;
  };
  computed: FabricConsolidateComputed;
  rmCap: {
    weavableMtr: number;
    maxAllowedTotalMtr: number;
  };
}

interface FabricConsolidateResponse {
  totalMatched: number;
  summary: {
    presentNetKg: number;
    presentMtr: number;
    orderReqMtr: number;
    effectiveReqMtr: number;
    toMakeMtr: number;
    excessMtr: number;
    kgMake: number;
    runLooms: number;
  };
  granuleSummary: RmPoolsSummary['granuleNeedTotals'];
  granulesByPolymer: Record<string, number>;
  rows: FabricConsolidateRow[];
}

interface BoppSummaryRow {
  filmType: string;
  widthMm: number;
  micron: number;
  kbKg: number;
  fortuneKg: number;
  daawatKg: number;
  miscKg: number;
  generalKg: number;
  totalRequiredKg: number;
  storeStockKg: number;
  deficitKg: number;
}

interface BoppScheduleEntry {
  id: string;
  serialNo: number;
  orderDate: string | null;
  bagItemId: string | null;
  bagItem: { id: string; skuCode: string; displayName: string } | null;
  jobName: string;
  marketingRemark: string | null;
  filmSizeMm: number;
  circumMm: number;
  filmSpec: string;
  numBags: number;
  extraThanOrder: number;
  bufferPercent: number;
  cylReady: boolean;
  pressureOk: boolean;
  inkType: string;
  priority: number;
  postProcessStage: string | null;
  readyStatus: string | null;
  metrics: {
    mtr: number;
    mtrWithBuffer: number;
    gramPerBag: number;
    kgs: number;
    timeMinutes: number;
    rotoHours: number;
    fabLamHours: number;
  };
  schedule: {
    rotoStartAt: string;
    rotoFinishAt: string;
    fabLamStartAt: string;
    fabLamFinishAt: string;
  };
}

interface ItemOptionRow {
  id: string;
  skuCode: string;
  displayName: string;
  category: { code: string; name: string };
}

function fmt(val: number | string | null | undefined, dec = 0): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
}

function fmtTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function ManualOverrideBadge({
  byName,
  at,
  reason,
}: {
  byName?: string | null;
  at?: string | null;
  reason?: string | null;
}) {
  const titleParts = [
    byName ? `By: ${byName}` : null,
    at ? `At: ${fmtTimeShort(at)}` : null,
    reason ? `Reason: ${reason}` : null,
  ].filter(Boolean);
  return (
    <span
      title={titleParts.join(' · ') || 'Manual quantity override active'}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-[10px] font-bold uppercase tracking-wide text-amber-900"
    >
      <ShieldAlert className="w-3 h-3 text-amber-700" />
      MANUAL OVERRIDE
    </span>
  );
}

export function WipPlannerView({
  user,
  onNavigate,
}: {
  user: SessionUser;
  onNavigate?: (
    tab: 'inventory' | 'production' | 'dispatch' | 'customerOrders' | 'masters',
    catCode?: string
  ) => void;
}) {
  const canWrite =
    hasPermission(user, 'PRODUCTION_CREATE') ||
    hasPermission(user, 'BAG_CONVERT') ||
    hasPermission(user, 'PRODUCTION_VERIFY');

  const [tab, setTab] = useState<WipTab>('flow');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [matrixData, setMatrixData] = useState<OrdersMatrixResponse | null>(null);
  const [fabricData, setFabricData] = useState<FabricConsolidateResponse | null>(null);
  const [boppSummary, setBoppSummary] = useState<{
    rows: BoppSummaryRow[];
    totals: { totalRequiredKg: number; storeStockKg: number; deficitKg: number };
  } | null>(null);
  const [scheduleData, setScheduleData] = useState<{
    entries: BoppScheduleEntry[];
    summary: {
      jobCount: number;
      totalBags: number;
      totalMtrWithBuffer: number;
      totalKg: number;
      totalMinutes: number;
      totalHours: number;
      totalDays: number;
    };
  } | null>(null);

  // Master dropdown options for BOM linking / BOPP jobs
  const [unlamOptions, setUnlamOptions] = useState<BoppUnlamFabricOption[]>([]);
  const [fgBagOptions, setFgBagOptions] = useState<ItemOptionRow[]>([]);
  const [customerOptionsList, setCustomerOptionsList] = useState<BoppCustomerOption[]>([]);
  const [nivadSuggestions, setNivadSuggestions] = useState<string[]>([]);
  const [threadSuggestions, setThreadSuggestions] = useState<string[]>([]);
  const [linerSuggestions, setLinerSuggestions] = useState<string[]>([]);

  // Filters: NEW WIP
  const [wipBrand, setWipBrand] = useState<string>('ALL');
  const [wipCategory, setWipCategory] = useState<string>('ALL');
  const [wipFilterMode, setWipFilterMode] = useState<
    'ACTIVE_ORDERS' | 'TO_DO' | 'WITH_STOCK' | 'MANUAL_OVERRIDES' | 'ALL'
  >('ACTIVE_ORDERS');
  const [wipSearch, setWipSearch] = useState('');

  // Filters: FABRIC CONSOLIDATE
  const [fabFilterMode, setFabFilterMode] = useState<
    'ALL' | 'DEFICIT' | 'ACTIVE_DEMAND' | 'WITH_STOCK' | 'MANUAL_OVERRIDES' | 'RUNNING_LOOMS'
  >('ACTIVE_DEMAND');
  const [fabPlanMode, setFabPlanMode] = useState<'ALL' | 'PROGRAMMED' | 'MANUAL'>('ALL');
  const [fabSearch, setFabSearch] = useState('');

  // Filters: BOPP SUMMARY / SCHEDULE
  const [boppSearch, setBoppSearch] = useState('');
  const [schedSearch, setSchedSearch] = useState('');

  // Modals State
  const [overrideRow, setOverrideRow] = useState<WipMatrixRow | null>(null);
  const [ovManualPcs, setOvManualPcs] = useState('');
  const [ovExtraPcs, setOvExtraPcs] = useState('0');
  const [ovReason, setOvReason] = useState('');
  const [ovError, setOvError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [stageRow, setStageRow] = useState<WipMatrixRow | null>(null);
  const [stPntKg, setStPntKg] = useState('0');
  const [stMetKg, setStMetKg] = useState('0');
  const [stLamMtr, setStLamMtr] = useState('0');
  const [stCsPcs, setStCsPcs] = useState('0');
  const [stPbPcs, setStPbPcs] = useState('0');
  const [stRemarks, setStRemarks] = useState('');
  const [stageError, setStageError] = useState<string | null>(null);

  const [bomModalOpen, setBomModalOpen] = useState(false);
  const [bomItemId, setBomItemId] = useState('');
  const [bomDraft, setBomDraft] = useState<BoppBagDraft>(() => createDefaultBoppBagDraft());
  const [bomError, setBomError] = useState<string | null>(null);

  const [fabPlanRow, setFabPlanRow] = useState<FabricConsolidateRow | null>(null);
  const [fpManualMtr, setFpManualMtr] = useState('');
  const [fpExtraMtr, setFpExtraMtr] = useState('0');
  const [fpReason, setFpReason] = useState('');
  const [fpRunLooms, setFpRunLooms] = useState('0');
  const [fpCapPerDay, setFpCapPerDay] = useState('2000');
  const [fpPlanMode, setFpPlanMode] = useState<'PROGRAMMED' | 'MANUAL'>('PROGRAMMED');
  const [fpPerson, setFpPerson] = useState('');
  const [fpRemark, setFpRemark] = useState('');
  const [fpPctGranule, setFpPctGranule] = useState('90');
  const [fpPctMod, setFpPctMod] = useState('2');
  const [fpPctAh, setFpPctAh] = useState('2');
  const [fpPctBp, setFpPctBp] = useState('4');
  const [fpPctTpt, setFpPctTpt] = useState('2');
  const [fpPctElasto, setFpPctElasto] = useState('0');
  const [fpError, setFpError] = useState<string | null>(null);

  const [addSchedOpen, setAddSchedOpen] = useState(false);
  const [scBagItemId, setScBagItemId] = useState('');
  const [scJobName, setScJobName] = useState('');
  const [scRemark, setScRemark] = useState('');
  const [scFilmSize, setScFilmSize] = useState('900');
  const [scCircum, setScCircum] = useState('780');
  const [scFilmSpec, setScFilmSpec] = useState('15 MATT');
  const [scBags, setScBags] = useState('10000');
  const [scPriority, setScPriority] = useState('10');
  const [scInkType, setScInkType] = useState('EXT');
  const [scError, setScError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    const res = await apiFetch<OverviewPayload>('/api/v1/wip/overview');
    setOverview(res);
  }, []);

  const loadMatrix = useCallback(async () => {
    const params = new URLSearchParams({
      brandGroup: wipBrand,
      fgCategoryCode: wipCategory,
      filterMode: wipFilterMode,
      limit: '1500',
    });
    if (wipSearch.trim()) params.set('q', wipSearch.trim());
    const res = await apiFetch<OrdersMatrixResponse>(`/api/v1/wip/orders-matrix?${params.toString()}`);
    setMatrixData(res);
  }, [wipBrand, wipCategory, wipFilterMode, wipSearch]);

  const loadFabric = useCallback(async () => {
    const params = new URLSearchParams({
      filterMode: fabFilterMode,
      planningMode: fabPlanMode,
      limit: '1000',
    });
    if (fabSearch.trim()) params.set('q', fabSearch.trim());
    const res = await apiFetch<FabricConsolidateResponse>(
      `/api/v1/wip/fabric-consolidate?${params.toString()}`
    );
    setFabricData(res);
  }, [fabFilterMode, fabPlanMode, fabSearch]);

  const loadBoppSummary = useCallback(async () => {
    const res = await apiFetch<{
      rows: BoppSummaryRow[];
      totals: { totalRequiredKg: number; storeStockKg: number; deficitKg: number };
    }>('/api/v1/wip/bopp-summary');
    setBoppSummary(res);
  }, []);

  const loadSchedule = useCallback(async () => {
    const res = await apiFetch<{
      entries: BoppScheduleEntry[];
      summary: {
        jobCount: number;
        totalBags: number;
        totalMtrWithBuffer: number;
        totalKg: number;
        totalMinutes: number;
        totalHours: number;
        totalDays: number;
      };
    }>('/api/v1/wip/bopp-schedule');
    setScheduleData(res);
  }, []);

  const loadItemSelects = useCallback(async () => {
    try {
      const [ufRes, fgRes, custRes, rmRes] = await Promise.all([
        apiFetch<{ items: BoppUnlamFabricOption[] }>('/api/v1/items?categoryCode=UNLAM_FABRIC&limit=800'),
        apiFetch<{ items: ItemOptionRow[] }>('/api/v1/items?group=FG&limit=1000'),
        apiFetch<{ parties: BoppCustomerOption[] }>('/api/v1/parties?role=CUSTOMER').catch(() => ({ parties: [] })),
        apiFetch<{ items: Array<{ displayName: string; category: { code: string } }> }>('/api/v1/items?group=RM&limit=500').catch(() => ({ items: [] })),
      ]);
      setUnlamOptions(ufRes.items);
      setFgBagOptions(fgRes.items);
      setCustomerOptionsList(custRes.parties);
      setNivadSuggestions(rmRes.items.filter((x) => x.category.code === 'NIVAD').map((x) => x.displayName));
      setThreadSuggestions(rmRes.items.filter((x) => x.category.code === 'THREAD').map((x) => x.displayName));
      setLinerSuggestions(rmRes.items.filter((x) => x.category.code === 'LINER').map((x) => x.displayName));
    } catch {
      // Ignore if viewer has limited catalog access
    }
  }, []);

  async function refreshCurrentTab(showSpinner = true) {
    if (showSpinner) setLoading(true);
    try {
      await loadOverview();
      if (tab === 'new_wip') await loadMatrix();
      else if (tab === 'fabric') await loadFabric();
      else if (tab === 'bopp_summary') await loadBoppSummary();
      else if (tab === 'bopp_schedule') await loadSchedule();
    } catch (e) {
      setBanner({ type: 'err', text: (e as Error).message });
    } finally {
      if (showSpinner) setLoading(false);
    }
  }

  useEffect(() => {
    refreshCurrentTab(true);
  }, [tab]);

  useEffect(() => {
    if (tab === 'new_wip') {
      loadMatrix().catch((e) => setBanner({ type: 'err', text: (e as Error).message }));
    }
  }, [tab, loadMatrix]);

  useEffect(() => {
    if (tab === 'fabric') {
      loadFabric().catch((e) => setBanner({ type: 'err', text: (e as Error).message }));
    }
  }, [tab, loadFabric]);

  useEffect(() => {
    loadItemSelects();
  }, [loadItemSelects]);

  // Client pagination on loaded datasets
  const matrixPagination = usePagination(matrixData?.rows ?? [], 25);
  const fabricPagination = usePagination(fabricData?.rows ?? [], 25);

  const filteredBoppRows = useMemo(() => {
    const q = boppSearch.trim().toLowerCase();
    const list = boppSummary?.rows ?? [];
    if (!q) return list;
    return list.filter(
      (r) => r.filmType.toLowerCase().includes(q) || String(r.widthMm).includes(q)
    );
  }, [boppSummary, boppSearch]);
  const boppPagination = usePagination(filteredBoppRows, 25);

  const filteredScheduleRows = useMemo(() => {
    const q = schedSearch.trim().toLowerCase();
    const list = scheduleData?.entries ?? [];
    if (!q) return list;
    return list.filter(
      (e) =>
        e.jobName.toLowerCase().includes(q) ||
        e.filmSpec.toLowerCase().includes(q) ||
        (e.marketingRemark ?? '').toLowerCase().includes(q)
    );
  }, [scheduleData, schedSearch]);
  const schedPagination = usePagination(filteredScheduleRows, 25);

  // Modal Open Helpers
  function openOverrideModal(row: WipMatrixRow) {
    setOverrideRow(row);
    setOvManualPcs(
      row.override.isManualOverride && row.override.manualOrderPcs != null
        ? String(row.override.manualOrderPcs)
        : String(row.cascade.autoOrderBalPcs)
    );
    setOvExtraPcs(String(row.override.extraBufferPcs ?? 0));
    setOvReason(row.override.overrideReason ?? '');
    setOvError(null);
  }

  function openStageModal(row: WipMatrixRow) {
    setStageRow(row);
    setStPntKg(String(row.wipRaw.wipPntKg));
    setStMetKg(String(row.wipRaw.wipMetPetKg));
    setStLamMtr(String(row.wipRaw.wipLamMtr));
    setStCsPcs(String(row.wipRaw.wipCsPcs));
    setStPbPcs(String(row.wipRaw.wipPbPcs));
    setStRemarks('');
    setStageError(null);
  }

  function openBomModal(row?: WipMatrixRow) {
    if (row) {
      setBomItemId(row.itemId);
      setBomDraft(
        boppBagDraftFromSpec(
          {
            ...row.bom,
            brandGroup: row.brandGroup,
            partyId: row.partyId,
            buyerItemCode: row.buyerItemCode,
            packSizeKg: row.packSizeKg,
            bagWeightKg: row.bagWeightKg,
            unlamFabricItemId: row.unlamFabricItemId,
          },
          row.wipRaw
        )
      );
    } else {
      setBomItemId('');
      setBomDraft(createDefaultBoppBagDraft());
    }
    setBomError(null);
    setBomModalOpen(true);
  }

  function openFabricPlanModal(row: FabricConsolidateRow) {
    setFabPlanRow(row);
    setFpManualMtr(
      row.override.isManualOverride && row.override.manualReqMtr != null
        ? String(row.override.manualReqMtr)
        : String(Math.round(row.orderReqMtr))
    );
    setFpExtraMtr(String(row.override.extraBufferMtr ?? 0));
    setFpReason(row.override.overrideReason ?? '');
    setFpRunLooms(String(row.runLooms ?? 0));
    setFpCapPerDay(String(row.loomCapacityMtrPerDay ?? 2000));
    setFpPlanMode(row.planningMode === 'MANUAL' ? 'MANUAL' : 'PROGRAMMED');
    setFpPerson(row.personName ?? '');
    setFpRemark(row.remark ?? '');
    setFpPctGranule(String(row.recipe.pctGranule));
    setFpPctMod(String(row.recipe.pctMod));
    setFpPctAh(String(row.recipe.pctAh));
    setFpPctBp(String(row.recipe.pctBp));
    setFpPctTpt(String(row.recipe.pctTpt));
    setFpPctElasto(String(row.recipe.pctElasto));
    setFpError(null);
  }

  // Modal Submit Handlers
  async function handleSaveOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!overrideRow) return;
    setOvError(null);
    const manualVal = ovManualPcs.trim() === '' ? null : Math.max(0, Math.round(Number(ovManualPcs)));
    const extraVal = Math.max(0, Math.round(Number(ovExtraPcs) || 0));
    const proposed = (manualVal ?? overrideRow.cascade.autoOrderBalPcs) + extraVal;

    // Immediate client check matching server RM Cap invariant
    const allowsDownward = extraVal === 0 && proposed <= overrideRow.cascade.autoOrderBalPcs;
    if (!allowsDownward && proposed > overrideRow.rmCap.maxAllowedTotalPcs) {
      setOvError(
        `Blocked: Proposed target (${fmt(proposed)} PCS) exceeds Store Raw Material + WIP limit (${fmt(
          overrideRow.rmCap.maxAllowedTotalPcs
        )} PCS). Reduce buffer or inward more RM first.`
      );
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/wip/orders-matrix/${overrideRow.itemId}/override`, {
        method: 'PUT',
        body: JSON.stringify({
          clearOverride: false,
          manualOrderPcs: manualVal,
          extraBufferPcs: extraVal,
          overrideReason: ovReason.trim() || 'Manual quantity / buffer override',
        }),
      });
      setOverrideRow(null);
      setBanner({
        type: 'ok',
        text: `Applied MANUAL OVERRIDE on ${overrideRow.displayName} (${fmt(proposed)} PCS target).`,
      });
      await Promise.all([loadMatrix(), loadOverview()]);
    } catch (err) {
      setOvError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleClearBagOverride() {
    if (!overrideRow) return;
    setSubmitting(true);
    setOvError(null);
    try {
      await apiFetch(`/api/v1/wip/orders-matrix/${overrideRow.itemId}/override`, {
        method: 'PUT',
        body: JSON.stringify({ clearOverride: true }),
      });
      setOverrideRow(null);
      setBanner({
        type: 'ok',
        text: `Cleared manual override on ${overrideRow.displayName}. Auto-synced to Customer PO Balance.`,
      });
      await Promise.all([loadMatrix(), loadOverview()]);
    } catch (err) {
      setOvError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveStageWip(e: React.FormEvent) {
    e.preventDefault();
    if (!stageRow) return;
    setStageError(null);
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/wip/orders-matrix/${stageRow.itemId}/wip-stages`, {
        method: 'PUT',
        body: JSON.stringify({
          wipPntKg: Math.max(0, Number(stPntKg) || 0),
          wipMetPetKg: Math.max(0, Number(stMetKg) || 0),
          wipLamMtr: Math.max(0, Number(stLamMtr) || 0),
          wipCsPcs: Math.max(0, Math.round(Number(stCsPcs) || 0)),
          wipPbPcs: Math.max(0, Math.round(Number(stPbPcs) || 0)),
          remarks: stRemarks.trim(),
        }),
      });
      setStageRow(null);
      setBanner({ type: 'ok', text: `Updated WIP balances for ${stageRow.displayName}.` });
      await Promise.all([loadMatrix(), loadOverview()]);
    } catch (err) {
      setStageError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveBom(e: React.FormEvent) {
    e.preventDefault();
    if (!bomItemId) {
      setBomError('Select a Finished Bag Item.');
      return;
    }
    setBomError(null);
    setSubmitting(true);
    try {
      await apiFetch('/api/v1/wip/boms', {
        method: 'POST',
        body: JSON.stringify({
          itemId: bomItemId,
          ...boppBagDraftToPayload(bomDraft, user.effectiveCanViewRates),
        }),
      });
      setBomModalOpen(false);
      setBanner({ type: 'ok', text: 'BOPP Bag spec & Fabric BOM saved successfully.' });
      await Promise.all([loadMatrix(), loadOverview()]);
    } catch (err) {
      setBomError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveFabricPlan(e: React.FormEvent) {
    e.preventDefault();
    if (!fabPlanRow) return;
    setFpError(null);
    const manualVal = fpManualMtr.trim() === '' ? null : Math.max(0, Number(fpManualMtr));
    const extraVal = Math.max(0, Number(fpExtraMtr) || 0);
    const proposed = (manualVal ?? fabPlanRow.orderReqMtr) + extraVal;

    const reqChanged =
      (manualVal != null && Math.abs(manualVal - fabPlanRow.orderReqMtr) > 0.01) || extraVal > 0;
    const allowsDownward = extraVal === 0 && proposed <= fabPlanRow.orderReqMtr;
    if (reqChanged && !allowsDownward && proposed > fabPlanRow.rmCap.maxAllowedTotalMtr + 0.01) {
      setFpError(
        `Blocked: Proposed ${fmt(proposed, 1)} mtr exceeds Fabric Stock + Free Granules capacity (${fmt(
          fabPlanRow.rmCap.maxAllowedTotalMtr,
          1
        )} mtr).`
      );
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/wip/fabric-consolidate/${fabPlanRow.itemId}/plan`, {
        method: 'PUT',
        body: JSON.stringify({
          clearOverride: false,
          ...(reqChanged
            ? {
                manualReqMtr: manualVal,
                extraBufferMtr: extraVal,
                overrideReason: fpReason.trim() || 'Manual fabric requirement override',
              }
            : {}),
          runLooms: Math.max(0, Math.round(Number(fpRunLooms) || 0)),
          loomCapacityMtrPerDay: Math.max(100, Number(fpCapPerDay) || 2000),
          planningMode: fpPlanMode,
          personName: fpPerson.trim(),
          remark: fpRemark.trim(),
          pctGranule: Number(fpPctGranule) || 0,
          pctMod: Number(fpPctMod) || 0,
          pctAh: Number(fpPctAh) || 0,
          pctBp: Number(fpPctBp) || 0,
          pctTpt: Number(fpPctTpt) || 0,
          pctElasto: Number(fpPctElasto) || 0,
        }),
      });
      setFabPlanRow(null);
      setBanner({ type: 'ok', text: `Updated Fabric Consolidate plan for ${fabPlanRow.displayName}.` });
      await Promise.all([loadFabric(), loadOverview()]);
    } catch (err) {
      setFpError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleClearFabricOverride() {
    if (!fabPlanRow) return;
    setSubmitting(true);
    setFpError(null);
    try {
      await apiFetch(`/api/v1/wip/fabric-consolidate/${fabPlanRow.itemId}/plan`, {
        method: 'PUT',
        body: JSON.stringify({ clearOverride: true }),
      });
      setFabPlanRow(null);
      setBanner({
        type: 'ok',
        text: `Cleared manual fabric override on ${fabPlanRow.displayName}. Auto-synced to NEW WIP.`,
      });
      await Promise.all([loadFabric(), loadOverview()]);
    } catch (err) {
      setFpError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSyncBoppSchedule() {
    setBanner(null);
    try {
      const res = await apiFetch<{ added: number }>('/api/v1/wip/bopp-schedule/sync-from-wip', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setBanner({
        type: 'ok',
        text:
          res.added > 0
            ? `Synced ${res.added} pending print job(s) from NEW WIP into BOPP ORDER SHEET.`
            : 'All pending NEW WIP print jobs are already scheduled.',
      });
      await loadSchedule();
    } catch (err) {
      setBanner({ type: 'err', text: (err as Error).message });
    }
  }

  async function handleAddBoppJob(e: React.FormEvent) {
    e.preventDefault();
    setScError(null);
    if (!scJobName.trim()) {
      setScError('Job Name is required.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/v1/wip/bopp-schedule', {
        method: 'POST',
        body: JSON.stringify({
          bagItemId: scBagItemId || null,
          jobName: scJobName.trim(),
          marketingRemark: scRemark.trim() || null,
          filmSizeMm: Number(scFilmSize) || 900,
          circumMm: Number(scCircum) || 780,
          filmSpec: scFilmSpec.trim() || '15 MATT',
          numBags: Math.max(1, Math.round(Number(scBags) || 1000)),
          priority: Math.max(1, Math.round(Number(scPriority) || 10)),
          inkType: scInkType.trim() || 'EXT',
        }),
      });
      setAddSchedOpen(false);
      setBanner({ type: 'ok', text: `Scheduled print job "${scJobName.trim()}" onto BOPP ORDER SHEET.` });
      await loadSchedule();
    } catch (err) {
      setScError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteBoppJob(id: string) {
    try {
      await apiFetch(`/api/v1/wip/bopp-schedule/${id}`, { method: 'DELETE' });
      await loadSchedule();
    } catch (err) {
      setBanner({ type: 'err', text: (err as Error).message });
    }
  }

  const fgSearchOpts = useMemo(
    () =>
      fgBagOptions.map((i) => ({
        value: i.id,
        label: i.displayName,
        sublabel: `${i.skuCode} · ${i.category.name}`,
      })),
    [fgBagOptions]
  );

  return (
    <div className="h-full min-h-0 flex flex-col gap-2">
      <ErpBanner banner={banner} />

      {/* Header Strip + 5 Sub-Tabs (Single-line compact fit) */}
      <div className="bg-white rounded-xl border border-slate-200 px-2.5 py-1.5 shrink-0 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 shadow-2xs">
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-1 min-w-0">
          {[
            { id: 'flow' as WipTab, label: 'WIP ↔ FG Flow', icon: Layers },
            { id: 'new_wip' as WipTab, label: 'NEW WIP Matrix', icon: ClipboardCheck },
            { id: 'fabric' as WipTab, label: 'Fabric Consol.', icon: Factory },
            { id: 'bopp_summary' as WipTab, label: 'BOPP Summary', icon: Film },
            { id: 'bopp_schedule' as WipTab, label: 'BOPP Sheet', icon: CalendarClock },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/20'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 text-[11px] shrink-0">
          {overview && (
            <div className="hidden lg:flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-600 whitespace-nowrap">
              <span>
                PO: <b className="text-slate-900 tabular-nums">{fmt(overview.kpis.totalAutoOrderPcs)}</b>
              </span>
              <span className="text-slate-300">|</span>
              <span>
                Target: <b className="text-indigo-700 tabular-nums">{fmt(overview.kpis.totalOrderBalPcs)}</b>
              </span>
              {(overview.kpis.manualOverrideBagCount > 0 || overview.kpis.manualOverrideFabCount > 0) && (
                <>
                  <span className="text-slate-300">|</span>
                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-[9px]">
                    {overview.kpis.manualOverrideBagCount + overview.kpis.manualOverrideFabCount} OVR
                  </span>
                </>
              )}
            </div>
          )}
          <ErpExcelButton
            compact
            onClick={() => {
              if (tab === 'flow' && overview) {
                downloadExcelWorkbook({
                  fileName: `JPS_WIP_FG_Overview_${getExportDateStamp()}.xlsx`,
                  sheets: [
                    {
                      name: 'WIP FG Pairing',
                      title: 'JPS Cloud ERP — WIP & FG Stage Pairing Overview',
                      subtitle: `Exported: ${getExportDateStamp()} · PO Bal: ${overview.kpis.totalAutoOrderPcs} · Target: ${overview.kpis.totalOrderBalPcs}`,
                      headers: ['Chain', 'WIP KEY', 'WIP Stage', 'WIP SKUs', 'WIP Units', 'WIP Kg', 'WIP Mtr', 'FG KEY', 'FG Stage', 'FG SKUs', 'FG Bales', 'Order Target PCS', 'Ready+WIP PCS', 'Pending Make PCS'],
                      rows: overview.chains.map((p) => [
                        p.chainCode,
                        p.wipKeyNumber,
                        p.wipLabel,
                        p.wipStats.skuCount,
                        p.wipStats.stockUnits,
                        p.wipStats.netKg,
                        p.wipStats.mtr,
                        p.fgKeyNumber,
                        p.fgLabel,
                        p.fgStats.skuCount,
                        p.fgStats.stockUnits,
                        p.fgStats.orderBalPcs,
                        p.fgStats.wipPlusReadyPcs,
                        p.fgStats.pendingProducePcs,
                      ]),
                    },
                    {
                      name: 'Secondary Keys',
                      title: 'JPS Cloud ERP — Secondary WIP/FG Keys',
                      headers: ['KEY', 'Group', 'Label', 'Note', 'SKUs', 'Units', 'Weight (kg)', 'Mtr'],
                      rows: overview.secondaryKeys.map((sk) => [
                        sk.keyNumber,
                        sk.group,
                        sk.label,
                        sk.note,
                        sk.skuCount,
                        sk.stockUnits,
                        sk.netKg,
                        sk.mtr,
                      ]),
                    },
                  ],
                });
              } else if (tab === 'new_wip' && matrixData) {
                downloadExcelWorkbook({
                  fileName: `JPS_NEW_WIP_Matrix_${getExportDateStamp()}.xlsx`,
                  sheets: [
                    {
                      name: 'NEW WIP Matrix',
                      title: 'JPS Cloud ERP — NEW WIP Orders Matrix',
                      subtitle: `Exported: ${getExportDateStamp()} · Total Rows: ${matrixData.rows.length}`,
                      headers: ['SKU', 'Bag Name', 'Brand', 'Party', 'PO Numbers', 'Auto PO Bal', 'Extra Buffer', 'Effective Target', 'Manual Override', 'Ready+WIP PCS', 'Make PET (kg)', 'Make MPET (kg)', 'Make Fabric (mtr)', 'RM Cap Max PCS'],
                      rows: matrixData.rows.map((r) => [
                        r.skuCode,
                        r.displayName,
                        r.brandGroup,
                        r.partyName || '',
                        r.poNumbers.join(', '),
                        r.cascade.autoOrderBalPcs,
                        r.override.extraBufferPcs,
                        r.cascade.effectiveTargetPcs,
                        r.override.isManualOverride ? 'YES' : 'NO',
                        r.cascade.totalWipAndReadyNos,
                        r.cascade.makePetKg,
                        r.cascade.makeMpetKg,
                        r.cascade.makeFabMtr,
                        r.rmCap.maxAllowedTotalPcs,
                      ]),
                    },
                  ],
                });
              } else if (tab === 'fabric' && fabricData) {
                downloadExcelWorkbook({
                  fileName: `JPS_FABRIC_CONSOLIDATE_${getExportDateStamp()}.xlsx`,
                  sheets: [
                    {
                      name: 'FABRIC CONSOLIDATE',
                      title: 'JPS Cloud ERP — Fabric Consolidate Loom Plan',
                      subtitle: `Exported: ${getExportDateStamp()} · Rows: ${fabricData.rows.length}`,
                      headers: ['SKU', 'Fabric', 'Width (in)', 'Polymer', 'Status', 'Present Kg', 'Present Mtr', 'Auto Req Mtr', 'Extra Buffer', 'Effective Req Mtr', 'To Make Mtr', 'Excess Mtr', 'KG Make', 'Run Looms', 'Loom Days', 'Manual Override'],
                      rows: fabricData.rows.map((r) => [
                        r.skuCode,
                        r.displayName,
                        r.widthInch,
                        r.polymer,
                        r.status,
                        r.presentNetKg,
                        r.presentMtr,
                        r.orderReqMtr,
                        r.override.extraBufferMtr,
                        r.computed.effectiveReqMtr,
                        r.computed.toMakeMtr,
                        r.computed.excessMtr,
                        r.computed.kgMake,
                        r.runLooms,
                        r.computed.loomDays,
                        r.override.isManualOverride ? 'YES' : 'NO',
                      ]),
                    },
                  ],
                });
              } else if (tab === 'bopp_summary') {
                downloadExcelWorkbook({
                  fileName: `JPS_BOPP_SUMMARY_${getExportDateStamp()}.xlsx`,
                  sheets: [
                    {
                      name: 'BOPP Summary',
                      title: 'JPS Cloud ERP — BOPP Film Requirement Summary',
                      subtitle: `Exported: ${getExportDateStamp()} · Rows: ${filteredBoppRows.length}`,
                      headers: ['Film Type', 'Width (mm)', 'Micron', 'KB (kg)', 'Fortune (kg)', 'Daawat (kg)', 'Misc+Gen (kg)', 'Total Required (kg)', 'Store Stock (kg)', 'Deficit (kg)'],
                      rows: filteredBoppRows.map((r) => [
                        r.filmType,
                        r.widthMm,
                        r.micron,
                        r.kbKg,
                        r.fortuneKg,
                        r.daawatKg,
                        Number((r.miscKg + r.generalKg).toFixed(2)),
                        r.totalRequiredKg,
                        r.storeStockKg,
                        r.deficitKg,
                      ]),
                    },
                  ],
                });
              } else if (tab === 'bopp_schedule') {
                downloadExcelWorkbook({
                  fileName: `JPS_BOPP_ORDER_SHEET_${getExportDateStamp()}.xlsx`,
                  sheets: [
                    {
                      name: 'BOPP Order Sheet',
                      title: 'JPS Cloud ERP — BOPP Print Schedule',
                      subtitle: `Exported: ${getExportDateStamp()} · Jobs: ${filteredScheduleRows.length}`,
                      headers: ['Priority', 'Order Date', 'Job Name', 'Film Spec', 'Size (mm)', 'Circum (mm)', 'Bags', 'MTR (+5%)', 'Film KGs', 'Roto Hrs', 'Fab Lam Hrs', 'Ink Type', 'Remark'],
                      rows: filteredScheduleRows.map((e) => [
                        e.priority,
                        e.orderDate ? e.orderDate.slice(0, 10) : '',
                        e.jobName,
                        e.filmSpec,
                        e.filmSizeMm,
                        e.circumMm,
                        e.numBags,
                        e.metrics.mtrWithBuffer,
                        e.metrics.kgs,
                        e.metrics.rotoHours,
                        e.metrics.fabLamHours,
                        e.inkType,
                        e.marketingRemark || '',
                      ]),
                    },
                  ],
                });
              }
            }}
            label="Excel"
            title="Export active WIP Planner tab to Excel (.xlsx)"
          />
          <button
            type="button"
            onClick={() => refreshCurrentTab(true)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* TAB 1: PHOTO-MATCHED WIP <-> FG FLOW MAP */}
      {tab === 'flow' && (
        <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5">
          {/* Compact Store RM Pool Strip */}
          {overview && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              <div className="bg-white rounded-xl border border-slate-200 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  BOPP / PET Film
                </div>
                <div className="mt-0.5 flex items-baseline gap-1">
                  <span className="text-[15px] font-bold text-slate-900 tabular-nums leading-tight">
                    {fmt(overview.rmPools.totalFilmKg, 1)}
                  </span>
                  <span className="text-[10px] text-slate-500">kg</span>
                </div>
                <div className="text-[10px] text-slate-500 truncate leading-tight mt-0.5">
                  Deficit: <b className="text-rose-600">{fmt(overview.kpis.totalMakePetKg + overview.kpis.totalMakeMpetKg, 1)} kg</b>
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Unlam Fabric (13/14)
                </div>
                <div className="mt-0.5 flex items-baseline gap-1">
                  <span className="text-[15px] font-bold text-slate-900 tabular-nums leading-tight">
                    {fmt(overview.rmPools.totalUnlamFabricMtr, 0)}
                  </span>
                  <span className="text-[10px] text-slate-500">mtr</span>
                </div>
                <div className="text-[10px] text-slate-500 truncate leading-tight mt-0.5">
                  Need: <b className="text-indigo-700">{fmt(overview.kpis.totalMakeFabMtr, 0)}</b> · Loom:{' '}
                  <b>{fmt(overview.kpis.totalFabricToMakeMtr, 0)} mtr</b>
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Plastic Granules
                </div>
                <div className="mt-0.5 flex items-baseline gap-1">
                  <span className="text-[15px] font-bold text-slate-900 tabular-nums leading-tight">
                    {fmt(overview.rmPools.totalGranulesKg, 1)}
                  </span>
                  <span className="text-[10px] text-slate-500">kg</span>
                </div>
                <div className="text-[10px] text-slate-500 truncate leading-tight mt-0.5">
                  Extrusion: <b className="text-amber-700">{fmt(overview.rmPools.granuleNeedTotals.kgMake, 0)} kg</b>
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  PO Bal &amp; WIP Pool
                </div>
                <div className="mt-0.5 flex items-baseline gap-1">
                  <span className="text-[15px] font-bold text-slate-900 tabular-nums leading-tight">
                    {fmt(overview.kpis.totalOrderBalPcs)}
                  </span>
                  <span className="text-[10px] text-slate-500">PCS</span>
                </div>
                <div className="text-[10px] text-emerald-700 truncate leading-tight mt-0.5">
                  WIP + Ready: <b>{fmt(overview.kpis.totalWipAndReadyPcs)} PCS</b>
                </div>
              </div>
            </div>
          )}

          {/* Compact Photo-Aligned WIP <-> FG Master Matrix */}
          <div className="bg-white rounded-xl border border-slate-200 p-2.5 sm:p-3 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div className="min-w-0">
                <h2 className="text-xs font-bold text-slate-900 leading-tight">
                  WIP (Roll / Fabric Stage) ↔ Finished Goods (Bags FG)
                </h2>
                <p className="text-[10px] text-slate-500 leading-tight">
                  Auto-synced to Customer Order Balance + RM-capped Manual Override
                </p>
              </div>
              {onNavigate && (
                <div className="flex flex-wrap items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onNavigate('customerOrders')}
                    className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-[10px] font-semibold text-slate-700 cursor-pointer"
                  >
                    Customer POs
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('production')}
                    className="px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 text-[10px] font-semibold text-indigo-700 cursor-pointer"
                  >
                    Production Floor
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('dispatch')}
                    className="px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-[10px] font-semibold text-emerald-700 cursor-pointer"
                  >
                    Bags &amp; Dispatch
                  </button>
                </div>
              )}
            </div>

            <div className="mt-2 space-y-1.5">
              {(overview?.chains ?? []).map((pair) => {
                const isYellow = pair.highlight === 'YELLOW';
                const isGreen = pair.highlight === 'GREEN';
                const wipCardCls = isYellow
                  ? 'bg-yellow-200/75 border-yellow-400'
                  : isGreen
                    ? 'bg-lime-300/75 border-lime-500'
                    : 'bg-orange-50/75 border-orange-200';
                const fgCardCls = isGreen
                  ? 'bg-lime-200/75 border-lime-500'
                  : 'bg-slate-50 border-slate-200';
                return (
                  <div
                    key={pair.chainCode}
                    className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_24px_minmax(0,1fr)] gap-1.5 items-stretch p-1.5 rounded-xl border border-slate-200/90 bg-slate-50/50"
                  >
                    {/* LEFT: WIP, FG Fabric Stage */}
                    <div className={`rounded-lg border px-2.5 py-2 flex flex-col justify-between gap-1.5 ${wipCardCls}`}>
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="px-1.5 py-0.5 rounded bg-slate-900/10 text-[9px] font-bold uppercase text-slate-900 shrink-0">
                            WIP · K{pair.wipKeyNumber}
                          </span>
                          <span className="font-bold text-xs text-slate-900 truncate">{pair.wipLabel}</span>
                        </div>
                        <span className="text-[10px] font-semibold text-slate-600 shrink-0 whitespace-nowrap">
                          {pair.wipStats.skuCount} SKUs · {pair.wipStats.stockUnits} Units
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 text-[10px]">
                          <div className="bg-white/85 rounded-md px-2 py-0.5 whitespace-nowrap">
                            <span className="text-slate-500">Wt: </span>
                            <b className="text-slate-900 tabular-nums">{fmt(pair.wipStats.netKg, 1)} kg</b>
                          </div>
                          <div className="bg-white/85 rounded-md px-2 py-0.5 whitespace-nowrap">
                            <span className="text-slate-500">Mtr: </span>
                            <b className="text-slate-900 tabular-nums">{fmt(pair.wipStats.mtr, 0)}</b>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {pair.chainCode === 'UNLAM' && (
                            <button
                              type="button"
                              onClick={() => setTab('fabric')}
                              className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-semibold hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                            >
                              Fabric Consol. →
                            </button>
                          )}
                          {onNavigate && (
                            <button
                              type="button"
                              onClick={() => onNavigate('inventory', pair.wipCategoryCode)}
                              className="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-slate-800 text-[10px] font-semibold hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                            >
                              Roll Stock
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* CENTER ARROW */}
                    <div className="flex items-center justify-center">
                      <div className="flex lg:flex-col items-center gap-0.5 text-indigo-500">
                        <Scissors className="w-3.5 h-3.5" />
                        <ArrowRight className="w-3.5 h-3.5 rotate-90 lg:rotate-0" />
                      </div>
                    </div>

                    {/* RIGHT: FG Bag Stage */}
                    <div className={`rounded-lg border px-2.5 py-2 flex flex-col justify-between gap-1.5 ${fgCardCls}`}>
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="px-1.5 py-0.5 rounded bg-amber-400 text-[9px] font-bold uppercase text-slate-950 shrink-0">
                            FG · K{pair.fgKeyNumber}
                          </span>
                          <span className="font-bold text-xs text-slate-900 truncate">{pair.fgLabel}</span>
                        </div>
                        <span className="text-[10px] font-semibold text-slate-600 shrink-0 whitespace-nowrap">
                          {pair.fgStats.skuCount} SKUs · {pair.fgStats.stockUnits} Bales
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1 text-[10px]">
                          <div className="bg-white/90 rounded-md px-1.5 py-0.5 whitespace-nowrap">
                            <span className="text-slate-500">Tgt: </span>
                            <b className="text-slate-900 tabular-nums">{fmt(pair.fgStats.orderBalPcs)}</b>
                          </div>
                          <div className="bg-white/90 rounded-md px-1.5 py-0.5 whitespace-nowrap">
                            <span className="text-slate-500">R+W: </span>
                            <b className="text-emerald-700 tabular-nums">{fmt(pair.fgStats.wipPlusReadyPcs)}</b>
                          </div>
                          <div className="bg-white/90 rounded-md px-1.5 py-0.5 whitespace-nowrap">
                            <span className="text-slate-500">Make: </span>
                            <b className="text-indigo-700 tabular-nums">{fmt(pair.fgStats.pendingProducePcs)}</b>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setWipCategory(pair.fgCategoryCode);
                              setWipFilterMode('ALL');
                              setTab('new_wip');
                            }}
                            className="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-semibold hover:bg-indigo-700 whitespace-nowrap cursor-pointer"
                          >
                            NEW WIP →
                          </button>
                          {pair.chainCode === 'FILM' && (
                            <button
                              type="button"
                              onClick={() => setTab('bopp_schedule')}
                              className="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-slate-800 text-[10px] font-semibold hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                            >
                              BOPP Sheet
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Bottom Secondary Keys: 14, 10, 11, 12, 9 */}
            <div className="mt-2.5 pt-2 border-t border-slate-200">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Secondary Jobwork, Purchase Fabric, Wastage &amp; Tapes (KEY 13–24)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1.5">
                {(overview?.secondaryKeys ?? []).map((sk) => (
                  <div
                    key={sk.code}
                    className="rounded-lg border border-slate-200 bg-slate-50/80 px-2 py-1.5 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="px-1 py-0.5 rounded bg-amber-200/70 text-[9px] font-bold text-slate-900">
                          {sk.group} · K{sk.keyNumber}
                        </span>
                        <span className="text-[9px] text-slate-500">{sk.skuCount} SKUs</span>
                      </div>
                      <div className="mt-0.5 text-[11px] font-bold text-slate-800 leading-tight truncate" title={sk.label}>
                        {sk.label}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate" title={sk.note}>
                        {sk.note}
                      </div>
                    </div>
                    <div className="mt-1 pt-1 border-t border-slate-200/70 flex items-center justify-between text-[10px]">
                      <span className="font-semibold text-slate-800 tabular-nums">{fmt(sk.netKg, 1)} kg</span>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate('inventory', sk.code)}
                          className="text-indigo-600 font-semibold hover:underline cursor-pointer"
                        >
                          Stock →
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: NEW WIP ORDERS MATRIX */}
      {tab === 'new_wip' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2">
          {/* Brand + Filter Controls */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3 shrink-0 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {['ALL', 'FORTUNE', 'KB', 'DAAWAT', 'MISC'].map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setWipBrand(b)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                      wipBrand === b
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {b === 'ALL' ? 'All Brands' : b}
                  </button>
                ))}
                <span className="mx-1 text-slate-300">|</span>
                {[
                  { id: 'ACTIVE_ORDERS', label: 'Active Orders / WIP' },
                  { id: 'TO_DO', label: 'TO DO (Deficit)' },
                  { id: 'MANUAL_OVERRIDES', label: 'Manual Overrides' },
                  { id: 'WITH_STOCK', label: 'With WIP Stock' },
                  { id: 'ALL', label: 'All BOMs' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setWipFilterMode(m.id as typeof wipFilterMode)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      wipFilterMode === m.id
                        ? 'bg-indigo-100 text-indigo-800 border border-indigo-300'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <ErpSelect
                  uiSize="sm"
                  value={wipCategory}
                  onChange={(e) => setWipCategory(e.target.value)}
                >
                  <option value="ALL">All Bag Categories</option>
                  <option value="FILM_BAGS">20. FILM BAGS</option>
                  <option value="UNLAM_BAGS">18. UNLAM BAGS</option>
                  <option value="LAM_BAGS">19. LAM BAGS</option>
                  <option value="KP_LAM_BAGS">21. KRAFT PAPER LAM BAGS</option>
                </ErpSelect>
                <div className="w-52">
                  <ErpInput
                    icon={<Search className="w-3.5 h-3.5" />}
                    value={wipSearch}
                    onChange={(e) => setWipSearch(e.target.value)}
                    placeholder="Search SKU, party, PO..."
                    className="!h-8 text-xs"
                  />
                </div>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => openBomModal()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Link BOM
                  </button>
                )}
              </div>
            </div>

            {matrixData && (
              <div className="grid grid-cols-2 md:grid-cols-6 gap-2 pt-1.5 border-t border-slate-100 text-xs">
                <div>
                  <span className="text-slate-500">Auto PO Bal:</span>{' '}
                  <b className="text-slate-900">{fmt(matrixData.totals.autoOrderBalPcs)}</b>
                </div>
                <div>
                  <span className="text-slate-500">Effective Target:</span>{' '}
                  <b className="text-indigo-700">{fmt(matrixData.totals.effectiveTargetPcs)}</b>
                </div>
                <div>
                  <span className="text-slate-500">WIP + Ready:</span>{' '}
                  <b className="text-emerald-700">{fmt(matrixData.totals.totalWipAndReadyNos)}</b>
                </div>
                <div>
                  <span className="text-slate-500">RQD Film-1 (PET):</span>{' '}
                  <b className="text-rose-700">{fmt(matrixData.totals.makePetKg, 1)} kg</b>
                </div>
                <div>
                  <span className="text-slate-500">RQD Film-2 (MPET):</span>{' '}
                  <b className="text-rose-700">{fmt(matrixData.totals.makeMpetKg, 1)} kg</b>
                </div>
                <div>
                  <span className="text-slate-500">RQD Fabric:</span>{' '}
                  <b className="text-amber-700">{fmt(matrixData.totals.makeFabMtr, 0)} mtr</b>
                </div>
              </div>
            )}
          </div>

          <ErpTableCard pagination={matrixPagination} itemLabel="bag specs">
            <table className="w-full table-fixed text-left border-collapse text-[11px]">
              <thead className={ERP_STICKY_THEAD_CLS}>
                <tr className={ERP_THEAD_TR_CLS}>
                  <th className={`px-2 py-2 font-semibold ${canWrite ? 'w-[25%]' : 'w-[34%]'}`}>Bag SKU &amp; PO / Fabric</th>
                  <th className="px-2 py-2 font-semibold w-[16%]">Size &amp; Film BOM</th>
                  <th className="px-2 py-2 font-semibold text-right w-[11%]">Order Bal</th>
                  <th className="px-2 py-2 font-semibold text-right w-[14%]">WIP + Ready</th>
                  <th className="px-2 py-2 font-semibold text-right w-[14%]">Produce Req</th>
                  <th className="px-2 py-2 font-semibold text-right w-[12%]">RM Cap</th>
                  {canWrite && <th className="px-2 py-2 font-semibold text-right w-[8%]">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {matrixPagination.pagedItems.length === 0 ? (
                  <tr>
                    <td colSpan={canWrite ? 7 : 6} className="px-4 py-10 text-center text-slate-400">
                      No bag BOM specs matched this filter.
                    </td>
                  </tr>
                ) : (
                  matrixPagination.pagedItems.map((r) => (
                    <tr key={r.itemId} className="hover:bg-slate-50/70 align-top">
                      <td className="px-2 py-2 [overflow-wrap:anywhere]">
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-bold text-slate-700 shrink-0">
                            {r.brandGroup}
                          </span>
                          {r.packSizeKg != null && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold shrink-0">
                              {r.packSizeKg}KG
                            </span>
                          )}
                          {(r.bom.centreSeal || r.bom.pinchBottom) && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-semibold shrink-0">
                              {[r.bom.centreSeal ? 'CS' : null, r.bom.pinchBottom ? 'PB' : null].filter(Boolean).join('/')}
                            </span>
                          )}
                          <span className="font-mono text-[10px] text-slate-500">{r.skuCode}</span>
                        </div>
                        <div className="font-semibold text-slate-900 mt-0.5 leading-snug">{r.displayName}</div>
                        {r.partyName && (
                          <div className="text-[10px] text-slate-500 truncate">{r.partyName}</div>
                        )}
                        {r.poNumbers.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {r.poNumbers.map((po) => (
                              <span
                                key={po}
                                className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold"
                              >
                                {po}
                              </span>
                            ))}
                          </div>
                        )}
                        {r.unlamFabricName && (
                          <div className="mt-1 text-[10px] text-slate-500 leading-tight">
                            Fab: <span className="font-medium text-slate-700">{r.unlamFabricName}</span>
                          </div>
                        )}
                      </td>

                      <td className="px-2 py-2 text-[11px] text-slate-600 [overflow-wrap:anywhere]">
                        <div className="font-semibold text-slate-800">
                          {r.bom.widthMm}×{r.bom.heightMm} · C{r.bom.coil}
                        </div>
                        <div>
                          {r.bom.filmType} ({r.bom.layer1Gsm}+{r.bom.inkGsm}g) · {r.bom.metalType} ({r.bom.layer2Gsm}g)
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {r.bom.fabWidthInch}"×{r.bom.fabHeightInch}" · {r.bom.fabDenier}D/{r.bom.fabMesh}M
                        </div>
                      </td>

                      <td className="px-2 py-2 text-right">
                        <div className="font-bold text-slate-900 text-xs tabular-nums">
                          {fmt(r.cascade.effectiveTargetPcs)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          PO: <b>{fmt(r.cascade.autoOrderBalPcs)}</b>
                          {r.override.extraBufferPcs > 0 && (
                            <div className="text-amber-700">+Ext {fmt(r.override.extraBufferPcs)}</div>
                          )}
                        </div>
                        {r.override.isManualOverride && (
                          <div className="mt-1 flex flex-col items-end gap-0.5">
                            <ManualOverrideBadge
                              byName={r.override.overrideByName}
                              at={r.override.overrideAt}
                              reason={r.override.overrideReason}
                            />
                            {r.override.overrideByName && (
                              <span className="text-[10px] text-slate-500 truncate max-w-full">
                                {r.override.overrideByName}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="px-2 py-2 text-right text-[11px]">
                        <div className="font-bold text-emerald-700 tabular-nums">
                          {fmt(r.cascade.totalWipAndReadyNos)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          R:{fmt(r.cascade.readyFgPcs)} · CS:{fmt(r.cascade.wipCsNos + r.cascade.wipPbNos)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          P:{fmt(r.wipRaw.wipPntKg, 1)}k M:{fmt(r.wipRaw.wipMetPetKg, 1)}k L:{fmt(r.wipRaw.wipLamMtr, 0)}m
                        </div>
                      </td>

                      <td className="px-2 py-2 text-right text-[11px]">
                        {r.cascade.makePetKg > 0 || r.cascade.makeMpetKg > 0 || r.cascade.makeFabMtr > 0 ? (
                          <div className="space-y-0.5 leading-tight">
                            <div>
                              PET: <b className="text-rose-700">{fmt(r.cascade.makePetKg, 1)}k</b>{' '}
                              <span className="text-[10px] text-slate-500">({fmt(r.cascade.makePrintMtr, 0)}m)</span>
                            </div>
                            <div>
                              MPET: <b className="text-rose-700">{fmt(r.cascade.makeMpetKg, 1)}k</b>
                            </div>
                            <div>
                              Fab: <b className="text-indigo-700">{fmt(r.cascade.makeFabMtr, 0)}m</b>
                            </div>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold text-[10px]">
                            <CheckCircle2 className="w-3 h-3 shrink-0" /> Covered
                          </span>
                        )}
                      </td>

                      <td className="px-2 py-2 text-right text-[11px]">
                        <div className="font-semibold text-slate-800 tabular-nums">
                          Max {fmt(r.rmCap.maxAllowedTotalPcs)}
                        </div>
                        {r.rmCap.bounds
                          .filter((b) => b.limiting)
                          .slice(0, 1)
                          .map((b) => (
                            <div key={b.component} className="text-[10px] text-amber-700 leading-tight">
                              {b.label}
                            </div>
                          ))}
                      </td>

                      {canWrite && (
                        <td className="px-2 py-2 text-right">
                          <div className="flex flex-col items-end gap-1">
                            <button
                              type="button"
                              onClick={() => openOverrideModal(r)}
                              className="w-full px-1.5 py-0.5 rounded bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[10px] font-semibold cursor-pointer"
                            >
                              Override
                            </button>
                            <div className="flex gap-1 w-full">
                              <button
                                type="button"
                                onClick={() => openStageModal(r)}
                                className="flex-1 px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-semibold cursor-pointer"
                              >
                                WIP
                              </button>
                              <button
                                type="button"
                                onClick={() => openBomModal(r)}
                                className="flex-1 px-1.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10px] font-semibold cursor-pointer"
                              >
                                BOM
                              </button>
                            </div>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </ErpTableCard>
        </div>
      )}

      {/* TAB 3: FABRIC CONSOLIDATE (29.8.25 OK) */}
      {tab === 'fabric' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2">
          <div className="bg-white rounded-2xl border border-slate-200 p-3 shrink-0 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {[
                  { id: 'ACTIVE_DEMAND', label: 'Active Demand' },
                  { id: 'DEFICIT', label: 'TO MAKE (Deficit)' },
                  { id: 'RUNNING_LOOMS', label: 'Running Looms' },
                  { id: 'MANUAL_OVERRIDES', label: 'Manual Overrides' },
                  { id: 'WITH_STOCK', label: 'With Stock' },
                  { id: 'ALL', label: 'All Fabrics' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setFabFilterMode(m.id as typeof fabFilterMode)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      fabFilterMode === m.id
                        ? 'bg-amber-100 text-amber-900 border border-amber-300'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <ErpSelect
                  uiSize="sm"
                  value={fabPlanMode}
                  onChange={(e) => setFabPlanMode(e.target.value as typeof fabPlanMode)}
                >
                  <option value="ALL">Programmed + Manual</option>
                  <option value="PROGRAMMED">PROGRAMMED Only</option>
                  <option value="MANUAL">MANUAL Only</option>
                </ErpSelect>
                <div className="w-52">
                  <ErpInput
                    icon={<Search className="w-3.5 h-3.5" />}
                    value={fabSearch}
                    onChange={(e) => setFabSearch(e.target.value)}
                    placeholder="Search fabric, party..."
                    className="!h-8 text-xs"
                  />
                </div>
              </div>
            </div>

            {fabricData && (
              <div className="grid grid-cols-2 lg:grid-cols-6 gap-2 pt-2 border-t border-slate-100 text-xs">
                <div>
                  <span className="text-slate-500">Present Stock:</span>{' '}
                  <b className="text-slate-900">
                    {fmt(fabricData.summary.presentMtr, 0)} m ({fmt(fabricData.summary.presentNetKg, 0)} kg)
                  </b>
                </div>
                <div>
                  <span className="text-slate-500">NEW WIP Order Req:</span>{' '}
                  <b className="text-indigo-700">{fmt(fabricData.summary.orderReqMtr, 0)} m</b>
                </div>
                <div>
                  <span className="text-slate-500">TO MAKE:</span>{' '}
                  <b className="text-rose-700">{fmt(fabricData.summary.toMakeMtr, 0)} m</b>
                </div>
                <div>
                  <span className="text-slate-500">KG MAKE Needed:</span>{' '}
                  <b className="text-amber-800">{fmt(fabricData.summary.kgMake, 0)} kg</b>
                </div>
                <div>
                  <span className="text-slate-500">Store Granules:</span>{' '}
                  <b className="text-slate-900">{fmt(fabricData.granuleSummary.storeStockKg, 0)} kg</b>
                </div>
                <div>
                  <span className="text-slate-500">Extrusion Mix:</span>{' '}
                  <span className="text-[11px] text-slate-700">
                    G {fmt(fabricData.granuleSummary.granuleKg, 0)}k · Mod {fmt(fabricData.granuleSummary.modKg, 0)}k ·
                    BP {fmt(fabricData.granuleSummary.bpKg, 0)}k · TPT {fmt(fabricData.granuleSummary.tptKg, 0)}k
                  </span>
                </div>
              </div>
            )}
          </div>

          <ErpTableCard pagination={fabricPagination} itemLabel="unlam fabrics">
            <table className="w-full table-fixed text-left border-collapse text-[11px]">
              <thead className={ERP_STICKY_THEAD_CLS}>
                <tr className={ERP_THEAD_TR_CLS}>
                  <th className={`px-2 py-2 font-semibold ${canWrite ? 'w-[25%]' : 'w-[34%]'}`}>Unlam Fabric (KEY 13)</th>
                  <th className="px-2 py-2 font-semibold text-right w-[12%]">Present Stock</th>
                  <th className="px-2 py-2 font-semibold text-right w-[15%]">Req (Auto + Ext)</th>
                  <th className="px-2 py-2 font-semibold text-right w-[13%]">Make / Excess</th>
                  <th className="px-2 py-2 font-semibold text-right w-[12%]">Looms / HOLD</th>
                  <th className="px-2 py-2 font-semibold text-right w-[14%]">KG Make &amp; Mix</th>
                  {canWrite && <th className="px-2 py-2 font-semibold text-right w-[9%]">Plan</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fabricPagination.pagedItems.length === 0 ? (
                  <tr>
                    <td colSpan={canWrite ? 7 : 6} className="px-4 py-10 text-center text-slate-400">
                      No fabric consolidation rows matched this filter.
                    </td>
                  </tr>
                ) : (
                  fabricPagination.pagedItems.map((r) => (
                    <tr key={r.itemId} className="hover:bg-slate-50/70 align-top">
                      <td className="px-2 py-2 [overflow-wrap:anywhere]">
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="px-1.5 py-0.5 rounded bg-yellow-100 text-yellow-900 font-bold text-[10px]">
                            {r.keyBadge || 'KEY 13'}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px]">
                            {r.planningMode}
                          </span>
                        </div>
                        <div className="font-semibold text-slate-900 mt-0.5 leading-snug">{r.displayName}</div>
                        <div className="text-[10px] text-slate-500">
                          {r.widthInch}" · {r.polymer} · Qlty {r.qlty} · {r.color} {r.form}
                        </div>
                        {(r.partyLabel || r.personName || r.remark) && (
                          <div className="text-[10px] text-slate-500 mt-0.5 leading-tight">
                            {[r.partyLabel, r.personName, r.remark].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </td>

                      <td className="px-2 py-2 text-right">
                        <div className="font-bold text-slate-900 tabular-nums">{fmt(r.presentMtr, 0)} m</div>
                        <div className="text-[10px] text-slate-500">{fmt(r.presentNetKg, 1)} kg</div>
                      </td>

                      <td className="px-2 py-2 text-right">
                        <div className="font-bold text-indigo-700 tabular-nums">
                          {fmt(r.computed.effectiveReqMtr, 0)} m
                        </div>
                        <div className="text-[10px] text-slate-500">
                          WIP: <b>{fmt(r.orderReqMtr, 0)}</b>
                          {r.override.extraBufferMtr > 0 && (
                            <div className="text-amber-700">+Ext {fmt(r.override.extraBufferMtr, 0)}</div>
                          )}
                        </div>
                        {r.excelRefManualMtr != null && r.excelRefManualMtr > 0 && (
                          <div className="text-[10px] text-slate-400">
                            Ref: {fmt(r.excelRefManualMtr, 0)}m
                          </div>
                        )}
                        {r.override.isManualOverride && (
                          <div className="mt-1 flex justify-end">
                            <ManualOverrideBadge
                              byName={r.override.overrideByName}
                              at={r.override.overrideAt}
                              reason={r.override.overrideReason}
                            />
                          </div>
                        )}
                      </td>

                      <td className="px-2 py-2 text-right">
                        {r.computed.toMakeMtr > 0 ? (
                          <div className="font-bold text-rose-700 tabular-nums">
                            MAKE {fmt(r.computed.toMakeMtr, 0)}m
                          </div>
                        ) : (
                          <div className="font-semibold text-emerald-700 tabular-nums">
                            +{fmt(r.computed.excessMtr, 0)}m Free
                          </div>
                        )}
                        <div className="text-[10px] text-slate-500">
                          Cap: {fmt(r.rmCap.maxAllowedTotalMtr, 0)}m
                        </div>
                      </td>

                      <td className="px-2 py-2 text-right">
                        <div>
                          <b>{r.runLooms}</b>L · {fmt(r.computed.loomDays, 1)}d
                        </div>
                        {r.computed.holdAlarm && (
                          <span className="mt-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-rose-100 border border-rose-300 text-[9px] font-bold text-rose-800">
                            <AlertTriangle className="w-2.5 h-2.5 shrink-0" /> HOLD
                          </span>
                        )}
                      </td>

                      <td className="px-2 py-2 text-right text-[11px]">
                        <div className="font-bold text-slate-900">{fmt(r.computed.kgMake, 1)} kg</div>
                        {r.computed.kgMake > 0 && (
                          <div className="text-[10px] text-slate-500 leading-tight">
                            G:{fmt(r.computed.granuleKg, 0)} BP:{fmt(r.computed.bpKg, 0)} T:{fmt(r.computed.tptKg, 0)}
                          </div>
                        )}
                      </td>

                      {canWrite && (
                        <td className="px-2 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => openFabricPlanModal(r)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10px] font-semibold cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" /> Plan
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </ErpTableCard>
        </div>
      )}

      {/* TAB 4: BOPP SUMMARY */}
      {tab === 'bopp_summary' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2">
          <div className="bg-white rounded-2xl border border-slate-200 p-3 shrink-0 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div>
                <span className="text-slate-500">Total Required:</span>{' '}
                <b className="text-slate-900 text-sm">{fmt(boppSummary?.totals.totalRequiredKg, 1)} kg</b>
              </div>
              <div>
                <span className="text-slate-500">Store Stock:</span>{' '}
                <b className="text-emerald-700 text-sm">{fmt(boppSummary?.totals.storeStockKg, 1)} kg</b>
              </div>
              <div>
                <span className="text-slate-500">Net Deficit To Order:</span>{' '}
                <b className="text-rose-700 text-sm">{fmt(boppSummary?.totals.deficitKg, 1)} kg</b>
              </div>
            </div>
            <div className="w-56">
              <ErpInput
                icon={<Search className="w-3.5 h-3.5" />}
                value={boppSearch}
                onChange={(e) => setBoppSearch(e.target.value)}
                placeholder="Filter Glossy, Matt, width..."
                className="!h-8 text-xs"
              />
            </div>
          </div>

          <ErpTableCard pagination={boppPagination} itemLabel="film widths">
            <table className="w-full table-fixed text-left border-collapse text-[11px]">
              <thead className={ERP_STICKY_THEAD_CLS}>
                <tr className={ERP_THEAD_TR_CLS}>
                  <th className="px-2 py-2 font-semibold w-[14%]">Film Type</th>
                  <th className="px-2 py-2 font-semibold text-right w-[9%]">Size mm</th>
                  <th className="px-2 py-2 font-semibold text-right w-[9%]">KB (kg)</th>
                  <th className="px-2 py-2 font-semibold text-right w-[9%]">Fortune</th>
                  <th className="px-2 py-2 font-semibold text-right w-[9%]">Daawat</th>
                  <th className="px-2 py-2 font-semibold text-right w-[9%]">Misc</th>
                  <th className="px-2 py-2 font-semibold text-right w-[13%]">Total Rqd</th>
                  <th className="px-2 py-2 font-semibold text-right w-[14%]">Store Stock</th>
                  <th className="px-2 py-2 font-semibold text-right w-[14%]">Deficit Order</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {boppPagination.pagedItems.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                      No active BOPP film requirements.
                    </td>
                  </tr>
                ) : (
                  boppPagination.pagedItems.map((r) => (
                    <tr key={`${r.filmType}-${r.widthMm}`} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2 font-semibold text-slate-900">{r.filmType}</td>
                      <td className="px-3 py-2 text-right font-mono">{r.widthMm}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmt(r.kbKg, 1)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmt(r.fortuneKg, 1)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmt(r.daawatKg, 1)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmt(r.miscKg + r.generalKg, 1)}</td>
                      <td className="px-3 py-2 text-right font-bold text-slate-900 tabular-nums">
                        {fmt(r.totalRequiredKg, 1)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-emerald-700 tabular-nums">
                        {fmt(r.storeStockKg, 1)}
                      </td>
                      <td className="px-3 py-2 text-right font-bold tabular-nums">
                        {r.deficitKg > 0 ? (
                          <span className="text-rose-700">{fmt(r.deficitKg, 1)}</span>
                        ) : (
                          <span className="text-emerald-600">0.0</span>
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

      {/* TAB 5: BOPP ORDER SHEET SCHEDULE */}
      {tab === 'bopp_schedule' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2">
          <div className="bg-white rounded-2xl border border-slate-200 p-3 shrink-0 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div>
                <span className="text-slate-500">Jobs:</span>{' '}
                <b className="text-slate-900">{scheduleData?.summary.jobCount ?? 0}</b>
              </div>
              <div>
                <span className="text-slate-500">Total Bags:</span>{' '}
                <b className="text-slate-900">{fmt(scheduleData?.summary.totalBags)}</b>
              </div>
              <div>
                <span className="text-slate-500">Print MTR (+5%):</span>{' '}
                <b className="text-indigo-700">{fmt(scheduleData?.summary.totalMtrWithBuffer)} m</b>
              </div>
              <div>
                <span className="text-slate-500">Film KGs:</span>{' '}
                <b className="text-slate-900">{fmt(scheduleData?.summary.totalKg, 1)} kg</b>
              </div>
              <div>
                <span className="text-slate-500">Load:</span>{' '}
                <b className="text-amber-700">
                  {fmt(scheduleData?.summary.totalHours, 1)} hrs ({fmt(scheduleData?.summary.totalDays, 1)} days @ 2 shifts)
                </b>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="w-48">
                <ErpInput
                  icon={<Search className="w-3.5 h-3.5" />}
                  value={schedSearch}
                  onChange={(e) => setSchedSearch(e.target.value)}
                  placeholder="Search print job..."
                  className="!h-8 text-xs"
                />
              </div>
              {canWrite && (
                <>
                  <button
                    type="button"
                    onClick={handleSyncBoppSchedule}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Sync Pending from NEW WIP
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScError(null);
                      setAddSchedOpen(true);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Print Job
                  </button>
                </>
              )}
            </div>
          </div>

          <ErpTableCard pagination={schedPagination} itemLabel="print jobs">
            <table className="w-full table-fixed text-left border-collapse text-[11px]">
              <thead className={ERP_STICKY_THEAD_CLS}>
                <tr className={ERP_THEAD_TR_CLS}>
                  <th className="px-2 py-2 font-semibold w-[9%]">Prio / Date</th>
                  <th className={`px-2 py-2 font-semibold ${canWrite ? 'w-[22%]' : 'w-[27%]'}`}>Job Name &amp; Remark</th>
                  <th className="px-2 py-2 font-semibold w-[14%]">Size / Spec</th>
                  <th className="px-2 py-2 font-semibold text-right w-[9%]">Bags</th>
                  <th className="px-2 py-2 font-semibold text-right w-[12%]">MTR (+5%)</th>
                  <th className="px-2 py-2 font-semibold text-right w-[11%]">Run Time</th>
                  <th className="px-2 py-2 font-semibold w-[18%]">ROTO &amp; FAB LAM</th>
                  {canWrite && <th className="px-2 py-2 font-semibold text-right w-[5%]">Del</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {schedPagination.pagedItems.length === 0 ? (
                  <tr>
                    <td colSpan={canWrite ? 8 : 7} className="px-4 py-10 text-center text-slate-400">
                      No scheduled jobs yet.
                    </td>
                  </tr>
                ) : (
                  schedPagination.pagedItems.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50/70 align-top">
                      <td className="px-2 py-2">
                        <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white font-bold text-[10px]">
                          P{e.priority}
                        </span>
                        <div className="text-[10px] text-slate-500 mt-0.5">{e.orderDate || '—'}</div>
                      </td>
                      <td className="px-2 py-2 [overflow-wrap:anywhere]">
                        <div className="font-semibold text-slate-900 leading-snug">{e.jobName}</div>
                        {e.marketingRemark && (
                          <div className="text-[10px] text-amber-800 font-medium">{e.marketingRemark}</div>
                        )}
                      </td>
                      <td className="px-2 py-2 text-[11px] [overflow-wrap:anywhere]">
                        <div className="font-semibold">
                          {e.filmSizeMm}×{e.circumMm}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {e.filmSpec} · {e.inkType} · {e.cylReady ? 'Cyl OK' : 'Wait'}
                        </div>
                      </td>
                      <td className="px-2 py-2 text-right font-bold tabular-nums">{fmt(e.numBags)}</td>
                      <td className="px-2 py-2 text-right tabular-nums">
                        <div className="font-semibold text-indigo-700">{fmt(e.metrics.mtrWithBuffer, 0)}m</div>
                        <div className="text-[10px] text-slate-500">{fmt(e.metrics.kgs, 1)} kg</div>
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">
                        <div className="font-semibold">{fmt(e.metrics.timeMinutes, 0)}m</div>
                        <div className="text-[10px] text-slate-500">{fmt(e.metrics.rotoHours, 1)}h</div>
                      </td>
                      <td className="px-2 py-2 text-[10px]">
                        <div>ROTO: <b>{fmtTimeShort(e.schedule.rotoFinishAt)}</b></div>
                        <div className="text-emerald-700">
                          LAM: <b>{fmtTimeShort(e.schedule.fabLamFinishAt)}</b>
                        </div>
                      </td>
                      {canWrite && (
                        <td className="px-2 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteBoppJob(e.id)}
                            className="p-1 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Delete schedule entry"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </ErpTableCard>
        </div>
      )}

      {/* MODAL 1: MANUAL OVERRIDE + RM CAP GUARDRAIL */}
      {overrideRow && (
        <ErpFormModal
          title="Order Balance Override & Extra Buffer"
          subtitle={`${overrideRow.displayName} (${overrideRow.skuCode})`}
          badge="MANUAL OVERRIDE · RM Capped"
          icon={<Lock className="w-4 h-4" />}
          maxWidth="xl"
          error={ovError}
          onClose={() => setOverrideRow(null)}
          onSubmit={handleSaveOverride}
          submitLabel="Apply MANUAL OVERRIDE"
          submitColor="amber"
          submitting={submitting}
        >
          <ErpFormSection
            step={1}
            title="Live Customer PO Balance vs Raw Material Capacity"
            subtitle="Manual overrides are strictly capped to Store Raw Materials + existing WIP/Ready"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-slate-500">Auto Customer PO Bal</div>
                <div className="text-base font-bold text-slate-900 mt-0.5">
                  {fmt(overrideRow.cascade.autoOrderBalPcs)} PCS
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-emerald-700">Current WIP + Ready</div>
                <div className="text-base font-bold text-emerald-900 mt-0.5">
                  {fmt(overrideRow.cascade.totalWipAndReadyNos)} PCS
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300">
                <div className="text-amber-800 font-semibold">Max RM-Allowed Target</div>
                <div className="text-base font-bold text-amber-950 mt-0.5">
                  {fmt(overrideRow.rmCap.maxAllowedTotalPcs)} PCS
                </div>
              </div>
            </div>

            {overrideRow.rmCap.bounds.length > 0 && (
              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs overflow-hidden">
                {overrideRow.rmCap.bounds.map((b) => (
                  <div
                    key={b.component}
                    className={`px-3 py-1.5 flex items-center justify-between gap-2 ${
                      b.limiting ? 'bg-amber-50/70 font-semibold text-amber-950' : 'bg-white text-slate-700'
                    }`}
                  >
                    <span>
                      {b.label} ({b.availablePoolDesc})
                    </span>
                    <span>
                      Max {fmt(b.maxTotalTargetPcs)} PCS {b.limiting ? '← Limiting RM' : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <ErpField
                label="Manual Order Balance (PCS)"
                hint="Leave equal to PO Bal or override base quantity"
              >
                <ErpInput
                  type="number"
                  min={0}
                  value={ovManualPcs}
                  onChange={(e) => setOvManualPcs(e.target.value)}
                />
              </ErpField>
              <ErpField label="Extra Buffer (REQ - EXTRA PCS)" hint="Additional safety stock PCS">
                <ErpInput
                  type="number"
                  min={0}
                  value={ovExtraPcs}
                  onChange={(e) => setOvExtraPcs(e.target.value)}
                />
              </ErpField>
            </div>

            <ErpField label="Override Reason / Note" required>
              <ErpInput
                value={ovReason}
                onChange={(e) => setOvReason(e.target.value)}
                placeholder="e.g. Festive advance dispatch buffer"
                required
              />
            </ErpField>

            {overrideRow.override.isManualOverride && (
              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={handleClearBagOverride}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Clear Override (Revert to Auto PO Sync)
                </button>
              </div>
            )}
          </ErpFormSection>
        </ErpFormModal>
      )}

      {/* MODAL 2: STAGE WIP COUNTS */}
      {stageRow && (
        <ErpFormModal
          title="Update WIP Stage Stock"
          subtitle={`${stageRow.displayName} (${stageRow.skuCode})`}
          badge="PNT / MET / LAM / CS / PB"
          maxWidth="lg"
          error={stageError}
          onClose={() => setStageRow(null)}
          onSubmit={handleSaveStageWip}
          submitLabel="Save WIP Stages"
          submitColor="emerald"
          submitting={submitting}
        >
          <ErpFormSection step={1} title="Floor Stage Balances (Total WIP Result)" subtitle="Automatically converts Slitting Feed / Metal / Laminated MTR into Bag PCS">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <ErpField label="Printed Film kg (Slitting Feed)">
                <ErpInput type="number" step="0.01" min={0} value={stPntKg} onChange={(e) => setStPntKg(e.target.value)} />
              </ErpField>
              <ErpField label="Metalized 2-Layer Film kg">
                <ErpInput type="number" step="0.01" min={0} value={stMetKg} onChange={(e) => setStMetKg(e.target.value)} />
              </ErpField>
              <ErpField label="Laminated Film (MTR)">
                <ErpInput type="number" step="0.1" min={0} value={stLamMtr} onChange={(e) => setStLamMtr(e.target.value)} />
              </ErpField>
              <ErpField label="Centre Seal (CS PCS)">
                <ErpInput type="number" step="1" min={0} value={stCsPcs} onChange={(e) => setStCsPcs(e.target.value)} />
              </ErpField>
              <ErpField label="Pinch Bottom (PB PCS)">
                <ErpInput type="number" step="1" min={0} value={stPbPcs} onChange={(e) => setStPbPcs(e.target.value)} />
              </ErpField>
              <ErpField label="Packaging & Ready FG (PCS)" hint="From Bales Stock">
                <ErpInput value={String(stageRow.wipRaw.readyFgPcs)} disabled />
              </ErpField>
            </div>
            <ErpField label="Remarks">
              <ErpInput value={stRemarks} onChange={(e) => setStRemarks(e.target.value)} placeholder="Shift / floor count note" />
            </ErpField>
          </ErpFormSection>
        </ErpFormModal>
      )}

      {/* MODAL 3: BOPP BAG SPEC & UNLAM FABRIC LINK */}
      {bomModalOpen && (
        <ErpFormModal
          title="BOPP Bag BOM & Fabric Link"
          subtitle="Party, Job Name, Pack SKU, Linked Fabric, Film, Lamination, Nivad, Thread, LDPE Liner, Cylinder, Seal/Pinch & Costing"
          badge="NEW WIP BOM"
          maxWidth="4xl"
          error={bomError}
          onClose={() => setBomModalOpen(false)}
          onSubmit={handleSaveBom}
          submitLabel="Save BOPP Bag BOM"
          submitColor="indigo"
          submitting={submitting}
        >
          <ErpFormSection step={1} title="FG Bag SKU Link">
            <ErpField label="FG Bag Item (Job Name)" required>
              <ErpSearchSelect
                options={fgSearchOpts}
                value={bomItemId}
                onChange={setBomItemId}
                placeholder="Select FG Bag SKU..."
              />
            </ErpField>
          </ErpFormSection>

          <BoppBagSpecForm
            draft={bomDraft}
            onChange={setBomDraft}
            customers={customerOptionsList}
            fabrics={unlamOptions}
            nivadSuggestions={nivadSuggestions}
            threadSuggestions={threadSuggestions}
            linerSuggestions={linerSuggestions}
            canViewRates={user.effectiveCanViewRates}
            showWipInputs={false}
          />
        </ErpFormModal>
      )}

      {/* MODAL 4: FABRIC CONSOLIDATE PLAN + OVERRIDE */}
      {fabPlanRow && (
        <ErpFormModal
          title="Fabric Consolidate Plan, Looms & Override"
          subtitle={`${fabPlanRow.displayName} (${fabPlanRow.widthInch}" · ${fabPlanRow.polymer} · Qlty ${fabPlanRow.qlty})`}
          badge="FABRIC CONSOLIDATE"
          maxWidth="2xl"
          error={fpError}
          onClose={() => setFabPlanRow(null)}
          onSubmit={handleSaveFabricPlan}
          submitLabel="Save Fabric Plan"
          submitColor="indigo"
          submitting={submitting}
        >
          <ErpFormSection step={1} title="Auto Order Sync & RM Capacity Cap">
            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-slate-500">Present Stock</div>
                <div className="font-bold text-slate-900">{fmt(fabPlanRow.presentMtr, 0)} mtr</div>
              </div>
              <div className="p-2.5 rounded-xl bg-indigo-50 border border-indigo-200">
                <div className="text-indigo-700">Auto Order Req</div>
                <div className="font-bold text-indigo-900">{fmt(fabPlanRow.orderReqMtr, 0)} mtr</div>
              </div>
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300">
                <div className="text-amber-800">Max (Stock + Granules)</div>
                <div className="font-bold text-amber-950">{fmt(fabPlanRow.rmCap.maxAllowedTotalMtr, 0)} mtr</div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <ErpField label="REQ - ORDER Override (mtr)">
                <ErpInput type="number" step="1" min={0} value={fpManualMtr} onChange={(e) => setFpManualMtr(e.target.value)} />
              </ErpField>
              <ErpField label="REQ - EXTRA Buffer (mtr)">
                <ErpInput type="number" step="1" min={0} value={fpExtraMtr} onChange={(e) => setFpExtraMtr(e.target.value)} />
              </ErpField>
              <ErpField label="Run Looms">
                <ErpInput type="number" min={0} value={fpRunLooms} onChange={(e) => setFpRunLooms(e.target.value)} />
              </ErpField>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <ErpField label="Planning Mode">
                <ErpSelect value={fpPlanMode} onChange={(e) => setFpPlanMode(e.target.value as 'PROGRAMMED' | 'MANUAL')}>
                  <option value="PROGRAMMED">PROGRAMMED</option>
                  <option value="MANUAL">MANUAL</option>
                </ErpSelect>
              </ErpField>
              <ErpField label="Loom Cap / Day (mtr)">
                <ErpInput type="number" min={100} value={fpCapPerDay} onChange={(e) => setFpCapPerDay(e.target.value)} />
              </ErpField>
              <ErpField label="Person / Supervisor">
                <ErpInput value={fpPerson} onChange={(e) => setFpPerson(e.target.value)} />
              </ErpField>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <ErpField label="Override Reason">
                <ErpInput value={fpReason} onChange={(e) => setFpReason(e.target.value)} placeholder="Optional override reason" />
              </ErpField>
              <ErpField label="Planning Remark">
                <ErpInput value={fpRemark} onChange={(e) => setFpRemark(e.target.value)} placeholder="HOLD / Loom change note" />
              </ErpField>
            </div>
            {fabPlanRow.override.isManualOverride && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleClearFabricOverride}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Clear Manual Fabric Override
                </button>
              </div>
            )}
          </ErpFormSection>

          <ErpFormSection step={2} title="Extrusion Granule Recipe (%)">
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              <ErpField label="Granule %"><ErpInput type="number" step="0.1" value={fpPctGranule} onChange={(e) => setFpPctGranule(e.target.value)} /></ErpField>
              <ErpField label="Mod %"><ErpInput type="number" step="0.1" value={fpPctMod} onChange={(e) => setFpPctMod(e.target.value)} /></ErpField>
              <ErpField label="AH %"><ErpInput type="number" step="0.1" value={fpPctAh} onChange={(e) => setFpPctAh(e.target.value)} /></ErpField>
              <ErpField label="BP %"><ErpInput type="number" step="0.1" value={fpPctBp} onChange={(e) => setFpPctBp(e.target.value)} /></ErpField>
              <ErpField label="TPT %"><ErpInput type="number" step="0.1" value={fpPctTpt} onChange={(e) => setFpPctTpt(e.target.value)} /></ErpField>
              <ErpField label="Elasto %"><ErpInput type="number" step="0.1" value={fpPctElasto} onChange={(e) => setFpPctElasto(e.target.value)} /></ErpField>
            </div>
          </ErpFormSection>
        </ErpFormModal>
      )}

      {/* MODAL 5: ADD BOPP SCHEDULE JOB */}
      {addSchedOpen && (
        <ErpFormModal
          title="Schedule Print Job on BOPP ORDER SHEET"
          subtitle="Calculates +5% buffer, 115 m/min run minutes & ROTO/FAB LAM completion"
          badge="BOPP ORDER SHEET"
          maxWidth="xl"
          error={scError}
          onClose={() => setAddSchedOpen(false)}
          onSubmit={handleAddBoppJob}
          submitLabel="Add to Schedule"
          submitColor="indigo"
          submitting={submitting}
        >
          <ErpFormSection step={1} title="Job & Film Specs">
            <ErpField label="Optional Linked FG Bag Item">
              <ErpSearchSelect
                options={fgSearchOpts}
                value={scBagItemId}
                onChange={(val) => {
                  setScBagItemId(val);
                  const found = fgBagOptions.find((x) => x.id === val);
                  if (found && !scJobName) setScJobName(found.displayName);
                }}
                placeholder="Select FG Bag SKU (optional)..."
              />
            </ErpField>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <ErpField label="Job Name" required>
                <ErpInput value={scJobName} onChange={(e) => setScJobName(e.target.value)} required />
              </ErpField>
              <ErpField label="Marketing Remark / PO">
                <ErpInput value={scRemark} onChange={(e) => setScRemark(e.target.value)} placeholder="Urgent / Party ref" />
              </ErpField>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <ErpField label="Film Size (mm)" required>
                <ErpInput type="number" step="1" value={scFilmSize} onChange={(e) => setScFilmSize(e.target.value)} required />
              </ErpField>
              <ErpField label="Circum (mm)" required>
                <ErpInput type="number" step="1" value={scCircum} onChange={(e) => setScCircum(e.target.value)} required />
              </ErpField>
              <ErpField label="Film Spec" required>
                <ErpInput value={scFilmSpec} onChange={(e) => setScFilmSpec(e.target.value)} required />
              </ErpField>
              <ErpField label="No. of Bags" required>
                <ErpInput type="number" min={1} value={scBags} onChange={(e) => setScBags(e.target.value)} required />
              </ErpField>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <ErpField label="Priority (1 = highest)">
                <ErpInput type="number" min={1} value={scPriority} onChange={(e) => setScPriority(e.target.value)} />
              </ErpField>
              <ErpField label="Ink Type">
                <ErpInput value={scInkType} onChange={(e) => setScInkType(e.target.value)} />
              </ErpField>
            </div>
          </ErpFormSection>
        </ErpFormModal>
      )}
    </div>
  );
}
