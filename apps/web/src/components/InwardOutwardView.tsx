import React, { useEffect, useState } from 'react';
import {
  CATEGORY_BY_CODE,
  DEPARTMENT_LABELS,
  KEY_CATEGORIES,
  getCategorySubTypeConfig,
  hasPermission,
  matchesCategorySubType,
  type DepartmentCode,
} from '@jps/shared';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  History,
  RotateCcw,
  Search,
  Send,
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
  erpControlClass,
} from './erp/ErpFormKit';
import { ERP_STICKY_THEAD_CLS, ErpTableCard, usePagination } from './erp/ErpTableKit';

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

const SHORT_INWARD_CAT_LABELS: Record<string, string> = {
  LAMINATED_FABRIC_PARTY_KP: 'Party KP Lam',
  LAMINATION_ON_KP: 'KP Lamination',
  UNLAM_FABRIC_PURCHASE: 'Unlam (Pur)',
};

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
  item: { skuCode: string; displayName: string; category: { code: string; name: string } };
  stockUnit: {
    rollNo: string;
    status: string;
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
  suppliedCategories?: string[];
}

export function InwardOutwardView({ user }: { user: SessionUser }) {
  const [subTab, setSubTab] = useState<SubTab>('stock');
  const [stockMode, setStockMode] = useState<'units' | 'summary'>('units');
  const [catFilter, setCatFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [onlyWithStock, setOnlyWithStock] = useState(true);

  const [stockRows, setStockRows] = useState<StockSummaryRow[]>([]);
  const [units, setUnits] = useState<StockUnitRow[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [ledgerType, setLedgerType] = useState('ALL');

  const [allItems, setAllItems] = useState<ItemOption[]>([]);
  const [vendors, setVendors] = useState<PartyOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Inward form
  const [inCatCode, setInCatCode] = useState('PLASTIC_FILM');
  const [inSubType, setInSubType] = useState('ALL');
  const [inItemId, setInItemId] = useState('');
  const [inDate, setInDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [inVendorId, setInVendorId] = useState('');
  const [showAllInVendors, setShowAllInVendors] = useState(false);
  const [inCompany, setInCompany] = useState('');
  const [inChallan, setInChallan] = useState('');
  const [inRollNo, setInRollNo] = useState('');
  const [inGross, setInGross] = useState('');
  const [inCore, setInCore] = useState('');
  const [inMtrMode, setInMtrMode] = useState<'AUTO' | 'MANUAL'>('MANUAL');
  const [inMtr, setInMtr] = useState('');
  const [inNos, setInNos] = useState('1');
  const [inRate, setInRate] = useState('');
  const [inRemarks, setInRemarks] = useState('');

  // Outward form
  const [outUnitId, setOutUnitId] = useState('');
  const [outDate, setOutDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [outIssueKg, setOutIssueKg] = useState('');
  const [outIssueMtr, setOutIssueMtr] = useState('');
  const [outIssueNos, setOutIssueNos] = useState('0');
  const [outBalanceRoll, setOutBalanceRoll] = useState(true);
  const [outDept, setOutDept] = useState<DepartmentCode>('LAMINATION_PRINTING');
  const [outJobName, setOutJobName] = useState('');
  const [outUsedIn, setOutUsedIn] = useState('');
  const [outRemarks, setOutRemarks] = useState('');

  // Production Balance Return form
  const [returnableUnits, setReturnableUnits] = useState<StockUnitRow[]>([]);
  const [retMode, setRetMode] = useState<'UNIT' | 'ITEM'>('UNIT');
  const [retUnitId, setRetUnitId] = useState('');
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
  const [retRemarks, setRetRemarks] = useState('');

  const canInward = hasPermission(user, 'INWARD_CREATE');
  const canOutward = hasPermission(user, 'OUTWARD_CREATE');
  const unitsPagination = usePagination(units, 25);
  const matrixPagination = usePagination(stockRows, 25);
  const ledgerPagination = usePagination(ledger, 25);

  async function loadStockData() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (catFilter !== 'ALL') qs.set('categoryCode', catFilter);
      if (search.trim()) qs.set('q', search.trim());
      if (onlyWithStock) qs.set('onlyWithStock', 'true');

      const [stockRes, unitRes] = await Promise.all([
        apiFetch<{ stock: StockSummaryRow[] }>(`/api/v1/inventory/stock?${qs.toString()}`),
        apiFetch<{ units: StockUnitRow[] }>(
          `/api/v1/inventory/units?status=ACTIVE&limit=1000${catFilter !== 'ALL' ? `&categoryCode=${catFilter}` : ''}${search.trim() ? `&q=${encodeURIComponent(search.trim())}` : ''}`
        ),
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

  async function loadLedger() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (ledgerType !== 'ALL') qs.set('movementType', ledgerType);
      if (catFilter !== 'ALL') qs.set('categoryCode', catFilter);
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
      const [itemsRes, partyRes] = await Promise.all([
        apiFetch<{ items: ItemOption[] }>('/api/v1/items?limit=500'),
        apiFetch<{ parties: PartyOption[] }>('/api/v1/parties?role=VENDOR'),
      ]);
      setAllItems(itemsRes.items);
      setVendors(partyRes.parties);
    } catch {
      // handled in form
    }
  }

  useEffect(() => {
    loadFormCatalogs();
  }, []);

  useEffect(() => {
    if (subTab === 'stock' || subTab === 'outward') {
      loadStockData();
    } else if (subTab === 'return') {
      loadReturnableUnits();
    } else if (subTab === 'ledger') {
      loadLedger();
    }
  }, [subTab, catFilter, onlyWithStock, ledgerType]);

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
  const inSubTypeConfig = getCategorySubTypeConfig(inCatCode);
  const inSubTypeCounts: Record<string, number> = {};
  if (inSubTypeConfig) {
    for (const opt of inSubTypeConfig.options) {
      inSubTypeCounts[opt] = inCatItems.filter((it) =>
        matchesCategorySubType(it.attributes, inSubTypeConfig.categoryCode, inSubTypeConfig.fieldKey, opt)
      ).length;
    }
  }
  const inFilteredItems = (
    inSubTypeConfig && inSubType !== 'ALL'
      ? inCatItems.filter((it) =>
          matchesCategorySubType(
            it.attributes,
            inSubTypeConfig.categoryCode,
            inSubTypeConfig.fieldKey,
            inSubType
          )
        )
      : inCatItems
  ).map((i) => ({
    value: i.id,
    label: i.displayName,
    sublabel: `${i.skuCode}${i.aliases?.length ? ` · Aliases: ${i.aliases.join(', ')}` : ''}`,
  }));

  const rmMatchedVendors = vendors.filter((v) =>
    (v.suppliedCategories ?? []).includes(inCatCode)
  );
  const activeInVendors = (showAllInVendors ? vendors : rmMatchedVendors).slice().sort((a, b) => {
    const aMatch = (a.suppliedCategories ?? []).includes(inCatCode) ? 0 : 1;
    const bMatch = (b.suppliedCategories ?? []).includes(inCatCode) ? 0 : 1;
    return aMatch - bMatch || a.name.localeCompare(b.name);
  });

  const vendorOptions = activeInVendors.map((v) => {
    const rmTags = (v.suppliedCategories ?? [])
      .map((c) => {
        const cat = CATEGORY_BY_CODE.get(c);
        return cat ? cat.name : c;
      })
      .join(', ');
    return {
      value: v.id,
      label: v.name,
      sublabel: [v.partyCode, rmTags ? `Supplies: ${rmTags}` : null].filter(Boolean).join(' • '),
    };
  });

  const rollOptions = units.map((u) => ({
    value: u.id,
    label: `[${u.rollNo}] ${u.item.displayName}`,
    sublabel: `${Number(u.remainingNetKg)} kg avail • ${u.status}`,
  }));

  const selectedInCat = CATEGORY_BY_CODE.get(inCatCode);
  const selectedInItem = allItems.find((i) => i.id === inItemId);
  const selectedInGmsPerMtr = Number(selectedInItem?.attributes?.gmsPerMtr || 0);
  const {
    supportsMtr: inSupportsMtr,
    canAutoMtr: inCanAutoMtr,
    showMtrModeToggle: inShowMtrModeToggle,
    effectiveMtrMode: inEffectiveMtrMode,
    grossNum: inGrossNum,
    coreNum: inCoreNum,
    netKg: inNetPreview,
    mtrPreview: inAutoMtrPreview,
    countMeta: inCountMeta,
  } = computeRollWeightAndMtr({
    categoryCode: inCatCode,
    gmsPerMtr: selectedInGmsPerMtr,
    grossStr: inGross,
    coreStr: inCore,
    mtrMode: inMtrMode,
    manualMtrStr: inMtr,
  });

  const selectedOutUnit = units.find((u) => u.id === outUnitId);
  const outAvailKg = Number(selectedOutUnit?.remainingNetKg ?? 0);
  const outAvailMtr = Number(selectedOutUnit?.remainingMtr ?? 0);
  const outSupportsMtr =
    !selectedOutUnit || categorySupportsMeters(selectedOutUnit.item.category.code) || outAvailMtr > 0;
  const outClosingKg = Math.max(0, Number((outAvailKg - (Number(outIssueKg) || 0)).toFixed(3)));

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

  const returnUnitOptions = retFilteredUnits.map((u) => {
    const issuedKg = Math.max(0, Number((Number(u.initialNetKg) - Number(u.remainingNetKg)).toFixed(3)));
    return {
      value: u.id,
      label: `[${u.rollNo}] ${u.item.displayName}`,
      sublabel: `Issued: ${issuedKg} kg • Rem: ${Number(u.remainingNetKg)} kg • ${u.status}`,
    };
  });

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
            sublabel: `${retUnitItemRollCounts.get(it.id) || 0} returnable roll(s) • ${it.skuCode}${
              it.aliases?.length ? ` · ${it.aliases.join(', ')}` : ''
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

  const selectedRetUnit = returnableUnits.find((u) => u.id === retUnitId);
  const selectedRetManualItem = allItems.find((i) => i.id === retItemId);
  const retActiveCatCode =
    retMode === 'UNIT'
      ? selectedRetUnit?.item.category.code || (retCatCode !== 'ALL' ? retCatCode : '')
      : retEffectiveCatForItems;
  const retActiveGmsPerMtr = Number(
    (retMode === 'UNIT'
      ? selectedRetUnit?.item.attributes?.gmsPerMtr ?? selectedRetManualItem?.attributes?.gmsPerMtr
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
  const retMaxReturnableKg =
    retMode === 'UNIT' && selectedRetUnit
      ? Math.max(0, Number((Number(selectedRetUnit.initialNetKg) - Number(selectedRetUnit.remainingNetKg)).toFixed(3)))
      : null;
  const retExceedsIssued =
    retMaxReturnableKg !== null && retNetPreview > retMaxReturnableKg + 0.001;

  function jumpToIssueUnit(unit: StockUnitRow) {
    setBanner(null);
    setOutUnitId(unit.id);
    setOutIssueKg('');
    setOutIssueMtr('');
    setOutIssueNos('0');
    setOutBalanceRoll(true);
    setSubTab('outward');
  }

  function resetInwardForm() {
    setInGross('');
    setInCore('');
    setInMtr('');
    setInRollNo('');
    setInChallan('');
    setInRate('');
    setInRemarks('');
  }

  async function submitInward(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ unit: { rollNo: string; initialNetKg: string } }>(
        '/api/v1/inventory/inward',
        {
          method: 'POST',
          body: JSON.stringify({
            entryDate: inDate,
            itemId: inItemId,
            vendorId: inVendorId || null,
            companyName: inCompany,
            challanNo: inChallan,
            rollNo: inRollNo,
            grossKg: inGrossNum,
            coreKg: inCoreNum,
            mtrMode: inEffectiveMtrMode,
            mtr: inAutoMtrPreview,
            nosCount: Number(inNos) || 1,
            balanceRoll: true,
            ratePerKg: user.effectiveCanViewRates && inRate ? Number(inRate) : null,
            remarks: inRemarks,
          }),
        }
      );
      setBanner({
        type: 'ok',
        text: `Inward GRN Saved! Roll/Lot: ${res.unit.rollNo} (${res.unit.initialNetKg} kg Net)`,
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
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        updatedUnit: { rollNo: string; remainingNetKg: string; status: string };
      }>('/api/v1/inventory/outward', {
        method: 'POST',
        body: JSON.stringify({
          entryDate: outDate,
          stockUnitId: outUnitId,
          issueKg: Number(outIssueKg),
          issueMtr: Number(outIssueMtr) || 0,
          issueNos: Number(outIssueNos) || 0,
          balanceRoll: outBalanceRoll,
          departmentCode: outDept,
          jobName: outJobName,
          usedIn: outUsedIn,
          remarks: outRemarks,
        }),
      });
      setBanner({
        type: 'ok',
        text: `Issued from ${res.updatedUnit.rollNo} to ${outDept} (${res.updatedUnit.status} • Rem: ${res.updatedUnit.remainingNetKg} kg)`,
      });
      setOutUnitId('');
      setOutIssueKg('');
      setOutIssueMtr('');
      setOutJobName('');
      setOutUsedIn('');
      setOutRemarks('');
      await loadStockData();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Outward failed' });
    } finally {
      setSubmitting(false);
    }
  }

  function selectReturnUnit(val: string) {
    setRetUnitId(val);
    setRetMtr('');
    const picked = returnableUnits.find((u) => u.id === val);
    const gms = Number(picked?.item.attributes?.gmsPerMtr || 0);
    setRetMtrMode(
      gms > 0 && categorySupportsMeters(picked?.item.category.code) ? 'AUTO' : 'MANUAL'
    );
    const lastOut = picked?.ledgerEntries?.[0];
    if (lastOut?.departmentCode && lastOut.departmentCode in DEPARTMENT_LABELS) {
      setRetDept(lastOut.departmentCode as DepartmentCode);
    }
    if (lastOut?.jobName) {
      setRetJobName(lastOut.jobName);
    }
  }

  function resetReturnForm() {
    setRetUnitId('');
    setRetItemId('');
    setRetRollNo('');
    setRetJobName('');
    setRetGross('');
    setRetCore('');
    setRetMtr('');
    setRetNos('1');
    setRetRemarks('');
  }

  async function submitReturn(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        updatedUnit: { rollNo: string; remainingNetKg: string; status: string };
      }>('/api/v1/inventory/return', {
        method: 'POST',
        body: JSON.stringify({
          entryDate: retDate,
          stockUnitId: retMode === 'UNIT' ? retUnitId : null,
          itemId: retMode === 'ITEM' ? retItemId : null,
          rollNo: retMode === 'ITEM' ? retRollNo : '',
          departmentCode: retDept,
          jobName: retJobName,
          grossKg: retGrossNum,
          coreKg: retCoreNum,
          mtrMode: retEffectiveMtrMode,
          mtr: retAutoMtrPreview,
          nosCount: Number(retNos) || 1,
          remarks: retRemarks,
        }),
      });
      setBanner({
        type: 'ok',
        text: `Balance Roll Returned! ${res.updatedUnit.rollNo} (+${retNetPreview} kg back in Store • Closing: ${res.updatedUnit.remainingNetKg} kg)`,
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
              className={`text-left rounded-xl border py-1 px-2.5 transition-all cursor-pointer flex items-center justify-between gap-2 ${
                isAct ? `${t.active} ring-2 ring-slate-900/5` : 'bg-white border-slate-200 hover:border-slate-300'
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
                className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  stockMode === 'units' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Active Rolls / Lots ({units.length})
              </button>
              <button
                onClick={() => {
                  setStockMode('summary');
                  matrixPagination.resetPage();
                }}
                className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  stockMode === 'summary' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Item Closing Matrix ({stockRows.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 justify-end">
              <ErpSelect
                uiSize="sm"
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                wrapperClassName="min-w-[165px] max-w-[200px]"
              >
                <option value="ALL">All Categories</option>
                {KEY_CATEGORIES.map((c) => (
                  <option key={c.code} value={c.code}>{c.name}</option>
                ))}
              </ErpSelect>
              {stockMode === 'summary' && (
                <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer px-1.5 whitespace-nowrap">
                  <input type="checkbox" checked={onlyWithStock} onChange={(e) => setOnlyWithStock(e.target.checked)} className="accent-indigo-600" />
                  Stock &gt; 0
                </label>
              )}
              <div className="relative w-48 sm:w-52">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && loadStockData()}
                  placeholder="Search Roll No, Item, PO Desc..."
                  className={`${erpControlClass('sm')} w-full pl-8 pr-2.5`}
                />
              </div>
              <button onClick={loadStockData} className="h-8 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer">
                Filter
              </button>
            </div>
          </div>

          {stockMode === 'units' ? (
            <ErpTableCard pagination={unitsPagination} itemLabel="active rolls">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead className={ERP_STICKY_THEAD_CLS}>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2.5 px-3 font-semibold">Roll / Lot No</th>
                    <th className="py-2.5 px-3 font-semibold">Item &amp; Category</th>
                    <th className="py-2.5 px-3 font-semibold">Vendor / Source</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Remaining Net</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Mtr / Nos</th>
                    {user.effectiveCanViewRates && <th className="py-2.5 px-3 font-semibold text-right">Rate</th>}
                    <th className="py-2.5 px-3 font-semibold">Status</th>
                    {canOutward && <th className="py-2.5 px-3 font-semibold text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr><td colSpan={8} className="py-8 text-center text-slate-400">Loading active units...</td></tr>
                  ) : unitsPagination.pagedItems.length === 0 ? (
                    <tr><td colSpan={8} className="py-8 text-center text-slate-400">No active rolls found.</td></tr>
                  ) : (
                    unitsPagination.pagedItems.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono text-xs font-bold text-indigo-700">{u.rollNo}</td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">{u.item.displayName}</div>
                          <div className="text-[11px] text-slate-500">{u.item.category.name}</div>
                          {u.poReceipts?.[0]?.poItem?.descriptionOverride &&
                            u.poReceipts[0].poItem.descriptionOverride !== u.item.displayName && (
                              <div className="mt-0.5 inline-flex items-center px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-[10px] font-medium text-sky-800">
                                PO Desc ({u.poReceipts[0].po?.poNumber || 'PO'}): {u.poReceipts[0].poItem.descriptionOverride}
                              </div>
                            )}
                          {u.item.aliases && u.item.aliases.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-0.5">
                              {u.item.aliases.map((al) => (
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
                        <td className="py-2.5 px-3 text-xs text-slate-600">
                          {u.vendor?.name || u.companyName || '—'}
                          {u.challanNo && (
                            <div className="text-[11px] text-slate-400">
                              {u.companyName?.startsWith('RETURN:') ? `Job/Ref: ${u.challanNo}` : `Ch: ${u.challanNo}`}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          <div className="font-bold text-emerald-700">
                            {Number(u.remainingNetKg).toLocaleString()} kg
                          </div>
                          {Number(u.coreKg) > 0 && (
                            <div className="text-[10px] font-normal text-slate-400">
                              Gross {Number(u.grossKg)} − Core {Number(u.coreKg)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                          {Number(u.remainingMtr) > 0 ? `${Number(u.remainingMtr).toLocaleString()} m` : `${u.remainingNos} nos`}
                        </td>
                        {user.effectiveCanViewRates && (
                          <td className="py-2.5 px-3 text-right font-mono text-xs">
                            {u.ratePerKg ? `₹${u.ratePerKg}` : '—'}
                          </td>
                        )}
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            u.status === 'IN_STOCK' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                          }`}>
                            {u.status}
                          </span>
                        </td>
                        {canOutward && (
                          <td className="py-2.5 px-3 text-right">
                            <button
                              onClick={() => jumpToIssueUnit(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                            >
                              <Send className="w-3 h-3" /> Issue
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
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
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {matrixPagination.pagedItems.length === 0 ? (
                    <tr><td colSpan={9} className="py-8 text-center text-slate-400">No items matching current filters.</td></tr>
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
            onSubmit={submitInward}
          >
            <ErpFormSection step={1} compact title="Select Material Category & Item">
              <div className="flex flex-wrap gap-1">
                {KEY_CATEGORIES.slice(0, 17).map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    title={c.name}
                    onClick={() => {
                      setInCatCode(c.code);
                      setInSubType('ALL');
                      setInItemId('');
                      setShowAllInVendors(false);
                      if (inVendorId) {
                        const cur = vendors.find((v) => v.id === inVendorId);
                        if (!(cur?.suppliedCategories ?? []).includes(c.code)) {
                          setInVendorId('');
                        }
                      }
                      setInMtr('');
                      setInMtrMode('MANUAL');
                    }}
                    className={`h-6 px-2 rounded-md text-[10.5px] font-semibold border transition-all cursor-pointer ${
                      inCatCode === c.code
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {SHORT_INWARD_CAT_LABELS[c.code] || c.name}
                  </button>
                ))}
              </div>

              {inSubTypeConfig && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mr-1">
                    {inSubTypeConfig.label}:
                  </span>
                  <button
                    type="button"
                    onClick={() => setInSubType('ALL')}
                    className={`h-6 px-2 rounded-md text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                      inSubType === 'ALL'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    All ({inCatItems.length})
                  </button>
                  {inSubTypeConfig.options.map((opt) => {
                    const cnt = inSubTypeCounts[opt] ?? 0;
                    const active = inSubType === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          setInSubType(opt);
                          if (inItemId) {
                            const cur = inCatItems.find((x) => x.id === inItemId);
                            if (
                              cur &&
                              !matchesCategorySubType(
                                cur.attributes,
                                inSubTypeConfig.categoryCode,
                                inSubTypeConfig.fieldKey,
                                opt
                              )
                            ) {
                              setInItemId('');
                            }
                          }
                        }}
                        className={`h-6 px-2 rounded-md text-[10.5px] font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1 ${
                          active
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/50'
                        }`}
                      >
                        <span>{opt}</span>
                        <span
                          className={`px-1 rounded-full text-[9.5px] font-mono ${
                            active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {cnt}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <ErpField label="Material / Specification" required>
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
                        setInCompany(chosen.attributes.manufacturer);
                      }
                      if (user.effectiveCanViewRates && chosen?.attributes?.presentPrice) {
                        setInRate(String(chosen.attributes.presentPrice));
                      }
                      if (chosen?.category.code === 'INK' && Number(chosen.attributes?.drumWtKg) > 0 && Number(inNos) > 0) {
                        setInGross(String(Number((Number(chosen.attributes.drumWtKg) * Number(inNos)).toFixed(3))));
                      }
                    }}
                  />
                </ErpField>
                <ErpField label="Inward Date" required>
                  <ErpInput type="date" required value={inDate} onChange={(e) => setInDate(e.target.value)} className="!h-9 !text-xs" />
                </ErpField>
              </div>
            </ErpFormSection>

            <ErpFormSection step={2} compact title="Supplier, Challan & Lot Identity">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <ErpField
                  label="Vendor / Supplier"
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
                <ErpField label="Company / Mfd Brand">
                  <ErpInput type="text" value={inCompany} onChange={(e) => setInCompany(e.target.value)} placeholder="e.g. UFLEX / RELIANCE" className="!h-9 !text-xs" />
                </ErpField>
                <ErpField label="Challan / Bill No">
                  <ErpInput type="text" value={inChallan} onChange={(e) => setInChallan(e.target.value)} placeholder="CH-1042" className="!h-9 !text-xs" />
                </ErpField>
                <ErpField label="Roll / Lot No" hint="Auto if blank">
                  <ErpInput type="text" value={inRollNo} onChange={(e) => setInRollNo(e.target.value)} placeholder="Auto: RL-YYYYMMDD-XXXX" className="uppercase font-mono !h-9 !text-xs" />
                </ErpField>
              </div>
            </ErpFormSection>

            <ErpFormSection
              step={3}
              compact
              title={inSupportsMtr ? 'Weight, Roll Length & Rate' : 'Weight, Quantity & Rate'}
              tinted
              rightSlot={
                <span className="px-2.5 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-mono font-bold">
                  Net Weight: {inNetPreview} kg {inEffectiveMtrMode === 'AUTO' ? `• Auto Mtr: ${inAutoMtrPreview} m` : ''}
                </span>
              }
            >
              <div
                className={`grid gap-2.5 items-start ${
                  inShowMtrModeToggle
                    ? user.effectiveCanViewRates
                      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
                      : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
                    : inSupportsMtr
                      ? user.effectiveCanViewRates
                        ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
                        : 'grid-cols-2 sm:grid-cols-4'
                      : user.effectiveCanViewRates
                        ? 'grid-cols-2 sm:grid-cols-4'
                        : 'grid-cols-1 sm:grid-cols-3'
                }`}
              >
                <ErpField label="Gross Weight" required>
                  <ErpInput type="number" step="0.001" required placeholder="0.00" unit="Kg" value={inGross} onChange={(e) => setInGross(e.target.value)} className="!h-9 !text-xs" />
                </ErpField>
                <ErpField label="Core / Tare">
                  <ErpInput type="number" step="0.001" placeholder="0.00" unit="Kg" value={inCore} onChange={(e) => setInCore(e.target.value)} className="!h-9 !text-xs" />
                </ErpField>

                {inShowMtrModeToggle && (
                  <ErpField
                    label="Mtr Mode"
                    hint={
                      inCanAutoMtr
                        ? `${selectedInGmsPerMtr} g/m`
                        : selectedInItem
                          ? 'No Gms/Mtr'
                          : 'Pick Film'
                    }
                  >
                    <div className="grid grid-cols-2 gap-1 bg-slate-200/70 p-1 rounded-lg h-9">
                      {(['AUTO', 'MANUAL'] as const).map((m) => {
                        const isAutoDisabled = m === 'AUTO' && !inCanAutoMtr;
                        const active = inEffectiveMtrMode === m;
                        return (
                          <button
                            key={m}
                            type="button"
                            disabled={isAutoDisabled}
                            onClick={() => setInMtrMode(m)}
                            title={
                              isAutoDisabled
                                ? selectedInItem
                                  ? 'Auto requires Gms / Mtr on this item in Master Products'
                                  : 'Select a Film item with Gms / Mtr first'
                                : m === 'AUTO'
                                  ? `Auto-calculate meters from Net Kg (${selectedInGmsPerMtr} g/m)`
                                  : 'Enter roll meters manually from supplier sticker/challan'
                            }
                            className={`rounded-md text-xs font-semibold transition-colors ${
                              active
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

                {inSupportsMtr && (
                  <ErpField
                    label="Roll Length"
                    hint={inEffectiveMtrMode === 'AUTO' ? 'Auto from Net Kg' : 'Optional'}
                  >
                    <ErpInput
                      type="number"
                      step="0.01"
                      unit="Mtr"
                      disabled={inEffectiveMtrMode === 'AUTO'}
                      placeholder="0"
                      value={inEffectiveMtrMode === 'AUTO' ? String(inAutoMtrPreview) : inMtr}
                      onChange={(e) => setInMtr(e.target.value)}
                      className="!h-9 !text-xs"
                    />
                  </ErpField>
                )}

                <ErpField
                  label={inCountMeta.label}
                  hint={
                    inCatCode === 'INK' && Number(selectedInItem?.attributes?.drumWtKg) > 0
                      ? `Pack: ${selectedInItem?.attributes?.drumWtKg} kg/drum`
                      : inCatCode === 'PLASTIC_GRANULES' && Number(selectedInItem?.attributes?.bagWtKg) > 0
                        ? `Pack: ${selectedInItem?.attributes?.bagWtKg} kg/bag`
                        : undefined
                  }
                >
                  <ErpInput
                    type="number"
                    unit={inCountMeta.unit}
                    value={inNos}
                    className="!h-9 !text-xs"
                    onChange={(e) => {
                      const nextNos = e.target.value;
                      setInNos(nextNos);
                      const drumWt = Number(selectedInItem?.attributes?.drumWtKg || 0);
                      if (inCatCode === 'INK' && drumWt > 0 && Number(nextNos) > 0) {
                        setInGross(String(Number((drumWt * Number(nextNos)).toFixed(3))));
                      }
                    }}
                  />
                </ErpField>

                {user.effectiveCanViewRates && (
                  <ErpField label="Purchase Rate">
                    <ErpInput type="number" step="0.01" placeholder="0.00" unit="₹/Kg" value={inRate} onChange={(e) => setInRate(e.target.value)} className="!h-9 !text-xs" />
                  </ErpField>
                )}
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
            subtitle="Issues stock atomically with PostgreSQL FOR UPDATE row locking"
            badge="Same as Inward"
            compact
            onSubmit={submitOutward}
          >
            <ErpFormSection
              step={1}
              compact
              title="Select Active Roll / Lot"
              rightSlot={
                selectedOutUnit && (
                  <span className="px-3 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-mono font-bold">
                    Available: {outAvailKg} kg {outAvailMtr > 0 ? `• ${outAvailMtr} m` : ''}
                  </span>
                )
              }
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <ErpField label="Active Roll / Lot" required className="md:col-span-2">
                  <ErpSearchSelect
                    required
                    options={rollOptions}
                    value={outUnitId}
                    placeholder={`Search ${units.length} active rolls...`}
                    onChange={(val) => {
                      setOutUnitId(val);
                      setOutIssueKg('');
                      setOutIssueMtr('');
                    }}
                  />
                </ErpField>
                <ErpField label="Issue Date" required>
                  <ErpInput type="date" required value={outDate} onChange={(e) => setOutDate(e.target.value)} />
                </ErpField>
              </div>
            </ErpFormSection>

            <ErpFormSection
              step={2}
              compact
              title="Issue Quantity & Department Allocation"
              tinted
              rightSlot={
                selectedOutUnit && (
                  <span className="px-3 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-mono font-bold">
                    Closing After Issue: {outClosingKg} kg
                  </span>
                )
              }
            >
              <div className={`grid grid-cols-1 sm:grid-cols-2 ${outSupportsMtr ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-4`}>
                <ErpField label="Issue Weight" required>
                  <ErpInput
                    type="number"
                    step="0.001"
                    required
                    unit="Kg"
                    max={outAvailKg || undefined}
                    placeholder="0.00"
                    value={outIssueKg}
                    onChange={(e) => setOutIssueKg(e.target.value)}
                  />
                </ErpField>
                {outSupportsMtr && (
                  <ErpField label="Issue Length">
                    <ErpInput type="number" step="0.01" unit="Mtr" placeholder="0" value={outIssueMtr} onChange={(e) => setOutIssueMtr(e.target.value)} />
                  </ErpField>
                )}
                <ErpField label="Job Name" required>
                  <ErpInput type="text" required placeholder="e.g. ADANI / FILM KAKU JI" value={outJobName} onChange={(e) => setOutJobName(e.target.value)} />
                </ErpField>
                <ErpField label="Used In">
                  <ErpInput type="text" placeholder="e.g. Film Lam Fabric" value={outUsedIn} onChange={(e) => setOutUsedIn(e.target.value)} />
                </ErpField>
              </div>

              <ErpField label="Issue To Department" required>
                <div className="flex flex-wrap gap-1.5">
                  {(Object.entries(DEPARTMENT_LABELS) as Array<[DepartmentCode, string]>).map(([code, label]) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setOutDept(code)}
                      className={`h-9 px-3 rounded-lg text-xs font-semibold border transition-all ${
                        outDept === code
                          ? 'bg-amber-600 text-white border-amber-600 shadow-2xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </ErpField>

              <div className="flex flex-wrap items-center gap-3 pt-0.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <span>{outSupportsMtr ? 'Balance Roll Left?' : 'Partial Stock Left?'}</span>
                  <button
                    type="button"
                    onClick={() => setOutBalanceRoll(true)}
                    className={`h-8 px-3 rounded-lg border text-xs font-semibold ${
                      outBalanceRoll ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600'
                    }`}
                  >
                    YES (Partial)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOutBalanceRoll(false);
                      if (selectedOutUnit) {
                        setOutIssueKg(String(outAvailKg));
                        if (outAvailMtr > 0) setOutIssueMtr(String(outAvailMtr));
                      }
                    }}
                    className={`h-8 px-3 rounded-lg border text-xs font-semibold ${
                      !outBalanceRoll ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600'
                    }`}
                  >
                    NO (Full Finish)
                  </button>
                </div>
                <div className="flex-1 min-w-[200px]">
                  <ErpInput
                    type="text"
                    value={outRemarks}
                    onChange={(e) => setOutRemarks(e.target.value)}
                    placeholder="Issue remarks (optional)"
                  />
                </div>
              </div>
            </ErpFormSection>

            <ErpFormFooter
              submitLabel="Confirm Outward Issue"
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
              title="Return Source & Material / Roll"
              rightSlot={
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRetMode('UNIT');
                      setRetUnitId('');
                    }}
                    className={`h-6 px-2.5 rounded-md text-[11px] font-semibold border cursor-pointer ${
                      retMode === 'UNIT'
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
                      setRetUnitId('');
                      if (retCatCode === 'ALL') setRetCatCode('PLASTIC_FILM');
                    }}
                    className={`h-6 px-2.5 rounded-md text-[11px] font-semibold border cursor-pointer ${
                      retMode === 'ITEM'
                        ? 'bg-teal-600 text-white border-teal-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    By Item (New RET Roll)
                  </button>
                </div>
              }
            >
              {/* Category Pills (same quick-filter strip as Inward) */}
              <div className="flex flex-wrap gap-1">
                {retMode === 'UNIT' && (
                  <button
                    type="button"
                    onClick={() => {
                      setRetCatCode('ALL');
                      setRetSubType('ALL');
                      setRetItemId('');
                      setRetUnitId('');
                    }}
                    className={`h-6 px-2 rounded-md text-[10.5px] font-semibold border transition-all cursor-pointer ${
                      retCatCode === 'ALL'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    All ({returnableUnits.length})
                  </button>
                )}
                {retCategoryTabs.map((c) => {
                  const cnt = retUnitCatCounts[c.code] || 0;
                  const active = retEffectiveCatForItems === c.code;
                  return (
                    <button
                      key={c.code}
                      type="button"
                      title={c.name}
                      onClick={() => {
                        setRetCatCode(c.code);
                        setRetSubType('ALL');
                        setRetItemId('');
                        setRetUnitId('');
                        setRetMtr('');
                        setRetMtrMode('MANUAL');
                      }}
                      className={`h-6 px-2 rounded-md text-[10.5px] font-semibold border transition-all cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : retMode === 'UNIT' && cnt === 0
                            ? 'bg-slate-50/70 text-slate-400 border-slate-200/70 hover:bg-slate-100 hover:text-slate-700'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {SHORT_INWARD_CAT_LABELS[c.code] || c.name}
                      {retMode === 'UNIT' && cnt > 0 ? ` (${cnt})` : ''}
                    </button>
                  );
                })}
              </div>

              {retSubTypeConfig && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mr-1">
                    {retSubTypeConfig.label}:
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setRetSubType('ALL');
                      setRetItemId('');
                      setRetUnitId('');
                    }}
                    className={`h-6 px-2 rounded-md text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                      retSubType === 'ALL'
                        ? 'bg-teal-600 text-white border-teal-600 shadow-2xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    All ({retMode === 'UNIT' ? retUnitsByCategory.length : retCatItemsAll.length})
                  </button>
                  {retSubTypeConfig.options.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        setRetSubType(opt);
                        setRetItemId('');
                        setRetUnitId('');
                      }}
                      className={`h-6 px-2 rounded-md text-[10.5px] font-semibold border transition-colors inline-flex items-center gap-1 cursor-pointer ${
                        retSubType === opt
                          ? 'bg-teal-600 text-white border-teal-600 shadow-2xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span>{opt}</span>
                      <span
                        className={`text-[9.5px] font-mono ${
                          retSubType === opt ? 'text-teal-100' : 'text-slate-400'
                        }`}
                      >
                        {retSubTypeCounts[opt] ?? 0}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {retMode === 'UNIT' ? (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                  <ErpField
                    label="Material / Specification"
                    hint={
                      retItemId ? (
                        <button
                          type="button"
                          onClick={() => {
                            setRetItemId('');
                            setRetUnitId('');
                          }}
                          className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                        >
                          Show All Items
                        </button>
                      ) : (
                        'Optional item filter'
                      )
                    }
                    className="md:col-span-4"
                  >
                    <ErpSearchSelect
                      options={retFilterItemOptions}
                      value={retItemId}
                      placeholder={
                        retFilterItemOptions.length > 0
                          ? `Filter ${retFilterItemOptions.length} item(s)...`
                          : 'No matching items'
                      }
                      onChange={(val) => {
                        setRetItemId(val);
                        const matchingForItem = retUnitsBySubType.filter((u) => u.item.id === val);
                        if (matchingForItem.length === 1) {
                          selectReturnUnit(matchingForItem[0].id);
                        } else {
                          setRetUnitId('');
                        }
                      }}
                    />
                  </ErpField>
                  <ErpField
                    label="Original Issued / Consumed Roll"
                    required
                    hint={
                      retMaxReturnableKg !== null
                        ? `Max returnable: ${retMaxReturnableKg} kg`
                        : `${returnUnitOptions.length} matching roll(s)`
                    }
                    className="md:col-span-6"
                  >
                    <ErpSearchSelect
                      required
                      options={returnUnitOptions}
                      value={retUnitId}
                      placeholder={
                        returnUnitOptions.length > 0
                          ? `Search ${returnUnitOptions.length} matching roll(s)...`
                          : 'No matching issued rolls — try All or switch to By Item'
                      }
                      onChange={selectReturnUnit}
                    />
                  </ErpField>
                  <ErpField label="Return Date" required className="md:col-span-2">
                    <ErpInput type="date" required value={retDate} onChange={(e) => setRetDate(e.target.value)} className="!h-9 !text-xs" />
                  </ErpField>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                  <ErpField label="Material / Specification" required className="md:col-span-6">
                    <ErpSearchSelect
                      required
                      options={retFilterItemOptions}
                      value={retItemId}
                      placeholder={`Search ${retFilterItemOptions.length} items...`}
                      onChange={(val) => {
                        setRetItemId(val);
                        const chosen = allItems.find((i) => i.id === val);
                        const gms = Number(chosen?.attributes?.gmsPerMtr || 0);
                        setRetMtrMode(
                          gms > 0 && categorySupportsMeters(retEffectiveCatForItems) ? 'AUTO' : 'MANUAL'
                        );
                      }}
                    />
                  </ErpField>
                  <ErpField label="Return Date" required className="md:col-span-3">
                    <ErpInput type="date" required value={retDate} onChange={(e) => setRetDate(e.target.value)} className="!h-9 !text-xs" />
                  </ErpField>
                  <ErpField label="Return Roll No" hint="Auto if blank" className="md:col-span-3">
                    <ErpInput
                      type="text"
                      value={retRollNo}
                      onChange={(e) => setRetRollNo(e.target.value)}
                      placeholder="RET-YYYYMMDD"
                      className="uppercase font-mono !h-9 !text-xs"
                    />
                  </ErpField>
                </div>
              )}
            </ErpFormSection>

            <ErpFormSection step={2} compact title="Returned From Department & Job Reference">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                <ErpField label="Return From Department" required className="md:col-span-8">
                  <div className="flex flex-wrap gap-1.5">
                    {(Object.entries(DEPARTMENT_LABELS) as Array<[DepartmentCode, string]>).map(([code, label]) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setRetDept(code)}
                        className={`h-8 px-2.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                          retDept === code
                            ? 'bg-teal-600 text-white border-teal-600 shadow-2xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </ErpField>
                <ErpField label="Job Name / Return Ref" required className="md:col-span-4">
                  <ErpInput
                    type="text"
                    required
                    placeholder="e.g. ADANI JOB-102 RETURN"
                    value={retJobName}
                    onChange={(e) => setRetJobName(e.target.value)}
                    className="!h-9 !text-xs"
                  />
                </ErpField>
              </div>
            </ErpFormSection>

            <ErpFormSection
              step={3}
              compact
              title="Returned Weight, Roll Length & Remarks"
              tinted
              rightSlot={
                <span
                  className={`px-2.5 py-0.5 rounded-lg text-xs font-mono font-bold ${
                    retExceedsIssued ? 'bg-red-100 text-red-800' : 'bg-teal-100 text-teal-900'
                  }`}
                >
                  Net Return: {retNetPreview} kg {retEffectiveMtrMode === 'AUTO' ? `• Auto Mtr: ${retAutoMtrPreview} m` : ''}
                  {retExceedsIssued ? ` (Exceeds issued ${retMaxReturnableKg} kg!)` : ''}
                </span>
              }
            >
              <div
                className={`grid gap-2.5 items-start ${
                  retShowMtrModeToggle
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
                            className={`rounded-md text-xs font-semibold transition-colors ${
                              active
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

              <div className="pt-0.5">
                <ErpInput
                  type="text"
                  value={retRemarks}
                  onChange={(e) => setRetRemarks(e.target.value)}
                  placeholder="Balance return remarks (e.g. Shift B leftover from Lamination M/C 2)"
                  className="!h-8 !text-xs"
                />
              </div>
            </ErpFormSection>

            <ErpFormFooter
              onReset={resetReturnForm}
              submitLabel="Save Balance Roll Return"
              submitColor="emerald"
              compact
              submitting={submitting}
            />
          </ErpFormShell>
        ))}

      {/* TAB 4: MOVEMENT LEDGER */}
      {subTab === 'ledger' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2.5">
          <div className="shrink-0 bg-white rounded-xl border border-slate-200/90 py-2.5 px-3 shadow-2xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {['ALL', 'INWARD', 'OUTWARD_ISSUE', 'RETURN', 'PRODUCTION_CONSUME', 'PRODUCTION_OUTPUT', 'WASTAGE', 'OPENING'].map((mt) => (
                <button
                  key={mt}
                  onClick={() => setLedgerType(mt)}
                  className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                    ledgerType === mt ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {mt}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative w-52">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && loadLedger()}
                  placeholder="Search Roll, Job, Item, PO Desc..."
                  className={`${erpControlClass('sm')} w-full pl-8 pr-2.5`}
                />
              </div>
              <button onClick={loadLedger} className="h-8 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer">
                Filter
              </button>
            </div>
          </div>

          <ErpTableCard pagination={ledgerPagination} itemLabel="ledger entries">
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
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={8} className="py-8 text-center text-slate-400">Loading ledger entries...</td></tr>
                ) : ledgerPagination.pagedItems.length === 0 ? (
                  <tr><td colSpan={8} className="py-8 text-center text-slate-400">No ledger movements found.</td></tr>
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
                          <div className="text-[11px] font-mono text-indigo-600">{l.stockUnit?.rollNo || '—'}</div>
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
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </ErpTableCard>
        </div>
      )}
    </div>
  );
}
