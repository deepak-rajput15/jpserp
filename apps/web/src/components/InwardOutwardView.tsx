import React, { useEffect, useState } from 'react';
import {
  CATEGORY_BY_CODE,
  DEPARTMENT_LABELS,
  KEY_CATEGORIES,
  getCategorySubTypeConfig,
  getInkCompanyOptions,
  hasPermission,
  matchesCategorySubType,
  matchesInkCompany,
  type DepartmentCode,
  type ValuationType,
} from '@jps/shared';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  FileText,
  History,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch, apiFetchBlob, type SessionUser } from '../lib/api';
import {
  ErpBanner,
  ErpField,
  ErpFormFooter,
  ErpFormSection,
  ErpFormShell,
  ErpInput,
  ErpSearchSelect,
  ErpSelect,
  erpControlClass,
} from './erp/ErpFormKit';
import { ERP_STICKY_THEAD_CLS, ErpExcelButton, ErpTableCard, usePagination } from './erp/ErpTableKit';
import { downloadExcelWorkbook, getExportDateStamp } from '../lib/excelExport';
import {
  calcFilmRollMtr,
  getCategoryUnitMeta,
  PlasticFilmRollsEditor,
  resolveDraftRowNetKg,
  type FilmRollDraft,
} from './erp/PlasticFilmRollsEditor';
import { RollsDetailsTooltip } from './erp/RollsDetailsTooltip';
import {
  ItemValuationCell,
  ValuationTypeSelector,
  getDefaultValuationFromDate,
} from './erp/ItemValuationKit';
import {
  AiVendorDocsModal,
  AiVendorInwardModal,
  type AiVendorCommitSuccess,
} from './erp/AiVendorInwardModal';

type SubTab = 'stock' | 'inward' | 'outward' | 'return' | 'ledger';

const ROLL_METER_UOMS = new Set(['ROLL', 'MTR', 'REEL']);

function categorySupportsMeters(categoryCode?: string): boolean {
  const uom = CATEGORY_BY_CODE.get(categoryCode || '')?.secondaryUom;
  return Boolean(uom && ROLL_METER_UOMS.has(uom));
}

function computeRollWeightAndMtr(params: {
  categoryCode?: string;
  gmsPerMtr: number;
  grossStr: string;
  coreStr: string;
  mtrMode: 'AUTO' | 'MANUAL';
  manualMtrStr: string;
}) {
  const supportsMtr = categorySupportsMeters(params.categoryCode) || params.gmsPerMtr > 0;
  const canAutoMtr = supportsMtr && params.gmsPerMtr > 0;
  const showMtrModeToggle = supportsMtr && (params.categoryCode === 'PLASTIC_FILM' || params.gmsPerMtr > 0);
  const effectiveMtrMode: 'AUTO' | 'MANUAL' = canAutoMtr && params.mtrMode === 'AUTO' ? 'AUTO' : 'MANUAL';
  const grossNum = Number(params.grossStr) || 0;
  const coreNum = Number(params.coreStr) || 0;
  const netKg = Math.max(0, Number((grossNum - coreNum).toFixed(3)));
  const mtrPreview = supportsMtr
    ? effectiveMtrMode === 'AUTO'
      ? Number(((netKg * 1000) / params.gmsPerMtr).toFixed(2))
      : Number(params.manualMtrStr) || 0
    : 0;
  return {
    supportsMtr,
    canAutoMtr,
    showMtrModeToggle,
    effectiveMtrMode,
    grossNum,
    coreNum,
    netKg,
    mtrPreview,
    countMeta: getCountFieldMeta(params.categoryCode),
  };
}

function getCountFieldMeta(categoryCode?: string): { label: string; unit: string } {
  const cat = CATEGORY_BY_CODE.get(categoryCode || '');
  switch (cat?.secondaryUom) {
    case 'DRUM':
      return { label: 'Drums / Cans', unit: 'Drums' };
    case 'NOS':
      return categoryCode === 'INK' ? { label: 'Drums / Buckets', unit: 'Drums' } : { label: 'Units / Nos', unit: 'Nos' };
    case 'BAG':
      return { label: 'Bags / Sacks', unit: 'Bags' };
    case 'CONE':
      return { label: 'Cones / Boxes', unit: 'Cones' };
    case 'PCS':
      return { label: 'Packets / Pcs', unit: 'Pcs' };
    case 'BOBBIN':
      return { label: 'Bobbins', unit: 'Bobbins' };
    case 'REEL':
      return { label: 'Reels', unit: 'Reels' };
    case 'ROLL':
    case 'MTR':
      return { label: 'Rolls', unit: 'Rolls' };
    default:
      return { label: 'Units / Nos', unit: 'Nos' };
  }
}

interface StockSummaryRow {
  itemId: string;
  skuCode: string;
  displayName: string;
  aliases?: string[];
  poDescriptions?: string[];
  attributes?: Record<string, unknown>;
  minStockAlert?: number;
  baseUom: string;
  categoryCode: string;
  categoryName: string;
  categoryGroup: string;
  openingNetKg: number;
  inwardNetKg: number;
  returnNetKg?: number;
  outwardNetKg: number;
  currentNetKg: number;
  currentMtr: number;
  currentNos: number;
  activeUnits: number;
  lowStock: boolean;
  valuationRate?: number | null;
  valuation?: { selectedSource?: string | null; selectedRate?: number | null } | null;
}

interface StockUnitRow {
  id: string;
  rollNo: string;
  inwardDate: string;
  companyName: string | null;
  challanNo: string | null;
  grossKg: string;
  coreKg: string;
  initialNetKg: string;
  remainingNetKg: string;
  initialMtr: string;
  remainingMtr: string;
  remainingNos: number;
  status: 'IN_STOCK' | 'PARTIAL' | 'CONSUMED' | 'REJECTED';
  ratePerKg: string | null;
  valuationRate?: number | null;
  valuation?: { selectedSource?: string | null; selectedRate?: number | null } | null;
  item: {
    id: string;
    skuCode: string;
    displayName: string;
    aliases?: string[];
    attributes: Record<string, unknown>;
    category: { code: string; name: string; group: string };
  };
  vendor: { id: string; name: string } | null;
  poReceipts?: Array<{
    invoiceDetail: string;
    po?: { poNumber: string } | null;
    poItem?: { descriptionOverride: string | null } | null;
  }>;
  ledgerEntries?: Array<{
    departmentCode: string | null;
    jobName: string | null;
  }>;
}

interface LedgerRow {
  id: string;
  movementType: string;
  entryDate: string;
  departmentCode: string | null;
  jobName: string | null;
  usedIn: string | null;
  challanNo: string | null;
  deltaNetKg: string;
  closingNetKg: string;
  deltaMtr: string;
  closingMtr: string;
  ratePerKg: string | null;
  remarks: string | null;
  item: {
    skuCode: string;
    displayName: string;
    attributes?: Record<string, unknown>;
    category: { code: string; name: string };
  };
  stockUnit: {
    rollNo: string;
    status: string;
    inwardDocument?: {
      id: string;
      invoiceNumber: string | null;
      fileName: string;
      mimeType: string;
    } | null;
    poReceipts?: Array<{
      invoiceDetail: string;
      po?: { poNumber: string } | null;
      poItem?: { descriptionOverride: string | null } | null;
    }>;
  } | null;
  vendor: { name: string } | null;
  createdBy: { empCode: string; name: string } | null;
}

interface ItemOption {
  id: string;
  skuCode: string;
  displayName: string;
  aliases?: string[];
  attributes: Record<string, unknown>;
  category: { code: string; name: string };
}

interface PartyOption {
  id: string;
  name: string;
  partyCode: string;
  roles?: string[];
  suppliedCategories?: string[];
}

function CategoryGatePrompt({
  title,
  subtitle,
  icon,
  onSelectCategory,
}: {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  onSelectCategory: (catCode: string) => void;
}) {
  return (
    <div className="flex-1 min-h-[260px] bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-6 flex flex-col items-center justify-center text-center">
      <div className="w-11 h-11 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center mb-3">
        {icon}
      </div>
      <h3 className="text-sm font-bold text-slate-900">{title}</h3>
      <p className="text-xs text-slate-500 mt-1 max-w-md">{subtitle}</p>
      <div className="flex flex-wrap justify-center gap-1.5 mt-4 max-w-3xl">
        {KEY_CATEGORIES.map((c) => (
          <button
            key={c.code}
            type="button"
            onClick={() => onSelectCategory(c.code)}
            className="h-7 px-3 rounded-lg bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-xs font-semibold text-slate-700 hover:text-indigo-700 transition-colors cursor-pointer"
          >
            {c.name}
          </button>
        ))}
      </div>
    </div>
  );
}

export function InwardOutwardView({ user }: { user: SessionUser }) {
  const [subTab, setSubTab] = useState<SubTab>('stock');
  const [stockMode, setStockMode] = useState<'units' | 'summary'>('units');
  const [stockCatCode, setStockCatCode] = useState('');
  const [stockInkCompany, setStockInkCompany] = useState('ALL');
  const [stockSubType, setStockSubType] = useState('ALL');
  const [search, setSearch] = useState('');
  const [onlyWithStock, setOnlyWithStock] = useState(true);
  const [valuationType, setValuationType] = useState<ValuationType>('LATEST_PURCHASE_PRICE');
  const [valuationFromDate, setValuationFromDate] = useState<string>(() => getDefaultValuationFromDate());

  const [stockRows, setStockRows] = useState<StockSummaryRow[]>([]);
  const [units, setUnits] = useState<StockUnitRow[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [ledgerCatCode, setLedgerCatCode] = useState('');
  const [ledgerSubType, setLedgerSubType] = useState('ALL');
  const [ledgerDateFrom, setLedgerDateFrom] = useState('');
  const [ledgerDateTo, setLedgerDateTo] = useState('');
  const [ledgerType, setLedgerType] = useState('ALL');

  const [allItems, setAllItems] = useState<ItemOption[]>([]);
  const [vendors, setVendors] = useState<PartyOption[]>([]);
  const [manufacturers, setManufacturers] = useState<PartyOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [aiInwardOpen, setAiInwardOpen] = useState(false);
  const [aiDocsOpen, setAiDocsOpen] = useState(false);
  const [pendingDeleteLedger, setPendingDeleteLedger] = useState<LedgerRow | null>(null);
  const [deletingLedgerId, setDeletingLedgerId] = useState<string | null>(null);

  // Inward form
  const [inCatCode, setInCatCode] = useState('PLASTIC_FILM');
  const [inInkCompany, setInInkCompany] = useState('ALL');
  const [inSubType, setInSubType] = useState('ALL');
  const [inItemId, setInItemId] = useState('');
  const [inDate, setInDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [inVendorId, setInVendorId] = useState('');
  const [showAllInVendors, setShowAllInVendors] = useState(false);
  const [inManufacturerId, setInManufacturerId] = useState('');
  const [showAllInManufacturers, setShowAllInManufacturers] = useState(false);
  const [inChallan, setInChallan] = useState('');
  const [inMtrMode, setInMtrMode] = useState<'AUTO' | 'MANUAL'>('MANUAL');
  const [inFilmRolls, setInFilmRolls] = useState<FilmRollDraft[]>([
    { rollNo: '', grossKg: '', coreKg: '', netKg: '', mtr: '' },
  ]);
  const [inRate, setInRate] = useState('');
  const [inRemarks, setInRemarks] = useState('');

  // Outward form (Category -> Sub-Type -> Item -> multi-roll checklist)
  interface OutwardRollPick {
    selected: boolean;
    issueKg: string;
    issueMtr: string;
    issueNos: string;
    balanceRoll: boolean;
  }
  const [activeOutwardUnits, setActiveOutwardUnits] = useState<StockUnitRow[]>([]);
  const [outCatCode, setOutCatCode] = useState('ALL');
  const [outInkCompany, setOutInkCompany] = useState('ALL');
  const [outSubType, setOutSubType] = useState('ALL');
  const [outItemId, setOutItemId] = useState('');
  const [outRollSelections, setOutRollSelections] = useState<Record<string, OutwardRollPick>>({});
  const [outDate, setOutDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [outDept, setOutDept] = useState<DepartmentCode>('LAMINATION_PRINTING');
  const [outJobName, setOutJobName] = useState('');
  const [outUsedIn, setOutUsedIn] = useState('');
  const [outRemarks, setOutRemarks] = useState('');

  // Production Balance Return form (multi-roll for both Original Roll & By-Item Film)
  interface ReturnRollPick {
    selected: boolean;
    grossKg: string;
    coreKg: string;
    netKg: string;
    mtr: string;
    nosCount: string;
  }
  const [returnableUnits, setReturnableUnits] = useState<StockUnitRow[]>([]);
  const [retMode, setRetMode] = useState<'UNIT' | 'ITEM'>('UNIT');
  const [retRollSelections, setRetRollSelections] = useState<Record<string, ReturnRollPick>>({});
  const [retCatCode, setRetCatCode] = useState('ALL');
  const [retSubType, setRetSubType] = useState('ALL');
  const [retItemId, setRetItemId] = useState('');
  const [retRollNo, setRetRollNo] = useState('');
  const [retDate, setRetDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [retDept, setRetDept] = useState<DepartmentCode>('LAMINATION_PRINTING');
  const [retJobName, setRetJobName] = useState('');
  const [retGross, setRetGross] = useState('');
  const [retCore, setRetCore] = useState('');
  const [retMtrMode, setRetMtrMode] = useState<'AUTO' | 'MANUAL'>('MANUAL');
  const [retMtr, setRetMtr] = useState('');
  const [retNos, setRetNos] = useState('1');
  const [retFilmRolls, setRetFilmRolls] = useState<FilmRollDraft[]>([
    { rollNo: '', netKg: '', mtr: '' },
  ]);
  const [retRemarks, setRetRemarks] = useState('');

  const canInward = hasPermission(user, 'INWARD_CREATE');
  const canOutward = hasPermission(user, 'OUTWARD_CREATE');
  const canDeleteLedger = hasPermission(user, 'STOCK_ADJUST');
  const canEditMarketPrice = hasPermission(user, 'MASTER_EDIT');

  interface GroupedActiveStockRow {
    itemId: string;
    item: StockUnitRow['item'];
    units: StockUnitRow[];
    totalNetKg: number;
    totalGrossKg: number;
    totalCoreKg: number;
    totalMtr: number;
    totalNos: number;
    sources: string[];
    challans: Array<{ label: string; isReturn: boolean }>;
    poDesc: { poNumber?: string | null; desc: string } | null;
    rates: string[];
    valuationRate: number | null;
    valuationSource: string | null;
    statuses: Set<StockUnitRow['status']>;
  }

  const stockSubTypeConfig = stockCatCode ? getCategorySubTypeConfig(stockCatCode) : null;

  function buildGroupedUnits(list: StockUnitRow[]): GroupedActiveStockRow[] {
    const map = new Map<string, GroupedActiveStockRow>();
    for (const u of list) {
      let g = map.get(u.item.id);
      if (!g) {
        g = {
          itemId: u.item.id,
          item: u.item,
          units: [],
          totalNetKg: 0,
          totalGrossKg: 0,
          totalCoreKg: 0,
          totalMtr: 0,
          totalNos: 0,
          sources: [],
          challans: [],
          poDesc: null,
          rates: [],
          valuationRate: u.valuationRate ?? u.valuation?.selectedRate ?? null,
          valuationSource: u.valuation?.selectedSource ?? null,
          statuses: new Set(),
        };
        map.set(u.item.id, g);
      }
      g.units.push(u);
      g.totalNetKg += Number(u.remainingNetKg || 0);
      g.totalGrossKg += Number(u.grossKg || 0);
      g.totalCoreKg += Number(u.coreKg || 0);
      g.totalMtr += Number(u.remainingMtr || 0);
      g.totalNos += Number(u.remainingNos || 0);
      const src = u.vendor?.name || u.companyName || '';
      if (src && !g.sources.includes(src)) g.sources.push(src);
      if (u.challanNo) {
        const isRet = Boolean(u.companyName?.startsWith('RETURN:'));
        if (!g.challans.some((c) => c.label === u.challanNo && c.isReturn === isRet)) {
          g.challans.push({ label: u.challanNo, isReturn: isRet });
        }
      }
      const receipt = u.poReceipts?.[0];
      if (
        !g.poDesc &&
        receipt?.poItem?.descriptionOverride &&
        receipt.poItem.descriptionOverride !== u.item.displayName
      ) {
        g.poDesc = { poNumber: receipt.po?.poNumber, desc: receipt.poItem.descriptionOverride };
      }
      if (u.ratePerKg && !g.rates.includes(u.ratePerKg)) g.rates.push(u.ratePerKg);
      if (g.valuationRate == null && (u.valuationRate != null || u.valuation?.selectedRate != null)) {
        g.valuationRate = u.valuationRate ?? u.valuation?.selectedRate ?? null;
        g.valuationSource = u.valuation?.selectedSource ?? null;
      }
      g.statuses.add(u.status);
    }
    return Array.from(map.values()).map((g) => ({
      ...g,
      units: [...g.units].sort((a, b) => a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true })),
      totalNetKg: Number(g.totalNetKg.toFixed(3)),
      totalGrossKg: Number(g.totalGrossKg.toFixed(3)),
      totalCoreKg: Number(g.totalCoreKg.toFixed(3)),
      totalMtr: Number(g.totalMtr.toFixed(2)),
    }));
  }

  const allGroupedCategoryStock = stockCatCode ? buildGroupedUnits(units) : [];
  const stockInkCompanyOptions =
    stockCatCode === 'INK' ? getInkCompanyOptions(manufacturers) : [];
  const stockInkCompanyCounts: Record<string, number> = {};
  if (stockCatCode === 'INK') {
    for (const comp of stockInkCompanyOptions) {
      stockInkCompanyCounts[comp] =
        stockMode === 'units'
          ? allGroupedCategoryStock.filter((g) => matchesInkCompany(g.item.attributes, comp)).length
          : stockRows.filter((r) => matchesInkCompany(r.attributes, comp)).length;
    }
  }
  const companyScopedGroupedStock =
    stockCatCode === 'INK' && stockInkCompany !== 'ALL'
      ? allGroupedCategoryStock.filter((g) => matchesInkCompany(g.item.attributes, stockInkCompany))
      : allGroupedCategoryStock;
  const companyScopedMatrixRows =
    stockCatCode === 'INK' && stockInkCompany !== 'ALL'
      ? stockRows.filter((r) => matchesInkCompany(r.attributes, stockInkCompany))
      : stockRows;

  const groupedActiveStock =
    stockSubTypeConfig && stockSubType !== 'ALL'
      ? companyScopedGroupedStock.filter((g) =>
        matchesCategorySubType(
          g.item.attributes,
          stockSubTypeConfig.categoryCode,
          stockSubTypeConfig.fieldKey,
          stockSubType
        )
      )
      : companyScopedGroupedStock;
  const filteredMatrixRows = !stockCatCode
    ? []
    : stockSubTypeConfig && stockSubType !== 'ALL'
      ? companyScopedMatrixRows.filter((r) =>
        matchesCategorySubType(
          r.attributes,
          stockSubTypeConfig.categoryCode,
          stockSubTypeConfig.fieldKey,
          stockSubType
        )
      )
      : companyScopedMatrixRows;

  const stockSubTypeCounts: Record<string, number> = {};
  if (stockSubTypeConfig) {
    for (const opt of stockSubTypeConfig.options) {
      stockSubTypeCounts[opt] =
        stockMode === 'units'
          ? companyScopedGroupedStock.filter((g) =>
            matchesCategorySubType(
              g.item.attributes,
              stockSubTypeConfig.categoryCode,
              stockSubTypeConfig.fieldKey,
              opt
            )
          ).length
          : companyScopedMatrixRows.filter((r) =>
            matchesCategorySubType(
              r.attributes,
              stockSubTypeConfig.categoryCode,
              stockSubTypeConfig.fieldKey,
              opt
            )
          ).length;
    }
  }

  const ledgerSubTypeConfig = ledgerCatCode ? getCategorySubTypeConfig(ledgerCatCode) : null;
  const filteredLedger = !ledgerCatCode
    ? []
    : ledgerSubTypeConfig && ledgerSubType !== 'ALL'
      ? ledger.filter((entry) =>
        matchesCategorySubType(
          entry.item.attributes,
          ledgerSubTypeConfig.categoryCode,
          ledgerSubTypeConfig.fieldKey,
          ledgerSubType
        )
      )
      : ledger;

  const ledgerSubTypeCounts: Record<string, number> = {};
  if (ledgerSubTypeConfig) {
    for (const opt of ledgerSubTypeConfig.options) {
      ledgerSubTypeCounts[opt] = ledger.filter((entry) =>
        matchesCategorySubType(
          entry.item.attributes,
          ledgerSubTypeConfig.categoryCode,
          ledgerSubTypeConfig.fieldKey,
          opt
        )
      ).length;
    }
  }

  const unitsPagination = usePagination(groupedActiveStock, 25);
  const matrixPagination = usePagination(filteredMatrixRows, 25);
  const ledgerPagination = usePagination(filteredLedger, 25);

  async function loadStockData(catOverride?: string) {
    const activeCat = catOverride !== undefined ? catOverride : stockCatCode;
    if (!activeCat) {
      setStockRows([]);
      setUnits([]);
      return;
    }
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      qs.set('categoryCode', activeCat);
      if (search.trim()) qs.set('q', search.trim());
      if (onlyWithStock) qs.set('onlyWithStock', 'true');
      const unitQs = new URLSearchParams({
        status: 'ACTIVE',
        limit: '1000',
        categoryCode: activeCat,
      });
      if (search.trim()) unitQs.set('q', search.trim());
      if (user.effectiveCanViewRates) {
        qs.set('valuationType', valuationType);
        unitQs.set('valuationType', valuationType);
        if (valuationType === 'FROM_DATE_AVG' && valuationFromDate) {
          qs.set('valuationFromDate', valuationFromDate);
          unitQs.set('valuationFromDate', valuationFromDate);
        }
      }

      const [stockRes, unitRes] = await Promise.all([
        apiFetch<{ stock: StockSummaryRow[] }>(`/api/v1/inventory/stock?${qs.toString()}`),
        apiFetch<{ units: StockUnitRow[] }>(`/api/v1/inventory/units?${unitQs.toString()}`),
      ]);
      setStockRows(stockRes.stock);
      setUnits(unitRes.units);
      unitsPagination.resetPage();
      matrixPagination.resetPage();
    } catch (e) {
      setBanner({ type: 'err', text: e instanceof Error ? e.message : 'Failed to load inventory' });
    } finally {
      setLoading(false);
    }
  }

    async function loadLedger(catOverride?: string) {
      const activeCat = catOverride !== undefined ? catOverride : ledgerCatCode;
      if (!activeCat) {
        setLedger([]);
        return;
      }
      setLoading(true);
      try {
        const qs = new URLSearchParams();
        qs.set('categoryCode', activeCat);
        if (ledgerType !== 'ALL') qs.set('movementType', ledgerType);
        if (ledgerDateFrom) qs.set('from', ledgerDateFrom);
        if (ledgerDateTo) qs.set('to', ledgerDateTo);
        if (search.trim()) qs.set('q', search.trim());
        qs.set('limit', '1000');
        const res = await apiFetch<{ entries: LedgerRow[] }>(`/api/v1/inventory/ledger?${qs.toString()}`);
        setLedger(res.entries);
        ledgerPagination.resetPage();
      } catch (e) {
        setBanner({ type: 'err', text: e instanceof Error ? e.message : 'Failed to load ledger' });
      } finally {
        setLoading(false);
      }
    }

    async function loadFormCatalogs() {
      try {
        const [itemsRes, vendorRes, mfrRes] = await Promise.all([
          apiFetch<{ items: ItemOption[] }>('/api/v1/items?limit=500'),
          apiFetch<{ parties: PartyOption[] }>('/api/v1/parties?role=VENDOR'),
          apiFetch<{ parties: PartyOption[] }>('/api/v1/parties?role=MANUFACTURER'),
        ]);
        setAllItems(itemsRes.items);
        setVendors(vendorRes.parties);
        setManufacturers(mfrRes.parties);
      } catch {
        // handled in form
      }
    }

    async function handleAiVendorSaved(res: AiVendorCommitSuccess) {
      setAiInwardOpen(false);
      setBanner({
        type: 'ok',
        text: `AI Batch Inward Saved! Created ${res.unitsCount} stock lot${res.unitsCount === 1 ? '' : 's'} (+${res.totalNetKg.toLocaleString('en-IN')} kg)${res.createdVendor ? ` • Onboarded Vendor ${res.createdVendor.name} (${res.createdVendor.partyCode})` : ''
          }`,
      });
      await Promise.all([
        loadFormCatalogs(),
        stockCatCode ? loadStockData() : Promise.resolve(),
        ledgerCatCode ? loadLedger() : Promise.resolve(),
      ]);
    }

    async function openLedgerBillFile(docId: string) {
      try {
        const { blob } = await apiFetchBlob(`/api/v1/inventory/ai-inward/docs/${docId}/file`);
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank', 'noopener,noreferrer');
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } catch (e) {
        setBanner({ type: 'err', text: e instanceof Error ? e.message : 'Failed to open archived vendor bill' });
      }
    }

    async function confirmDeleteLedgerEntry() {
      if (!pendingDeleteLedger) return;
      const target = pendingDeleteLedger;
      setDeletingLedgerId(target.id);
      try {
        const res = await apiFetch<{
          ok: boolean;
          deletedId: string;
          movementType: string;
          displayName: string;
          rollNo: string | null;
          deltaNetKg: number;
          unitDeleted: boolean;
          adjustedOpeningKg: number;
          adjustedClosingKg: number;
        }>(`/api/v1/inventory/ledger/${target.id}`, {
          method: 'DELETE',
        });
        setPendingDeleteLedger(null);
        setBanner({
          type: 'ok',
          text:
            res.movementType === 'OPENING'
              ? `Deleted OPENING entry for ${res.displayName}${res.rollNo ? ` (${res.rollNo})` : ''}. Adjusted Opening Stock: ${res.adjustedOpeningKg.toLocaleString('en-IN')} kg • Live Closing: ${res.adjustedClosingKg.toLocaleString('en-IN')} kg.`
              : `Deleted ${res.movementType} entry for ${res.displayName}${res.rollNo ? ` (${res.rollNo})` : ''}. Adjusted Item Closing Balance: ${res.adjustedClosingKg.toLocaleString('en-IN')} kg.`,
        });
        await Promise.all([
          loadLedger(),
          stockCatCode ? loadStockData() : Promise.resolve(),
          loadOutwardUnits(),
          loadReturnableUnits(),
        ]);
      } catch (e) {
        setPendingDeleteLedger(null);
        setBanner({
          type: 'err',
          text: e instanceof Error ? e.message : 'Failed to delete ledger entry',
        });
      } finally {
        setDeletingLedgerId(null);
      }
    }

    useEffect(() => {
      loadFormCatalogs();
    }, []);

    async function loadOutwardUnits() {
      try {
        const res = await apiFetch<{ units: StockUnitRow[] }>('/api/v1/inventory/units?status=ACTIVE&limit=1000');
        setActiveOutwardUnits(res.units);
      } catch {
        // handled cleanly via UI
      }
    }

    useEffect(() => {
      if (subTab === 'stock') {
        loadStockData();
      } else if (subTab === 'outward') {
        loadOutwardUnits();
      } else if (subTab === 'return') {
        loadReturnableUnits();
      } else if (subTab === 'ledger') {
        loadLedger();
      }
    }, [subTab, stockCatCode, onlyWithStock, ledgerCatCode, ledgerType, ledgerDateFrom, ledgerDateTo, valuationType, valuationFromDate]);

  async function loadReturnableUnits() {
    try {
      const res = await apiFetch<{ units: StockUnitRow[] }>('/api/v1/inventory/units?status=ALL&limit=500');
      const eligible = res.units.filter(
        (u) =>
          u.status !== 'REJECTED' &&
          Number(u.initialNetKg) > Number(u.remainingNetKg) + 0.001
      );
      setReturnableUnits(eligible);
      if (eligible.length === 0) setRetMode('ITEM');
    } catch {
      // handled cleanly via manual item return mode
    }
  }

  const inCatItems = allItems.filter((i) => i.category.code === inCatCode);
  const inInkCompanyOptions =
    inCatCode === 'INK' ? getInkCompanyOptions(manufacturers) : [];
  const inInkCompanyCounts: Record<string, number> = {};
  if (inCatCode === 'INK') {
    for (const comp of inInkCompanyOptions) {
      inInkCompanyCounts[comp] = inCatItems.filter((it) => matchesInkCompany(it.attributes, comp)).length;
    }
  }
  const inCompanyItems =
    inCatCode === 'INK' && inInkCompany !== 'ALL'
      ? inCatItems.filter((it) => matchesInkCompany(it.attributes, inInkCompany))
      : inCatItems;
  const inSubTypeConfig = getCategorySubTypeConfig(inCatCode);
  const inSubTypeCounts: Record<string, number> = {};
  if (inSubTypeConfig) {
    for (const opt of inSubTypeConfig.options) {
      inSubTypeCounts[opt] = inCompanyItems.filter((it) =>
        matchesCategorySubType(it.attributes, inSubTypeConfig.categoryCode, inSubTypeConfig.fieldKey, opt)
      ).length;
    }
  }
  const inFilteredItems = (
    inSubTypeConfig && inSubType !== 'ALL'
      ? inCompanyItems.filter((it) =>
        matchesCategorySubType(
          it.attributes,
          inSubTypeConfig.categoryCode,
          inSubTypeConfig.fieldKey,
          inSubType
        )
      )
      : inCompanyItems
  ).map((i) => ({
    value: i.id,
    label: i.displayName,
    sublabel: `${i.skuCode}${i.aliases?.length ? ` · Aliases: ${i.aliases.join(', ')}` : ''}`,
  }));

  function buildRmPartyOptions(
    parties: PartyOption[],
    catCode: string,
    showAll: boolean,
    tagPrefix: string
  ) {
    const matched = parties.filter((p) => (p.suppliedCategories ?? []).includes(catCode));
    const sorted = (showAll ? parties : matched).slice().sort((a, b) => {
      const aMatch = (a.suppliedCategories ?? []).includes(catCode) ? 0 : 1;
      const bMatch = (b.suppliedCategories ?? []).includes(catCode) ? 0 : 1;
      return aMatch - bMatch || a.name.localeCompare(b.name);
    });
    const options = sorted.map((p) => {
      const rmTags = (p.suppliedCategories ?? [])
        .map((c) => CATEGORY_BY_CODE.get(c)?.name ?? c)
        .join(', ');
      return {
        value: p.id,
        label: p.name,
        sublabel: [p.partyCode, rmTags ? `${tagPrefix}: ${rmTags}` : null].filter(Boolean).join(' • '),
      };
    });
    return { matched, options };
  }

  const { matched: rmMatchedVendors, options: vendorOptions } = buildRmPartyOptions(
    vendors,
    inCatCode,
    showAllInVendors,
    'Supplies'
  );
  const { matched: rmMatchedManufacturers, options: manufacturerOptions } = buildRmPartyOptions(
    manufacturers,
    inCatCode,
    showAllInManufacturers,
    'Mfrs'
  );
  const selectedInManufacturer = manufacturers.find((m) => m.id === inManufacturerId);

  const selectedInCat = CATEGORY_BY_CODE.get(inCatCode);
  const selectedInItem = allItems.find((i) => i.id === inItemId);
  const selectedInGmsPerMtr = Number(selectedInItem?.attributes?.gmsPerMtr || 0);
  const inUnitMeta = getCategoryUnitMeta(inCatCode);
  const {
    supportsMtr: inSupportsMtr,
    canAutoMtr: inCanAutoMtr,
    showMtrModeToggle: inShowMtrModeToggle,
    effectiveMtrMode: inEffectiveMtrMode,
  } = computeRollWeightAndMtr({
    categoryCode: inCatCode,
    gmsPerMtr: selectedInGmsPerMtr,
    grossStr: '0',
    coreStr: '0',
    mtrMode: inMtrMode,
    manualMtrStr: '0',
  });

  const isFilmInward = inCatCode === 'PLASTIC_FILM';
  const filmInTotalNet = Number(
    inFilmRolls.reduce((s, r) => s + resolveDraftRowNetKg(r), 0).toFixed(3)
  );
  const filmInTotalMtr = Number(
    inFilmRolls
      .reduce((s, r) => {
        const net = resolveDraftRowNetKg(r);
        const m =
          inEffectiveMtrMode === 'AUTO' && selectedInGmsPerMtr > 0 && net > 0
            ? Number(((net * 1000) / selectedInGmsPerMtr).toFixed(2))
            : Number(r.mtr) || 0;
        return s + m;
      }, 0)
      .toFixed(2)
  );

  // Outward multi-roll cascading filters & totals
  const outCatCounts: Record<string, number> = {};
  for (const u of activeOutwardUnits) {
    const code = u.item.category.code;
    outCatCounts[code] = (outCatCounts[code] || 0) + 1;
  }
  const outCategoryTabs = KEY_CATEGORIES.filter(
    (c, idx) => idx < 17 || (outCatCounts[c.code] || 0) > 0
  );
  const outSubTypeConfig =
    outCatCode !== 'ALL' ? getCategorySubTypeConfig(outCatCode) : null;
  const outUnitsByCat =
    outCatCode === 'ALL'
      ? activeOutwardUnits
      : activeOutwardUnits.filter((u) => u.item.category.code === outCatCode);
  const outInkCompanyOptions =
    outCatCode === 'INK' ? getInkCompanyOptions(manufacturers) : [];
  const outInkCompanyCounts: Record<string, number> = {};
  if (outCatCode === 'INK') {
    for (const comp of outInkCompanyOptions) {
      outInkCompanyCounts[comp] = outUnitsByCat.filter((u) => matchesInkCompany(u.item.attributes, comp)).length;
    }
  }
  const outUnitsByCompany =
    outCatCode === 'INK' && outInkCompany !== 'ALL'
      ? outUnitsByCat.filter((u) => matchesInkCompany(u.item.attributes, outInkCompany))
      : outUnitsByCat;
  const outSubTypeCounts: Record<string, number> = {};
  if (outSubTypeConfig) {
    for (const opt of outSubTypeConfig.options) {
      outSubTypeCounts[opt] = outUnitsByCompany.filter((u) =>
        matchesCategorySubType(
          u.item.attributes,
          outSubTypeConfig.categoryCode,
          outSubTypeConfig.fieldKey,
          opt
        )
      ).length;
    }
  }
  const outUnitsBySubType =
    outSubTypeConfig && outSubType !== 'ALL'
      ? outUnitsByCompany.filter((u) =>
        matchesCategorySubType(
          u.item.attributes,
          outSubTypeConfig.categoryCode,
          outSubTypeConfig.fieldKey,
          outSubType
        )
      )
      : outUnitsByCompany;

  const outItemGroupMap = new Map<
    string,
    { item: StockUnitRow['item']; count: number; totalKg: number; totalMtr: number }
  >();
  for (const u of outUnitsBySubType) {
    const prev = outItemGroupMap.get(u.item.id);
    const remKg = Number(u.remainingNetKg) || 0;
    const remMtr = Number(u.remainingMtr) || 0;
    if (prev) {
      prev.count += 1;
      prev.totalKg = Number((prev.totalKg + remKg).toFixed(3));
      prev.totalMtr = Number((prev.totalMtr + remMtr).toFixed(2));
    } else {
      outItemGroupMap.set(u.item.id, {
        item: u.item,
        count: 1,
        totalKg: remKg,
        totalMtr: remMtr,
      });
    }
  }
  const outItemOptions = Array.from(outItemGroupMap.values())
    .sort((a, b) => a.item.displayName.localeCompare(b.item.displayName))
    .map(({ item, count, totalKg, totalMtr }) => {
      const um = getCategoryUnitMeta(item.category.code);
      return {
        value: item.id,
        label: item.displayName,
        sublabel: `${count} ${count === 1 ? um.singular : um.plural} • ${totalKg.toLocaleString()} kg${totalMtr > 0 ? ` • ${totalMtr.toLocaleString()} m` : ''
          } • ${item.skuCode}`,
      };
    });

  const outItemUnits = (
    outItemId
      ? activeOutwardUnits.filter((u) => u.item.id === outItemId)
      : []
  )
    .slice()
    .sort((a, b) => a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true }));

  const outSelectedItemSummary = outItemId ? outItemGroupMap.get(outItemId) : undefined;
  const outUnitMeta = getCategoryUnitMeta(
    outItemUnits[0]?.item.category.code || (outCatCode !== 'ALL' ? outCatCode : 'PLASTIC_FILM')
  );
  const outSupportsMtr =
    outItemUnits.length === 0 ||
    categorySupportsMeters(outItemUnits[0]?.item.category.code) ||
    outItemUnits.some((u) => Number(u.remainingMtr) > 0);
  const outTotalAvailKg = Number(
    outItemUnits.reduce((s, u) => s + (Number(u.remainingNetKg) || 0), 0).toFixed(3)
  );
  const outTotalAvailMtr = Number(
    outItemUnits.reduce((s, u) => s + (Number(u.remainingMtr) || 0), 0).toFixed(2)
  );
  const outSelectedLines = outItemUnits
    .map((u) => ({ unit: u, pick: outRollSelections[u.id] }))
    .filter((x): x is { unit: StockUnitRow; pick: OutwardRollPick } => Boolean(x.pick?.selected));
  const outTotalIssueKg = Number(
    outSelectedLines.reduce((s, x) => s + (Number(x.pick.issueKg) || 0), 0).toFixed(3)
  );
  const outTotalIssueMtr = Number(
    outSelectedLines.reduce((s, x) => s + (Number(x.pick.issueMtr) || 0), 0).toFixed(2)
  );
  const outClosingKg = Math.max(0, Number((outTotalAvailKg - outTotalIssueKg).toFixed(3)));

  // Balance return derived helpers (Category -> Sub-Type -> Item -> Roll cascading filter)
  const retUnitCatCounts: Record<string, number> = {};
  for (const u of returnableUnits) {
    const cCode = u.item.category.code;
    retUnitCatCounts[cCode] = (retUnitCatCounts[cCode] || 0) + 1;
  }
  const retCategoryTabs = KEY_CATEGORIES.filter(
    (c, idx) => idx < 17 || (retUnitCatCounts[c.code] || 0) > 0
  );
  const retEffectiveCatForItems =
    retMode === 'ITEM' && retCatCode === 'ALL' ? 'PLASTIC_FILM' : retCatCode;
  const retSubTypeConfig =
    retEffectiveCatForItems !== 'ALL' ? getCategorySubTypeConfig(retEffectiveCatForItems) : null;

  const retUnitsByCategory =
    retCatCode === 'ALL'
      ? returnableUnits
      : returnableUnits.filter((u) => u.item.category.code === retCatCode);
  const retUnitsBySubType =
    retSubTypeConfig && retSubType !== 'ALL'
      ? retUnitsByCategory.filter((u) =>
        matchesCategorySubType(
          u.item.attributes,
          retSubTypeConfig.categoryCode,
          retSubTypeConfig.fieldKey,
          retSubType
        )
      )
      : retUnitsByCategory;

  const retCatItemsAll = allItems.filter((i) =>
    retEffectiveCatForItems === 'ALL' ? true : i.category.code === retEffectiveCatForItems
  );
  const retSubTypeCounts: Record<string, number> = {};
  if (retSubTypeConfig) {
    for (const opt of retSubTypeConfig.options) {
      retSubTypeCounts[opt] =
        retMode === 'UNIT'
          ? retUnitsByCategory.filter((u) =>
            matchesCategorySubType(
              u.item.attributes,
              retSubTypeConfig.categoryCode,
              retSubTypeConfig.fieldKey,
              opt
            )
          ).length
          : retCatItemsAll.filter((it) =>
            matchesCategorySubType(
              it.attributes,
              retSubTypeConfig.categoryCode,
              retSubTypeConfig.fieldKey,
              opt
            )
          ).length;
    }
  }

  const retFilteredUnits = retItemId
    ? retUnitsBySubType.filter((u) => u.item.id === retItemId)
    : retUnitsBySubType;

  // In UNIT mode, offer unique items present in matching returnable rolls; in ITEM mode, offer catalog items
  const retUnitItemRollCounts = new Map<string, number>();
  const retUnitItemMap = new Map<string, StockUnitRow['item']>();
  for (const u of retUnitsBySubType) {
    retUnitItemRollCounts.set(u.item.id, (retUnitItemRollCounts.get(u.item.id) || 0) + 1);
    if (!retUnitItemMap.has(u.item.id)) retUnitItemMap.set(u.item.id, u.item);
  }
  const retFilterItemOptions =
    retMode === 'UNIT'
      ? Array.from(retUnitItemMap.values())
        .sort((a, b) => a.displayName.localeCompare(b.displayName))
        .map((it) => ({
          value: it.id,
          label: it.displayName,
          sublabel: `${retUnitItemRollCounts.get(it.id) || 0} returnable roll(s) • ${it.skuCode}${it.aliases?.length ? ` · ${it.aliases.join(', ')}` : ''
            }`,
        }))
      : (retSubTypeConfig && retSubType !== 'ALL'
        ? retCatItemsAll.filter((it) =>
          matchesCategorySubType(
            it.attributes,
            retSubTypeConfig.categoryCode,
            retSubTypeConfig.fieldKey,
            retSubType
          )
        )
        : retCatItemsAll
      ).map((i) => ({
        value: i.id,
        label: i.displayName,
        sublabel: `${i.skuCode}${i.aliases?.length ? ` · Aliases: ${i.aliases.join(', ')}` : ''}`,
      }));

  const retSelectedUnitEntries =
    retMode === 'UNIT'
      ? retFilteredUnits
        .map((u) => ({ unit: u, pick: retRollSelections[u.id] }))
        .filter((x): x is { unit: StockUnitRow; pick: ReturnRollPick } => Boolean(x.pick?.selected))
      : [];
  const firstSelectedRetUnit = retSelectedUnitEntries[0]?.unit;
  const selectedRetManualItem = allItems.find((i) => i.id === retItemId);
  const retIsFilmByItem = retMode === 'ITEM' && retEffectiveCatForItems === 'PLASTIC_FILM';
  const retActiveCatCode =
    retMode === 'UNIT'
      ? firstSelectedRetUnit?.item.category.code || (retCatCode !== 'ALL' ? retCatCode : '')
      : retEffectiveCatForItems;
  const retActiveGmsPerMtr = Number(
    (retMode === 'UNIT'
      ? firstSelectedRetUnit?.item.attributes?.gmsPerMtr ?? selectedRetManualItem?.attributes?.gmsPerMtr
      : selectedRetManualItem?.attributes?.gmsPerMtr) || 0
  );
  const {
    supportsMtr: retSupportsMtr,
    canAutoMtr: retCanAutoMtr,
    showMtrModeToggle: retShowMtrModeToggle,
    effectiveMtrMode: retEffectiveMtrMode,
    grossNum: retGrossNum,
    coreNum: retCoreNum,
    netKg: retNetPreview,
    mtrPreview: retAutoMtrPreview,
    countMeta: retCountMeta,
  } = computeRollWeightAndMtr({
    categoryCode: retActiveCatCode || undefined,
    gmsPerMtr: retActiveGmsPerMtr,
    grossStr: retGross,
    coreStr: retCore,
    mtrMode: retMtrMode,
    manualMtrStr: retMtr,
  });

  function getRetUnitRowCalc(u: StockUnitRow, pick?: ReturnRollPick) {
    const isFilm = u.item.category.code === 'PLASTIC_FILM';
    const supportsMtr = categorySupportsMeters(u.item.category.code);
    const gms = Number(u.item.attributes?.gmsPerMtr || 0);
    const issuedKg = Math.max(0, Number((Number(u.initialNetKg) - Number(u.remainingNetKg)).toFixed(3)));
    const grossKg = isFilm ? 0 : Number(pick?.grossKg) || 0;
    const coreKg = isFilm ? 0 : Number(pick?.coreKg) || 0;
    const netKg = isFilm
      ? Math.max(0, Number((Number(pick?.netKg) || 0).toFixed(3)))
      : Math.max(0, Number((grossKg - coreKg).toFixed(3)));
    const mtr = !supportsMtr
      ? 0
      : retMtrMode === 'AUTO' && gms > 0
        ? netKg > 0
          ? Number(calcFilmRollMtr(netKg, gms)) || 0
          : 0
        : Math.max(0, Number((Number(pick?.mtr) || 0).toFixed(2)));
    const exceeds = netKg > issuedKg + 0.001;
    return { isFilm, supportsMtr, gms, issuedKg, grossKg, coreKg, netKg, mtr, exceeds };
  }

  const retUnitAnySupportsMtr =
    retSelectedUnitEntries.length > 0
      ? retSelectedUnitEntries.some((x) => categorySupportsMeters(x.unit.item.category.code))
      : retFilteredUnits.some((u) => categorySupportsMeters(u.item.category.code));
  const retUnitAnyCanAutoMtr =
    retSelectedUnitEntries.length > 0
      ? retSelectedUnitEntries.some(
        (x) => categorySupportsMeters(x.unit.item.category.code) && Number(x.unit.item.attributes?.gmsPerMtr || 0) > 0
      )
      : retFilteredUnits.some(
        (u) => categorySupportsMeters(u.item.category.code) && Number(u.item.attributes?.gmsPerMtr || 0) > 0
      );
  const retUnitShowNonFilmWt =
    retSelectedUnitEntries.length > 0
      ? retSelectedUnitEntries.some((x) => x.unit.item.category.code !== 'PLASTIC_FILM')
      : retFilteredUnits.some((u) => u.item.category.code !== 'PLASTIC_FILM');
  const retUnitTotalNetKg = Number(
    retSelectedUnitEntries.reduce((s, { unit, pick }) => s + getRetUnitRowCalc(unit, pick).netKg, 0).toFixed(3)
  );
  const retUnitTotalMtr = Number(
    retSelectedUnitEntries.reduce((s, { unit, pick }) => s + getRetUnitRowCalc(unit, pick).mtr, 0).toFixed(2)
  );
  const retUnitAnyExceeds = retSelectedUnitEntries.some(
    ({ unit, pick }) => getRetUnitRowCalc(unit, pick).exceeds
  );
  const filmRetTotalNet = Number(
    retFilmRolls.reduce((s, r) => s + (Number(r.netKg) || 0), 0).toFixed(3)
  );
  const filmRetTotalMtr = Number(
    retFilmRolls
      .reduce((s, r) => {
        const m =
          retEffectiveMtrMode === 'AUTO' && retActiveGmsPerMtr > 0
            ? Number(calcFilmRollMtr(Number(r.netKg) || 0, retActiveGmsPerMtr)) || 0
            : Number(r.mtr) || 0;
        return s + m;
      }, 0)
      .toFixed(2)
  );

  function makeFullRollPick(unit: StockUnitRow): OutwardRollPick {
    return {
      selected: true,
      issueKg: String(Number(unit.remainingNetKg)),
      issueMtr: Number(unit.remainingMtr) > 0 ? String(Number(unit.remainingMtr)) : '',
      issueNos: String(Math.max(1, Number(unit.remainingNos) || 1)),
      balanceRoll: false,
    };
  }

  function jumpToIssueGroup(groupUnits: StockUnitRow[]) {
    const first = groupUnits[0];
    if (!first) return;
    setBanner(null);
    setOutCatCode(first.item.category.code);
    setOutInkCompany('ALL');
    setOutSubType('ALL');
    setOutItemId(first.item.id);
    setOutRollSelections(
      groupUnits.length === 1 ? { [first.id]: makeFullRollPick(first) } : {}
    );
    setSubTab('outward');
  }

  function toggleOutwardRoll(unit: StockUnitRow, checked?: boolean) {
    setOutRollSelections((prev) => {
      const cur = prev[unit.id];
      const nextChecked = checked !== undefined ? checked : !cur?.selected;
      if (!nextChecked) {
        const copy = { ...prev };
        delete copy[unit.id];
        return copy;
      }
      return {
        ...prev,
        [unit.id]: cur?.selected ? cur : makeFullRollPick(unit),
      };
    });
  }

  function selectOutwardRollCount(rawCount: string) {
    const cnt = Math.max(0, Math.min(outItemUnits.length, Math.floor(Number(rawCount) || 0)));
    const next: Record<string, OutwardRollPick> = {};
    for (let i = 0; i < cnt; i += 1) {
      const u = outItemUnits[i];
      next[u.id] = outRollSelections[u.id]?.selected
        ? outRollSelections[u.id]
        : makeFullRollPick(u);
    }
    setOutRollSelections(next);
  }

  function updateOutwardRollWeight(unit: StockUnitRow, nextKgStr: string) {
    const availKg = Number(unit.remainingNetKg) || 0;
    const availMtr = Number(unit.remainingMtr) || 0;
    const gmsPerMtr = Number(unit.item.attributes?.gmsPerMtr || 0);
    const enteredKg = Number(nextKgStr) || 0;
    const isPartial = enteredKg > 0 && enteredKg < availKg - 0.001;
    let nextMtrStr = '';
    if (enteredKg > 0) {
      if (gmsPerMtr > 0) {
        nextMtrStr = calcFilmRollMtr(enteredKg, gmsPerMtr);
      } else if (availMtr > 0 && availKg > 0) {
        nextMtrStr = String(Number(((enteredKg / availKg) * availMtr).toFixed(2)));
      }
    }
    setOutRollSelections((prev) => ({
      ...prev,
      [unit.id]: {
        selected: true,
        issueKg: nextKgStr,
        issueMtr: nextMtrStr,
        issueNos: prev[unit.id]?.issueNos ?? String(Math.max(1, Number(unit.remainingNos) || 1)),
        balanceRoll: isPartial,
      },
    }));
  }

  function resetInwardForm() {
    setInFilmRolls([{ rollNo: '', grossKg: '', coreKg: '', netKg: '', mtr: '' }]);
    setInChallan('');
    setInRate('');
    setInRemarks('');
  }

  function handleInCategoryChange(nextCatCode: string) {
    setInCatCode(nextCatCode);
    setInInkCompany('ALL');
    setInSubType('ALL');
    setInItemId('');
    setShowAllInVendors(false);
    if (inVendorId) {
      const cur = vendors.find((v) => v.id === inVendorId);
      if (!(cur?.suppliedCategories ?? []).includes(nextCatCode)) setInVendorId('');
    }
    setShowAllInManufacturers(false);
    if (inManufacturerId) {
      const curMfr = manufacturers.find((m) => m.id === inManufacturerId);
      if (!(curMfr?.suppliedCategories ?? []).includes(nextCatCode)) setInManufacturerId('');
    }
    setInFilmRolls([{ rollNo: '', grossKg: '', coreKg: '', netKg: '', mtr: '' }]);
    setInMtrMode('MANUAL');
  }

  function handleInSubTypeChange(opt: string) {
    setInSubType(opt);
    if (opt !== 'ALL' && inItemId && inSubTypeConfig) {
      const cur = inCatItems.find((x) => x.id === inItemId);
      if (
        cur &&
        !matchesCategorySubType(cur.attributes, inSubTypeConfig.categoryCode, inSubTypeConfig.fieldKey, opt)
      ) {
        setInItemId('');
      }
    }
  }

  function handleInMtrModeChange(m: 'AUTO' | 'MANUAL') {
    setInMtrMode(m);
    if (m === 'AUTO' && selectedInGmsPerMtr > 0) {
      setInFilmRolls((prev) =>
        prev.map((r) => ({
          ...r,
          mtr:
            Number(r.netKg) > 0
              ? calcFilmRollMtr(Number(r.netKg), selectedInGmsPerMtr)
              : r.mtr,
        }))
      );
    }
  }

  async function submitInward(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    const invalidIdx = inFilmRolls.findIndex((r) => resolveDraftRowNetKg(r) <= 0);
    if (invalidIdx !== -1) {
      setBanner({
        type: 'err',
        text: `${inUnitMeta.singular} #${invalidIdx + 1}: Please enter Net Weight > 0 kg (or Gross Kg > Core Kg).`,
      });
      return;
    }
    setSubmitting(true);
    try {
      const payloadRolls = inFilmRolls.map((r) => {
        const netKg = resolveDraftRowNetKg(r);
        const mtr =
          inEffectiveMtrMode === 'AUTO' && selectedInGmsPerMtr > 0
            ? Number(((netKg * 1000) / selectedInGmsPerMtr).toFixed(2))
            : Number(r.mtr) || 0;
        return {
          rollNo: r.rollNo.trim(),
          grossKg: (r.grossKg ?? '').trim() !== '' ? Number(r.grossKg) : undefined,
          coreKg: (r.coreKg ?? '').trim() !== '' ? Number(r.coreKg) : undefined,
          netKg,
          mtr,
        };
      });

      const res = await apiFetch<{
        unit: { rollNo: string; initialNetKg: string };
        count?: number;
      }>('/api/v1/inventory/inward', {
        method: 'POST',
        body: JSON.stringify({
          entryDate: inDate,
          itemId: inItemId,
          vendorId: inVendorId || null,
          companyName: selectedInManufacturer?.name || '',
          challanNo: inChallan,
          mtrMode: inEffectiveMtrMode,
          mtr: filmInTotalMtr,
          nosCount: inFilmRolls.length,
          balanceRoll: true,
          ratePerKg: user.effectiveCanViewRates && inRate ? Number(inRate) : null,
          remarks: inRemarks,
          rolls: payloadRolls,
        }),
      });
      setBanner({
        type: 'ok',
        text:
          (res.count ?? 1) > 1
            ? `Inward GRN Saved! ${res.count} ${inUnitMeta.plural} created (${filmInTotalNet} kg Net total • first: ${res.unit.rollNo})`
            : `Inward GRN Saved! ${inUnitMeta.singular}/Lot: ${res.unit.rollNo} (${res.unit.initialNetKg} kg Net)`,
      });
      resetInwardForm();
      await loadStockData();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Inward failed' });
    } finally {
      setSubmitting(false);
    }
  }

  async function submitOutward(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    if (outSelectedLines.length === 0) {
      setBanner({ type: 'err', text: 'Please select at least 1 available roll to issue.' });
      return;
    }
    for (const { unit, pick } of outSelectedLines) {
      const kg = Number(pick.issueKg);
      const avail = Number(unit.remainingNetKg);
      if (!Number.isFinite(kg) || kg <= 0) {
        setBanner({ type: 'err', text: `Roll ${unit.rollNo}: Enter Issue Weight (> 0 kg).` });
        return;
      }
      if (kg > avail + 0.0001) {
        setBanner({ type: 'err', text: `Roll ${unit.rollNo}: Issue Weight (${kg} kg) exceeds available (${avail} kg).` });
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        updatedUnit: { rollNo: string; remainingNetKg: string; status: string };
        count?: number;
      }>('/api/v1/inventory/outward', {
        method: 'POST',
        body: JSON.stringify({
          entryDate: outDate,
          items: outSelectedLines.map(({ unit, pick }) => {
            const avail = Number(unit.remainingNetKg) || 0;
            const kg = Number(pick.issueKg);
            return {
              stockUnitId: unit.id,
              issueKg: kg,
              issueMtr: Number(pick.issueMtr) || 0,
              issueNos: Number(pick.issueNos) || 0,
              balanceRoll: avail - kg > 0.001,
            };
          }),
          departmentCode: outDept,
          jobName: outJobName,
          usedIn: outUsedIn,
          remarks: outRemarks,
        }),
      });
      const cnt = res.count ?? outSelectedLines.length;
      setBanner({
        type: 'ok',
        text:
          cnt > 1
            ? `Issued ${cnt} Rolls (${outTotalIssueKg} kg) to ${outDept} • Job: ${outJobName}`
            : `Issued from ${res.updatedUnit.rollNo} (${outTotalIssueKg} kg) to ${outDept} (${res.updatedUnit.status} • Rem: ${res.updatedUnit.remainingNetKg} kg)`,
      });
      setOutRollSelections({});
      setOutJobName('');
      setOutUsedIn('');
      setOutRemarks('');
      await Promise.all([loadOutwardUnits(), loadStockData()]);
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Outward failed' });
    } finally {
      setSubmitting(false);
    }
  }

  function makeEmptyReturnPick(): ReturnRollPick {
    return { selected: true, grossKg: '', coreKg: '', netKg: '', mtr: '', nosCount: '1' };
  }

  function syncReturnMetaFromUnit(picked: StockUnitRow) {
    const gms = Number(picked.item.attributes?.gmsPerMtr || 0);
    if (gms > 0 && categorySupportsMeters(picked.item.category.code)) {
      setRetMtrMode('AUTO');
    }
    const lastOut = picked.ledgerEntries?.[0];
    if (lastOut?.departmentCode && lastOut.departmentCode in DEPARTMENT_LABELS) {
      setRetDept(lastOut.departmentCode as DepartmentCode);
    }
    if (lastOut?.jobName && !retJobName.trim()) {
      setRetJobName(lastOut.jobName);
    }
  }

  function toggleReturnRoll(unit: StockUnitRow, checked?: boolean) {
    const isCurrentlyEmpty = retSelectedUnitEntries.length === 0;
    setRetRollSelections((prev) => {
      const cur = prev[unit.id];
      const nextChecked = checked !== undefined ? checked : !cur?.selected;
      if (!nextChecked) {
        const copy = { ...prev };
        delete copy[unit.id];
        return copy;
      }
      return {
        ...prev,
        [unit.id]: cur?.selected ? cur : makeEmptyReturnPick(),
      };
    });
    if ((checked ?? !retRollSelections[unit.id]?.selected) && isCurrentlyEmpty) {
      syncReturnMetaFromUnit(unit);
    }
  }

  function selectReturnRollCount(rawCount: string) {
    const cnt = Math.max(0, Math.min(retFilteredUnits.length, Math.floor(Number(rawCount) || 0)));
    const next: Record<string, ReturnRollPick> = {};
    for (let i = 0; i < cnt; i += 1) {
      const u = retFilteredUnits[i];
      next[u.id] = retRollSelections[u.id]?.selected
        ? retRollSelections[u.id]
        : makeEmptyReturnPick();
    }
    setRetRollSelections(next);
    if (cnt > 0 && retSelectedUnitEntries.length === 0) {
      syncReturnMetaFromUnit(retFilteredUnits[0]);
    }
  }

  function updateReturnRollField(u: StockUnitRow, patch: Partial<ReturnRollPick>) {
    const isFilm = u.item.category.code === 'PLASTIC_FILM';
    const supportsMtr = categorySupportsMeters(u.item.category.code);
    const gms = Number(u.item.attributes?.gmsPerMtr || 0);
    setRetRollSelections((prev) => {
      const base = prev[u.id] || makeEmptyReturnPick();
      const updated: ReturnRollPick = { ...base, ...patch, selected: true };
      const netKg = isFilm
        ? Number(updated.netKg) || 0
        : Math.max(0, (Number(updated.grossKg) || 0) - (Number(updated.coreKg) || 0));
      if (supportsMtr && retMtrMode === 'AUTO' && gms > 0 && patch.mtr === undefined) {
        updated.mtr = netKg > 0 ? calcFilmRollMtr(netKg, gms) : '';
      }
      return { ...prev, [u.id]: updated };
    });
  }

  function handleRetMtrModeChange(nextMode: 'AUTO' | 'MANUAL') {
    setRetMtrMode(nextMode);
    if (nextMode !== 'AUTO') return;
    if (retMode === 'ITEM' && retIsFilmByItem && retActiveGmsPerMtr > 0) {
      setRetFilmRolls((prev) =>
        prev.map((r) => ({
          ...r,
          mtr: Number(r.netKg) > 0 ? calcFilmRollMtr(Number(r.netKg) || 0, retActiveGmsPerMtr) : '',
        }))
      );
    } else if (retMode === 'UNIT') {
      setRetRollSelections((prev) => {
        const next: Record<string, ReturnRollPick> = {};
        for (const [id, pick] of Object.entries(prev)) {
          const u = returnableUnits.find((row) => row.id === id);
          if (!u) {
            next[id] = pick;
            continue;
          }
          const isFilm = u.item.category.code === 'PLASTIC_FILM';
          const gms = Number(u.item.attributes?.gmsPerMtr || 0);
          const netKg = isFilm
            ? Number(pick.netKg) || 0
            : Math.max(0, (Number(pick.grossKg) || 0) - (Number(pick.coreKg) || 0));
          next[id] =
            categorySupportsMeters(u.item.category.code) && gms > 0
              ? { ...pick, mtr: netKg > 0 ? calcFilmRollMtr(netKg, gms) : '' }
              : pick;
        }
        return next;
      });
    }
  }

  function resetReturnForm() {
    setRetRollSelections({});
    setRetItemId('');
    setRetRollNo('');
    setRetJobName('');
    setRetGross('');
    setRetCore('');
    setRetMtr('');
    setRetNos('1');
    setRetFilmRolls([{ rollNo: '', netKg: '', mtr: '' }]);
    setRetRemarks('');
  }

  async function submitReturn(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);

    let payload: Record<string, unknown>;
    let returnedTotalKg = 0;

    if (retMode === 'UNIT') {
      if (retSelectedUnitEntries.length === 0) {
        setBanner({ type: 'err', text: 'Please select at least 1 returned roll from the table.' });
        return;
      }
      const itemsPayload = [];
      for (const { unit, pick } of retSelectedUnitEntries) {
        const calc = getRetUnitRowCalc(unit, pick);
        if (calc.netKg <= 0) {
          setBanner({
            type: 'err',
            text: calc.isFilm
              ? `Enter Net Weight (> 0 Kg) for roll ${unit.rollNo}.`
              : `Enter Gross Weight greater than Core Kg for roll ${unit.rollNo}.`,
          });
          return;
        }
        if (calc.exceeds) {
          setBanner({
            type: 'err',
            text: `Return weight (${calc.netKg} kg) exceeds issued max (${calc.issuedKg} kg) on roll ${unit.rollNo}.`,
          });
          return;
        }
        itemsPayload.push({
          stockUnitId: unit.id,
          ...(calc.isFilm
            ? { netKg: calc.netKg, grossKg: 0, coreKg: 0 }
            : { grossKg: calc.grossKg, coreKg: calc.coreKg }),
          mtr: calc.mtr,
          nosCount: Math.max(1, Number(pick.nosCount) || 1),
        });
        returnedTotalKg += calc.netKg;
      }
      returnedTotalKg = Number(returnedTotalKg.toFixed(3));
      payload = {
        entryDate: retDate,
        departmentCode: retDept,
        jobName: retJobName,
        mtrMode: retUnitAnyCanAutoMtr ? retMtrMode : 'MANUAL',
        remarks: retRemarks,
        items: itemsPayload,
      };
    } else if (retIsFilmByItem) {
      if (!retItemId) {
        setBanner({ type: 'err', text: 'Please select a Plastic Film specification.' });
        return;
      }
      const invalidIdx = retFilmRolls.findIndex((r) => !(Number(r.netKg) > 0));
      if (invalidIdx !== -1 || retFilmRolls.length === 0) {
        setBanner({
          type: 'err',
          text: `Enter valid Net Weight (> 0 Kg) for Roll #${invalidIdx === -1 ? 1 : invalidIdx + 1}.`,
        });
        return;
      }
      returnedTotalKg = filmRetTotalNet;
      payload = {
        entryDate: retDate,
        itemId: retItemId,
        departmentCode: retDept,
        jobName: retJobName,
        mtrMode: retEffectiveMtrMode,
        remarks: retRemarks,
        rolls: retFilmRolls.map((r) => {
          const nKg = Number(Number(r.netKg).toFixed(3));
          const m =
            retEffectiveMtrMode === 'AUTO' && retActiveGmsPerMtr > 0
              ? Number(calcFilmRollMtr(nKg, retActiveGmsPerMtr)) || 0
              : Number(r.mtr) || 0;
          return {
            rollNo: r.rollNo.trim() ? r.rollNo.trim().toUpperCase() : undefined,
            netKg: nKg,
            mtr: m,
          };
        }),
      };
    } else {
      if (!retItemId) {
        setBanner({ type: 'err', text: 'Please select a Material / Specification.' });
        return;
      }
      if (retGrossNum <= retCoreNum || retNetPreview <= 0) {
        setBanner({ type: 'err', text: 'Gross Weight must be greater than Core / Tare Kg.' });
        return;
      }
      returnedTotalKg = retNetPreview;
      payload = {
        entryDate: retDate,
        itemId: retItemId,
        rollNo: retRollNo,
        departmentCode: retDept,
        jobName: retJobName,
        grossKg: retGrossNum,
        coreKg: retCoreNum,
        mtrMode: retEffectiveMtrMode,
        mtr: retAutoMtrPreview,
        nosCount: Number(retNos) || 1,
        remarks: retRemarks,
      };
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        updatedUnit: { rollNo: string; remainingNetKg: string; status: string };
        updatedUnits?: Array<{ rollNo: string; remainingNetKg: string }>;
        count?: number;
      }>('/api/v1/inventory/return', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const returnedUnits = res.updatedUnits?.length ? res.updatedUnits : [res.updatedUnit];
      setBanner({
        type: 'ok',
        text:
          returnedUnits.length > 1
            ? `Balance Returns Saved! ${returnedUnits.length} rolls (${returnedUnits
              .map((u) => u.rollNo)
              .join(', ')}) • +${returnedTotalKg} kg back in Store`
            : `Balance Roll Returned! ${res.updatedUnit.rollNo} (+${returnedTotalKg} kg back in Store • Closing: ${res.updatedUnit.remainingNetKg} kg)`,
      });
      resetReturnForm();
      await Promise.all([loadStockData(), loadReturnableUnits()]);
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Balance return failed' });
    } finally {
      setSubmitting(false);
    }
  }

  const isListingTab = subTab === 'stock' || subTab === 'ledger';

  return (
    <div className={isListingTab ? 'h-full min-h-0 flex flex-col gap-2.5' : 'space-y-1.5 pb-1'}>
      {/* Fixed Top Module Sub-Nav (Ultra-Compact) */}
      <div className="shrink-0 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-1.5">
        {[
          { id: 'stock' as const, label: 'Live Stock & Rolls', sub: 'Closing Balance & Lots', icon: Boxes, active: 'border-indigo-600 bg-indigo-50/70 text-indigo-900' },
          { id: 'inward' as const, label: '+ Inward Entry (GRN)', sub: 'Vendor Purchase Receive', icon: ArrowDownLeft, active: 'border-emerald-600 bg-emerald-50/70 text-emerald-900' },
          { id: 'outward' as const, label: '- Outward Issue', sub: 'Issue Roll to Dept / Job', icon: ArrowUpRight, active: 'border-amber-600 bg-amber-50/70 text-amber-900' },
          { id: 'return' as const, label: '+ Balance Return', sub: 'Prod Leftover Roll to Store', icon: RotateCcw, active: 'border-teal-600 bg-teal-50/70 text-teal-900' },
          { id: 'ledger' as const, label: 'Movement Ledger', sub: 'Full Audit History', icon: History, active: 'border-slate-700 bg-slate-100 text-slate-900' },
        ].map((t) => {
          const Icon = t.icon;
          const isAct = subTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => {
                setBanner(null);
                setSubTab(t.id);
              }}
              className={`text-left rounded-xl border py-1 px-2.5 transition-all cursor-pointer flex items-center justify-between gap-2 ${isAct ? `${t.active} ring-2 ring-slate-900/5` : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-bold truncate leading-tight">{t.label}</div>
                <div className="text-[10px] opacity-70 truncate leading-tight">{t.sub}</div>
              </div>
              <Icon className="w-3.5 h-3.5 opacity-80 shrink-0" />
            </button>
          );
        })}
      </div>

      <ErpBanner banner={banner} />

      {/* TAB 1: LIVE STOCK & ROLLS */}
      {subTab === 'stock' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2.5">
          <div className="shrink-0 bg-white rounded-xl border border-slate-200/90 py-2.5 px-3 shadow-2xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  setStockMode('units');
                  unitsPagination.resetPage();
                }}
                className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer ${stockMode === 'units' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
              >
                Live Stock{stockCatCode ? ` (${groupedActiveStock.length} RM • ${groupedActiveStock.reduce((s, g) => s + g.units.length, 0)} Lots)` : ''}
              </button>
              <button
                onClick={() => {
                  setStockMode('summary');
                  matrixPagination.resetPage();
                }}
                className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer ${stockMode === 'summary' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
              >
                Item Closing Matrix{stockCatCode ? ` (${filteredMatrixRows.length})` : ''}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 justify-end">
              <ErpSelect
                uiSize="sm"
                value={stockCatCode}
                onChange={(e) => {
                  setStockCatCode(e.target.value);
                  setStockInkCompany('ALL');
                  setStockSubType('ALL');
                }}
                wrapperClassName="min-w-[165px] max-w-[205px]"
              >
                <option value="">-- Select Category --</option>
                {KEY_CATEGORIES.map((c) => (
                  <option key={c.code} value={c.code}>{c.name}</option>
                ))}
              </ErpSelect>
              {stockCatCode === 'INK' && (
                <ErpSelect
                  uiSize="sm"
                  value={stockInkCompany}
                  onChange={(e) => {
                    setStockInkCompany(e.target.value);
                    setStockSubType('ALL');
                    unitsPagination.resetPage();
                    matrixPagination.resetPage();
                  }}
                  wrapperClassName="min-w-[135px] max-w-[170px]"
                >
                  <option value="ALL">
                    All Company ({stockMode === 'units' ? allGroupedCategoryStock.length : stockRows.length})
                  </option>
                  {stockInkCompanyOptions.map((comp) => (
                    <option key={comp} value={comp}>
                      {comp} ({stockInkCompanyCounts[comp] ?? 0})
                    </option>
                  ))}
                </ErpSelect>
              )}
              {stockSubTypeConfig && (
                <ErpSelect
                  uiSize="sm"
                  value={stockSubType}
                  onChange={(e) => {
                    setStockSubType(e.target.value);
                    unitsPagination.resetPage();
                    matrixPagination.resetPage();
                  }}
                  wrapperClassName="min-w-[140px] max-w-[180px]"
                >
                  <option value="ALL">
                    All {stockSubTypeConfig.label} ({stockMode === 'units' ? companyScopedGroupedStock.length : companyScopedMatrixRows.length})
                  </option>
                  {stockSubTypeConfig.options.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt} ({stockSubTypeCounts[opt] ?? 0})
                    </option>
                  ))}
                </ErpSelect>
              )}
              {stockMode === 'summary' && stockCatCode && (
                <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer px-1.5 whitespace-nowrap">
                  <input type="checkbox" checked={onlyWithStock} onChange={(e) => setOnlyWithStock(e.target.checked)} className="accent-indigo-600" />
                  Stock &gt; 0
                </label>
              )}
              <div className="relative w-44 sm:w-52">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && stockCatCode && loadStockData()}
                  placeholder="Search Roll No, Item, PO Desc..."
                  className={`${erpControlClass('sm')} w-full pl-8 pr-2.5`}
                />
              </div>
              <button
                type="button"
                disabled={!stockCatCode}
                onClick={() => loadStockData()}
                className="h-8 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Filter
              </button>
              {user.effectiveCanViewRates && stockCatCode && (
                <ValuationTypeSelector
                  compact
                  valuationType={valuationType}
                  onChangeType={setValuationType}
                  fromDate={valuationFromDate}
                  onChangeFromDate={setValuationFromDate}
                />
              )}
              {stockCatCode && (
                <ErpExcelButton
                  compact
                  disabled={stockMode === 'units' ? groupedActiveStock.length === 0 : filteredMatrixRows.length === 0}
                  onClick={() => {
                    const showRates = user.effectiveCanViewRates;
                    if (stockMode === 'units') {
                      downloadExcelWorkbook({
                        fileName: `JPS_Live_Stock_Units_${stockCatCode}_${getExportDateStamp()}.xlsx`,
                        sheets: [
                          {
                            name: 'Active Stock Rolls',
                            title: `JPS Cloud ERP — Live Store Stock (${stockCatCode})`,
                            subtitle: `Exported: ${getExportDateStamp()} · Grouped Items: ${groupedActiveStock.length}${showRates ? ` · Valuation: ${valuationType}` : ''}`,
                            headers: [
                              'S/N',
                              'SKU Code',
                              'Item Name',
                              'Category',
                              'Roll Count',
                              'Roll Nos',
                              'Vendor / Source',
                              'Remaining Net (kg)',
                              'Remaining Mtr',
                              'Remaining Nos',
                              ...(showRates ? [`Valuation (${valuationType})`, 'Last Lot Rate'] : []),
                              'Status',
                            ],
                            rows: groupedActiveStock.map((g, i) => [
                              i + 1,
                              g.item.skuCode,
                              g.item.displayName,
                              g.item.category.name,
                              g.units.length,
                              g.units.map((u) => u.rollNo).join(', '),
                              g.sources.join(', '),
                              g.totalNetKg,
                              g.totalMtr,
                              g.totalNos,
                              ...(showRates ? [g.valuationRate, g.rates[0] ? Number(g.rates[0]) : null] : []),
                              g.statuses.size === 1 ? Array.from(g.statuses)[0] : 'PARTIAL',
                            ]),
                          },
                        ],
                      });
                    } else {
                      downloadExcelWorkbook({
                        fileName: `JPS_Stock_Summary_${stockCatCode}_${getExportDateStamp()}.xlsx`,
                        sheets: [
                          {
                            name: 'Stock Summary',
                            title: `JPS Cloud ERP — Store Stock Summary (${stockCatCode})`,
                            subtitle: `Exported: ${getExportDateStamp()} · Items: ${filteredMatrixRows.length}${showRates ? ` · Valuation: ${valuationType}` : ''}`,
                            headers: [
                              'S/N',
                              'SKU Code',
                              'Item Name',
                              'Category',
                              'Opening (kg)',
                              '+ Inward (kg)',
                              '+ Return (kg)',
                              '- Outward (kg)',
                              'Closing Net (kg)',
                              'Active Rolls',
                              ...(showRates ? [`Valuation (${valuationType})`] : []),
                            ],
                            rows: filteredMatrixRows.map((r, i) => [
                              i + 1,
                              r.skuCode,
                              r.displayName,
                              r.categoryName,
                              r.openingNetKg,
                              r.inwardNetKg,
                              r.returnNetKg ?? 0,
                              r.outwardNetKg,
                              r.currentNetKg,
                              r.activeUnits,
                              ...(showRates ? [r.valuationRate ?? r.valuation?.selectedRate ?? null] : []),
                            ]),
                          },
                        ],
                      });
                    }
                  }}
                />
              )}
              <button
                type="button"
                onClick={() => setAiDocsOpen(true)}
                className="h-8 px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-slate-500" />
                AI Bills
              </button>
              {canInward && (
                <button
                  type="button"
                  onClick={() => setAiInwardOpen(true)}
                  className="h-8 px-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-bold shadow-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Upload Bill / PO (AI)
                </button>
              )}
            </div>
          </div>

          {!stockCatCode ? (
            <CategoryGatePrompt
              title="Select a Category (or Sub-Category) to View Live Stock"
              subtitle="Pick a material category below or from the dropdown above to display active rolls, remaining weights, and closing stock balances."
              icon={<Boxes className="w-5 h-5" />}
              onSelectCategory={(code) => {
                setStockCatCode(code);
                setStockSubType('ALL');
              }}
            />
          ) : stockMode === 'units' ? (
            <ErpTableCard pagination={unitsPagination} itemLabel="active stock items">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead className={ERP_STICKY_THEAD_CLS}>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2.5 px-3 font-semibold">S/N &amp; Roll / Lot</th>
                    <th className="py-2.5 px-3 font-semibold">Item &amp; Category</th>
                    <th className="py-2.5 px-3 font-semibold">Vendor / Source</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Remaining Net</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Rolls / Mtr</th>
                    {user.effectiveCanViewRates && <th className="py-2.5 px-3 font-semibold text-right">Rate</th>}
                    <th className="py-2.5 px-3 font-semibold">Status</th>
                    {canOutward && <th className="py-2.5 px-3 font-semibold text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr><td colSpan={8} className="py-8 text-center text-slate-400">Loading active stock...</td></tr>
                  ) : unitsPagination.pagedItems.length === 0 ? (
                    <tr><td colSpan={8} className="py-8 text-center text-slate-400">No active stock found.</td></tr>
                  ) : (
                    unitsPagination.pagedItems.map((g, rowIdx) => {
                      const singleUnit = g.units.length === 1 ? g.units[0] : null;
                      const rollWord =
                        g.item.category.code === 'PLASTIC_FILM' || g.totalMtr > 0
                          ? 'Roll'
                          : 'Lot';
                      const primaryTooltipLabel =
                        g.totalMtr > 0 || g.units.length > 1 || g.item.category.code === 'PLASTIC_FILM'
                          ? `${g.units.length} ${rollWord}${g.units.length > 1 ? 's' : ''}`
                          : `${g.totalNos} nos`;
                      const secondaryTooltipLabel =
                        g.totalMtr > 0
                          ? `${g.totalMtr.toLocaleString()} m`
                          : g.units.length > 1 && g.totalNos > 0
                            ? `${g.totalNos} nos`
                            : undefined;
                      const statusLabel =
                        g.statuses.size === 1
                          ? Array.from(g.statuses)[0]
                          : 'PARTIAL';

                      return (
                        <tr key={g.itemId} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 font-mono text-xs">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                                {unitsPagination.startIndex + rowIdx + 1}.
                              </span>
                              {singleUnit ? (
                                <span className="font-bold text-indigo-700">{singleUnit.rollNo}</span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 font-bold text-indigo-700 whitespace-nowrap">
                                  {g.units.length} Rolls
                                </span>
                              )}
                            </div>
                            {!singleUnit && (
                              <div className="text-[10.5px] text-slate-400 truncate max-w-[180px] mt-0.5">
                                {g.units.slice(0, 3).map((u) => u.rollNo).join(', ')}
                                {g.units.length > 3 ? ` +${g.units.length - 3}` : ''}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-900">{g.item.displayName}</div>
                            <div className="text-[11px] text-slate-500">{g.item.category.name}</div>
                            {g.poDesc && (
                              <div className="mt-0.5 inline-flex items-center px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-[10px] font-medium text-sky-800">
                                PO Desc ({g.poDesc.poNumber || 'PO'}): {g.poDesc.desc}
                              </div>
                            )}
                            {g.item.aliases && g.item.aliases.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-0.5">
                                {g.item.aliases.map((al) => (
                                  <span
                                    key={al}
                                    className="px-1.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[10px] font-mono text-indigo-700"
                                  >
                                    Alias: {al}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-600" title={g.sources.join(', ')}>
                            <div className="flex items-center gap-1 flex-wrap">
                              <span>{g.sources[0] || '—'}</span>
                              {g.sources.length > 1 && (
                                <span className="px-1.5 py-0 rounded bg-slate-100 text-[10px] font-semibold text-slate-500">
                                  +{g.sources.length - 1}
                                </span>
                              )}
                            </div>
                            {g.challans.length === 1 && (
                              <div className="text-[11px] text-slate-400">
                                {g.challans[0].isReturn ? `Job/Ref: ${g.challans[0].label}` : `Ch: ${g.challans[0].label}`}
                              </div>
                            )}
                            {g.challans.length > 1 && (
                              <div className="text-[11px] text-slate-400">
                                {g.challans.length} challans/refs
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="font-bold text-emerald-700">
                              {g.totalNetKg.toLocaleString()} kg
                            </div>
                            {singleUnit && Number(singleUnit.coreKg) > 0 && (
                              <div className="text-[10px] font-normal text-slate-400">
                                Gross {Number(singleUnit.grossKg)} − Core {Number(singleUnit.coreKg)}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums">
                            <RollsDetailsTooltip
                              rolls={g.units}
                              primaryText={primaryTooltipLabel}
                              secondaryText={secondaryTooltipLabel}
                              totalKg={g.totalNetKg}
                              totalMtr={g.totalMtr}
                              rowIdx={rowIdx}
                            />
                          </td>
                          {user.effectiveCanViewRates && (
                            <td className="py-2.5 px-3 text-right">
                              <ItemValuationCell
                                itemId={g.itemId}
                                itemName={g.item.displayName}
                                uom="KG"
                                valuationType={valuationType}
                                fromDate={valuationFromDate}
                                rate={g.valuationRate ?? (g.rates[0] ? Number(g.rates[0]) : null)}
                                source={g.valuationSource}
                                canEditMarketPrice={canEditMarketPrice}
                                onMarketPriceSaved={() => void loadStockData()}
                              />
                            </td>
                          )}
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${statusLabel === 'IN_STOCK' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                              }`}>
                              {statusLabel}
                            </span>
                          </td>
                          {canOutward && (
                            <td className="py-2.5 px-3 text-right">
                              <button
                                onClick={() => jumpToIssueGroup(g.units)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
                              >
                                <Send className="w-3 h-3" /> Issue
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </ErpTableCard>
          ) : (
            <ErpTableCard pagination={matrixPagination} itemLabel="stock items">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead className={ERP_STICKY_THEAD_CLS}>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2.5 px-3 font-semibold">Item</th>
                    <th className="py-2.5 px-3 font-semibold">Alias / Coded Names</th>
                    <th className="py-2.5 px-3 font-semibold">Category</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Opening (kg)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">+ Inward (kg)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">+ Return (kg)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">- Outward (kg)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Closing Net (kg)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Active Rolls</th>
                    {user.effectiveCanViewRates && (
                      <th className="py-2.5 px-3 font-semibold text-right">Valuation</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {matrixPagination.pagedItems.length === 0 ? (
                    <tr><td colSpan={user.effectiveCanViewRates ? 10 : 9} className="py-8 text-center text-slate-400">No items matching current filters.</td></tr>
                  ) : (
                    matrixPagination.pagedItems.map((r) => (
                      <tr key={r.itemId} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">{r.displayName}</div>
                          <div className="text-[11px] font-mono text-slate-400">{r.skuCode}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          {(r.aliases && r.aliases.length > 0) || (r.poDescriptions && r.poDescriptions.length > 0) ? (
                            <div className="flex flex-wrap gap-1">
                              {(r.aliases ?? []).map((al) => (
                                <span
                                  key={al}
                                  className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[10px] font-mono font-semibold text-indigo-800"
                                >
                                  {al}
                                </span>
                              ))}
                              {(r.poDescriptions ?? [])
                                .filter((d) => d !== r.displayName)
                                .slice(0, 3)
                                .map((d) => (
                                  <span
                                    key={d}
                                    title={`PO Print Description mapped to ${r.displayName}`}
                                    className="px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-[10px] font-medium text-sky-800"
                                  >
                                    PO: {d}
                                  </span>
                                ))}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600">{r.categoryName}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{r.openingNetKg.toLocaleString()}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">+{r.inwardNetKg.toLocaleString()}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-teal-700">+{(r.returnNetKg ?? 0).toLocaleString()}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">-{r.outwardNetKg.toLocaleString()}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-slate-900">
                          {r.currentNetKg.toLocaleString()} kg
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs">{r.activeUnits}</td>
                        {user.effectiveCanViewRates && (
                          <td className="py-2.5 px-3 text-right">
                            <ItemValuationCell
                              itemId={r.itemId}
                              itemName={r.displayName}
                              uom={r.baseUom}
                              valuationType={valuationType}
                              fromDate={valuationFromDate}
                              rate={r.valuationRate ?? r.valuation?.selectedRate ?? null}
                              source={r.valuation?.selectedSource ?? null}
                              canEditMarketPrice={canEditMarketPrice}
                              onMarketPriceSaved={() => void loadStockData()}
                            />
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </ErpTableCard>
          )}
        </div>
      )}

      {/* TAB 2: INWARD ENTRY (GRN) */}
      {subTab === 'inward' &&
        (!canInward ? (
          <div className="p-8 text-center text-sm text-amber-800 bg-amber-50 rounded-2xl border border-amber-200">Inward permission required.</div>
        ) : (
          <ErpFormShell
            title="Material Inward Entry (GRN)"
            subtitle="Creates a tracked Roll/Drum/Lot StockUnit and appends an INWARD ledger record"
            badge="Store Receive"
            compact
            rightAction={
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAiDocsOpen(true)}
                  className="h-8 px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-500" />
                  Stored AI Bills
                </button>
                <button
                  type="button"
                  onClick={() => setAiInwardOpen(true)}
                  className="h-8 px-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-bold shadow-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Upload Vendor Bill / PO (AI)
                </button>
              </div>
            }
            onSubmit={submitInward}
          >
            <ErpFormSection step={1} compact title="Material & Receipt Details">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                <ErpField label="Material Category" required className="md:col-span-3">
                  <ErpSelect
                    required
                    value={inCatCode}
                    onChange={(e) => handleInCategoryChange(e.target.value)}
                    className="!h-9 !text-xs"
                  >
                    <optgroup label="Raw Materials (KEY 1–8)">
                      {KEY_CATEGORIES.slice(0, 17)
                        .filter((c) => c.group === 'RM')
                        .map((c) => (
                          <option key={c.code} value={c.code}>{c.name}</option>
                        ))}
                    </optgroup>
                    <optgroup label="WIP, Fabrics &amp; Other">
                      {KEY_CATEGORIES.slice(0, 17)
                        .filter((c) => c.group !== 'RM')
                        .map((c) => (
                          <option key={c.code} value={c.code}>{c.name}</option>
                        ))}
                    </optgroup>
                  </ErpSelect>
                </ErpField>

                {inCatCode === 'INK' && (
                  <ErpField label="Ink Company" className="md:col-span-2">
                    <ErpSelect
                      value={inInkCompany}
                      onChange={(e) => {
                        const nextComp = e.target.value;
                        setInInkCompany(nextComp);
                        setInSubType('ALL');
                        if (nextComp !== 'ALL' && inItemId) {
                          const cur = inCatItems.find((x) => x.id === inItemId);
                          if (cur && !matchesInkCompany(cur.attributes, nextComp)) {
                            setInItemId('');
                          }
                        }
                      }}
                      className="!h-9 !text-xs"
                    >
                      <option value="ALL">All ({inCatItems.length})</option>
                      {inInkCompanyOptions.map((comp) => (
                        <option key={comp} value={comp}>
                          {comp} ({inInkCompanyCounts[comp] ?? 0})
                        </option>
                      ))}
                    </ErpSelect>
                  </ErpField>
                )}

                {inSubTypeConfig && (
                  <ErpField label={inSubTypeConfig.label} className="md:col-span-2">
                    <ErpSelect
                      value={inSubType}
                      onChange={(e) => handleInSubTypeChange(e.target.value)}
                      className="!h-9 !text-xs"
                    >
                      <option value="ALL">All ({inCompanyItems.length})</option>
                      {inSubTypeConfig.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt} ({inSubTypeCounts[opt] ?? 0})
                        </option>
                      ))}
                    </ErpSelect>
                  </ErpField>
                )}

                <ErpField
                  label="Material / Specification"
                  required
                  className={inCatCode === 'INK' ? 'md:col-span-3' : inSubTypeConfig ? 'md:col-span-5' : 'md:col-span-7'}
                >
                  <ErpSearchSelect
                    required
                    options={inFilteredItems}
                    value={inItemId}
                    className="!h-9 !text-xs"
                    placeholder={
                      inSubTypeConfig && inSubType !== 'ALL'
                        ? `Search ${inFilteredItems.length} ${inSubType} items (incl. aliases)...`
                        : `Search ${inFilteredItems.length} items (incl. aliases)...`
                    }
                    onChange={(val) => {
                      setInItemId(val);
                      const chosen = allItems.find((i) => i.id === val);
                      const chosenGmsPerMtr = Number(chosen?.attributes?.gmsPerMtr || 0);
                      setInMtrMode(chosenGmsPerMtr > 0 ? 'AUTO' : 'MANUAL');
                      if (chosen?.attributes?.manufacturer && typeof chosen.attributes.manufacturer === 'string') {
                        const mfrLower = chosen.attributes.manufacturer.trim().toLowerCase();
                        const matchedMfr =
                          manufacturers.find((m) => m.name.toLowerCase() === mfrLower) ||
                          manufacturers.find(
                            (m) =>
                              m.name.toLowerCase().includes(mfrLower) ||
                              mfrLower.includes(m.name.toLowerCase())
                          );
                        if (matchedMfr) {
                          setInManufacturerId(matchedMfr.id);
                          if (!(matchedMfr.suppliedCategories ?? []).includes(inCatCode)) {
                            setShowAllInManufacturers(true);
                          }
                        }
                      }
                      if (user.effectiveCanViewRates && chosen?.attributes?.presentPrice) {
                        setInRate(String(chosen.attributes.presentPrice));
                      }
                      const defPackWt = Number(chosen?.attributes?.drumWtKg || chosen?.attributes?.bagWtKg || 0);
                      if (defPackWt > 0) {
                        setInFilmRolls((prev) =>
                          prev.map((r) =>
                            resolveDraftRowNetKg(r) <= 0 && !(r.grossKg || '').trim()
                              ? { ...r, netKg: String(defPackWt) }
                              : r
                          )
                        );
                      }
                    }}
                  />
                </ErpField>

                <ErpField label="Inward Date" required className="md:col-span-2">
                  <ErpInput type="date" required value={inDate} onChange={(e) => setInDate(e.target.value)} className="!h-9 !text-xs" />
                </ErpField>
              </div>
            </ErpFormSection>

            <ErpFormSection step={2} compact title="Supplier, Brand, Challan & Rate">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
                <ErpField
                  label="Vendor / Supplier"
                  className={user.effectiveCanViewRates ? 'lg:col-span-4' : 'lg:col-span-5'}
                  hint={
                    vendors.length > rmMatchedVendors.length ? (
                      <button
                        type="button"
                        onClick={() => setShowAllInVendors((s) => !s)}
                        className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                      >
                        {showAllInVendors
                          ? `RM Only (${rmMatchedVendors.length})`
                          : `Show All (${vendors.length})`}
                      </button>
                    ) : rmMatchedVendors.length > 0 ? (
                      `${rmMatchedVendors.length} ${selectedInCat?.name || 'RM'}`
                    ) : undefined
                  }
                >
                  <ErpSearchSelect
                    options={vendorOptions}
                    value={inVendorId}
                    className="!h-9 !text-xs"
                    placeholder={
                      showAllInVendors
                        ? `Search all ${vendors.length} vendors...`
                        : rmMatchedVendors.length > 0
                          ? `Search ${rmMatchedVendors.length} ${selectedInCat?.name || 'RM'} vendor${rmMatchedVendors.length > 1 ? 's' : ''}...`
                          : `No ${selectedInCat?.name || 'RM'} vendor tagged (click Show All)`
                    }
                    onChange={setInVendorId}
                  />
                </ErpField>

                <ErpField
                  label="Company / Mfd Brand"
                  className={user.effectiveCanViewRates ? 'lg:col-span-3' : 'lg:col-span-4'}
                  hint={
                    manufacturers.length > rmMatchedManufacturers.length || inManufacturerId ? (
                      <span className="inline-flex items-center gap-2">
                        {manufacturers.length > rmMatchedManufacturers.length && (
                          <button
                            type="button"
                            onClick={() => setShowAllInManufacturers((s) => !s)}
                            className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                          >
                            {showAllInManufacturers
                              ? `RM Only (${rmMatchedManufacturers.length})`
                              : `Show All (${manufacturers.length})`}
                          </button>
                        )}
                        {inManufacturerId && (
                          <button
                            type="button"
                            onClick={() => setInManufacturerId('')}
                            className="text-[11px] font-semibold text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                      </span>
                    ) : rmMatchedManufacturers.length > 0 ? (
                      `${rmMatchedManufacturers.length} ${selectedInCat?.name || 'RM'}`
                    ) : undefined
                  }
                >
                  <ErpSearchSelect
                    options={manufacturerOptions}
                    value={inManufacturerId}
                    className="!h-9 !text-xs"
                    placeholder={
                      manufacturers.length === 0
                        ? 'No manufacturers in Vendors & Parties'
                        : showAllInManufacturers
                          ? `Search all ${manufacturers.length} manufacturers...`
                          : rmMatchedManufacturers.length > 0
                            ? `Search ${rmMatchedManufacturers.length} ${selectedInCat?.name || 'RM'} manufacturer${rmMatchedManufacturers.length > 1 ? 's' : ''}...`
                            : `No ${selectedInCat?.name || 'RM'} mfr tagged (click Show All)`
                    }
                    onChange={setInManufacturerId}
                  />
                </ErpField>

                <ErpField label="Challan / Bill No" className="lg:col-span-3">
                  <ErpInput type="text" value={inChallan} onChange={(e) => setInChallan(e.target.value)} placeholder="CH-1042" className="!h-9 !text-xs" />
                </ErpField>

                {user.effectiveCanViewRates && (
                  <ErpField label="Purchase Rate" className="lg:col-span-2">
                    <ErpInput type="number" step="0.01" placeholder="0.00" unit="₹/Kg" value={inRate} onChange={(e) => setInRate(e.target.value)} className="!h-9 !text-xs" />
                  </ErpField>
                )}
              </div>
            </ErpFormSection>

            <ErpFormSection
              step={3}
              compact
              title={
                isFilmInward
                  ? 'Plastic Film Roll Bifurcation (Net Weight & Length)'
                  : `${selectedInCat?.name || 'Material'} ${inUnitMeta.singular} Bifurcation (Enter ${inUnitMeta.plural} count to split rows)`
              }
              tinted
              rightSlot={
                inSupportsMtr ? (
                  <div className="flex items-center gap-2">
                    <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                      Mtr Mode{inCanAutoMtr ? ` (${selectedInGmsPerMtr} g/m)` : ''}:
                    </span>
                    <div className="grid grid-cols-2 gap-0.5 bg-slate-200/80 p-0.5 rounded-lg h-7 w-36">
                      {(['AUTO', 'MANUAL'] as const).map((m) => {
                        const isAutoDisabled = m === 'AUTO' && !inCanAutoMtr;
                        const active = inEffectiveMtrMode === m;
                        return (
                          <button
                            key={m}
                            type="button"
                            disabled={isAutoDisabled}
                            onClick={() => handleInMtrModeChange(m)}
                            className={`rounded-md text-[11px] font-semibold transition-colors ${active
                                ? 'bg-indigo-600 text-white shadow-2xs cursor-pointer'
                                : isAutoDisabled
                                  ? 'text-slate-400 cursor-not-allowed'
                                  : 'text-slate-600 hover:text-slate-900 cursor-pointer'
                              }`}
                          >
                            {m}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-mono font-bold">
                    {inFilmRolls.length} {inFilmRolls.length === 1 ? inUnitMeta.singular : inUnitMeta.plural} • Net: {filmInTotalNet} kg
                  </span>
                )
              }
            >
              <div className="space-y-2">
                <PlasticFilmRollsEditor
                  categoryCode={inCatCode}
                  rolls={inFilmRolls}
                  onChange={setInFilmRolls}
                  minRolls={1}
                  gmsPerMtr={selectedInGmsPerMtr}
                  autoCalcMtr={inEffectiveMtrMode === 'AUTO'}
                  lockMtr={inEffectiveMtrMode === 'AUTO'}
                  defaultUnitWeightKg={Number(
                    selectedInItem?.attributes?.drumWtKg || selectedInItem?.attributes?.bagWtKg || 0
                  )}
                  rollNoPrefix="RL"
                />
              </div>

              <div className="pt-0.5">
                <ErpInput
                  type="text"
                  value={inRemarks}
                  onChange={(e) => setInRemarks(e.target.value)}
                  placeholder="Inward remarks (optional)"
                  className="!h-8 !text-xs"
                />
              </div>
            </ErpFormSection>

            <ErpFormFooter
              onReset={resetInwardForm}
              submitLabel="Save Inward GRN"
              submitColor="emerald"
              compact
              submitting={submitting}
            />
          </ErpFormShell>
        ))}

      {/* TAB 3: OUTWARD ISSUE */}
      {subTab === 'outward' &&
        (!canOutward ? (
          <div className="p-8 text-center text-sm text-amber-800 bg-amber-50 rounded-2xl border border-amber-200">Outward issue permission required.</div>
        ) : (
          <ErpFormShell
            title="Material Outward Issue (Dept / Job)"
            subtitle="Pick Material to see all available rolls, select how many rolls to issue, and allocate atomically"
            badge="Multi-Roll Issue"
            compact
            onSubmit={submitOutward}
          >
            <ErpFormSection
              step={1}
              compact
              title={`Material & Available ${outUnitMeta.plural}`}
              rightSlot={
                outItemId && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-mono font-bold">
                    Available: {outTotalAvailKg} kg{outTotalAvailMtr > 0 ? ` • ${outTotalAvailMtr} m` : ''} ({outItemUnits.length}{' '}
                    {outItemUnits.length === 1 ? outUnitMeta.singular.toLowerCase() : outUnitMeta.plural.toLowerCase()})
                  </span>
                )
              }
            >
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                <ErpField label="Material Category" className="md:col-span-3">
                  <ErpSelect
                    value={outCatCode}
                    onChange={(e) => {
                      setOutCatCode(e.target.value);
                      setOutInkCompany('ALL');
                      setOutSubType('ALL');
                      setOutItemId('');
                      setOutRollSelections({});
                    }}
                    className="!h-9 !text-xs"
                  >
                    <option value="ALL">All Categories ({activeOutwardUnits.length})</option>
                    <optgroup label="Raw Materials (KEY 1–8)">
                      {outCategoryTabs
                        .filter((c) => c.group === 'RM')
                        .map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.name} ({outCatCounts[c.code] || 0})
                          </option>
                        ))}
                    </optgroup>
                    <optgroup label="WIP, Fabrics &amp; Finished">
                      {outCategoryTabs
                        .filter((c) => c.group !== 'RM')
                        .map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.name} ({outCatCounts[c.code] || 0})
                          </option>
                        ))}
                    </optgroup>
                  </ErpSelect>
                </ErpField>

                {outCatCode === 'INK' && (
                  <ErpField label="Ink Company" className="md:col-span-2">
                    <ErpSelect
                      value={outInkCompany}
                      onChange={(e) => {
                        setOutInkCompany(e.target.value);
                        setOutSubType('ALL');
                        setOutItemId('');
                        setOutRollSelections({});
                      }}
                      className="!h-9 !text-xs"
                    >
                      <option value="ALL">All ({outUnitsByCat.length})</option>
                      {outInkCompanyOptions.map((comp) => (
                        <option key={comp} value={comp}>
                          {comp} ({outInkCompanyCounts[comp] ?? 0})
                        </option>
                      ))}
                    </ErpSelect>
                  </ErpField>
                )}

                {outSubTypeConfig && (
                  <ErpField label={outSubTypeConfig.label} className="md:col-span-2">
                    <ErpSelect
                      value={outSubType}
                      onChange={(e) => {
                        setOutSubType(e.target.value);
                        setOutItemId('');
                        setOutRollSelections({});
                      }}
                      className="!h-9 !text-xs"
                    >
                      <option value="ALL">All ({outUnitsByCompany.length})</option>
                      {outSubTypeConfig.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt} ({outSubTypeCounts[opt] ?? 0})
                        </option>
                      ))}
                    </ErpSelect>
                  </ErpField>
                )}

                <ErpField
                  label="Material / Specification"
                  required
                  className={outCatCode === 'INK' ? 'md:col-span-3' : outSubTypeConfig ? 'md:col-span-5' : 'md:col-span-7'}
                >
                  <ErpSearchSelect
                    required
                    options={outItemOptions}
                    value={outItemId}
                    className="!h-9 !text-xs"
                    placeholder={
                      outItemOptions.length > 0
                        ? `Search ${outItemOptions.length} item(s) with available stock...`
                        : 'No items with available stock in this filter'
                    }
                    onChange={(val) => {
                      setOutItemId(val);
                      const matching = activeOutwardUnits.filter((u) => u.item.id === val);
                      if (matching.length === 1) {
                        setOutRollSelections({ [matching[0].id]: makeFullRollPick(matching[0]) });
                      } else {
                        setOutRollSelections({});
                      }
                    }}
                  />
                </ErpField>

                <ErpField label="Issue Date" required className="md:col-span-2">
                  <ErpInput type="date" required value={outDate} onChange={(e) => setOutDate(e.target.value)} className="!h-9 !text-xs" />
                </ErpField>
              </div>

              {/* Available Rolls Checklist for Selected Material */}
              {outItemId && (
                <div className="mt-1 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        Available {outUnitMeta.plural} ({outItemUnits.length})
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-slate-500">Issue {outUnitMeta.plural}:</span>
                        <input
                          type="number"
                          min={0}
                          max={outItemUnits.length}
                          value={outSelectedLines.length}
                          onChange={(e) => selectOutwardRollCount(e.target.value)}
                          title={`Enter how many ${outUnitMeta.plural.toLowerCase()} to auto-select from top (FIFO)`}
                          className="w-16 h-7 px-2 rounded-lg border border-slate-300 bg-white text-xs font-mono font-bold text-slate-800 text-center"
                        />
                        <button
                          type="button"
                          onClick={() => selectOutwardRollCount(String(outItemUnits.length))}
                          className="h-7 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Select All ({outItemUnits.length})
                        </button>
                        {outSelectedLines.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setOutRollSelections({})}
                            className="h-7 px-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 text-[11px] font-semibold cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono">
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 font-semibold">
                        {outSelectedLines.length} / {outItemUnits.length} Selected
                      </span>
                      <span className="px-2.5 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-900 font-bold">
                        Issuing: {outTotalIssueKg} kg{outTotalIssueMtr > 0 ? ` • ${outTotalIssueMtr} m` : ''}
                      </span>
                    </div>
                  </div>

                  {outItemUnits.length === 0 ? (
                    <div className="text-xs text-slate-500 py-3 text-center">No active {outUnitMeta.plural.toLowerCase()} available for this item.</div>
                  ) : (
                    <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[10.5px] uppercase tracking-wider text-slate-500">
                          <tr>
                            <th className="py-1.5 px-2.5 w-8">Pick</th>
                            <th className="py-1.5 px-2.5">{outUnitMeta.singular} / Lot No</th>
                            <th className="py-1.5 px-2.5 text-right">Available</th>
                            <th className="py-1.5 px-2.5">Issue Weight (Kg)</th>
                            {outSupportsMtr && <th className="py-1.5 px-2.5">Issue Length (Mtr)</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {outItemUnits.map((u) => {
                            const pick = outRollSelections[u.id];
                            const checked = Boolean(pick?.selected);
                            const availKg = Number(u.remainingNetKg) || 0;
                            const availMtr = Number(u.remainingMtr) || 0;

                            return (
                              <tr
                                key={u.id}
                                className={checked ? 'bg-amber-50/55' : 'hover:bg-slate-50/80'}
                              >
                                <td className="py-1.5 px-2.5 text-center">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => toggleOutwardRoll(u, e.target.checked)}
                                    className="w-4 h-4 accent-amber-600 cursor-pointer"
                                  />
                                </td>
                                <td
                                  onClick={() => toggleOutwardRoll(u)}
                                  className="py-1.5 px-2.5 cursor-pointer"
                                >
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono font-bold text-indigo-700">{u.rollNo}</span>
                                    <span
                                      className={`px-1.5 py-0 rounded-full text-[10px] font-semibold ${u.status === 'IN_STOCK'
                                          ? 'bg-emerald-50 text-emerald-700'
                                          : 'bg-amber-50 text-amber-700'
                                        }`}
                                    >
                                      {u.status}
                                    </span>
                                  </div>
                                  <div className="text-[10.5px] text-slate-400 truncate max-w-[180px]">
                                    {u.vendor?.name || u.companyName || 'Store Stock'}
                                  </div>
                                </td>
                                <td className="py-1.5 px-2.5 text-right font-mono whitespace-nowrap">
                                  <div className="font-bold text-slate-800">{availKg.toLocaleString()} kg</div>
                                  {availMtr > 0 && (
                                    <div className="text-[10.5px] text-indigo-600">{availMtr.toLocaleString()} m</div>
                                  )}
                                </td>
                                <td className="py-1.5 px-2.5">
                                  {checked ? (
                                    outSupportsMtr || Number(u.remainingNos) <= 1 ? (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100/80 border border-amber-300/80 text-amber-950 font-mono font-bold text-xs whitespace-nowrap">
                                        {availKg.toLocaleString()} kg
                                      </span>
                                    ) : (
                                      <ErpInput
                                        type="number"
                                        step="0.001"
                                        min="0.001"
                                        max={availKg}
                                        unit="Kg"
                                        value={pick.issueKg}
                                        onChange={(e) => updateOutwardRollWeight(u, e.target.value)}
                                        className="!h-8 !text-xs font-mono"
                                      />
                                    )
                                  ) : (
                                    <span
                                      onClick={() => toggleOutwardRoll(u, true)}
                                      className="text-[11px] text-slate-400 italic cursor-pointer"
                                    >
                                      Click to select
                                    </span>
                                  )}
                                </td>
                                {outSupportsMtr && (
                                  <td className="py-1.5 px-2.5">
                                    {checked ? (
                                      <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200/80 text-indigo-800 font-mono font-semibold text-xs whitespace-nowrap">
                                        {availMtr > 0 ? `${availMtr.toLocaleString()} m` : '—'}
                                      </span>
                                    ) : (
                                      <span className="text-[11px] text-slate-400">—</span>
                                    )}
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </ErpFormSection>

            <ErpFormSection
              step={2}
              compact
              title="Department & Job Allocation"
              tinted
              rightSlot={
                outSelectedItemSummary && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-mono font-bold">
                    Closing After Issue: {outClosingKg} kg
                  </span>
                )
              }
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
                <ErpField label="Issue To Department" required className="lg:col-span-3">
                  <ErpSelect
                    required
                    value={outDept}
                    onChange={(e) => setOutDept(e.target.value as DepartmentCode)}
                    className="!h-9 !text-xs"
                  >
                    {(Object.entries(DEPARTMENT_LABELS) as Array<[DepartmentCode, string]>).map(([code, label]) => (
                      <option key={code} value={code}>{label}</option>
                    ))}
                  </ErpSelect>
                </ErpField>
                <ErpField label="Job Name" required className="lg:col-span-3">
                  <ErpInput type="text" required placeholder="e.g. ADANI / FILM KAKU JI" value={outJobName} onChange={(e) => setOutJobName(e.target.value)} className="!h-9 !text-xs" />
                </ErpField>
                <ErpField label="Used In" className="lg:col-span-3">
                  <ErpInput type="text" placeholder="e.g. Film Lam Fabric" value={outUsedIn} onChange={(e) => setOutUsedIn(e.target.value)} className="!h-9 !text-xs" />
                </ErpField>
                <ErpField label="Remarks" className="lg:col-span-3">
                  <ErpInput
                    type="text"
                    value={outRemarks}
                    onChange={(e) => setOutRemarks(e.target.value)}
                    placeholder="Issue remarks (optional)"
                    className="!h-9 !text-xs"
                  />
                </ErpField>
              </div>
            </ErpFormSection>

            <ErpFormFooter
              submitLabel={
                outSelectedLines.length > 1
                  ? `Confirm Outward (${outSelectedLines.length} ${outUnitMeta.plural} • ${outTotalIssueKg} kg)`
                  : 'Confirm Outward Issue'
              }
              submitColor="amber"
              compact
              submitting={submitting}
            />
          </ErpFormShell>
        ))}

      {/* TAB 3b: PRODUCTION BALANCE RETURN */}
      {subTab === 'return' &&
        (!canInward ? (
          <div className="p-8 text-center text-sm text-amber-800 bg-amber-50 rounded-2xl border border-amber-200">Inward permission required to accept store balance returns.</div>
        ) : (
          <ErpFormShell
            title="Production Balance Roll Return (Floor to Store)"
            subtitle="Returns unused leftover rolls from Production back into Store as PARTIAL stock (logged as RETURN, separate from Vendor Purchase Inward)"
            badge="Internal Return"
            compact
            onSubmit={submitReturn}
          >
            <ErpFormSection
              step={1}
              compact
              title="Return Source & Material / Rolls"
              rightSlot={
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRetMode('UNIT');
                      setRetRollSelections({});
                    }}
                    className={`h-6 px-2.5 rounded-md text-[11px] font-semibold border cursor-pointer ${retMode === 'UNIT'
                        ? 'bg-teal-600 text-white border-teal-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                  >
                    Original Roll ({returnableUnits.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRetMode('ITEM');
                      setRetRollSelections({});
                      if (retCatCode === 'ALL') setRetCatCode('PLASTIC_FILM');
                    }}
                    className={`h-6 px-2.5 rounded-md text-[11px] font-semibold border cursor-pointer ${retMode === 'ITEM'
                        ? 'bg-teal-600 text-white border-teal-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                  >
                    By Item (New RET Roll)
                  </button>
                </div>
              }
            >
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                <ErpField label="Material Category" required={retMode === 'ITEM'} className="md:col-span-3">
                  <ErpSelect
                    value={retEffectiveCatForItems}
                    onChange={(e) => {
                      const nextCode = e.target.value;
                      setRetCatCode(nextCode);
                      setRetSubType('ALL');
                      setRetItemId('');
                      setRetRollSelections({});
                      setRetFilmRolls([{ rollNo: '', netKg: '', mtr: '' }]);
                      setRetMtr('');
                      setRetMtrMode(nextCode === 'PLASTIC_FILM' ? 'AUTO' : 'MANUAL');
                    }}
                    className="!h-9 !text-xs"
                  >
                    {retMode === 'UNIT' && (
                      <option value="ALL">All Categories ({returnableUnits.length})</option>
                    )}
                    <optgroup label="Raw Materials (KEY 1–8)">
                      {retCategoryTabs
                        .filter((c) => c.group === 'RM')
                        .map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.name}
                            {retMode === 'UNIT' ? ` (${retUnitCatCounts[c.code] || 0})` : ''}
                          </option>
                        ))}
                    </optgroup>
                    <optgroup label="WIP, Fabrics &amp; Other">
                      {retCategoryTabs
                        .filter((c) => c.group !== 'RM')
                        .map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.name}
                            {retMode === 'UNIT' ? ` (${retUnitCatCounts[c.code] || 0})` : ''}
                          </option>
                        ))}
                    </optgroup>
                  </ErpSelect>
                </ErpField>

                {retSubTypeConfig && (
                  <ErpField label={retSubTypeConfig.label} className="md:col-span-2">
                    <ErpSelect
                      value={retSubType}
                      onChange={(e) => {
                        setRetSubType(e.target.value);
                        setRetItemId('');
                        setRetRollSelections({});
                      }}
                      className="!h-9 !text-xs"
                    >
                      <option value="ALL">
                        All ({retMode === 'UNIT' ? retUnitsByCategory.length : retCatItemsAll.length})
                      </option>
                      {retSubTypeConfig.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt} ({retSubTypeCounts[opt] ?? 0})
                        </option>
                      ))}
                    </ErpSelect>
                  </ErpField>
                )}

                {retMode === 'UNIT' ? (
                  <>
                    <ErpField
                      label="Material / Specification Filter"
                      hint={
                        retItemId ? (
                          <button
                            type="button"
                            onClick={() => {
                              setRetItemId('');
                              setRetRollSelections({});
                            }}
                            className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                          >
                            Show All Items
                          </button>
                        ) : (
                          'Optional filter'
                        )
                      }
                      className={retSubTypeConfig ? 'md:col-span-5' : 'md:col-span-7'}
                    >
                      <ErpSearchSelect
                        options={retFilterItemOptions}
                        value={retItemId}
                        className="!h-9 !text-xs"
                        placeholder={
                          retFilterItemOptions.length > 0
                            ? `Filter across ${retFilterItemOptions.length} item(s)...`
                            : 'No matching items'
                        }
                        onChange={(val) => {
                          setRetItemId(val);
                          const matchingForItem = retUnitsBySubType.filter((u) => u.item.id === val);
                          if (matchingForItem.length === 1) {
                            setRetRollSelections({ [matchingForItem[0].id]: makeEmptyReturnPick() });
                            syncReturnMetaFromUnit(matchingForItem[0]);
                          } else {
                            setRetRollSelections({});
                          }
                        }}
                      />
                    </ErpField>
                    <ErpField label="Return Date" required className="md:col-span-2">
                      <ErpInput type="date" required value={retDate} onChange={(e) => setRetDate(e.target.value)} className="!h-9 !text-xs" />
                    </ErpField>
                  </>
                ) : (
                  <>
                    <ErpField
                      label="Material / Specification"
                      required
                      className={
                        retIsFilmByItem
                          ? retSubTypeConfig
                            ? 'md:col-span-5'
                            : 'md:col-span-7'
                          : retSubTypeConfig
                            ? 'md:col-span-3'
                            : 'md:col-span-5'
                      }
                    >
                      <ErpSearchSelect
                        required
                        options={retFilterItemOptions}
                        value={retItemId}
                        className="!h-9 !text-xs"
                        placeholder={`Search ${retFilterItemOptions.length} items...`}
                        onChange={(val) => {
                          setRetItemId(val);
                          const chosen = allItems.find((i) => i.id === val);
                          const gms = Number(chosen?.attributes?.gmsPerMtr || 0);
                          const nextMode =
                            gms > 0 && categorySupportsMeters(retEffectiveCatForItems) ? 'AUTO' : 'MANUAL';
                          setRetMtrMode(nextMode);
                          if (nextMode === 'AUTO' && gms > 0 && retEffectiveCatForItems === 'PLASTIC_FILM') {
                            setRetFilmRolls((prev) =>
                              prev.map((r) => ({
                                ...r,
                                mtr: Number(r.netKg) > 0 ? calcFilmRollMtr(Number(r.netKg) || 0, gms) : '',
                              }))
                            );
                          }
                        }}
                      />
                    </ErpField>
                    {!retIsFilmByItem && (
                      <ErpField label="Return Roll No" hint="Auto if blank" className="md:col-span-2">
                        <ErpInput
                          type="text"
                          value={retRollNo}
                          onChange={(e) => setRetRollNo(e.target.value)}
                          placeholder="RET-YYYYMMDD"
                          className="uppercase font-mono !h-9 !text-xs"
                        />
                      </ErpField>
                    )}
                    <ErpField label="Return Date" required className="md:col-span-2">
                      <ErpInput type="date" required value={retDate} onChange={(e) => setRetDate(e.target.value)} className="!h-9 !text-xs" />
                    </ErpField>
                  </>
                )}
              </div>

              {retMode === 'UNIT' && (
                <div className="rounded-xl border border-teal-200/80 bg-teal-50/35 p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        Issued Rolls ({retFilteredUnits.length})
                      </span>
                      {retFilteredUnits.length > 0 && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-slate-500">Return Rolls:</span>
                          <input
                            type="number"
                            min={0}
                            max={retFilteredUnits.length}
                            value={retSelectedUnitEntries.length}
                            onChange={(e) => selectReturnRollCount(e.target.value)}
                            title="Enter how many issued rolls to select"
                            className="w-16 h-7 px-2 rounded-lg border border-slate-300 bg-white text-xs font-mono font-bold text-slate-800 text-center"
                          />
                          <button
                            type="button"
                            onClick={() => selectReturnRollCount(String(retFilteredUnits.length))}
                            className="h-7 px-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Select All ({retFilteredUnits.length})
                          </button>
                          {retSelectedUnitEntries.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setRetRollSelections({})}
                              className="h-7 px-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 text-[11px] font-semibold cursor-pointer"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                      {retUnitAnySupportsMtr && (
                        <div className="flex items-center gap-1.5 font-sans">
                          <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                            Mtr Mode:
                          </span>
                          <div className="grid grid-cols-2 gap-0.5 bg-slate-200/80 p-0.5 rounded-lg h-7 w-32">
                            {(['AUTO', 'MANUAL'] as const).map((m) => {
                              const isAutoDisabled = m === 'AUTO' && !retUnitAnyCanAutoMtr;
                              const active = (retUnitAnyCanAutoMtr ? retMtrMode : 'MANUAL') === m;
                              return (
                                <button
                                  key={m}
                                  type="button"
                                  disabled={isAutoDisabled}
                                  onClick={() => handleRetMtrModeChange(m)}
                                  className={`rounded-md text-[10.5px] font-semibold transition-colors ${active
                                      ? 'bg-indigo-600 text-white shadow-2xs cursor-pointer'
                                      : isAutoDisabled
                                        ? 'text-slate-400 cursor-not-allowed'
                                        : 'text-slate-600 hover:text-slate-900 cursor-pointer'
                                    }`}
                                >
                                  {m}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 font-semibold">
                        {retSelectedUnitEntries.length} / {retFilteredUnits.length} Selected
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-md border font-bold ${retUnitAnyExceeds
                            ? 'bg-red-100 border-red-300 text-red-900'
                            : 'bg-teal-100 border-teal-300 text-teal-900'
                          }`}
                      >
                        Returning: {retUnitTotalNetKg} kg{retUnitTotalMtr > 0 ? ` • ${retUnitTotalMtr} m` : ''}
                      </span>
                    </div>
                  </div>

                  {retFilteredUnits.length === 0 ? (
                    <div className="text-xs text-slate-500 py-3 text-center">
                      No issued/partial rolls in this filter — try <span className="font-semibold text-slate-700">All Categories</span> or switch to{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setRetMode('ITEM');
                          setRetRollSelections({});
                          if (retCatCode === 'ALL') setRetCatCode('PLASTIC_FILM');
                        }}
                        className="font-semibold text-teal-700 underline cursor-pointer"
                      >
                        By Item (New RET Roll)
                      </button>
                      .
                    </div>
                  ) : (
                    <div className="max-h-52 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10.5px] uppercase tracking-wider text-slate-500">
                          <tr>
                            <th className="py-1.5 px-2.5 w-8 text-center">Pick</th>
                            <th className="py-1.5 px-2.5">Roll / Material</th>
                            <th className="py-1.5 px-2.5 text-right">Issued Max</th>
                            <th className="py-1.5 px-2.5">
                              {retUnitShowNonFilmWt ? 'Return Weight (Kg)' : 'Net Weight (Kg)'}
                            </th>
                            {retUnitAnySupportsMtr && <th className="py-1.5 px-2.5">Return Length (Mtr)</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {retFilteredUnits.map((u) => {
                            const pick = retRollSelections[u.id];
                            const checked = Boolean(pick?.selected);
                            const calc = getRetUnitRowCalc(u, pick);

                            return (
                              <tr
                                key={u.id}
                                className={checked ? 'bg-teal-50/55' : 'hover:bg-slate-50/80'}
                              >
                                <td className="py-1.5 px-2.5 text-center">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => toggleReturnRoll(u, e.target.checked)}
                                    className="w-4 h-4 accent-teal-600 cursor-pointer"
                                  />
                                </td>
                                <td
                                  onClick={() => toggleReturnRoll(u)}
                                  className="py-1.5 px-2.5 cursor-pointer"
                                >
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-mono font-bold text-indigo-700">{u.rollNo}</span>
                                    <span
                                      className={`px-1.5 py-0 rounded-full text-[10px] font-semibold ${u.status === 'CONSUMED'
                                          ? 'bg-slate-100 text-slate-700'
                                          : 'bg-amber-50 text-amber-700'
                                        }`}
                                    >
                                      {u.status}
                                    </span>
                                  </div>
                                  <div className="text-[11px] font-medium text-slate-700 truncate max-w-[230px]">
                                    {u.item.displayName}
                                  </div>
                                </td>
                                <td className="py-1.5 px-2.5 text-right font-mono whitespace-nowrap">
                                  <div className="font-bold text-slate-800">{calc.issuedKg.toLocaleString()} kg</div>
                                  <div className="text-[10px] text-slate-400">
                                    Orig: {Number(u.initialNetKg)} kg • Rem: {Number(u.remainingNetKg)} kg
                                  </div>
                                </td>
                                <td className="py-1.5 px-2.5">
                                  {checked ? (
                                    calc.isFilm ? (
                                      <div className="space-y-0.5">
                                        <ErpInput
                                          type="number"
                                          step="0.001"
                                          min="0.001"
                                          max={calc.issuedKg}
                                          unit="Kg"
                                          placeholder={`Max ${calc.issuedKg}`}
                                          value={pick.netKg}
                                          onChange={(e) => updateReturnRollField(u, { netKg: e.target.value })}
                                          className={`!h-8 !text-xs font-mono ${calc.exceeds ? '!border-red-400 !bg-red-50/40' : ''}`}
                                        />
                                        {calc.exceeds && (
                                          <div className="text-[10px] font-semibold text-red-600">
                                            Exceeds {calc.issuedKg} kg max
                                          </div>
                                        )}
                                      </div>
                                    ) : (
                                      <div className="space-y-1">
                                        <div className="grid grid-cols-2 gap-1.5 min-w-[190px]">
                                          <ErpInput
                                            type="number"
                                            step="0.001"
                                            placeholder="Gross"
                                            unit="Kg"
                                            value={pick.grossKg}
                                            onChange={(e) => updateReturnRollField(u, { grossKg: e.target.value })}
                                            className="!h-8 !text-xs font-mono"
                                          />
                                          <ErpInput
                                            type="number"
                                            step="0.001"
                                            placeholder="Core"
                                            unit="Kg"
                                            value={pick.coreKg}
                                            onChange={(e) => updateReturnRollField(u, { coreKg: e.target.value })}
                                            className="!h-8 !text-xs font-mono"
                                          />
                                        </div>
                                        <div className="flex items-center justify-between text-[10px] font-mono">
                                          <span className={calc.exceeds ? 'text-red-600 font-bold' : 'text-teal-700 font-semibold'}>
                                            Net: {calc.netKg} kg{calc.exceeds ? ` (> ${calc.issuedKg} kg!)` : ''}
                                          </span>
                                        </div>
                                      </div>
                                    )
                                  ) : (
                                    <span
                                      onClick={() => toggleReturnRoll(u, true)}
                                      className="text-[11px] text-slate-400 cursor-pointer hover:text-teal-700"
                                    >
                                      Click to enter return weight
                                    </span>
                                  )}
                                </td>
                                {retUnitAnySupportsMtr && (
                                  <td className="py-1.5 px-2.5">
                                    {!calc.supportsMtr ? (
                                      <span className="text-[11px] text-slate-300">—</span>
                                    ) : checked ? (
                                      retMtrMode === 'AUTO' && calc.gms > 0 ? (
                                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 font-mono font-bold text-xs whitespace-nowrap">
                                          {calc.mtr.toLocaleString()} m
                                        </span>
                                      ) : (
                                        <ErpInput
                                          type="number"
                                          step="0.01"
                                          unit="Mtr"
                                          placeholder="0"
                                          value={pick.mtr}
                                          onChange={(e) => updateReturnRollField(u, { mtr: e.target.value })}
                                          className="!h-8 !text-xs font-mono"
                                        />
                                      )
                                    ) : (
                                      <span className="text-[11px] text-slate-300">—</span>
                                    )}
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </ErpFormSection>

            <ErpFormSection step={2} compact title="Department, Job Reference & Remarks" tinted={retMode === 'UNIT'}>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
                <ErpField label="Return From Department" required className="lg:col-span-4">
                  <ErpSelect
                    required
                    value={retDept}
                    onChange={(e) => setRetDept(e.target.value as DepartmentCode)}
                    className="!h-9 !text-xs"
                  >
                    {(Object.entries(DEPARTMENT_LABELS) as Array<[DepartmentCode, string]>).map(([code, label]) => (
                      <option key={code} value={code}>{label}</option>
                    ))}
                  </ErpSelect>
                </ErpField>
                <ErpField label="Job Name / Return Ref" required className="lg:col-span-4">
                  <ErpInput
                    type="text"
                    required
                    placeholder="e.g. ADANI JOB-102 RETURN"
                    value={retJobName}
                    onChange={(e) => setRetJobName(e.target.value)}
                    className="!h-9 !text-xs"
                  />
                </ErpField>
                <ErpField label="Remarks" className="lg:col-span-4">
                  <ErpInput
                    type="text"
                    value={retRemarks}
                    onChange={(e) => setRetRemarks(e.target.value)}
                    placeholder="Balance return remarks (e.g. Shift B leftover)"
                    className="!h-9 !text-xs"
                  />
                </ErpField>
              </div>
            </ErpFormSection>

            {retMode === 'ITEM' && (
              <ErpFormSection
                step={3}
                compact
                title={
                  retIsFilmByItem
                    ? 'Plastic Film Return Rolls (Net Weight & Length)'
                    : 'Returned Weight & Roll Length'
                }
                tinted
                rightSlot={
                  retIsFilmByItem ? (
                    <div className="flex items-center gap-2">
                      <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                        Mtr Mode{retCanAutoMtr ? ` (${retActiveGmsPerMtr} g/m)` : ''}:
                      </span>
                      <div className="grid grid-cols-2 gap-0.5 bg-slate-200/80 p-0.5 rounded-lg h-7 w-36">
                        {(['AUTO', 'MANUAL'] as const).map((m) => {
                          const isAutoDisabled = m === 'AUTO' && !retCanAutoMtr;
                          const active = retEffectiveMtrMode === m;
                          return (
                            <button
                              key={m}
                              type="button"
                              disabled={isAutoDisabled}
                              onClick={() => handleRetMtrModeChange(m)}
                              className={`rounded-md text-[11px] font-semibold transition-colors ${active
                                  ? 'bg-indigo-600 text-white shadow-2xs cursor-pointer'
                                  : isAutoDisabled
                                    ? 'text-slate-400 cursor-not-allowed'
                                    : 'text-slate-600 hover:text-slate-900 cursor-pointer'
                                }`}
                            >
                              {m}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-lg bg-teal-100 text-teal-900 text-xs font-mono font-bold">
                      Net Return: {retNetPreview} kg{' '}
                      {retEffectiveMtrMode === 'AUTO' ? `• Auto Mtr: ${retAutoMtrPreview} m` : ''}
                    </span>
                  )
                }
              >
                {retIsFilmByItem ? (
                  <PlasticFilmRollsEditor
                    rolls={retFilmRolls}
                    onChange={setRetFilmRolls}
                    minRolls={1}
                    gmsPerMtr={retActiveGmsPerMtr}
                    autoCalcMtr={retEffectiveMtrMode === 'AUTO'}
                    lockMtr={retEffectiveMtrMode === 'AUTO'}
                    rollNoPrefix="RET"
                  />
                ) : (
                  <div
                    className={`grid gap-2.5 items-start ${retShowMtrModeToggle
                        ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
                        : retSupportsMtr
                          ? 'grid-cols-2 sm:grid-cols-4'
                          : 'grid-cols-1 sm:grid-cols-3'
                      }`}
                  >
                    <ErpField label="Gross Weight" required>
                      <ErpInput
                        type="number"
                        step="0.001"
                        required
                        placeholder="0.00"
                        unit="Kg"
                        value={retGross}
                        onChange={(e) => setRetGross(e.target.value)}
                        className="!h-9 !text-xs"
                      />
                    </ErpField>
                    <ErpField label="Core / Tare">
                      <ErpInput
                        type="number"
                        step="0.001"
                        placeholder="0.00"
                        unit="Kg"
                        value={retCore}
                        onChange={(e) => setRetCore(e.target.value)}
                        className="!h-9 !text-xs"
                      />
                    </ErpField>

                    {retShowMtrModeToggle && (
                      <ErpField
                        label="Mtr Mode"
                        hint={retCanAutoMtr ? `${retActiveGmsPerMtr} g/m` : 'No Gms/Mtr'}
                      >
                        <div className="grid grid-cols-2 gap-1 bg-slate-200/70 p-1 rounded-lg h-9">
                          {(['AUTO', 'MANUAL'] as const).map((m) => {
                            const isAutoDisabled = m === 'AUTO' && !retCanAutoMtr;
                            const active = retEffectiveMtrMode === m;
                            return (
                              <button
                                key={m}
                                type="button"
                                disabled={isAutoDisabled}
                                onClick={() => setRetMtrMode(m)}
                                className={`rounded-md text-xs font-semibold transition-colors ${active
                                    ? 'bg-indigo-600 text-white shadow-2xs cursor-pointer'
                                    : isAutoDisabled
                                      ? 'text-slate-400 cursor-not-allowed'
                                      : 'text-slate-600 hover:text-slate-900 cursor-pointer'
                                  }`}
                              >
                                {m}
                              </button>
                            );
                          })}
                        </div>
                      </ErpField>
                    )}

                    {retSupportsMtr && (
                      <ErpField
                        label="Return Length"
                        hint={retEffectiveMtrMode === 'AUTO' ? 'Auto from Net Kg' : 'Optional'}
                      >
                        <ErpInput
                          type="number"
                          step="0.01"
                          unit="Mtr"
                          disabled={retEffectiveMtrMode === 'AUTO'}
                          placeholder="0"
                          value={retEffectiveMtrMode === 'AUTO' ? String(retAutoMtrPreview) : retMtr}
                          onChange={(e) => setRetMtr(e.target.value)}
                          className="!h-9 !text-xs"
                        />
                      </ErpField>
                    )}

                    <ErpField label={retCountMeta.label}>
                      <ErpInput
                        type="number"
                        unit={retCountMeta.unit}
                        value={retNos}
                        onChange={(e) => setRetNos(e.target.value)}
                        className="!h-9 !text-xs"
                      />
                    </ErpField>
                  </div>
                )}
              </ErpFormSection>
            )}

            <ErpFormFooter
              onReset={resetReturnForm}
              submitLabel={
                retMode === 'UNIT' && retSelectedUnitEntries.length > 1
                  ? `Save Balance Return (${retSelectedUnitEntries.length} Rolls • ${retUnitTotalNetKg} kg)`
                  : retIsFilmByItem && retFilmRolls.length > 1
                    ? `Save Balance Return (${retFilmRolls.length} Rolls • ${filmRetTotalNet} kg)`
                    : 'Save Balance Roll Return'
              }
              submitColor="emerald"
              compact
              submitting={submitting}
            />
          </ErpFormShell>
        ))}

      {/* TAB 4: MOVEMENT LEDGER */}
      {subTab === 'ledger' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2.5">
          <div className="shrink-0 bg-white rounded-xl border border-slate-200/90 py-2.5 px-3 shadow-2xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1">
                {['ALL', 'INWARD', 'OUTWARD_ISSUE', 'RETURN', 'PRODUCTION_CONSUME', 'PRODUCTION_OUTPUT', 'WASTAGE', 'OPENING'].map((mt) => (
                  <button
                    key={mt}
                    onClick={() => {
                      setLedgerType(mt);
                      ledgerPagination.resetPage();
                    }}
                    className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer ${ledgerType === mt ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                  >
                    {mt}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Date:</span>
                <input
                  type="date"
                  value={ledgerDateFrom}
                  max={ledgerDateTo || undefined}
                  onChange={(e) => {
                    setLedgerDateFrom(e.target.value);
                    ledgerPagination.resetPage();
                  }}
                  title="From Date"
                  className={`${erpControlClass('sm')} w-[132px] font-mono`}
                />
                <span className="text-xs text-slate-400">to</span>
                <input
                  type="date"
                  value={ledgerDateTo}
                  min={ledgerDateFrom || undefined}
                  onChange={(e) => {
                    setLedgerDateTo(e.target.value);
                    ledgerPagination.resetPage();
                  }}
                  title="To Date"
                  className={`${erpControlClass('sm')} w-[132px] font-mono`}
                />
                <button
                  type="button"
                  onClick={() => {
                    const todayIso = new Date().toISOString().slice(0, 10);
                    setLedgerDateFrom(todayIso);
                    setLedgerDateTo(todayIso);
                    ledgerPagination.resetPage();
                  }}
                  className="h-8 px-2.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[11px] font-semibold text-indigo-700 cursor-pointer"
                >
                  Today
                </button>
                {(ledgerDateFrom || ledgerDateTo) && (
                  <button
                    type="button"
                    onClick={() => {
                      setLedgerDateFrom('');
                      setLedgerDateTo('');
                      ledgerPagination.resetPage();
                    }}
                    className="h-8 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-600 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                    <ErpSelect
                      uiSize="sm"
                      value={ledgerCatCode}
                      onChange={(e) => {
                        setLedgerCatCode(e.target.value);
                        setLedgerSubType('ALL');
                        ledgerPagination.resetPage();
                      }}
                      wrapperClassName="min-w-[165px] max-w-[205px]"
                    >
                      <option value="">-- Select Category --</option>
                      {KEY_CATEGORIES.map((c) => (
                        <option key={c.code} value={c.code}>{c.name}</option>
                      ))}
                    </ErpSelect>
                    {ledgerSubTypeConfig && (
                      <ErpSelect
                        uiSize="sm"
                        value={ledgerSubType}
                        onChange={(e) => {
                          setLedgerSubType(e.target.value);
                          ledgerPagination.resetPage();
                        }}
                        wrapperClassName="min-w-[140px] max-w-[180px]"
                      >
                        <option value="ALL">
                          All {ledgerSubTypeConfig.label} ({ledger.length})
                        </option>
                        {ledgerSubTypeConfig.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt} ({ledgerSubTypeCounts[opt] ?? 0})
                          </option>
                        ))}
                      </ErpSelect>
                    )}
              </div>
              <div className="flex flex-wrap items-center gap-2 justify-end">
                    <div className="relative w-44 sm:w-56">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && ledgerCatCode && loadLedger()}
                        placeholder="Search Roll, Job, Item, PO Desc..."
                        className={`${erpControlClass('sm')} w-full pl-8 pr-2.5`}
                      />
                    </div>
                      <button
                        type="button"
                        disabled={!ledgerCatCode}
                        onClick={() => loadLedger()}
                        className="h-8 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        Filter
                      </button>
                      <button
                        type="button"
                        onClick={() => setAiDocsOpen(true)}
                        className="h-8 px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 text-slate-500" />
                        AI Bills
                      </button>
              </div>
            </div>
          </div>

                  {!ledgerCatCode ? (
                    <CategoryGatePrompt
                      title="Select a Category (or Sub-Category) to View Movement Ledger"
                      subtitle="Pick a material category below or from the dropdown above to inspect full INWARD, OUTWARD, RETURN, and OPENING audit history."
                      icon={<History className="w-5 h-5" />}
                      onSelectCategory={(code) => {
                        setLedgerCatCode(code);
                        setLedgerSubType('ALL');
                      }}
                    />
                  ) : (
                    <ErpTableCard
                      pagination={ledgerPagination}
                      itemLabel="ledger entries"
                      header={
                        <div className="px-4 py-2 border-b border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
                          <span className="font-bold text-slate-800">Movement Ledger ({filteredLedger.length})</span>
                          <ErpExcelButton
                            compact
                            disabled={filteredLedger.length === 0}
                            onClick={() => {
                              const showRates = user.effectiveCanViewRates;
                              downloadExcelWorkbook({
                                fileName: `JPS_Movement_Ledger_${ledgerCatCode}_${getExportDateStamp()}.xlsx`,
                                sheets: [
                                  {
                                    name: 'Movement Ledger',
                                    title: `JPS Cloud ERP — Stock Movement Ledger (${ledgerCatCode})`,
                                    subtitle: `Exported: ${getExportDateStamp()} · Entries: ${filteredLedger.length}`,
                                    headers: [
                                      'Date',
                                      'Type',
                                      'SKU',
                                      'Item',
                                      'Roll No',
                                      'Challan / Ref',
                                      'Delta (kg)',
                                      'Closing (kg)',
                                      'Vendor / Dept / Job',
                                      ...(showRates ? ['Rate (INR)'] : []),
                                      'By',
                                    ],
                                    rows: filteredLedger.map((l) => [
                                      l.entryDate.slice(0, 10),
                                      l.movementType,
                                      l.item.skuCode,
                                      l.item.displayName,
                                      l.stockUnit?.rollNo || '',
                                      l.challanNo || '',
                                      Number(l.deltaNetKg || 0),
                                      Number(l.closingNetKg || 0),
                                      [l.vendor?.name, l.departmentCode, l.jobName].filter(Boolean).join(' · '),
                                      ...(showRates ? [l.ratePerKg != null ? Number(l.ratePerKg) : null] : []),
                                      l.createdBy?.name || '',
                                    ]),
                                  },
                                ],
                              });
                            }}
                          />
                        </div>
                      }
                    >
                      <table className="w-full text-left border-collapse text-xs sm:text-sm">
                        <thead className={ERP_STICKY_THEAD_CLS}>
                          <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                            <th className="py-2.5 px-3 font-semibold">Date</th>
                            <th className="py-2.5 px-3 font-semibold">Type</th>
                            <th className="py-2.5 px-3 font-semibold">Item &amp; Roll No</th>
                            <th className="py-2.5 px-3 font-semibold text-right">Delta Kg</th>
                            <th className="py-2.5 px-3 font-semibold text-right">Item Closing Kg</th>
                            <th className="py-2.5 px-3 font-semibold">Vendor / Dept / Job</th>
                            {user.effectiveCanViewRates && <th className="py-2.5 px-3 font-semibold text-right">Rate</th>}
                            <th className="py-2.5 px-3 font-semibold">By</th>
                            {canDeleteLedger && <th className="py-2.5 px-3 font-semibold text-right w-16">Action</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {loading ? (
                            <tr><td colSpan={canDeleteLedger ? 9 : 8} className="py-8 text-center text-slate-400">Loading ledger entries...</td></tr>
                          ) : ledgerPagination.pagedItems.length === 0 ? (
                            <tr><td colSpan={canDeleteLedger ? 9 : 8} className="py-8 text-center text-slate-400">No ledger movements found.</td></tr>
                          ) : (
                            ledgerPagination.pagedItems.map((l) => {
                              const delta = Number(l.deltaNetKg);
                              const badge =
                                l.movementType === 'INWARD' || l.movementType === 'PRODUCTION_OUTPUT'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : l.movementType === 'RETURN'
                                    ? 'bg-teal-50 text-teal-700'
                                    : l.movementType === 'OUTWARD_ISSUE' || l.movementType === 'PRODUCTION_CONSUME'
                                      ? 'bg-amber-50 text-amber-700'
                                      : 'bg-slate-100 text-slate-700';
                              return (
                                <tr key={l.id} className="hover:bg-slate-50">
                                  <td className="py-2.5 px-3 text-xs font-mono text-slate-500">{l.entryDate.slice(0, 10)}</td>
                                  <td className="py-2.5 px-3">
                                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${badge}`}>
                                      {l.movementType}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <div className="font-medium text-slate-900">{l.item.displayName}</div>
                                    {l.stockUnit?.poReceipts?.[0]?.poItem?.descriptionOverride &&
                                      l.stockUnit.poReceipts[0].poItem.descriptionOverride !== l.item.displayName && (
                                        <div className="text-[10px] text-sky-700 font-medium">
                                          PO: {l.stockUnit.poReceipts[0].poItem.descriptionOverride}
                                        </div>
                                      )}
                                    <div className="text-[11px] font-mono text-indigo-600 flex items-center gap-1.5 flex-wrap">
                                      <span>{l.stockUnit?.rollNo || '—'}</span>
                                      {l.stockUnit?.inwardDocument && (
                                        <button
                                          type="button"
                                          onClick={() => void openLedgerBillFile(l.stockUnit!.inwardDocument!.id)}
                                          title={`View Archived Vendor Bill (${l.stockUnit.inwardDocument.fileName})`}
                                          className="px-1.5 py-0.2 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 font-sans text-[10px] font-semibold hover:bg-emerald-100 inline-flex items-center gap-0.5 cursor-pointer"
                                        >
                                          <FileText className="w-2.5 h-2.5" />
                                          Bill
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                  <td className={`py-2.5 px-3 text-right font-mono font-bold tabular-nums ${delta >= 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                                    {delta >= 0 ? `+${delta}` : delta} kg
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{Number(l.closingNetKg).toLocaleString()} kg</td>
                                  <td className="py-2.5 px-3 text-xs text-slate-600">
                                    {l.vendor?.name || l.departmentCode || '—'}
                                    {l.jobName && <div className="text-[11px] text-slate-400">Job: {l.jobName} {l.usedIn ? `• ${l.usedIn}` : ''}</div>}
                                  </td>
                                  {user.effectiveCanViewRates && (
                                    <td className="py-2.5 px-3 text-right font-mono text-xs">{l.ratePerKg ? `₹${l.ratePerKg}` : '—'}</td>
                                  )}
                                  <td className="py-2.5 px-3 text-xs font-mono text-slate-500">{l.createdBy?.empCode || 'SEED'}</td>
                                  {canDeleteLedger && (
                                    <td className="py-2.5 px-3 text-right">
                                      {['OPENING', 'INWARD', 'OUTWARD_ISSUE', 'RETURN', 'ADJUSTMENT'].includes(l.movementType) ? (
                                        <button
                                          type="button"
                                          disabled={deletingLedgerId === l.id}
                                          onClick={() => setPendingDeleteLedger(l)}
                                          title={`Delete ${l.movementType} entry & adjust balance`}
                                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 disabled:opacity-40 cursor-pointer inline-flex items-center justify-center"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      ) : (
                                        <span
                                          title={`${l.movementType} is managed by Production / Wastage module`}
                                          className="text-xs text-slate-300"
                                        >
                                          —
                                        </span>
                                      )}
                                    </td>
                                  )}
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </ErpTableCard>
                  )}
              </div>
      )}

              {pendingDeleteLedger && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-5 space-y-4">
                    <div className="flex items-start gap-3">
                      <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                        <Trash2 className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-bold text-slate-900">
                          Delete {pendingDeleteLedger.movementType} Entry?
                        </h3>
                        <p className="text-xs text-slate-600 mt-0.5">
                          <span className="font-semibold text-slate-800">{pendingDeleteLedger.item.displayName}</span>
                          {pendingDeleteLedger.stockUnit?.rollNo && (
                            <span className="ml-1.5 font-mono text-indigo-600">
                              ({pendingDeleteLedger.stockUnit.rollNo})
                            </span>
                          )}
                          {' • '}
                          <span className="font-mono font-semibold">
                            {Number(pendingDeleteLedger.deltaNetKg) >= 0
                              ? `+${Number(pendingDeleteLedger.deltaNetKg)}`
                              : Number(pendingDeleteLedger.deltaNetKg)}{' '}
                            kg
                          </span>
                          {' • '}
                          <span className="font-mono text-slate-500">
                            {pendingDeleteLedger.entryDate.slice(0, 10)}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="rounded-xl bg-amber-50/80 border border-amber-200 px-3 py-2.5 text-xs text-amber-900 space-y-1">
                      {pendingDeleteLedger.movementType === 'OPENING' ? (
                        <p>
                          Deleting this entry will reduce this item&apos;s <span className="font-semibold">Opening Balance</span> by{' '}
                          <span className="font-mono font-semibold">{Math.abs(Number(pendingDeleteLedger.deltaNetKg))} kg</span>, remove the opening roll, and recalculate subsequent Closing balances.
                        </p>
                      ) : (
                        <p>
                          Deleting this entry will reverse{' '}
                          <span className="font-mono font-semibold">
                            {Number(pendingDeleteLedger.deltaNetKg) >= 0
                              ? `+${Number(pendingDeleteLedger.deltaNetKg)}`
                              : Number(pendingDeleteLedger.deltaNetKg)}{' '}
                            kg
                          </span>{' '}
                          on live roll stock and recalculate Opening/Closing balances across subsequent ledger &amp; report periods.
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={Boolean(deletingLedgerId)}
                        onClick={() => setPendingDeleteLedger(null)}
                        className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(deletingLedgerId)}
                        onClick={() => void confirmDeleteLedgerEntry()}
                        className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                      >
                        {deletingLedgerId === pendingDeleteLedger.id ? 'Deleting...' : 'Delete & Adjust Balance'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <AiVendorInwardModal
                open={aiInwardOpen}
                user={user}
                allItems={allItems}
                vendors={vendors}
                manufacturers={manufacturers}
                onClose={() => setAiInwardOpen(false)}
                onSaved={(res) => void handleAiVendorSaved(res)}
              />
              <AiVendorDocsModal
                open={aiDocsOpen}
                canViewRates={user.effectiveCanViewRates}
                onClose={() => setAiDocsOpen(false)}
              />
            </div>
            );
}
