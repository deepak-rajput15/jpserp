import React, { useEffect, useMemo, useState } from 'react';
import {
  CATEGORY_BY_CODE,
  CATEGORY_FIELD_UNITS,
  KEY_CATEGORIES,
  DEFINE_OPTIONS,
  buildDefineSku,
  calcPlasticFilmGmsPerMtr,
  calcPlasticFilmGsm,
  formatRoleTier,
  getCategorySubTypeConfig,
  getInkCompanyOptions,
  hasPermission,
  matchesCategorySubType,
  matchesInkCompany,
  parseInkSpec,
  parseUnlamFabricSpec,
  type CategoryDefinition,
  type CategoryGroup,
  type DefineSkuInput,
  type ValuationType,
} from '@jps/shared';
import {
  Plus,
  Search,
  Lock,
  Trash2,
  Sparkles,
  Edit3,
  PackagePlus,
  Tag,
  Bookmark,
  Hash,
  Building2,
  Palette,
  Ruler,
  Scale,
  Layers,
  IndianRupee,
  Receipt,
  CheckCircle2,
} from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';
import {
  ErpBanner,
  ErpField,
  ErpFormModal,
  ErpFormSection,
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
import {
  BoppBagSpecForm,
  boppBagDraftFromSpec,
  boppBagDraftToAttributes,
  boppBagDraftToPayload,
  createDefaultBoppBagDraft,
  type BoppBagDraft,
  type BoppBomSourceLike,
  type BoppCustomerOption,
  type BoppUnlamFabricOption,
} from './erp/BoppBagSpecForm';
import { RollsDetailsTooltip } from './erp/RollsDetailsTooltip';
import {
  ItemValuationCell,
  ValuationTypeSelector,
  getDefaultValuationFromDate,
} from './erp/ItemValuationKit';

interface MasterItem {
  id: string;
  skuCode: string;
  displayName: string;
  aliases?: string[];
  baseUom: string;
  secondaryUom: string | null;
  attributes: Record<string, string | number | boolean | null>;
  bagBomSpec?: BoppBomSourceLike | null;
  category: { code: string; name: string; group: string; keyNumber: number };
  openingStock: {
    grossKg: string;
    coreKg: string;
    netKg: string;
    mtr: string;
    nosRolls: number;
    lockedAt: string | null;
  } | null;
  stockUnits?: Array<{
    id: string;
    rollNo: string;
    initialNetKg: string;
    remainingNetKg: string;
    initialMtr: string;
    remainingMtr: string;
    initialNos: number;
    remainingNos: number;
    status: string;
  }>;
  valuationRate?: number | null;
  valuation?: { selectedSource?: string | null; selectedRate?: number | null } | null;
}

const HIDDEN_FILM_LIST_ATTRS = new Set(['gsm', 'sizeMm', 'filmType']);

const GROUP_THEME: Record<string, { label: string; badgeCls: string; stripCls: string }> = {
  RM: {
    label: 'Raw Material',
    badgeCls: 'bg-sky-50 text-sky-700 border-sky-200/80',
    stripCls: 'border-sky-200/75 bg-gradient-to-r from-sky-50/70 via-slate-50/80 to-white',
  },
  WIP: {
    label: 'Work-In-Progress',
    badgeCls: 'bg-indigo-50 text-indigo-700 border-indigo-200/80',
    stripCls: 'border-indigo-200/75 bg-gradient-to-r from-indigo-50/70 via-violet-50/40 to-white',
  },
  FG: {
    label: 'Finished Goods',
    badgeCls: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    stripCls: 'border-emerald-200/75 bg-gradient-to-r from-emerald-50/70 via-teal-50/40 to-white',
  },
};

function getSpecFieldIcon(key: string): React.ReactNode {
  if (key === 'partyName') return <Building2 className="w-3.5 h-3.5" />;
  if (key === 'colour' || key === 'paperColour' || key === 'styleColor') return <Palette className="w-3.5 h-3.5" />;
  if (key === 'hsnCode' || key === 'code' || key === 'defineCode') return <Hash className="w-3.5 h-3.5" />;
  if (key === 'presentPrice') return <IndianRupee className="w-3.5 h-3.5" />;
  if (['sizeMm', 'size', 'bagSize', 'widthInch', 'widthMm', 'sizeInch', 'paperSizeInch'].includes(key)) {
    return <Ruler className="w-3.5 h-3.5" />;
  }
  if (
    ['density', 'denier', 'denierWeight', 'gauge', 'paperGauge', 'gsm', 'coatingGsm', 'bagWtKg', 'bagWeightGms', 'weightGms', 'drumWtKg', 'micron', 'solids'].includes(key)
  ) {
    return <Scale className="w-3.5 h-3.5" />;
  }
  return <Layers className="w-3.5 h-3.5" />;
}

function isShortSegmentedField(field: CategoryDefinition['fields'][number]): boolean {
  const opts = field.options ?? [];
  if (field.type !== 'select' || opts.length < 2) return false;
  if (opts.length <= 3) return opts.every((o) => o.length <= 9);
  if (opts.length === 4) return opts.every((o) => o.length <= 4);
  return false;
}

const DEFINE_FIELD_META: Array<{
  key: keyof DefineSkuInput;
  label: string;
  options: ReadonlyArray<{ code: string; label: string }>;
}> = [
    { key: 'product', label: 'Product', options: DEFINE_OPTIONS.product },
    { key: 'layerType', label: 'Layer', options: DEFINE_OPTIONS.layerType },
    { key: 'polymer', label: 'Polymer', options: DEFINE_OPTIONS.polymer },
    { key: 'colorStyle', label: 'Colour', options: DEFINE_OPTIONS.colorStyle },
    { key: 'lamination', label: 'Lamination', options: DEFINE_OPTIONS.lamination },
    { key: 'form', label: 'Form', options: DEFINE_OPTIONS.form },
    { key: 'bottomType', label: 'Bottom', options: DEFINE_OPTIONS.bottomType },
    { key: 'topType', label: 'Top', options: DEFINE_OPTIONS.topType },
  ];

export function MasterCatalogView({
  user,
  initialCategoryCode,
}: {
  user: SessionUser;
  initialCategoryCode?: string;
}) {
  const initialCatObj = KEY_CATEGORIES.find((c) => c.code === initialCategoryCode);
  const [groupFilter, setGroupFilter] = useState<'ALL' | CategoryGroup>(initialCatObj?.group ?? 'WIP');
  const [selectedCat, setSelectedCat] = useState<string>(initialCategoryCode || 'UNLAM_FABRIC');
  const [selectedInkCompany, setSelectedInkCompany] = useState<string>('ALL');
  const [selectedSubType, setSelectedSubType] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [valuationType, setValuationType] = useState<ValuationType>('LATEST_PURCHASE_PRICE');
  const [valuationFromDate, setValuationFromDate] = useState<string>(() => getDefaultValuationFromDate());
  const [items, setItems] = useState<MasterItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [editingItem, setEditingItem] = useState<MasterItem | null>(null);

  // Create / Edit form state
  const [createCatCode, setCreateCatCode] = useState<string>(initialCategoryCode || 'UNLAM_FABRIC');
  const [displayName, setDisplayName] = useState('');
  const [skuCode, setSkuCode] = useState('');
  const [alias, setAlias] = useState('');
  const [itemVendorId, setItemVendorId] = useState('');
  const [showAllMasterVendors, setShowAllMasterVendors] = useState(false);
  const [customMfg, setCustomMfg] = useState('');
  const [attrs, setAttrs] = useState<Record<string, string>>({});
  const [invoiceNo, setInvoiceNo] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');
  const [filmOpeningRolls, setFilmOpeningRolls] = useState<FilmRollDraft[]>([]);
  const [vendors, setVendors] = useState<
    Array<{
      id: string;
      partyCode: string;
      name: string;
      gstin: string | null;
      city: string | null;
      suppliedCategories?: string[];
    }>
  >([]);
  const [manufacturers, setManufacturers] = useState<
    Array<{
      id: string;
      partyCode: string;
      name: string;
      roles?: string[];
      suppliedCategories?: string[];
    }>
  >([]);
  const [boppDraft, setBoppDraft] = useState<BoppBagDraft>(() => createDefaultBoppBagDraft());
  const [boppCustomers, setBoppCustomers] = useState<BoppCustomerOption[]>([]);
  const [boppFabrics, setBoppFabrics] = useState<BoppUnlamFabricOption[]>([]);
  const [nivadSuggestions, setNivadSuggestions] = useState<string[]>([]);
  const [threadSuggestions, setThreadSuggestions] = useState<string[]>([]);
  const [linerSuggestions, setLinerSuggestions] = useState<string[]>([]);
  const [useDefineBuilder, setUseDefineBuilder] = useState(false);
  const [defineInput, setDefineInput] = useState<DefineSkuInput>({
    product: 'B',
    layerType: 'F',
    polymer: 'P',
    colorStyle: 'W',
    lamination: 'L',
    form: 'T',
    bottomType: 'S',
    topType: 'S',
  });

  const canCreate = hasPermission(user, 'MASTER_CREATE');
  const canEdit = hasPermission(user, 'MASTER_EDIT');
  const canDelete = hasPermission(user, 'MASTER_DELETE');
  const canLock = hasPermission(user, 'LOCK_OPENING_STOCK');

  const activeSubTypeConfig = useMemo(() => getCategorySubTypeConfig(selectedCat), [selectedCat]);

  const inkCompanyOptions = useMemo(() => {
    if (selectedCat !== 'INK') return [];
    return getInkCompanyOptions(manufacturers);
  }, [selectedCat, manufacturers]);

  const inkCompanyCounts = useMemo(() => {
    const map: Record<string, number> = {};
    if (selectedCat !== 'INK') return map;
    for (const comp of inkCompanyOptions) {
      map[comp] = items.filter((it) => matchesInkCompany(it.attributes, comp)).length;
    }
    return map;
  }, [selectedCat, inkCompanyOptions, items]);

  const companyScopedItems = useMemo(() => {
    if (selectedCat !== 'INK' || selectedInkCompany === 'ALL') return items;
    return items.filter((it) => matchesInkCompany(it.attributes, selectedInkCompany));
  }, [items, selectedCat, selectedInkCompany]);

  const subTypeCounts = useMemo(() => {
    const map: Record<string, number> = {};
    if (!activeSubTypeConfig) return map;
    for (const opt of activeSubTypeConfig.options) {
      map[opt] = companyScopedItems.filter((it) =>
        matchesCategorySubType(it.attributes, activeSubTypeConfig.categoryCode, activeSubTypeConfig.fieldKey, opt)
      ).length;
    }
    return map;
  }, [companyScopedItems, activeSubTypeConfig]);

  const displayedItems = useMemo(() => {
    if (!activeSubTypeConfig || selectedSubType === 'ALL') return companyScopedItems;
    return companyScopedItems.filter((it) =>
      matchesCategorySubType(
        it.attributes,
        activeSubTypeConfig.categoryCode,
        activeSubTypeConfig.fieldKey,
        selectedSubType
      )
    );
  }, [companyScopedItems, activeSubTypeConfig, selectedSubType]);

  const itemsPagination = usePagination(displayedItems, 25);

  const visibleCategories =
    groupFilter === 'ALL'
      ? KEY_CATEGORIES
      : KEY_CATEGORIES.filter((c) => c.group === groupFilter);

  const activeCategoryDef: CategoryDefinition =
    KEY_CATEGORIES.find((c) => c.code === (selectedCat === 'ALL' ? createCatCode : selectedCat)) ??
    KEY_CATEGORIES[0];

  async function loadItems() {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (selectedCat !== 'ALL') qs.set('categoryCode', selectedCat);
      else if (groupFilter !== 'ALL') qs.set('group', groupFilter);
      if (search.trim()) qs.set('q', search.trim());
      qs.set('limit', '1000');
      if (user.effectiveCanViewRates) {
        qs.set('valuationType', valuationType);
        if (valuationType === 'FROM_DATE_AVG' && valuationFromDate) {
          qs.set('valuationFromDate', valuationFromDate);
        }
      }
      const res = await apiFetch<{ items: MasterItem[] }>(`/api/v1/items?${qs.toString()}`);
      setItems(res.items);
      itemsPagination.resetPage();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load items');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (initialCategoryCode) {
      const found = KEY_CATEGORIES.find((c) => c.code === initialCategoryCode);
      if (found) {
        setGroupFilter(found.group);
        setSelectedCat(found.code);
        setSelectedInkCompany('ALL');
        setSelectedSubType('ALL');
        setCreateCatCode(found.code);
      }
    }
  }, [initialCategoryCode]);

  useEffect(() => {
    loadItems();
  }, [selectedCat, groupFilter, valuationType, valuationFromDate]);

  useEffect(() => {
    if (!hasPermission(user, 'PARTY_READ')) return;
    apiFetch<{
      parties: Array<{
        id: string;
        partyCode: string;
        name: string;
        roles?: string[];
        suppliedCategories?: string[];
      }>;
    }>('/api/v1/parties?role=MANUFACTURER&categoryCode=INK')
      .then((mRes) => setManufacturers(mRes.parties))
      .catch(() => {
        /* manufacturer prefetch is optional */
      });
  }, [user, selectedCat]);

  useEffect(() => {
    if (!canCreate && !canEdit) return;
    Promise.all([
      apiFetch<{
        parties: Array<{
          id: string;
          partyCode: string;
          name: string;
          gstin: string | null;
          city: string | null;
          suppliedCategories?: string[];
        }>;
      }>('/api/v1/parties?role=VENDOR'),
      apiFetch<{ parties: BoppCustomerOption[] }>('/api/v1/parties?role=CUSTOMER').catch(() => ({ parties: [] })),
      apiFetch<{ items: BoppUnlamFabricOption[] }>('/api/v1/items?categoryCode=UNLAM_FABRIC&limit=800').catch(() => ({ items: [] })),
      apiFetch<{ items: Array<{ displayName: string; category: { code: string } }> }>('/api/v1/items?group=RM&limit=500').catch(() => ({ items: [] })),
    ])
      .then(([vRes, cRes, ufRes, rmRes]) => {
        setVendors(vRes.parties);
        setBoppCustomers(cRes.parties);
        setBoppFabrics(ufRes.items);
        setNivadSuggestions(rmRes.items.filter((x) => x.category.code === 'NIVAD').map((x) => x.displayName));
        setThreadSuggestions(rmRes.items.filter((x) => x.category.code === 'THREAD').map((x) => x.displayName));
        setLinerSuggestions(rmRes.items.filter((x) => x.category.code === 'LINER').map((x) => x.displayName));
      })
      .catch(() => {
        /* vendor & customer prefetch is optional */
      });
  }, [canCreate, canEdit]);

  const modalCategoryDef: CategoryDefinition =
    KEY_CATEGORIES.find((c) => c.code === (editingItem ? editingItem.category.code : activeCategoryDef.code)) ??
    activeCategoryDef;

  const rmMatchedMasterVendors = useMemo(
    () => vendors.filter((v) => (v.suppliedCategories ?? []).includes(modalCategoryDef.code)),
    [vendors, modalCategoryDef.code]
  );

  const vendorOptions = useMemo(() => {
    const base = showAllMasterVendors
      ? vendors
      : vendors.filter(
        (v) =>
          (v.suppliedCategories ?? []).includes(modalCategoryDef.code) ||
          (Boolean(itemVendorId) && v.id === itemVendorId)
      );
    return base.map((v) => {
      const rmTags = (v.suppliedCategories ?? [])
        .map((c) => {
          const cat = CATEGORY_BY_CODE.get(c);
          return cat ? cat.name : c;
        })
        .join(', ');
      return {
        value: v.id,
        label: `${v.name} (${v.partyCode})`,
        sublabel: [rmTags ? `RM: ${rmTags}` : null, v.gstin ? `GSTIN: ${v.gstin}` : null, v.city]
          .filter(Boolean)
          .join(' · '),
      };
    });
  }, [vendors, showAllMasterVendors, modalCategoryDef.code, itemVendorId]);

  function handleGroupChange(g: 'ALL' | CategoryGroup) {
    setGroupFilter(g);
    setSelectedInkCompany('ALL');
    setSelectedSubType('ALL');
    if (g === 'ALL') {
      setSelectedCat('ALL');
    } else {
      const first = KEY_CATEGORIES.find((c) => c.group === g);
      if (first) {
        setSelectedCat(first.code);
        setCreateCatCode(first.code);
      }
    }
  }

  function handleNameChange(val: string) {
    setDisplayName(val);
    if (modalCategoryDef.code === 'UNLAM_FABRIC' || modalCategoryDef.code === 'UNLAM_FABRIC_PURCHASE') {
      const parsed = parseUnlamFabricSpec(val);
      if (parsed) {
        setAttrs((prev) => ({
          ...prev,
          widthInch: String(parsed.widthInch),
          polymer: parsed.polymer,
          denierWeight: String(parsed.denierWeight),
          styleColor: parsed.styleColor,
          form: parsed.form,
        }));
      }
    } else if (modalCategoryDef.code === 'INK') {
      const parsedInk = parseInkSpec(val);
      if (parsedInk) {
        setAttrs((prev) => ({
          ...prev,
          ...(parsedInk.manufacturer ? { manufacturer: parsedInk.manufacturer } : {}),
          ...(parsedInk.inkSeries ? { inkSeries: parsedInk.inkSeries } : {}),
          ...(parsedInk.inkType && (editingItem || !activeSubTypeConfig || selectedSubType === 'ALL')
            ? { inkType: parsedInk.inkType }
            : {}),
          ...(parsedInk.colour ? { colour: parsedInk.colour } : {}),
          ...(parsedInk.code ? { code: parsedInk.code } : {}),
        }));
      }
    }
  }

  function computeNextFilmAttrs(prev: Record<string, string>, key: string, val: string): Record<string, string> {
    const next: Record<string, string> = { ...prev, [key]: val };
    if (key === 'micron' || key === 'density') {
      const computedGsm = calcPlasticFilmGsm(Number(next.micron), Number(next.density));
      if (computedGsm !== null) {
        next.gsm = String(computedGsm);
        const computedGpm = calcPlasticFilmGmsPerMtr(computedGsm, Number(next.sizeMm));
        next.gmsPerMtr = computedGpm !== null ? String(computedGpm) : '';
      } else if (calcPlasticFilmGsm(Number(prev.micron), Number(prev.density)) !== null) {
        next.gsm = '';
        next.gmsPerMtr = '';
      }
    } else if (key === 'sizeMm') {
      const gsmFromDensity = calcPlasticFilmGsm(Number(next.micron), Number(next.density));
      const activeGsm = Number(next.gsm) > 0 ? Number(next.gsm) : (gsmFromDensity ?? 0);
      if (activeGsm > 0 && !(Number(next.gsm) > 0)) {
        next.gsm = String(activeGsm);
      }
      const computedGpm = calcPlasticFilmGmsPerMtr(activeGsm, Number(val));
      next.gmsPerMtr = computedGpm !== null ? String(computedGpm) : '';
    } else if (key === 'gsm') {
      const computedGpm = calcPlasticFilmGmsPerMtr(Number(val), Number(next.sizeMm));
      next.gmsPerMtr = computedGpm !== null ? String(computedGpm) : '';
    }
    return next;
  }

  function handleSpecAttrChange(key: string, val: string) {
    if (modalCategoryDef.code === 'PLASTIC_FILM') {
      const nextAttrs = computeNextFilmAttrs(attrs, key, val);
      setAttrs(nextAttrs);
      const nextGmsPerMtr = Number(nextAttrs.gmsPerMtr) || 0;
      if (nextGmsPerMtr > 0 && filmOpeningRolls.length > 0) {
        setFilmOpeningRolls((prevRolls) =>
          prevRolls.map((r) => ({
            ...r,
            mtr: Number(r.netKg) > 0 ? calcFilmRollMtr(Number(r.netKg), nextGmsPerMtr) : r.mtr,
          }))
        );
      }
    } else {
      setAttrs((prev) => ({ ...prev, [key]: val }));
    }
    if ((key === 'drumWtKg' || key === 'bagWtKg') && Number(val) > 0) {
      setFilmOpeningRolls((prevRolls) =>
        prevRolls.map((r) =>
          resolveDraftRowNetKg(r) <= 0 && !(r.grossKg || '').trim()
            ? { ...r, netKg: String(Number(val)) }
            : r
        )
      );
    }
  }

  function openCreateModal() {
    setEditingItem(null);
    setModalError('');
    const targetCode = selectedCat !== 'ALL' ? selectedCat : createCatCode;
    if (selectedCat !== 'ALL') setCreateCatCode(selectedCat);
    setDisplayName('');
    setSkuCode('');
    setAlias('');
    setItemVendorId('');
    setShowAllMasterVendors(false);
    setCustomMfg('');
    setInvoiceNo('');
    setInvoiceDate('');
    const prefilledSub =
      activeSubTypeConfig && activeSubTypeConfig.categoryCode === targetCode && selectedSubType !== 'ALL'
        ? { [activeSubTypeConfig.fieldKey]: selectedSubType }
        : {};
    setAttrs({
      ...(targetCode === 'INK'
        ? {
            hsnCode: '3215.1990',
            outputUnit: 'KG',
            drumWtKg: '20',
            ...(selectedInkCompany !== 'ALL' ? { manufacturer: selectedInkCompany } : {}),
          }
        : {}),
      ...prefilledSub,
    });
    setBoppDraft(createDefaultBoppBagDraft());
    setFilmOpeningRolls([]);
    setShowCreate(true);
  }

  function openEditModal(it: MasterItem) {
    setEditingItem(it);
    setModalError('');
    setCreateCatCode(it.category.code);
    setDisplayName(it.displayName);
    setSkuCode(it.skuCode);
    setAlias((it.aliases ?? []).join(', '));
    setCustomMfg('');
    setInvoiceNo('');
    setInvoiceDate('');
    const attrStr: Record<string, string> = {};
    for (const [k, v] of Object.entries(it.attributes || {})) {
      if (v !== null && v !== undefined) attrStr[k] = String(v);
    }
    const matchedVendor = attrStr.vendorName
      ? vendors.find((v) => v.name.toUpperCase() === attrStr.vendorName.toUpperCase())
      : undefined;
    setItemVendorId(matchedVendor?.id ?? '');
    setShowAllMasterVendors(false);
    setAttrs(attrStr);
    setBoppDraft(boppBagDraftFromSpec(it.bagBomSpec));
    setFilmOpeningRolls([]);
    setShowCreate(true);
  }

  const isPlasticFilmModal = modalCategoryDef.code === 'PLASTIC_FILM';
  const modalUnitMeta = getCategoryUnitMeta(modalCategoryDef.code);
  const openingTotalGross = Number(
    filmOpeningRolls
      .reduce((s, r) => {
        const g = Number(r.grossKg) || 0;
        const n = resolveDraftRowNetKg(r);
        return s + (g > 0 ? g : n);
      }, 0)
      .toFixed(3)
  );
  const openingTotalCore = Number(
    filmOpeningRolls.reduce((s, r) => s + (Number(r.coreKg) || 0), 0).toFixed(3)
  );
  const filmOpeningTotalNet = Number(
    filmOpeningRolls.reduce((s, r) => s + resolveDraftRowNetKg(r), 0).toFixed(3)
  );
  const filmOpeningTotalMtr = Number(
    filmOpeningRolls.reduce((s, r) => s + (Number(r.mtr) || 0), 0).toFixed(2)
  );
  const netPreview = filmOpeningTotalNet;

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setModalError('');
    setSubmitting(true);
    try {
      const targetDef = modalCategoryDef;
      const isBoppBags = targetDef.code === 'FILM_BAGS';
      let parsedAttrs: Record<string, string | number> = {};
      if (isBoppBags) {
        parsedAttrs = boppBagDraftToAttributes(
          boppDraft,
          boppCustomers,
          boppFabrics,
          useDefineBuilder ? buildDefineSku(defineInput) : attrs.defineCode
        );
      } else {
        for (const field of targetDef.fields) {
          const val = attrs[field.key];
          if (val !== undefined && val !== '') {
            parsedAttrs[field.key] = field.type === 'number' ? Number(val) : val;
          }
        }
        if (
          !editingItem &&
          targetDef.code === 'INK' &&
          !parsedAttrs.manufacturer &&
          selectedInkCompany !== 'ALL'
        ) {
          parsedAttrs.manufacturer = selectedInkCompany;
        }
        if (
          !editingItem &&
          activeSubTypeConfig &&
          targetDef.code === activeSubTypeConfig.categoryCode &&
          selectedSubType !== 'ALL' &&
          !parsedAttrs[activeSubTypeConfig.fieldKey]
        ) {
          parsedAttrs[activeSubTypeConfig.fieldKey] = selectedSubType;
        }
        if (parsedAttrs.manufacturer === 'OTHER' && customMfg.trim()) {
          parsedAttrs.manufacturer = customMfg.trim().toUpperCase();
        }
        const chosenVendor = vendors.find((v) => v.id === itemVendorId);
        if (chosenVendor) {
          parsedAttrs.vendorName = chosenVendor.name;
        }
      }

      const trimmedAlias = alias.trim().toUpperCase();
      const parsedAliases = trimmedAlias ? [trimmedAlias] : [];

      const hasOpeningUnits = !editingItem && filmOpeningRolls.length > 0;
      if (hasOpeningUnits) {
        const invalidRollIdx = filmOpeningRolls.findIndex((r) => resolveDraftRowNetKg(r) <= 0);
        if (invalidRollIdx !== -1) {
          setModalError(
            `${modalUnitMeta.singular} #${invalidRollIdx + 1}: Please enter Net Weight (> 0 kg) or remove the row.`
          );
          setSubmitting(false);
          return;
        }
      }

      const finalSku = useDefineBuilder ? buildDefineSku(defineInput) : skuCode.trim() || undefined;
      const effBaseUom =
        targetDef.code === 'INK' && attrs.outputUnit ? attrs.outputUnit : targetDef.baseUom;

      if (editingItem) {
        await apiFetch(`/api/v1/items/${editingItem.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            displayName,
            aliases: parsedAliases,
            vendorId: itemVendorId || null,
            baseUom: effBaseUom,
            secondaryUom: targetDef.secondaryUom,
            attributes: parsedAttrs,
            ...(isBoppBags ? { boppBagSpec: boppBagDraftToPayload(boppDraft, user.effectiveCanViewRates) } : {}),
          }),
        });
      } else {
        await apiFetch('/api/v1/items', {
          method: 'POST',
          body: JSON.stringify({
            categoryCode: targetDef.code,
            skuCode: finalSku,
            displayName,
            aliases: parsedAliases,
            vendorId: itemVendorId || null,
            baseUom: effBaseUom,
            secondaryUom: targetDef.secondaryUom,
            attributes: parsedAttrs,
            ...(isBoppBags ? { boppBagSpec: boppBagDraftToPayload(boppDraft, user.effectiveCanViewRates) } : {}),
            openingStock: hasOpeningUnits
              ? {
                  grossKg: openingTotalGross,
                  coreKg: openingTotalCore,
                  netKg: filmOpeningTotalNet,
                  mtr: filmOpeningTotalMtr,
                  nosRolls: filmOpeningRolls.length,
                  vendorId: itemVendorId || null,
                  challanNo: invoiceNo.trim(),
                  inwardDate: invoiceDate || undefined,
                  ratePerKg:
                    user.effectiveCanViewRates && attrs.presentPrice ? Number(attrs.presentPrice) : undefined,
                  packingDesc:
                    targetDef.code === 'INK' && attrs.drumWtKg
                      ? `${attrs.drumWtKg} X ${filmOpeningRolls.length}`
                      : undefined,
                  rolls: filmOpeningRolls.map((r) => ({
                    rollNo: r.rollNo.trim(),
                    grossKg: (r.grossKg ?? '').trim() !== '' ? Number(r.grossKg) : undefined,
                    coreKg: (r.coreKg ?? '').trim() !== '' ? Number(r.coreKg) : undefined,
                    netKg: resolveDraftRowNetKg(r),
                    mtr: Number(r.mtr) || 0,
                  })),
                }
              : undefined,
          }),
        });
      }
      setShowCreate(false);
      setEditingItem(null);
      setDisplayName('');
      setSkuCode('');
      setAlias('');
      setItemVendorId('');
      setCustomMfg('');
      setInvoiceNo('');
      setInvoiceDate('');
      setAttrs({});
      setFilmOpeningRolls([]);
      await loadItems();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLockOpening(id: string) {
    try {
      await apiFetch(`/api/v1/items/${id}/lock-opening`, { method: 'POST' });
      await loadItems();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lock failed');
    }
  }

  async function handleDeactivate(id: string) {
    if (!confirm('Deactivate this master item?')) return;
    try {
      await apiFetch(`/api/v1/items/${id}`, { method: 'DELETE' });
      await loadItems();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  }

  return (
    <div className="h-full min-h-0 flex flex-col gap-2.5">
      {/* Fixed Group Tabs + Category Pills + Search */}
      <div className="shrink-0 bg-white rounded-xl border border-slate-200 p-2.5 space-y-2 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Clean 4 Group Tabs */}
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'RM', label: 'Raw Material (8)' },
                { id: 'WIP', label: 'WIP & Fabrics (6)' },
                { id: 'FG', label: 'Finished Goods (7)' },
                { id: 'ALL', label: 'All 21' },
              ] as const
            ).map((g) => (
              <button
                key={g.id}
                onClick={() => handleGroupChange(g.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${groupFilter === g.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
              >
                {g.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-1 justify-end min-w-[240px]">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadItems()}
                placeholder="Search SKU, spec or alias..."
                className={`${erpControlClass('sm')} !h-9 w-full pl-9 pr-3`}
              />
            </div>
            <button
              onClick={loadItems}
              className="h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Search
            </button>
            {canCreate && (
              <button
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Onboard{' '}
                {selectedCat === 'ALL'
                  ? 'Product'
                  : selectedCat === 'INK'
                    ? `${selectedInkCompany !== 'ALL' ? `${selectedInkCompany} ` : ''}${selectedSubType !== 'ALL' ? `${selectedSubType} ` : ''}Ink`
                    : activeSubTypeConfig && selectedSubType !== 'ALL'
                      ? activeSubTypeConfig.categoryCode === 'LINER'
                        ? `${selectedSubType} Liner`
                        : activeSubTypeConfig.categoryCode === 'PAPER'
                          ? `${selectedSubType} Paper`
                          : selectedSubType
                      : activeCategoryDef.name}
              </button>
            )}
          </div>
        </div>

        {/* Clickable Category Pills */}
        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
          <button
            onClick={() => {
              setSelectedCat('ALL');
              setSelectedInkCompany('ALL');
              setSelectedSubType('ALL');
            }}
            className={`px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer ${selectedCat === 'ALL'
              ? 'bg-indigo-600 text-white border-indigo-600'
              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
          >
            All in {groupFilter}
          </button>
          {visibleCategories.map((c) => (
            <button
              key={c.code}
              onClick={() => {
                setSelectedCat(c.code);
                setSelectedInkCompany('ALL');
                setSelectedSubType('ALL');
                setCreateCatCode(c.code);
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${selectedCat === c.code
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
            >
              {c.name}
            </button>
          ))}
        </div>

        {/* Step 1 Filter for INK: Company / Manufacturer BEFORE Ink Type */}
        {selectedCat === 'INK' && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mr-1">
              Ink Company:
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedInkCompany('ALL');
                setSelectedSubType('ALL');
                itemsPagination.resetPage();
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${selectedInkCompany === 'ALL'
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
            >
              All ({items.length})
            </button>
            {inkCompanyOptions.map((comp) => {
              const cnt = inkCompanyCounts[comp] ?? 0;
              const active = selectedInkCompany === comp;
              return (
                <button
                  key={comp}
                  type="button"
                  onClick={() => {
                    setSelectedInkCompany(comp);
                    setSelectedSubType('ALL');
                    itemsPagination.resetPage();
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${active
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/50'
                    }`}
                >
                  <span>{comp}</span>
                  <span
                    className={`px-1.5 py-0 rounded-full text-[10px] font-mono ${active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                      }`}
                  >
                    {cnt}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* RM Sub-Category Bifurcation Pills (Film Type, Ink Type, Polymer/Brand, Liner Material, Paper Colour) */}
        {activeSubTypeConfig && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mr-1">
              {activeSubTypeConfig.label}:
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedSubType('ALL');
                itemsPagination.resetPage();
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${selectedSubType === 'ALL'
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
            >
              All ({companyScopedItems.length})
            </button>
            {activeSubTypeConfig.options.map((opt) => {
              const cnt = subTypeCounts[opt] ?? 0;
              const active = selectedSubType === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    setSelectedSubType(opt);
                    itemsPagination.resetPage();
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${active
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/50'
                    }`}
                >
                  <span>{opt}</span>
                  <span
                    className={`px-1.5 py-0 rounded-full text-[10px] font-mono ${active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                      }`}
                  >
                    {cnt}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {error && <div className="p-2.5 rounded-lg bg-red-50 text-red-700 text-xs">{error}</div>}
      </div>

      {/* Unified ERP Form Modal (Create & Edit) */}
      {showCreate && (() => {
        const grpTheme = GROUP_THEME[modalCategoryDef.group] || GROUP_THEME.WIP;
        const lockedSubType =
          !editingItem &&
            activeSubTypeConfig &&
            activeSubTypeConfig.categoryCode !== 'INK' &&
            modalCategoryDef.code === activeSubTypeConfig.categoryCode &&
            selectedSubType !== 'ALL'
            ? { label: activeSubTypeConfig.label, fieldKey: activeSubTypeConfig.fieldKey, value: selectedSubType }
            : null;
        const visibleSpecFields = modalCategoryDef.fields.filter(
          (f) =>
            (!f.isRateField || user.effectiveCanViewRates) &&
            (!lockedSubType || f.key !== lockedSubType.fieldKey) &&
            !(modalCategoryDef.code === 'INK' && (f.key === 'manufacturer' || f.key === 'inkType'))
        );
        const widePillKeys = new Set(
          visibleSpecFields
            .filter(
              (f) =>
                f.type === 'select' &&
                !isShortSegmentedField(f) &&
                (f.options?.length ?? 0) >= 4 &&
                (f.options?.length ?? 0) <= 6
            )
            .map((f) => f.key)
        );
        const compactGridFieldCount = visibleSpecFields.filter((f) => !widePillKeys.has(f.key)).length;
        const specGridColsCls =
          compactGridFieldCount <= 2
            ? compactGridFieldCount === 1
              ? 'grid-cols-1'
              : 'grid-cols-1 sm:grid-cols-2'
            : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

        return (
          <ErpFormModal
            title={
              editingItem
                ? `Edit ${modalCategoryDef.name}`
                : lockedSubType
                  ? `Onboard New ${lockedSubType.value}${modalCategoryDef.code === 'INK' ? ' Ink' : modalCategoryDef.code === 'LINER' ? ' Liner' : modalCategoryDef.code === 'PAPER' ? ' Paper' : ''}`
                  : `Onboard New ${modalCategoryDef.name}`
            }
            badge={`${modalCategoryDef.group}${lockedSubType ? ` · ${lockedSubType.value}` : ''}`}
            subtitle={
              modalCategoryDef.code === 'INK'
                ? 'Company, Vendor, Ink Series, HSN, Alias, Packing Size & O/P Unit'
                : `${grpTheme.label} specifications & store unit setup (${modalCategoryDef.baseUom})`
            }
            icon={editingItem ? <Edit3 className="w-4 h-4" /> : <PackagePlus className="w-4 h-4" />}
            maxWidth="4xl"
            error={modalError || null}
            onClose={() => setShowCreate(false)}
            onSubmit={handleCreate}
            submitLabel={editingItem ? 'Update Master Product' : 'Save Master Product'}
            submitting={submitting}
            footerNote="All specifications & coded alias become instantly searchable in Store GRN, Production & PO"
          >
            <ErpFormSection
              step={1}
              compact
              title="Product Identity, Alias & SKU"
              subtitle={
                modalCategoryDef.code === 'INK'
                  ? 'Paste invoice description to auto-extract Series, Type, Colour & Code'
                  : 'Define primary specification, alternate alias & standardized SKU'
              }
            >
              {selectedCat === 'ALL' && !editingItem && (
                <ErpField label="Target Category" required>
                  <ErpSelect
                    value={createCatCode}
                    onChange={(e) => {
                      const nextCode = e.target.value;
                      setCreateCatCode(nextCode);
                      setAttrs(nextCode === 'INK' ? { hsnCode: '3215.1990', outputUnit: 'KG', drumWtKg: '20' } : {});
                      setBoppDraft(createDefaultBoppBagDraft());
                      setFilmOpeningRolls([]);
                    }}
                  >
                    {KEY_CATEGORIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        [{c.group}] {c.name}
                      </option>
                    ))}
                  </ErpSelect>
                </ErpField>
              )}

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <ErpField
                  label={
                    modalCategoryDef.code === 'FILM_BAGS'
                      ? 'Job Name (Display Name)'
                      : modalCategoryDef.code === 'INK'
                        ? 'Item Description of Goods'
                        : 'Specification / Display Name'
                  }
                  required
                  className="md:col-span-6"
                >
                  <ErpInput
                    type="text"
                    required
                    icon={<Tag className="w-3.5 h-3.5" />}
                    value={displayName}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder={
                      modalCategoryDef.code === 'FILM_BAGS'
                        ? 'e.g. FORTUNE BESAN 26KG MATT BOPP'
                        : modalCategoryDef.code === 'INK'
                          ? 'e.g. XGL-0365 ARSR TR. YELLOW 260 PR-24'
                          : modalCategoryDef.code === 'UNLAM_FABRIC'
                            ? 'e.g. 20 PP 3.6 WHITE TUBE'
                            : `Enter ${modalCategoryDef.name} specification`
                    }
                  />
                </ErpField>

                <ErpField label="Alias / Coded Name" hint="Optional" className="md:col-span-3">
                  <ErpInput
                    type="text"
                    icon={<Bookmark className="w-3.5 h-3.5" />}
                    value={alias}
                    onChange={(e) => setAlias(e.target.value)}
                    placeholder={
                      modalCategoryDef.code === 'INK'
                        ? 'e.g. LAMITOP TR YELLOW 260'
                        : 'Alternate coded name...'
                    }
                    className="font-mono uppercase placeholder:normal-case"
                  />
                </ErpField>

                <ErpField label="Custom SKU Code" hint={editingItem ? 'Locked' : 'Auto if blank'} className="md:col-span-3">
                  <ErpInput
                    type="text"
                    icon={<Hash className="w-3.5 h-3.5" />}
                    disabled={useDefineBuilder || Boolean(editingItem)}
                    value={useDefineBuilder ? buildDefineSku(defineInput) : skuCode}
                    onChange={(e) => setSkuCode(e.target.value)}
                    placeholder="Auto-generated"
                    className="font-mono uppercase placeholder:normal-case"
                  />
                </ErpField>
              </div>

              {(modalCategoryDef.group === 'FG' || modalCategoryDef.group === 'WIP') && !editingItem && (
                <div className={`rounded-xl border transition-colors ${useDefineBuilder ? 'border-indigo-300 bg-gradient-to-br from-indigo-50/75 via-violet-50/40 to-white shadow-2xs' : 'border-slate-200/90 bg-slate-50/70 hover:bg-slate-50'}`}>
                  <label className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-indigo-950 cursor-pointer">
                    <span className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={useDefineBuilder}
                        onChange={(e) => setUseDefineBuilder(e.target.checked)}
                        className="rounded accent-indigo-600 cursor-pointer"
                      />
                      <span className="w-6 h-6 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
                        <Sparkles className="w-3.5 h-3.5" />
                      </span>
                      <span>
                        DEFINE Sheet Smart SKU Builder
                        <span className="hidden sm:inline font-normal text-slate-500 ml-1.5">— Structured 8-part code generator</span>
                      </span>
                    </span>
                    <span className={`font-mono px-2.5 py-0.5 rounded-lg border text-xs ${useDefineBuilder ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs' : 'bg-white border-indigo-200 text-indigo-700'}`}>
                      {buildDefineSku(defineInput)}
                    </span>
                  </label>
                  {useDefineBuilder && (
                    <div className="px-3.5 pb-3.5 pt-2 border-t border-indigo-200/60 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {DEFINE_FIELD_META.map((meta) => (
                        <div key={meta.key} className="space-y-1">
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-indigo-800/80">
                            {meta.label}
                          </span>
                          <ErpSelect
                            uiSize="sm"
                            value={defineInput[meta.key]}
                            onChange={(e) =>
                              setDefineInput({ ...defineInput, [meta.key]: e.target.value as never })
                            }
                            className="!h-8 !bg-white !text-xs"
                          >
                            {meta.options.map((o, idx) => (
                              <option key={`${o.code}-${idx}`} value={o.code}>
                                {o.code} — {o.label}
                              </option>
                            ))}
                          </ErpSelect>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </ErpFormSection>

            <ErpFormSection
              step={2}
              compact
              tinted
              title={`${modalCategoryDef.name} Specifications`}
              subtitle={
                modalCategoryDef.code === 'INK'
                  ? 'Company brand, Vendor supplier, Series, HSN code, Packing & O/P unit'
                  : `Technical parameters used across Store GRN, Production & POs`
              }
            >
              {modalCategoryDef.code === 'INK' && (() => {
                const typeField = modalCategoryDef.fields.find((f) => f.key === 'inkType');
                const taggedInkCompanies = getInkCompanyOptions(manufacturers);
                const mfgOpts = [
                  ...Array.from(
                    new Set([
                      ...taggedInkCompanies,
                      ...(editingItem && attrs.manufacturer && attrs.manufacturer !== 'OTHER'
                        ? [attrs.manufacturer.toUpperCase()]
                        : []),
                    ])
                  ),
                  'OTHER',
                ];
                const hasSelectedInkCompany = Boolean(
                  attrs.manufacturer && (attrs.manufacturer !== 'OTHER' || customMfg.trim())
                );
                return (
                  <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs space-y-3.5">
                    <ErpField
                      label="Vendor / Supplier (On Invoice)"
                      hint={
                        vendors.length > rmMatchedMasterVendors.length ? (
                          <button
                            type="button"
                            onClick={() => setShowAllMasterVendors((s) => !s)}
                            className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                          >
                            {showAllMasterVendors
                              ? `${modalCategoryDef.name} Only (${rmMatchedMasterVendors.length})`
                              : `Show All (${vendors.length})`}
                          </button>
                        ) : (
                          'Links Vendor Rate & Stock'
                        )
                      }
                    >
                      <ErpSearchSelect
                        options={vendorOptions}
                        value={itemVendorId}
                        onChange={setItemVendorId}
                        placeholder={
                          showAllMasterVendors
                            ? `Search all ${vendors.length} vendors...`
                            : rmMatchedMasterVendors.length > 0
                              ? `Search ${rmMatchedMasterVendors.length} ${modalCategoryDef.name} vendors...`
                              : `No ${modalCategoryDef.name} vendor tagged (click Show All)`
                        }
                      />
                    </ErpField>

                    {/* First: Select Ink Company */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 border-t border-slate-100">
                      <ErpField
                        label="Ink Company (Select First)"
                        required
                        hint="Pick Company before Ink Type"
                      >
                        <ErpSelect
                          required
                          value={attrs.manufacturer || ''}
                          onChange={(e) => setAttrs({ ...attrs, manufacturer: e.target.value })}
                        >
                          <option value="">Select Ink Company...</option>
                          {mfgOpts.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </ErpSelect>
                      </ErpField>

                      {attrs.manufacturer === 'OTHER' && (
                        <ErpField label="Custom Company / Mfd Name" required>
                          <ErpInput
                            type="text"
                            required
                            icon={<Building2 className="w-3.5 h-3.5" />}
                            value={customMfg}
                            onChange={(e) => setCustomMfg(e.target.value)}
                            placeholder="Enter Ink Manufacturer / Company..."
                            className="uppercase placeholder:normal-case"
                          />
                        </ErpField>
                      )}
                    </div>

                    {/* Second: Select Ink Type (after Company) */}
                    {typeField && (
                      <ErpField
                        label="Ink Type"
                        required
                        hint={
                          !hasSelectedInkCompany && !editingItem
                            ? 'Select Ink Company above first'
                            : attrs.manufacturer
                              ? `Type for ${attrs.manufacturer === 'OTHER' ? customMfg.trim() || 'Custom Company' : attrs.manufacturer}`
                              : undefined
                        }
                      >
                        <div className="flex flex-wrap gap-1.5 p-1.5 rounded-xl bg-slate-50/90 border border-slate-200/70">
                          {(typeField.options || []).map((opt) => {
                            const selected = attrs.inkType === opt;
                            const blocked = !editingItem && !hasSelectedInkCompany;
                            return (
                              <button
                                key={opt}
                                type="button"
                                disabled={blocked}
                                onClick={() => setAttrs({ ...attrs, inkType: opt })}
                                className={`h-8 px-3 rounded-lg text-xs font-semibold border transition-all inline-flex items-center gap-1.5 ${blocked
                                  ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                                  : selected
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs cursor-pointer'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 cursor-pointer'
                                  }`}
                              >
                                {selected && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      </ErpField>
                    )}
                  </div>
                );
              })()}

              {modalCategoryDef.code === 'FILM_BAGS' ? (
                <BoppBagSpecForm
                  draft={boppDraft}
                  onChange={setBoppDraft}
                  customers={boppCustomers}
                  fabrics={boppFabrics}
                  nivadSuggestions={nivadSuggestions}
                  threadSuggestions={threadSuggestions}
                  linerSuggestions={linerSuggestions}
                  canViewRates={user.effectiveCanViewRates}
                  showWipInputs
                />
              ) : (
                <div className="p-4 rounded-xl bg-white border border-slate-200/90 shadow-2xs">
                  <div className={`grid ${specGridColsCls} gap-3.5 items-end`}>
                  {visibleSpecFields.map((field) => {
                    const unit = CATEGORY_FIELD_UNITS[field.key];
                    const dynamicOptions =
                      field.key === 'manufacturer'
                        ? [
                          ...Array.from(
                            new Set([
                              ...(field.options || []).filter((o) => o !== 'OTHER'),
                              ...manufacturers.map((m) => m.name.toUpperCase()),
                            ])
                          ),
                          'OTHER',
                        ]
                        : field.options || [];
                    const isSegmentedShort = isShortSegmentedField(field);
                    const isWidePills = widePillKeys.has(field.key);

                    if (isSegmentedShort) {
                      return (
                        <ErpField
                          key={field.key}
                          label={field.label}
                          required={field.required}
                        >
                          <div className="h-10 p-1 rounded-xl bg-slate-100 border border-slate-200/80 grid grid-flow-col auto-cols-fr gap-1">
                            {dynamicOptions.map((opt) => {
                              const selected = attrs[field.key] === opt;
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() => setAttrs({ ...attrs, [field.key]: opt })}
                                  className={`h-full px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-1 ${selected
                                    ? 'bg-indigo-600 text-white shadow-xs'
                                    : 'text-slate-600 hover:bg-white/80 hover:text-slate-900'
                                    }`}
                                >
                                  {selected && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                                  <span className="truncate">{opt}</span>
                                </button>
                              );
                            })}
                          </div>
                        </ErpField>
                      );
                    }

                    if (isWidePills) {
                      return (
                        <ErpField
                          key={field.key}
                          label={field.label}
                          required={field.required}
                          className="col-span-full"
                        >
                          <div className="flex flex-wrap gap-1.5 p-1.5 rounded-xl bg-slate-50/90 border border-slate-200/70">
                            {dynamicOptions.map((opt) => {
                              const selected = attrs[field.key] === opt;
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() => setAttrs({ ...attrs, [field.key]: opt })}
                                  className={`h-8 px-3 rounded-lg text-xs font-semibold border transition-all cursor-pointer inline-flex items-center gap-1.5 ${selected
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                    }`}
                                >
                                  {selected && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                        </ErpField>
                      );
                    }

                    const isAutoFilmGsm =
                      modalCategoryDef.code === 'PLASTIC_FILM' &&
                      field.key === 'gsm' &&
                      calcPlasticFilmGsm(Number(attrs.micron), Number(attrs.density)) !== null;
                    const isAutoFilmGpm =
                      modalCategoryDef.code === 'PLASTIC_FILM' &&
                      field.key === 'gmsPerMtr' &&
                      calcPlasticFilmGmsPerMtr(Number(attrs.gsm), Number(attrs.sizeMm)) !== null;
                    const fieldHint =
                      modalCategoryDef.code === 'PLASTIC_FILM'
                        ? field.key === 'gsm'
                          ? 'Micron × Density'
                          : field.key === 'gmsPerMtr'
                            ? 'GSM/1000 × Size'
                            : undefined
                        : undefined;
                    const fieldPlaceholder =
                      modalCategoryDef.code === 'PLASTIC_FILM' && field.key === 'density'
                        ? attrs.filmType === 'PET'
                          ? '1.40'
                          : '0.91'
                        : field.placeholder || `Enter ${field.label}`;

                    return (
                      <ErpField
                        key={field.key}
                        label={field.label}
                        required={field.required}
                        hint={fieldHint}
                      >
                        {field.type === 'select' ? (
                          <ErpSelect
                            required={field.required}
                            value={attrs[field.key] || ''}
                            onChange={(e) => setAttrs({ ...attrs, [field.key]: e.target.value })}
                          >
                            <option value="">Choose {field.label}...</option>
                            {attrs[field.key] && !dynamicOptions.includes(attrs[field.key]) && (
                              <option value={attrs[field.key]}>{attrs[field.key]}</option>
                            )}
                            {dynamicOptions.map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </ErpSelect>
                        ) : (
                          <>
                            <ErpInput
                              type={field.type}
                              step="any"
                              list={field.key === 'inkSeries' ? 'jps-catalog-ink-series' : undefined}
                              required={field.required}
                              icon={getSpecFieldIcon(field.key)}
                              unit={unit}
                              value={attrs[field.key] || ''}
                              onChange={(e) => handleSpecAttrChange(field.key, e.target.value)}
                              placeholder={fieldPlaceholder}
                              className={
                                isAutoFilmGsm || isAutoFilmGpm
                                  ? '!bg-indigo-50/45 border-indigo-200 font-mono font-semibold text-indigo-950'
                                  : undefined
                              }
                            />
                            {field.key === 'inkSeries' && (
                              <datalist id="jps-catalog-ink-series">
                                {['XGL-0365', 'XGL', 'XGS-0709', 'LAMITOP', 'OP MAX', 'EXTRULAM', 'FLEXTRUSION'].map(
                                  (s) => <option key={s} value={s} />
                                )}
                              </datalist>
                            )}
                          </>
                        )}
                      </ErpField>
                    );
                  })}
                  {modalCategoryDef.code === 'PLASTIC_FILM' && (
                    <div className="rounded-xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/75 via-slate-50 to-white px-3 py-2 flex flex-col justify-center gap-0.5 min-h-[42px]">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 flex items-center gap-1">
                        <Sparkles className="w-3 h-3" /> Auto Formula Preview
                      </span>
                      <div className="text-[11px] font-mono text-slate-700 truncate">
                        GSM: {attrs.micron || '—'} × {attrs.density || '—'} ={' '}
                        <strong className="text-indigo-700">{attrs.gsm || '—'}</strong>
                      </div>
                      <div className="text-[11px] font-mono text-slate-700 truncate">
                        g/m: ({attrs.gsm || '—'} ÷ 1000) × {attrs.sizeMm || '—'} ={' '}
                        <strong className="text-emerald-700">{attrs.gmsPerMtr || '—'}</strong>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              )}
            </ErpFormSection>

            {!editingItem ? (
              <ErpFormSection
                step={3}
                compact
                title={modalCategoryDef.code === 'INK' ? 'Opening / Invoice Stock (Packing × Qty)' : 'Initial Opening Stock (Optional)'}
                subtitle={
                  modalCategoryDef.code === 'INK'
                    ? 'Enter invoice details & drums (e.g. 20 Kg × 8 Drums = 160 Kg)'
                    : isPlasticFilmModal
                      ? 'Enter Net Weight per roll — Length auto-calculates from Gms/Mtr (leave 0 for SKU only)'
                      : 'Leave at 0 if onboarding SKU master only — otherwise auto-initializes a Store rack lot'
                }
                rightSlot={
                  <div className="flex flex-wrap items-center gap-2">
                    {modalCategoryDef.code === 'INK' && filmOpeningRolls.length > 0 && (
                      <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-mono font-bold">
                        {filmOpeningRolls.length} Drums = {netPreview} {attrs.outputUnit || 'KG'}
                      </span>
                    )}
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-bold">
                      Net = {netPreview} {modalCategoryDef.code === 'INK' ? attrs.outputUnit || 'KG' : 'kg'}
                    </span>
                  </div>
                }
              >
                <div className="p-3.5 rounded-xl border border-slate-200/90 bg-slate-50/55 space-y-3">
                  {modalCategoryDef.code === 'INK' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pb-1">
                      <ErpField label="Invoice / Challan No" hint="From Tax Invoice">
                        <ErpInput
                          type="text"
                          icon={<Receipt className="w-3.5 h-3.5" />}
                          value={invoiceNo}
                          onChange={(e) => setInvoiceNo(e.target.value)}
                          placeholder="e.g. -RAI/26-27/92202"
                          className="font-mono uppercase placeholder:normal-case !bg-white"
                        />
                      </ErpField>
                      <ErpField label="Invoice Date">
                        <ErpInput type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className="!bg-white" />
                      </ErpField>
                      <ErpField label="Packing Preview">
                        <div className="h-10 px-3 rounded-xl border border-slate-200 bg-white flex items-center text-xs font-mono text-slate-700 shadow-2xs">
                          {attrs.drumWtKg || '20'} Kg × {filmOpeningRolls.length} Drums → O/P: {attrs.outputUnit || 'KG'}
                        </div>
                      </ErpField>
                    </div>
                  )}

                  <PlasticFilmRollsEditor
                    categoryCode={modalCategoryDef.code}
                    rolls={filmOpeningRolls}
                    onChange={setFilmOpeningRolls}
                    minRolls={0}
                    gmsPerMtr={Number(attrs.gmsPerMtr) || 0}
                    autoCalcMtr={isPlasticFilmModal && Number(attrs.gmsPerMtr) > 0}
                    defaultUnitWeightKg={Number(attrs.drumWtKg || attrs.bagWtKg || 0)}
                    rollNoPrefix="OP"
                  />
                </div>
              </ErpFormSection>
            ) : (
              <ErpFormSection
                step={3}
                compact
                title="Opening Stock & Store Ledger Snapshot"
                subtitle="Opening stock figures are managed inside Store Inward / Outward"
                rightSlot={
                  editingItem.openingStock?.lockedAt ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
                      <Lock className="w-3 h-3" /> Locked Balance
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-600">
                      Read-only Snapshot
                    </span>
                  )
                }
              >
                <div className={`grid grid-cols-2 ${isPlasticFilmModal ? 'sm:grid-cols-3' : 'sm:grid-cols-5'} gap-2.5 text-xs`}>
                  {[
                    { label: 'Rolls / Nos', val: editingItem.openingStock ? String(editingItem.openingStock.nosRolls) : '0' },
                    ...(!isPlasticFilmModal
                      ? [
                          { label: 'Gross Kg', val: editingItem.openingStock ? `${Number(editingItem.openingStock.grossKg).toLocaleString()} Kg` : '0 Kg' },
                          { label: 'Core / Tare', val: editingItem.openingStock ? `${Number(editingItem.openingStock.coreKg).toLocaleString()} Kg` : '0 Kg' },
                        ]
                      : []),
                    { label: 'Net Stock', val: editingItem.openingStock ? `${Number(editingItem.openingStock.netKg).toLocaleString()} ${editingItem.baseUom}` : `0 ${editingItem.baseUom}`, highlight: true },
                    { label: 'Length', val: editingItem.openingStock ? `${Number(editingItem.openingStock.mtr).toLocaleString()} Mtr` : '0 Mtr' },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className={`rounded-xl border px-3 py-2 ${stat.highlight
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                        : 'bg-slate-50/70 border-slate-200/80 text-slate-800'
                        }`}
                    >
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{stat.label}</div>
                      <div className="font-mono font-bold text-sm mt-0.5 tabular-nums">{stat.val}</div>
                    </div>
                  ))}
                </div>
                {editingItem.stockUnits && editingItem.stockUnits.length > 0 && (
                  <div className="mt-2.5 pt-2.5 border-t border-slate-200/70 space-y-1.5">
                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                      Active Store Rolls ({editingItem.stockUnits.length})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
                      {editingItem.stockUnits.map((u, rIdx) => (
                        <div
                          key={u.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-mono font-bold text-[10px]">
                              R{rIdx + 1}
                            </span>
                            <span className="font-mono font-semibold text-slate-800 truncate">{u.rollNo}</span>
                          </div>
                          <div className="font-mono text-right shrink-0">
                            <span className="font-bold text-emerald-700">{Number(u.remainingNetKg).toLocaleString()} kg</span>
                            {Number(u.remainingMtr) > 0 && (
                              <span className="text-indigo-700 ml-1.5">• {Number(u.remainingMtr).toLocaleString()} m</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </ErpFormSection>
            )}
          </ErpFormModal>
        );
      })()}

      {/* Items Table (Fixed Header + Sticky Column Heading + Scrollable Rows + Pagination) */}
      <ErpTableCard
        pagination={itemsPagination}
        itemLabel="master items"
        header={
          <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <div className="flex flex-wrap items-center gap-2">
              <span>
                Total catalog matches: <strong className="text-slate-800">{displayedItems.length}</strong> items
              </span>
              {selectedCat === 'INK' && selectedInkCompany !== 'ALL' && (
                <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[11px] font-semibold text-indigo-700">
                  Company: {selectedInkCompany}
                </span>
              )}
              {activeSubTypeConfig && selectedSubType !== 'ALL' && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-700">
                  {activeSubTypeConfig.label}: {selectedSubType}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {user.effectiveCanViewRates ? (
                <ValuationTypeSelector
                  compact
                  valuationType={valuationType}
                  onChangeType={setValuationType}
                  fromDate={valuationFromDate}
                  onChangeFromDate={setValuationFromDate}
                />
              ) : (
                <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                  Rates Hidden ({formatRoleTier(user.tier)})
                </span>
              )}
              <ErpExcelButton
                compact
                disabled={displayedItems.length === 0}
                onClick={() => {
                  const showRates = user.effectiveCanViewRates;
                  const catLabel = selectedCat === 'ALL' ? groupFilter : activeCategoryDef.name;
                  downloadExcelWorkbook({
                    fileName: `JPS_Master_Products_${catLabel}_${getExportDateStamp()}.xlsx`,
                    sheets: [
                      {
                        name: 'Master Products',
                        title: `JPS Cloud ERP — Master Products (${catLabel})`,
                        subtitle: `Exported: ${getExportDateStamp()} · Total Items: ${displayedItems.length}${showRates ? ` · Valuation: ${valuationType}` : ' · Rates Hidden'}`,
                        headers: [
                          'S/N',
                          'SKU Code',
                          'Specification / Name',
                          'Category',
                          'Group',
                          'Aliases',
                          'Opening Net Kg',
                          'Rolls / Nos',
                          'Length (Mtr)',
                          ...(showRates ? [`Rate (${valuationType})`, 'UOM'] : []),
                          'Attributes',
                        ],
                        rows: displayedItems.map((it, i) => {
                          const unitCount = it.stockUnits?.length ?? 0;
                          const rollNos = unitCount > 0 ? unitCount : it.openingStock?.nosRolls ?? 0;
                          const netKg = it.openingStock ? Number(it.openingStock.netKg) : 0;
                          const mtr = it.openingStock ? Number(it.openingStock.mtr) : 0;
                          const attrStr = Object.entries(it.attributes || {})
                            .filter(([k, v]) => v !== null && v !== '' && (showRates || k !== 'presentPrice'))
                            .map(([k, v]) => `${k}: ${v}`)
                            .join(' | ');
                          const rateVal =
                            it.valuationRate ??
                            it.valuation?.selectedRate ??
                            (it.attributes?.presentPrice != null && it.attributes.presentPrice !== ''
                              ? Number(it.attributes.presentPrice)
                              : null);
                          return [
                            i + 1,
                            it.skuCode,
                            it.displayName,
                            it.category.name,
                            it.category.group,
                            (it.aliases || []).join(', '),
                            netKg,
                            rollNos,
                            mtr,
                            ...(showRates ? [rateVal, it.baseUom] : []),
                            attrStr,
                          ];
                        }),
                      },
                    ],
                  });
                }}
              />
            </div>
          </div>
        }
      >
        <table className="w-full text-left border-collapse text-xs sm:text-sm">
          <thead className={ERP_STICKY_THEAD_CLS}>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <th className="py-2.5 px-3 font-semibold w-14">S/N</th>
              <th className="py-2.5 px-3 font-semibold">Specification / Name</th>
              <th className="py-2.5 px-3 font-semibold">Alias / Coded Name</th>
              <th className="py-2.5 px-3 font-semibold text-right">Opening Net Kg</th>
              <th className="py-2.5 px-3 font-semibold text-right">Rolls / Mtr</th>
              {user.effectiveCanViewRates && <th className="py-2.5 px-3 font-semibold text-right">Price / Valuation</th>}
              {(canEdit || canLock || canDelete) && <th className="py-2.5 px-3 font-semibold text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr><td colSpan={7} className="py-8 text-center text-slate-400">Loading items...</td></tr>
            ) : itemsPagination.pagedItems.length === 0 ? (
              <tr><td colSpan={7} className="py-8 text-center text-slate-400">No items in this category yet.</td></tr>
            ) : (
              itemsPagination.pagedItems.map((it, rowIdx) => {
                const unitCount = it.stockUnits?.length ?? 0;
                const rollNosCount = unitCount > 0 ? unitCount : it.openingStock?.nosRolls ?? 0;
                const totalMtr = it.openingStock ? Number(it.openingStock.mtr) : 0;
                const rollLabel = it.category.code === 'PLASTIC_FILM' ? 'Roll' : it.secondaryUom || 'Nos';
                const visibleAttrs = Object.entries(it.attributes || {}).filter(
                  ([k, v]) =>
                    v !== null &&
                    v !== '' &&
                    !(it.category.code === 'PLASTIC_FILM' && HIDDEN_FILM_LIST_ATTRS.has(k))
                );
                const rollTooltipPrimary =
                  rollNosCount > 0
                    ? `${rollNosCount} ${rollLabel}${rollLabel === 'Roll' && rollNosCount > 1 ? 's' : ''}`
                    : undefined;
                const rollTooltipSecondary = totalMtr > 0 ? `${totalMtr.toLocaleString()} m` : undefined;

                return (
                <tr key={it.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-3 font-mono text-xs font-semibold text-slate-500 tabular-nums">
                    {itemsPagination.startIndex + rowIdx + 1}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-medium text-slate-900">{it.displayName}</div>
                    {visibleAttrs.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-0.5">
                        {visibleAttrs.slice(0, 6).map(([k, v]) => (
                          <span key={k} className="px-1.5 py-0.5 rounded bg-slate-100 text-[11px] text-slate-600">
                            {k}: {String(v)}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    {it.aliases && it.aliases.length > 0 ? (
                      <div className="flex flex-wrap gap-1 items-center">
                        {it.aliases.map((al) => (
                          <span
                            key={al}
                            className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[11px] font-mono font-semibold text-indigo-800"
                          >
                            {al}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-800 whitespace-nowrap">
                    {it.openingStock ? `${Number(it.openingStock.netKg).toLocaleString()} kg` : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs">
                    <RollsDetailsTooltip
                      rolls={it.stockUnits}
                      primaryText={rollTooltipPrimary}
                      secondaryText={rollTooltipSecondary}
                      totalKg={Number(it.openingStock?.netKg ?? 0)}
                      totalMtr={totalMtr}
                      rowIdx={rowIdx}
                    />
                  </td>
                  {user.effectiveCanViewRates && (
                    <td className="py-2.5 px-3 text-right">
                      <ItemValuationCell
                        itemId={it.id}
                        itemName={it.displayName}
                        uom={it.baseUom}
                        valuationType={valuationType}
                        fromDate={valuationFromDate}
                        rate={it.valuationRate ?? it.valuation?.selectedRate ?? (it.attributes?.presentPrice != null && it.attributes.presentPrice !== '' ? Number(it.attributes.presentPrice) : null)}
                        source={it.valuation?.selectedSource ?? null}
                        canEditMarketPrice={canEdit}
                        onMarketPriceSaved={() => void loadItems()}
                      />
                    </td>
                  )}
                  {(canEdit || canLock || canDelete) && (
                    <td className="py-2.5 px-3 text-right space-x-1 whitespace-nowrap">
                      {canEdit && (
                        <button
                          onClick={() => openEditModal(it)}
                          title="Edit Item & Aliases"
                          className="p-1.5 rounded hover:bg-indigo-50 text-indigo-600"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canLock && it.openingStock && !it.openingStock.lockedAt && (
                        <button
                          onClick={() => handleLockOpening(it.id)}
                          title="Lock Opening Stock"
                          className="p-1.5 rounded hover:bg-amber-50 text-amber-600"
                        >
                          <Lock className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {it.openingStock?.lockedAt && (
                        <span className="inline-block px-1.5 py-0.5 text-[11px] rounded bg-emerald-50 text-emerald-700">Locked</span>
                      )}
                      {canDelete && (
                        <button
                          onClick={() => handleDeactivate(it.id)}
                          title="Deactivate"
                          className="p-1.5 rounded hover:bg-red-50 text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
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
    </div>
  );
}
