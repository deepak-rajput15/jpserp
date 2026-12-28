import React, { useEffect, useMemo, useState } from 'react';
import { hasPermission } from '@jps/shared';
import {
  CheckCircle2,
  ClipboardCheck,
  Layers,
  PackageCheck,
  Plus,
  Printer,
  Recycle,
  Save,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';
import { formatBuyerAddress, type CompanyProfile } from './CompanySettingsView';
import {
  ERP_CONTROL_CLS,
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
import {
  ERP_STICKY_THEAD_CLS,
  ErpExcelButton,
  ErpTableCard,
  usePagination,
  type PaginationState,
} from './erp/ErpTableKit';
import { downloadExcelWorkbook, getExportDateStamp } from '../lib/excelExport';

type DispatchTab = 'fg_stock' | 'convert_form' | 'challans' | 'dispatch_form' | 'liner_tracker';
type BagStage = 'CUTTING' | 'STITCHING_LINER' | 'POUCH_MAKING' | 'BALE_PACKING';
type WastageType = 'FILM_WASTAGE' | 'FABRIC_WASTAGE' | 'PAPER_WASTAGE' | 'PAPER_CUTTING';

const BAG_STAGE_META: ReadonlyArray<{ code: BagStage; label: string; hint: string }> = [
  { code: 'CUTTING', label: 'Cutting Machine', hint: 'Fabric Roll -> Cut Bag Panels' },
  { code: 'STITCHING_LINER', label: 'Stitching & Liner', hint: 'Liner Insertion & Bottom Stitch' },
  { code: 'POUCH_MAKING', label: 'Pouch Making', hint: 'Center Seal / Gusset Pouch' },
  { code: 'BALE_PACKING', label: 'Bale Packing', hint: 'Press & Bind Dispatch Bales' },
];

const FG_BAG_CATEGORIES = [
  { code: 'ALL', label: 'All Bag Types' },
  { code: 'UNLAM_BAGS', label: 'Unlam Bags' },
  { code: 'LAM_BAGS', label: 'Lam Bags' },
  { code: 'FILM_BAGS', label: 'Film Bags' },
  { code: 'KP_LAM_BAGS', label: 'KP Lam Bags' },
];

const WASTAGE_TYPES: ReadonlyArray<{ code: WastageType; label: string }> = [
  { code: 'FABRIC_WASTAGE', label: 'Fabric / Stitching Trim Waste' },
  { code: 'FILM_WASTAGE', label: 'Film / BOPP Cutting Waste' },
  { code: 'PAPER_WASTAGE', label: 'Kraft Paper Trim Waste' },
  { code: 'PAPER_CUTTING', label: 'Paper Cutting Scrap' },
];

interface DispatchSummary {
  availableLots: number;
  availableBagPcs: number;
  availableNetKg: number;
  conversionRuns: number;
  dispatchCount: number;
  dispatchedPcs: number;
  dispatchedBales: number;
  dispatchedNetKg: number;
}

interface FgBagUnitRow {
  id: string;
  rollNo: string;
  companyName: string | null;
  challanNo: string | null;
  inwardDate: string;
  grossKg: string;
  coreKg: string;
  remainingNetKg: string;
  initialNos: number;
  remainingNos: number;
  status: 'IN_STOCK' | 'PARTIAL' | 'CONSUMED';
  item: {
    id: string;
    skuCode: string;
    displayName: string;
    category: { code: string; name: string };
  };
  vendor: { id: string; name: string; partyCode: string } | null;
}

interface BagConversionRunRow {
  id: string;
  runCode: string;
  runDate: string;
  stage: BagStage;
  shift: 'DAY' | 'NIGHT';
  machineNo: string | null;
  jobName: string;
  totalConsumeKg: string;
  outputBagPcs: number;
  outputBales: number;
  outputGrossKg: string;
  outputTareKg: string;
  outputNetKg: string;
  avgBagWeightGms: string | null;
  wastageKg: string;
  wastageType: WastageType | null;
  remarks: string | null;
  party: { id: string; name: string; partyCode: string } | null;
  fgItem: { id: string; skuCode: string; displayName: string; category: { code: string; name: string } };
  fgStockUnit: { id: string; rollNo: string; remainingNos: number; remainingNetKg: string; status: string } | null;
  createdBy: { empCode: string; name: string } | null;
  inputs: Array<{
    id: string;
    consumeKg: string;
    stockUnit: { rollNo: string; item: { displayName: string; category: { name: string } } };
  }>;
}

interface DispatchChallanItemRow {
  id: string;
  sNo: number;
  stockUnitId: string;
  itemId: string;
  qtyPcs: number;
  qtyBales: number;
  netKg: string;
  ratePerPc: string | null;
  item: { id: string; skuCode: string; displayName: string; category?: { name: string } };
  stockUnit: { rollNo: string };
}

interface DispatchChallanRow {
  id: string;
  challanNumber: string;
  dispatchDate: string;
  customerId: string;
  customerName: string;
  customerGstin: string | null;
  customerAddress: string | null;
  transporterName: string | null;
  vehicleNo: string | null;
  lrNo: string | null;
  ewayBillNo: string | null;
  freightTerms: string | null;
  totalPcs: number;
  totalBales: number;
  totalNetKg: string;
  remarks: string | null;
  customer: {
    id: string;
    partyCode: string;
    name: string;
    email: string | null;
    gstin: string | null;
    address: string | null;
    city: string | null;
    state: string | null;
    pincode: string | null;
    contacts: Array<{ name: string; phone: string | null }>;
  };
  dispatchedBy: { empCode: string; name: string } | null;
  items: DispatchChallanItemRow[];
}

interface LinerSpecRow {
  id: string;
  partyId: string;
  sizeLabel: string;
  weightGms: number;
  orderBufferKg: string;
  notes: string | null;
  party: { id: string; partyCode: string; name: string; city: string | null; pincode: string | null };
}

interface StoreUnitOption {
  id: string;
  rollNo: string;
  remainingNetKg: string;
  remainingMtr: string;
  remainingNos: number;
  item: {
    id: string;
    skuCode: string;
    displayName: string;
    category: { code: string; name: string };
  };
}

interface FgItemOption {
  id: string;
  skuCode: string;
  displayName: string;
  category: { code: string; name: string };
}

interface PartyOption {
  id: string;
  partyCode: string;
  name: string;
  roles: string[];
  gstin: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  contacts: Array<{ id?: string; name: string; phone: string | null }>;
}

interface ConvertInputDraft {
  stockUnitId: string;
  consumeKg: string;
  consumeMtr: string;
  consumeNos: string;
}

interface DispatchLineDraft {
  stockUnitId: string;
  qtyPcs: string;
  qtyBales: string;
  netKg: string;
  ratePerPc: string;
}

function parseBalesCount(companyName: string | null | undefined): number {
  if (!companyName) return 1;
  const match = companyName.match(/BALES\s*:\s*(\d+)/i);
  return match ? Math.max(1, Number(match[1])) : 1;
}

function formatPartyAddr(p?: Partial<PartyOption> | null): string {
  if (!p) return '';
  return [p.address, p.city, p.state, p.pincode ? `PIN ${p.pincode}` : null]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(', ');
}

function fmtNum(v: string | number | null | undefined, digits = 2): string {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('en-IN', { maximumFractionDigits: digits });
}

export function BagsDispatchView({ user }: { user: SessionUser }) {
  const canConvert = hasPermission(user, 'BAG_CONVERT');
  const canDispatch = hasPermission(user, 'DISPATCH_CREATE');
  const showRates = Boolean(user.effectiveCanViewRates);

  const [tab, setTab] = useState<DispatchTab>('fg_stock');
  const [fgSubMode, setFgSubMode] = useState<'bales' | 'runs'>('bales');
  const [catFilter, setCatFilter] = useState('ALL');
  const [stageFilter, setStageFilter] = useState('ALL');
  const [stockSearch, setStockSearch] = useState('');
  const [challanSearch, setChallanSearch] = useState('');
  const [linerSearch, setLinerSearch] = useState('');

  const [summary, setSummary] = useState<DispatchSummary | null>(null);
  const [fgBagUnits, setFgBagUnits] = useState<FgBagUnitRow[]>([]);
  const [runs, setRuns] = useState<BagConversionRunRow[]>([]);
  const [challans, setChallans] = useState<DispatchChallanRow[]>([]);
  const [liners, setLiners] = useState<LinerSpecRow[]>([]);
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(null);

  const [storeUnits, setStoreUnits] = useState<StoreUnitOption[]>([]);
  const [fgItems, setFgItems] = useState<FgItemOption[]>([]);
  const [parties, setParties] = useState<PartyOption[]>([]);
  const [customerOrders, setCustomerOrders] = useState<
    Array<{
      id: string;
      poNumber: string;
      customerId: string;
      status: string;
      items: Array<{ itemId: string | null; totalPcs: number; dispatchedPcs: number }>;
    }>
  >([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [printChallan, setPrintChallan] = useState<DispatchChallanRow | null>(null);

  // Inline Liner Buffer Edits keyed by liner id
  const [linerEdits, setLinerEdits] = useState<Record<string, { bufferKg: string; notes: string }>>({});
  const [savingLinerId, setSavingLinerId] = useState<string | null>(null);

  // Form 1: Cutting / Stitching / Bale Conversion state
  const [convStage, setConvStage] = useState<BagStage>('CUTTING');
  const [convDate, setConvDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [convShift, setConvShift] = useState<'DAY' | 'NIGHT'>('DAY');
  const [convMachineNo, setConvMachineNo] = useState('');
  const [convJobName, setConvJobName] = useState('');
  const [convPartyId, setConvPartyId] = useState('');
  const [convFgItemId, setConvFgItemId] = useState('');
  const [convBaleNo, setConvBaleNo] = useState('');
  const [convPcs, setConvPcs] = useState('');
  const [convBales, setConvBales] = useState('1');
  const [convGrossKg, setConvGrossKg] = useState('');
  const [convTareKg, setConvTareKg] = useState('0.5');
  const [convWastageKg, setConvWastageKg] = useState('0');
  const [convWastageType, setConvWastageType] = useState<WastageType>('FABRIC_WASTAGE');
  const [convRemarks, setConvRemarks] = useState('');
  const [convInputs, setConvInputs] = useState<ConvertInputDraft[]>([
    { stockUnitId: '', consumeKg: '', consumeMtr: '0', consumeNos: '0' },
  ]);

  // Form 2: Dispatch Challan state
  const [dispCustomerId, setDispCustomerId] = useState('');
  const [dispCustomerOrderId, setDispCustomerOrderId] = useState('');
  const [dispDate, setDispDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dispChallanNo, setDispChallanNo] = useState('');
  const [dispTransporter, setDispTransporter] = useState('');
  const [dispVehicleNo, setDispVehicleNo] = useState('');
  const [dispLrNo, setDispLrNo] = useState('');
  const [dispEwayNo, setDispEwayNo] = useState('');
  const [dispFreightTerms, setDispFreightTerms] = useState('To-Pay Transport');
  const [dispRemarks, setDispRemarks] = useState('');
  const [dispItems, setDispItems] = useState<DispatchLineDraft[]>([
    { stockUnitId: '', qtyPcs: '', qtyBales: '1', netKg: '', ratePerPc: '' },
  ]);

  async function loadAll() {
    setLoading(true);
    try {
      const [sumRes, runsRes, challanRes, linerRes, unitsRes, itemsRes, partiesRes, profileRes, ordersRes] = await Promise.all([
        apiFetch<{ summary: DispatchSummary; fgBagUnits: FgBagUnitRow[] }>('/api/v1/dispatch/summary'),
        apiFetch<{ runs: BagConversionRunRow[] }>('/api/v1/dispatch/runs?limit=500'),
        apiFetch<{ challans: DispatchChallanRow[] }>('/api/v1/dispatch/challans?limit=500'),
        apiFetch<{ liners: LinerSpecRow[] }>('/api/v1/dispatch/liners'),
        apiFetch<{ units: StoreUnitOption[] }>('/api/v1/inventory/units?status=ACTIVE&limit=1000'),
        apiFetch<{ items: FgItemOption[] }>('/api/v1/items?group=FG&limit=500'),
        apiFetch<{ parties: PartyOption[] }>('/api/v1/parties'),
        apiFetch<{ companyProfile: CompanyProfile | null }>('/api/v1/company-profile'),
        apiFetch<{ orders: Array<{ id: string; poNumber: string; customerId: string; status: string; items: Array<{ itemId: string | null; totalPcs: number; dispatchedPcs: number }> }> }>('/api/v1/customer-orders').catch(() => ({ orders: [] })),
      ]);

      setSummary(sumRes.summary);
      setFgBagUnits(sumRes.fgBagUnits);
      setRuns(runsRes.runs);
      setChallans(challanRes.challans);
      setLiners(linerRes.liners);
      setStoreUnits(unitsRes.units);
      setFgItems(itemsRes.items);
      setParties(partiesRes.parties);
      setCompanyProfile(profileRes.companyProfile);
      setCustomerOrders(ordersRes.orders || []);

      const editSeed: Record<string, { bufferKg: string; notes: string }> = {};
      for (const l of linerRes.liners) {
        editSeed[l.id] = {
          bufferKg: String(Number(l.orderBufferKg ?? 0)),
          notes: l.notes ?? '',
        };
      }
      setLinerEdits(editSeed);
    } catch (e) {
      setBanner({ type: 'err', text: (e as Error).message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  // Derived option sets
  const customerOptions = useMemo(() => {
    const customers = parties.filter((p) => p.roles.includes('CUSTOMER'));
    const list = customers.length > 0 ? customers : parties;
    return list.map((p) => ({
      value: p.id,
      label: `${p.name} (${p.partyCode})`,
      sublabel: [p.gstin ? `GSTIN: ${p.gstin}` : null, p.city, p.pincode].filter(Boolean).join(' · '),
    }));
  }, [parties]);

  const allPartyOptions = useMemo(
    () =>
      parties.map((p) => ({
        value: p.id,
        label: `${p.name} (${p.partyCode})`,
        sublabel: p.roles.join(', '),
      })),
    [parties]
  );

  const transporterNames = useMemo(
    () => parties.filter((p) => p.roles.includes('TRANSPORTER')).map((p) => p.name),
    [parties]
  );

  const selectedCustomer = useMemo(
    () => parties.find((p) => p.id === dispCustomerId) ?? null,
    [parties, dispCustomerId]
  );

  const customerOrderOptions = useMemo(
    () =>
      customerOrders
        .filter(
          (o) =>
            (!dispCustomerId || o.customerId === dispCustomerId) &&
            ['CONFIRMED', 'IN_PRODUCTION', 'PARTIAL_DISPATCHED'].includes(o.status)
        )
        .map((o) => {
          const openPcs = o.items.reduce((s, it) => s + Math.max(0, (it.totalPcs || 0) - (it.dispatchedPcs || 0)), 0);
          return {
            value: o.id,
            label: `${o.poNumber} (${o.status})`,
            sublabel: `Open Balance: ${openPcs.toLocaleString('en-IN')} PCS`,
          };
        }),
    [customerOrders, dispCustomerId]
  );

  // Input rolls suitable for cutting / stitching / packing (Fabric, Liner, Paper, Film, Thread, Nivad, Bags)
  const conversionInputOptions = useMemo(
    () =>
      storeUnits.map((u) => ({
        value: u.id,
        label: `${u.rollNo} — ${u.item.displayName}`,
        sublabel: `${u.item.category.name} · Avail: ${fmtNum(u.remainingNetKg, 2)} kg${
          Number(u.remainingMtr) > 0 ? ` · ${fmtNum(u.remainingMtr, 0)} m` : ''
        }${u.remainingNos > 0 ? ` · ${u.remainingNos} nos` : ''}`,
      })),
    [storeUnits]
  );

  const fgBagItemOptions = useMemo(
    () =>
      fgItems.map((it) => ({
        value: it.id,
        label: `${it.displayName} (${it.skuCode})`,
        sublabel: it.category.name,
      })),
    [fgItems]
  );

  const dispatchBaleOptions = useMemo(
    () =>
      fgBagUnits
        .filter((u) => u.remainingNos > 0 && Number(u.remainingNetKg) > 0)
        .map((u) => ({
          value: u.id,
          label: `${u.rollNo} — ${u.item.displayName}`,
          sublabel: `${u.item.category.name} · Avail: ${u.remainingNos.toLocaleString('en-IN')} PCS · ${fmtNum(
            u.remainingNetKg,
            2
          )} kg · ${parseBalesCount(u.companyName)} Bales`,
        })),
    [fgBagUnits]
  );

  // Filtered table datasets + Pagination
  const filteredBales = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return fgBagUnits.filter((u) => {
      if (catFilter !== 'ALL' && u.item.category.code !== catFilter) return false;
      if (!q) return true;
      return (
        u.rollNo.toLowerCase().includes(q) ||
        u.item.displayName.toLowerCase().includes(q) ||
        u.item.skuCode.toLowerCase().includes(q) ||
        (u.vendor?.name.toLowerCase().includes(q) ?? false) ||
        (u.challanNo?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [fgBagUnits, catFilter, stockSearch]);

  const filteredRuns = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return runs.filter((r) => {
      if (stageFilter !== 'ALL' && r.stage !== stageFilter) return false;
      if (!q) return true;
      return (
        r.runCode.toLowerCase().includes(q) ||
        r.jobName.toLowerCase().includes(q) ||
        r.fgItem.displayName.toLowerCase().includes(q) ||
        (r.fgStockUnit?.rollNo.toLowerCase().includes(q) ?? false) ||
        (r.party?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [runs, stageFilter, stockSearch]);

  const filteredChallans = useMemo(() => {
    const q = challanSearch.trim().toLowerCase();
    if (!q) return challans;
    return challans.filter(
      (c) =>
        c.challanNumber.toLowerCase().includes(q) ||
        c.customerName.toLowerCase().includes(q) ||
        (c.vehicleNo?.toLowerCase().includes(q) ?? false) ||
        (c.transporterName?.toLowerCase().includes(q) ?? false) ||
        c.items.some((it) => it.item.displayName.toLowerCase().includes(q) || it.stockUnit.rollNo.toLowerCase().includes(q))
    );
  }, [challans, challanSearch]);

  const filteredLiners = useMemo(() => {
    const q = linerSearch.trim().toLowerCase();
    if (!q) return liners;
    return liners.filter(
      (l) =>
        l.party.name.toLowerCase().includes(q) ||
        l.party.partyCode.toLowerCase().includes(q) ||
        l.sizeLabel.toLowerCase().includes(q) ||
        (l.notes?.toLowerCase().includes(q) ?? false)
    );
  }, [liners, linerSearch]);

  const balesPagination = usePagination(filteredBales, 25);
  const runsPagination = usePagination(filteredRuns, 25);
  const challanPagination = usePagination(filteredChallans, 20);
  const linerPagination = usePagination(filteredLiners, 25);

  useEffect(() => {
    balesPagination.resetPage();
    runsPagination.resetPage();
  }, [catFilter, stageFilter, stockSearch]);

  useEffect(() => {
    challanPagination.resetPage();
  }, [challanSearch]);

  useEffect(() => {
    linerPagination.resetPage();
  }, [linerSearch]);

  // Live Conversion Calculations
  const convMetrics = useMemo(() => {
    const inputKg = convInputs.reduce((s, r) => s + (Number(r.consumeKg) || 0), 0);
    const gross = Number(convGrossKg) || 0;
    const tare = Number(convTareKg) || 0;
    const net = Math.max(0, gross - tare);
    const pcs = Number(convPcs) || 0;
    const avgGms = pcs > 0 && net > 0 ? (net * 1000) / pcs : 0;
    const yieldPct = inputKg > 0 && net > 0 ? (net / inputKg) * 100 : 0;
    return {
      inputKg: Number(inputKg.toFixed(3)),
      netKg: Number(net.toFixed(3)),
      avgGms: Number(avgGms.toFixed(2)),
      yieldPct: Number(yieldPct.toFixed(1)),
    };
  }, [convInputs, convGrossKg, convTareKg, convPcs]);

  // Live Dispatch Totals
  const dispMetrics = useMemo(() => {
    const totalPcs = dispItems.reduce((s, r) => s + (Number(r.qtyPcs) || 0), 0);
    const totalBales = dispItems.reduce((s, r) => s + (Number(r.qtyBales) || 0), 0);
    const totalNetKg = dispItems.reduce((s, r) => s + (Number(r.netKg) || 0), 0);
    const totalValue = dispItems.reduce((s, r) => s + (Number(r.qtyPcs) || 0) * (Number(r.ratePerPc) || 0), 0);
    return {
      totalPcs,
      totalBales,
      totalNetKg: Number(totalNetKg.toFixed(3)),
      totalValue: Number(totalValue.toFixed(2)),
    };
  }, [dispItems]);

  function resetConversionForm() {
    setConvMachineNo('');
    setConvJobName('');
    setConvPartyId('');
    setConvFgItemId('');
    setConvBaleNo('');
    setConvPcs('');
    setConvBales('1');
    setConvGrossKg('');
    setConvTareKg('0.5');
    setConvWastageKg('0');
    setConvWastageType('FABRIC_WASTAGE');
    setConvRemarks('');
    setConvInputs([{ stockUnitId: '', consumeKg: '', consumeMtr: '0', consumeNos: '0' }]);
  }

  function resetDispatchForm() {
    setDispCustomerId('');
    setDispCustomerOrderId('');
    setDispChallanNo('');
    setDispTransporter('');
    setDispVehicleNo('');
    setDispLrNo('');
    setDispEwayNo('');
    setDispFreightTerms('To-Pay Transport');
    setDispRemarks('');
    setDispItems([{ stockUnitId: '', qtyPcs: '', qtyBales: '1', netKg: '', ratePerPc: '' }]);
  }

  function handleQuickDispatchLot(lot: FgBagUnitRow) {
    setDispCustomerId(lot.vendor?.id ?? '');
    setDispItems([
      {
        stockUnitId: lot.id,
        qtyPcs: String(lot.remainingNos),
        qtyBales: String(parseBalesCount(lot.companyName)),
        netKg: String(Number(lot.remainingNetKg)),
        ratePerPc: '',
      },
    ]);
    setBanner(null);
    setTab('dispatch_form');
  }

  async function handleSubmitConversion(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);

    const validInputs = convInputs
      .filter((r) => r.stockUnitId && Number(r.consumeKg) > 0)
      .map((r) => ({
        stockUnitId: r.stockUnitId,
        consumeKg: Number(r.consumeKg),
        consumeMtr: Number(r.consumeMtr) || 0,
        consumeNos: Math.max(0, Math.round(Number(r.consumeNos) || 0)),
      }));

    if (validInputs.length === 0) {
      setBanner({ type: 'err', text: 'Select at least one input fabric roll/liner and enter Consume Kg.' });
      return;
    }
    if (!convFgItemId) {
      setBanner({ type: 'err', text: 'Select the Finished Bag SKU produced.' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ run: BagConversionRunRow }>('/api/v1/dispatch/runs', {
        method: 'POST',
        body: JSON.stringify({
          runDate: convDate,
          stage: convStage,
          shift: convShift,
          machineNo: convMachineNo.trim(),
          jobName: convJobName.trim(),
          partyId: convPartyId || null,
          fgItemId: convFgItemId,
          baleNo: convBaleNo.trim().toUpperCase(),
          outputBagPcs: Math.round(Number(convPcs)),
          outputBales: Math.max(1, Math.round(Number(convBales) || 1)),
          outputGrossKg: Number(convGrossKg),
          outputTareKg: Number(convTareKg) || 0,
          wastageKg: Number(convWastageKg) || 0,
          wastageType: Number(convWastageKg) > 0 ? convWastageType : undefined,
          remarks: convRemarks.trim(),
          inputs: validInputs,
        }),
      });

      setBanner({
        type: 'ok',
        text: `Logged ${res.run.runCode}: Packed ${res.run.outputBagPcs.toLocaleString('en-IN')} bags (${res.run.outputBales} bales, ${fmtNum(
          res.run.outputNetKg,
          2
        )} kg) into ${res.run.fgStockUnit?.rollNo ?? 'FG Stock'}.`,
      });
      resetConversionForm();
      await loadAll();
      setTab('fg_stock');
      setFgSubMode('bales');
    } catch (err) {
      setBanner({ type: 'err', text: (err as Error).message });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitDispatch(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);

    if (!dispCustomerId) {
      setBanner({ type: 'err', text: 'Select Consignee Customer.' });
      return;
    }

    const validLines = dispItems
      .filter((l) => l.stockUnitId && Number(l.qtyPcs) > 0 && Number(l.netKg) > 0)
      .map((l) => ({
        stockUnitId: l.stockUnitId,
        qtyPcs: Math.round(Number(l.qtyPcs)),
        qtyBales: Math.max(1, Math.round(Number(l.qtyBales) || 1)),
        netKg: Number(l.netKg),
        ratePerPc: showRates && l.ratePerPc !== '' ? Number(l.ratePerPc) : null,
      }));

    if (validLines.length === 0) {
      setBanner({ type: 'err', text: 'Add at least one Finished Bag Bale with PCS & Net Kg.' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ challan: DispatchChallanRow }>('/api/v1/dispatch/challans', {
        method: 'POST',
        body: JSON.stringify({
          challanNumber: dispChallanNo.trim().toUpperCase(),
          dispatchDate: dispDate,
          customerId: dispCustomerId,
          ...(dispCustomerOrderId ? { customerOrderId: dispCustomerOrderId } : {}),
          transporterName: dispTransporter.trim(),
          vehicleNo: dispVehicleNo.trim().toUpperCase(),
          lrNo: dispLrNo.trim(),
          ewayBillNo: dispEwayNo.trim(),
          freightTerms: dispFreightTerms.trim(),
          remarks: dispRemarks.trim(),
          items: validLines,
        }),
      });

      setBanner({
        type: 'ok',
        text: `Dispatch Challan ${res.challan.challanNumber} created (${res.challan.totalBales} Bales · ${res.challan.totalPcs.toLocaleString(
          'en-IN'
        )} PCS · ${fmtNum(res.challan.totalNetKg, 2)} kg).`,
      });
      resetDispatchForm();
      await loadAll();
      setTab('challans');
      setPrintChallan(res.challan);
    } catch (err) {
      setBanner({ type: 'err', text: (err as Error).message });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveLinerBuffer(liner: LinerSpecRow) {
    const draft = linerEdits[liner.id];
    if (!draft) return;
    setSavingLinerId(liner.id);
    setBanner(null);
    try {
      const updated = await apiFetch<{ liner: LinerSpecRow }>(`/api/v1/dispatch/liners/${liner.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          orderBufferKg: Math.max(0, Number(draft.bufferKg) || 0),
          notes: draft.notes.trim(),
        }),
      });
      setLiners((prev) => prev.map((x) => (x.id === liner.id ? updated.liner : x)));
      setBanner({
        type: 'ok',
        text: `Updated buffer target for ${liner.party.name} (${liner.sizeLabel}) to ${fmtNum(draft.bufferKg, 2)} kg.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: (err as Error).message });
    } finally {
      setSavingLinerId(null);
    }
  }

  const consignorName = companyProfile?.legalName || 'JPS PACKAGING PVT. LTD.';
  const consignorAddr = formatBuyerAddress(companyProfile);

  return (
    <div className="h-full min-h-0 flex flex-col gap-2.5">
      <ErpBanner banner={banner} />

      {/* Top 5 Navigation Cards (Compact) */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5 shrink-0">
        <button
          type="button"
          onClick={() => setTab('fg_stock')}
          className={`py-2 px-3 rounded-xl border text-left transition-all cursor-pointer ${
            tab === 'fg_stock'
              ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/20'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>FG Bags &amp; Bales</span>
            <PackageCheck className="w-3.5 h-3.5 text-indigo-600" />
          </div>
          <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums leading-tight">
            {(summary?.availableBagPcs ?? 0).toLocaleString('en-IN')} PCS
          </div>
          <div className="text-[10px] text-slate-500 truncate">
            {summary?.availableLots ?? 0} Active Lots · {fmtNum(summary?.availableNetKg, 1)} kg
          </div>
        </button>

        {canConvert && (
          <button
            type="button"
            onClick={() => {
              setBanner(null);
              setTab('convert_form');
            }}
            className={`py-2 px-3 rounded-xl border text-left transition-all cursor-pointer ${
              tab === 'convert_form'
                ? 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-500/20'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
              <span>+ Cut / Stitch Bags</span>
              <Layers className="w-3.5 h-3.5 text-amber-600" />
            </div>
            <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums leading-tight">
              {summary?.conversionRuns ?? 0} Runs
            </div>
            <div className="text-[10px] text-slate-500 truncate">Cutting, Liner &amp; Bale Pack</div>
          </button>
        )}

        <button
          type="button"
          onClick={() => setTab('challans')}
          className={`py-2 px-3 rounded-xl border text-left transition-all cursor-pointer ${
            tab === 'challans'
              ? 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/20'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Dispatch Register</span>
            <Truck className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums leading-tight">
            {summary?.dispatchCount ?? 0} Challans
          </div>
          <div className="text-[10px] text-slate-500 truncate">
            {(summary?.dispatchedPcs ?? 0).toLocaleString('en-IN')} PCS · {summary?.dispatchedBales ?? 0} Bales
          </div>
        </button>

        {canDispatch && (
          <button
            type="button"
            onClick={() => {
              setBanner(null);
              setTab('dispatch_form');
            }}
            className={`py-2 px-3 rounded-xl border text-left transition-all cursor-pointer ${
              tab === 'dispatch_form'
                ? 'border-sky-500 bg-sky-50/70 ring-2 ring-sky-500/20'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
              <span>+ Dispatch Entry</span>
              <ClipboardCheck className="w-3.5 h-3.5 text-sky-600" />
            </div>
            <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums leading-tight">
              {fmtNum(summary?.dispatchedNetKg, 1)} kg
            </div>
            <div className="text-[10px] text-slate-500 truncate">Create Challan &amp; Deduct Stock</div>
          </button>
        )}

        <button
          type="button"
          onClick={() => setTab('liner_tracker')}
          className={`py-2 px-3 rounded-xl border text-left transition-all cursor-pointer ${
            tab === 'liner_tracker'
              ? 'border-purple-500 bg-purple-50/70 ring-2 ring-purple-500/20'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Liner Order Buffer</span>
            <Recycle className="w-3.5 h-3.5 text-purple-600" />
          </div>
          <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums leading-tight">{liners.length} Specs</div>
          <div className="text-[10px] text-slate-500 truncate">Customer Order vs Buffer</div>
        </button>
      </div>

      {/* TAB 1: FG Bag Bales & Conversion Runs */}
      {tab === 'fg_stock' && (
        <ErpTableCard
          pagination={
            (fgSubMode === 'bales' ? balesPagination : runsPagination) as PaginationState<
              FgBagUnitRow | BagConversionRunRow
            >
          }
          itemLabel={fgSubMode === 'bales' ? 'FG bag bales' : 'bag conversion runs'}
          header={
            <div className="py-2.5 px-3.5 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFgSubMode('bales')}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    fgSubMode === 'bales'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Active FG Bag Bales ({filteredBales.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFgSubMode('runs')}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    fgSubMode === 'runs'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Cutting / Stitching Runs ({filteredRuns.length})
                </button>
                <ErpExcelButton
                  compact
                  disabled={fgSubMode === 'bales' ? filteredBales.length === 0 : filteredRuns.length === 0}
                  onClick={() => {
                    if (fgSubMode === 'bales') {
                      downloadExcelWorkbook({
                        fileName: `JPS_FG_Bag_Bales_${getExportDateStamp()}.xlsx`,
                        sheets: [
                          {
                            name: 'FG Bag Bales',
                            title: 'JPS Cloud ERP — Active Finished Goods Bag Bales',
                            subtitle: `Exported: ${getExportDateStamp()} · Total Bales: ${filteredBales.length}`,
                            headers: ['S/N', 'Bale / Lot No', 'Date', 'SKU', 'Bag Name', 'Category', 'Party / Source', 'Remaining PCS', 'Remaining Net (kg)', 'Gross (kg)', 'Tare (kg)', 'Status'],
                            rows: filteredBales.map((b, i) => [
                              i + 1,
                              b.rollNo,
                              b.inwardDate.slice(0, 10),
                              b.item.skuCode,
                              b.item.displayName,
                              b.item.category.name,
                              b.vendor?.name || b.companyName || '',
                              Number(b.remainingNos || 0),
                              Number(b.remainingNetKg || 0),
                              Number(b.grossKg || 0),
                              Number(b.coreKg || 0),
                              b.status,
                            ]),
                          },
                        ],
                      });
                    } else {
                      downloadExcelWorkbook({
                        fileName: `JPS_Bag_Conversion_Runs_${getExportDateStamp()}.xlsx`,
                        sheets: [
                          {
                            name: 'Conversion Runs',
                            title: 'JPS Cloud ERP — Bag Conversion Runs',
                            subtitle: `Exported: ${getExportDateStamp()} · Total Runs: ${filteredRuns.length}`,
                            headers: ['S/N', 'Run Code', 'Date', 'Stage', 'Shift', 'Job Name', 'Party', 'FG Bag', 'Consumed (kg)', 'Output PCS', 'Bales', 'Net Wt (kg)', 'Wastage (kg)', 'By'],
                            rows: filteredRuns.map((r, i) => [
                              i + 1,
                              r.runCode,
                              r.runDate.slice(0, 10),
                              r.stage,
                              r.shift,
                              r.jobName,
                              r.party?.name || '',
                              r.fgItem.displayName,
                              Number(r.totalConsumeKg || 0),
                              r.outputBagPcs,
                              r.outputBales,
                              Number(r.outputNetKg || 0),
                              Number(r.wastageKg || 0),
                              r.createdBy?.name || '',
                            ]),
                          },
                        ],
                      });
                    }
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {fgSubMode === 'bales' ? (
                  <ErpSelect
                    uiSize="sm"
                    value={catFilter}
                    onChange={(e) => setCatFilter(e.target.value)}
                    wrapperClassName="min-w-[165px]"
                  >
                    {FG_BAG_CATEGORIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </ErpSelect>
                ) : (
                  <ErpSelect
                    uiSize="sm"
                    value={stageFilter}
                    onChange={(e) => setStageFilter(e.target.value)}
                    wrapperClassName="min-w-[155px]"
                  >
                    <option value="ALL">All Stages</option>
                    {BAG_STAGE_META.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.label}
                      </option>
                    ))}
                  </ErpSelect>
                )}

                <div className="relative w-52">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={stockSearch}
                    onChange={(e) => setStockSearch(e.target.value)}
                    placeholder="Search bale, SKU, job..."
                    className={`${erpControlClass('sm')} w-full pl-8 pr-2.5`}
                  />
                </div>
              </div>
            </div>
          }
        >
          {loading ? (
            <div className="p-10 text-center text-sm text-slate-400">Loading finished bag stock & runs...</div>
          ) : fgSubMode === 'bales' ? (
            <table className="w-full text-sm text-left">
              <thead className={ERP_STICKY_THEAD_CLS}>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-4 font-semibold">Bale / Lot No</th>
                  <th className="py-2.5 px-4 font-semibold">Finished Bag SKU & Type</th>
                  <th className="py-2.5 px-4 font-semibold">Customer / Batch</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Bales</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Avail PCS</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Avail Net Kg</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Avg Bag Wt</th>
                  <th className="py-2.5 px-4 font-semibold">Status</th>
                  {canDispatch && <th className="py-2.5 px-4 font-semibold text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {balesPagination.pagedItems.length === 0 ? (
                  <tr>
                    <td colSpan={canDispatch ? 9 : 8} className="p-8 text-center text-xs text-slate-400">
                      No Finished Bag bales found in active stock. Log a Cutting / Stitching run to pack FG bales.
                    </td>
                  </tr>
                ) : (
                  balesPagination.pagedItems.map((u) => {
                    const netKg = Number(u.remainingNetKg);
                    const avgGms = u.remainingNos > 0 && netKg > 0 ? (netKg * 1000) / u.remainingNos : 0;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4 font-mono text-xs font-bold text-slate-900">{u.rollNo}</td>
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900 text-xs">{u.item.displayName}</div>
                          <div className="text-[11px] text-slate-500">
                            {u.item.category.name} · <span className="font-mono">{u.item.skuCode}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600">
                          <div>{u.vendor?.name ?? 'Open Stock / General'}</div>
                          {u.challanNo && <div className="text-[11px] text-slate-400">Run/Ref: {u.challanNo}</div>}
                        </td>
                        <td className="py-2.5 px-4 text-right font-semibold text-slate-700 tabular-nums">
                          {parseBalesCount(u.companyName)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-bold text-indigo-700 tabular-nums">
                          {u.remainingNos.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 px-4 text-right font-semibold text-slate-900 tabular-nums">
                          {fmtNum(netKg, 2)} kg
                        </td>
                        <td className="py-2.5 px-4 text-right text-xs text-slate-600 tabular-nums">
                          {avgGms > 0 ? `${avgGms.toFixed(1)} g` : '—'}
                        </td>
                        <td className="py-2.5 px-4">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              u.status === 'IN_STOCK'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-amber-50 text-amber-700 border border-amber-200'
                            }`}
                          >
                            {u.status === 'IN_STOCK' ? 'READY' : 'PARTIAL'}
                          </span>
                        </td>
                        {canDispatch && (
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleQuickDispatchLot(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                            >
                              <Truck className="w-3 h-3" /> Dispatch
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-sm text-left">
              <thead className={ERP_STICKY_THEAD_CLS}>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-4 font-semibold">Run Code & Date</th>
                  <th className="py-2.5 px-4 font-semibold">Stage & Machine</th>
                  <th className="py-2.5 px-4 font-semibold">Job & Party</th>
                  <th className="py-2.5 px-4 font-semibold">Input Consumed</th>
                  <th className="py-2.5 px-4 font-semibold">Output FG Bale</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Output PCS / Kg</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Avg Bag / Waste</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {runsPagination.pagedItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-xs text-slate-400">
                      No Bag Cutting / Stitching runs recorded yet.
                    </td>
                  </tr>
                ) : (
                  runsPagination.pagedItems.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-4">
                        <div className="font-mono text-xs font-bold text-slate-900">{r.runCode}</div>
                        <div className="text-[11px] text-slate-500">{r.runDate.slice(0, 10)} · {r.shift}</div>
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
                          {BAG_STAGE_META.find((s) => s.code === r.stage)?.label ?? r.stage}
                        </span>
                        {r.machineNo && <div className="text-[11px] text-slate-500 mt-0.5">M/c: {r.machineNo}</div>}
                      </td>
                      <td className="py-2.5 px-4 text-xs">
                        <div className="font-semibold text-slate-900">{r.jobName}</div>
                        <div className="text-[11px] text-slate-500">{r.party?.name ?? 'In-House Stock'}</div>
                      </td>
                      <td className="py-2.5 px-4 text-xs">
                        <div className="font-semibold text-slate-800 tabular-nums">{fmtNum(r.totalConsumeKg, 2)} kg</div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[220px]">
                          {r.inputs.map((i) => `${i.stockUnit.rollNo} (${fmtNum(i.consumeKg, 1)}kg)`).join(', ')}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-xs">
                        <div className="font-semibold text-slate-900">{r.fgItem.displayName}</div>
                        <div className="text-[11px] font-mono text-indigo-700">
                          {r.fgStockUnit?.rollNo ?? '—'} ({r.outputBales} Bales)
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right text-xs tabular-nums">
                        <div className="font-bold text-emerald-700">{r.outputBagPcs.toLocaleString('en-IN')} PCS</div>
                        <div className="text-slate-600">{fmtNum(r.outputNetKg, 2)} kg net</div>
                      </td>
                      <td className="py-2.5 px-4 text-right text-xs tabular-nums">
                        <div className="font-semibold text-slate-800">
                          {r.avgBagWeightGms ? `${fmtNum(r.avgBagWeightGms, 1)} g` : '—'}
                        </div>
                        <div className="text-[11px] text-rose-600">Waste: {fmtNum(r.wastageKg, 2)} kg</div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </ErpTableCard>
      )}

      {/* TAB 2: Cutting, Stitching & Bale Packing Form */}
      {tab === 'convert_form' && canConvert && (
        <div className="flex-1 min-h-0 overflow-y-auto pr-1">
          <ErpFormShell
            title="Log Bag Cutting, Stitching & Bale Packing Run"
            subtitle="Consume WIP Fabric Rolls, Liners or Thread from Store to pack Finished Bag Bales (auto-calculates avg bag weight & deducts rolls)."
            badge="Module 5 · Finishing Floor"
            onSubmit={handleSubmitConversion}
          >
            <ErpFormSection
              step={1}
              title="Stage, Machine & Job Identity"
              subtitle="Select conversion operation stage and customer/brand job order"
            >
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                {BAG_STAGE_META.map((s) => (
                  <button
                    key={s.code}
                    type="button"
                    onClick={() => setConvStage(s.code)}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      convStage === s.code
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-950 ring-2 ring-indigo-500/20'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-bold">{s.label}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{s.hint}</div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2">
                <ErpField label="Run Date" required>
                  <ErpInput type="date" value={convDate} onChange={(e) => setConvDate(e.target.value)} required />
                </ErpField>
                <ErpField label="Shift" required>
                  <ErpSelect value={convShift} onChange={(e) => setConvShift(e.target.value as 'DAY' | 'NIGHT')}>
                    <option value="DAY">DAY Shift</option>
                    <option value="NIGHT">NIGHT Shift</option>
                  </ErpSelect>
                </ErpField>
                <ErpField label="Machine / Line No" hint="Optional">
                  <ErpInput
                    value={convMachineNo}
                    onChange={(e) => setConvMachineNo(e.target.value)}
                    placeholder="e.g. BCS-01 / ST-04"
                  />
                </ErpField>
                <ErpField label="Job / Bag Brand Name" required>
                  <ErpInput
                    value={convJobName}
                    onChange={(e) => setConvJobName(e.target.value)}
                    placeholder="e.g. ADANI CEMENT 50KG"
                    required
                  />
                </ErpField>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <ErpField label="Customer / Party" hint="Optional for customer-tagged stock">
                  <ErpSearchSelect
                    options={allPartyOptions}
                    value={convPartyId}
                    onChange={setConvPartyId}
                    placeholder="Search customer or job party (optional)..."
                  />
                </ErpField>
                <ErpField label="Finished Bag SKU (Output)" required>
                  <ErpSearchSelect
                    options={fgBagItemOptions}
                    value={convFgItemId}
                    onChange={setConvFgItemId}
                    placeholder="Search Unlam / Lam / Film / KP Bag SKU..."
                    required
                  />
                </ErpField>
              </div>
            </ErpFormSection>

            <ErpFormSection
              step={2}
              tinted
              title="Input Rolls / Liners / Thread Consumed"
              subtitle="Pick active Fabric Rolls, HDPE/LDPE Liners or Stitching Thread from Store"
              rightSlot={
                <button
                  type="button"
                  onClick={() =>
                    setConvInputs((prev) => [
                      ...prev,
                      { stockUnitId: '', consumeKg: '', consumeMtr: '0', consumeNos: '0' },
                    ])
                  }
                  className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Input Roll
                </button>
              }
            >
              <div className="space-y-3">
                {convInputs.map((row, idx) => {
                  const chosen = storeUnits.find((u) => u.id === row.stockUnitId);
                  return (
                    <div key={idx} className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Input Roll / Consumable #{idx + 1}
                        </span>
                        <div className="flex items-center gap-2">
                          {chosen && (
                            <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200">
                              Avail: {fmtNum(chosen.remainingNetKg, 2)} kg
                            </span>
                          )}
                          {convInputs.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setConvInputs((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                        <div className="md:col-span-6">
                          <ErpField label="Store / WIP Roll or Liner" required>
                            <ErpSearchSelect
                              options={conversionInputOptions}
                              value={row.stockUnitId}
                              onChange={(val) => {
                                const picked = storeUnits.find((u) => u.id === val);
                                setConvInputs((prev) =>
                                  prev.map((x, i) =>
                                    i === idx
                                      ? {
                                          ...x,
                                          stockUnitId: val,
                                          consumeKg: x.consumeKg || (picked ? String(Number(picked.remainingNetKg)) : ''),
                                        }
                                      : x
                                  )
                                );
                              }}
                              placeholder="Search Roll No / Fabric / Liner..."
                              required
                            />
                          </ErpField>
                        </div>
                        <div className="md:col-span-2">
                          <ErpField label="Consume Kg" required>
                            <ErpInput
                              type="number"
                              step="0.001"
                              min="0.001"
                              unit="kg"
                              value={row.consumeKg}
                              onChange={(e) =>
                                setConvInputs((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, consumeKg: e.target.value } : x))
                                )
                              }
                              required
                            />
                          </ErpField>
                        </div>
                        <div className="md:col-span-2">
                          <ErpField label="Consume Mtr">
                            <ErpInput
                              type="number"
                              step="0.1"
                              min="0"
                              unit="mtr"
                              value={row.consumeMtr}
                              onChange={(e) =>
                                setConvInputs((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, consumeMtr: e.target.value } : x))
                                )
                              }
                            />
                          </ErpField>
                        </div>
                        <div className="md:col-span-2">
                          <ErpField label="Consume Nos">
                            <ErpInput
                              type="number"
                              min="0"
                              unit="nos"
                              value={row.consumeNos}
                              onChange={(e) =>
                                setConvInputs((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, consumeNos: e.target.value } : x))
                                )
                              }
                            />
                          </ErpField>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </ErpFormSection>

            <ErpFormSection
              step={3}
              title="Packed Bag Bales & Scrap Wastage"
              subtitle="Enter packed PCS, bale bundle count & gross/tare weighment"
              rightSlot={
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold tabular-nums">
                    Input: {convMetrics.inputKg} kg
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold tabular-nums">
                    Output Net: {convMetrics.netKg} kg
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold tabular-nums">
                    Avg Bag: {convMetrics.avgGms} g/bag · Yield {convMetrics.yieldPct}%
                  </span>
                </div>
              }
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <ErpField label="Finished Bag Qty (PCS)" required>
                  <ErpInput
                    type="number"
                    min="1"
                    unit="PCS"
                    value={convPcs}
                    onChange={(e) => setConvPcs(e.target.value)}
                    placeholder="e.g. 5000"
                    required
                  />
                </ErpField>
                <ErpField label="Bales / Bundles" required>
                  <ErpInput
                    type="number"
                    min="1"
                    unit="Bales"
                    value={convBales}
                    onChange={(e) => setConvBales(e.target.value)}
                    required
                  />
                </ErpField>
                <ErpField label="Output Gross Kg" required>
                  <ErpInput
                    type="number"
                    step="0.001"
                    min="0.001"
                    unit="kg"
                    value={convGrossKg}
                    onChange={(e) => setConvGrossKg(e.target.value)}
                    placeholder="e.g. 382.5"
                    required
                  />
                </ErpField>
                <ErpField label="Packing / Tare Kg">
                  <ErpInput
                    type="number"
                    step="0.001"
                    min="0"
                    unit="kg"
                    value={convTareKg}
                    onChange={(e) => setConvTareKg(e.target.value)}
                  />
                </ErpField>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <ErpField label="Bale / Lot No" hint="Auto BL-YYMM-XXXX if blank">
                  <ErpInput
                    value={convBaleNo}
                    onChange={(e) => setConvBaleNo(e.target.value.toUpperCase())}
                    placeholder="Leave blank for Auto"
                  />
                </ErpField>
                <ErpField label="Cutting / Trim Wastage">
                  <ErpInput
                    type="number"
                    step="0.001"
                    min="0"
                    unit="kg"
                    value={convWastageKg}
                    onChange={(e) => setConvWastageKg(e.target.value)}
                  />
                </ErpField>
                <ErpField label="Wastage Category">
                  <ErpSelect
                    value={convWastageType}
                    onChange={(e) => setConvWastageType(e.target.value as WastageType)}
                  >
                    {WASTAGE_TYPES.map((w) => (
                      <option key={w.code} value={w.code}>
                        {w.label}
                      </option>
                    ))}
                  </ErpSelect>
                </ErpField>
                <ErpField label="Operator Notes / Remarks">
                  <ErpInput
                    value={convRemarks}
                    onChange={(e) => setConvRemarks(e.target.value)}
                    placeholder="Optional QC or Bale tag note"
                  />
                </ErpField>
              </div>
            </ErpFormSection>

            <ErpFormFooter
              onReset={resetConversionForm}
              submitLabel="Save Run & Add FG Bag Bales"
              submitting={submitting}
              submitColor="amber"
              leftNote="Updates Store Rolls + Credits Finished Bag Bales atomically"
            />
          </ErpFormShell>
        </div>
      )}

      {/* TAB 3: Customer Dispatch Challans Register */}
      {tab === 'challans' && (
        <ErpTableCard
          pagination={challanPagination}
          itemLabel="dispatch challans"
          header={
            <div className="p-4 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Customer Dispatch Register & Packing Slips</h3>
                <p className="text-xs text-slate-500">
                  Gate Pass, Vehicle/LR tracking & Printable Delivery Challan PDF
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={challanSearch}
                    onChange={(e) => setChallanSearch(e.target.value)}
                    placeholder="Search Challan, Customer, Vehicle..."
                    className="h-9 w-64 rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <ErpExcelButton
                  compact
                  disabled={filteredChallans.length === 0}
                  onClick={() =>
                    downloadExcelWorkbook({
                      fileName: `JPS_Dispatch_Challans_${getExportDateStamp()}.xlsx`,
                      sheets: [
                        {
                          name: 'Dispatch Challans',
                          title: 'JPS Cloud ERP — Customer Dispatch Challans',
                          subtitle: `Exported: ${getExportDateStamp()} · Total Challans: ${filteredChallans.length}`,
                          headers: ['S/N', 'Challan No', 'Date', 'Customer', 'Transporter', 'Vehicle No', 'LR No', 'E-Way Bill', 'Total PCS', 'Bales', 'Net Wt (kg)', 'Remarks'],
                          rows: filteredChallans.map((c, i) => [
                            i + 1,
                            c.challanNumber,
                            c.dispatchDate.slice(0, 10),
                            c.customerName,
                            c.transporterName || '',
                            c.vehicleNo || '',
                            c.lrNo || '',
                            c.ewayBillNo || '',
                            Number(c.totalPcs || 0),
                            Number(c.totalBales || 0),
                            Number(c.totalNetKg || 0),
                            c.remarks || '',
                          ]),
                        },
                      ],
                    })
                  }
                />
                {canDispatch && (
                  <button
                    type="button"
                    onClick={() => setTab('dispatch_form')}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" /> New Dispatch
                  </button>
                )}
              </div>
            </div>
          }
        >
          {loading ? (
            <div className="p-10 text-center text-sm text-slate-400">Loading dispatch challans...</div>
          ) : (
            <table className="w-full text-sm text-left">
              <thead className={ERP_STICKY_THEAD_CLS}>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-4 font-semibold">Challan No & Date</th>
                  <th className="py-2.5 px-4 font-semibold">Consignee Customer</th>
                  <th className="py-2.5 px-4 font-semibold">Vehicle & Transport</th>
                  <th className="py-2.5 px-4 font-semibold">Bag Lots Dispatched</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Bales</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Qty (PCS)</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Net Kg</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Challan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {challanPagination.pagedItems.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-xs text-slate-400">
                      No dispatch challans match the filter.
                    </td>
                  </tr>
                ) : (
                  challanPagination.pagedItems.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-4">
                        <div className="font-mono text-xs font-bold text-slate-900">{c.challanNumber}</div>
                        <div className="text-[11px] text-slate-500">{c.dispatchDate.slice(0, 10)}</div>
                      </td>
                      <td className="py-2.5 px-4 text-xs">
                        <div className="font-semibold text-slate-900">{c.customerName}</div>
                        <div className="text-[11px] text-slate-500">
                          {c.customer?.partyCode}
                          {c.customerGstin ? ` · GSTIN ${c.customerGstin}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-xs">
                        <div className="font-semibold text-slate-800">{c.vehicleNo || '—'}</div>
                        <div className="text-[11px] text-slate-500">
                          {[c.transporterName, c.lrNo ? `LR: ${c.lrNo}` : null, c.ewayBillNo ? `EWB: ${c.ewayBillNo}` : null]
                            .filter(Boolean)
                            .join(' · ') || 'Factory Pickup'}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-xs">
                        <div className="font-medium text-slate-800 truncate max-w-[230px]">
                          {c.items.map((i) => i.item.displayName).join(', ')}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 truncate max-w-[230px]">
                          {c.items.map((i) => i.stockUnit.rollNo).join(', ')}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold text-slate-700 tabular-nums">
                        {c.totalBales}
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold text-emerald-700 tabular-nums">
                        {c.totalPcs.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold text-slate-900 tabular-nums">
                        {fmtNum(c.totalNetKg, 2)} kg
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setPrintChallan(c)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                        >
                          <Printer className="w-3.5 h-3.5 text-indigo-600" /> Print / PDF
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </ErpTableCard>
      )}

      {/* TAB 4: Create Customer Dispatch Challan Form */}
      {tab === 'dispatch_form' && canDispatch && (
        <div className="flex-1 min-h-0 overflow-y-auto pr-1">
          <ErpFormShell
            title="Create Customer Dispatch Challan"
            subtitle="Auto-fetches customer GSTIN & address, deducts Finished Bag stock atomically & generates A4 Delivery Challan"
            badge="Module 5 · Gate Dispatch"
            onSubmit={handleSubmitDispatch}
          >
            <ErpFormSection
              step={1}
              title="Consignee Customer & Logistics"
              subtitle="Customer billing address & GSTIN populate automatically on Challan print"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <ErpField label="Customer (Consignee)" required>
                    <ErpSearchSelect
                      options={customerOptions}
                      value={dispCustomerId}
                      onChange={(val) => {
                        setDispCustomerId(val);
                        setDispCustomerOrderId('');
                      }}
                      placeholder="Search customer name, code or GSTIN..."
                      required
                    />
                  </ErpField>
                </div>
                <ErpField label="Dispatch Date" required>
                  <ErpInput type="date" value={dispDate} onChange={(e) => setDispDate(e.target.value)} required />
                </ErpField>
              </div>

              {customerOrderOptions.length > 0 && (
                <ErpField
                  label="Link Customer PO (Optional — auto-reduces NEW WIP Order Bal)"
                  hint="Deducts dispatched PCS from matching Customer PO items"
                >
                  <ErpSearchSelect
                    options={customerOrderOptions}
                    value={dispCustomerOrderId}
                    onChange={setDispCustomerOrderId}
                    placeholder="Optional: Select Customer PO to auto-deduct order balance..."
                  />
                </ErpField>
              )}

              {selectedCustomer && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Consignee Address
                    </div>
                    <div className="font-medium text-slate-800 mt-0.5">
                      {formatPartyAddr(selectedCustomer) || 'No address saved in Party Master'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      GSTIN & Email
                    </div>
                    <div className="font-mono font-semibold text-slate-800 mt-0.5">
                      {selectedCustomer.gstin || 'Unregistered / Missing'}
                    </div>
                    {selectedCustomer.email && <div className="text-slate-500">{selectedCustomer.email}</div>}
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Primary Contact
                    </div>
                    <div className="font-medium text-slate-800 mt-0.5">
                      {selectedCustomer.contacts?.[0]?.name || '—'}{' '}
                      {selectedCustomer.contacts?.[0]?.phone ? `· ${selectedCustomer.contacts[0].phone}` : ''}
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <ErpField label="Challan No" hint="Auto DC-YYMM-XXXX if blank">
                  <ErpInput
                    value={dispChallanNo}
                    onChange={(e) => setDispChallanNo(e.target.value.toUpperCase())}
                    placeholder="Leave blank for Auto"
                  />
                </ErpField>
                <ErpField label="Transporter Name">
                  <ErpInput
                    list="jps-transporters-list"
                    value={dispTransporter}
                    onChange={(e) => setDispTransporter(e.target.value)}
                    placeholder="Select or type transporter..."
                  />
                  <datalist id="jps-transporters-list">
                    {transporterNames.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </ErpField>
                <ErpField label="Vehicle No">
                  <ErpInput
                    value={dispVehicleNo}
                    onChange={(e) => setDispVehicleNo(e.target.value.toUpperCase())}
                    placeholder="e.g. RJ-02-GB-4512"
                  />
                </ErpField>
                <ErpField label="LR / GR Number">
                  <ErpInput value={dispLrNo} onChange={(e) => setDispLrNo(e.target.value)} placeholder="LR No" />
                </ErpField>
                <ErpField label="E-Way Bill Number">
                  <ErpInput value={dispEwayNo} onChange={(e) => setDispEwayNo(e.target.value)} placeholder="12-digit EWB" />
                </ErpField>
                <ErpField label="Freight Terms">
                  <ErpInput
                    value={dispFreightTerms}
                    onChange={(e) => setDispFreightTerms(e.target.value)}
                    placeholder="To-Pay / Paid / Ex-Works"
                  />
                </ErpField>
              </div>
            </ErpFormSection>

            <ErpFormSection
              step={2}
              tinted
              title="Finished Bag Bales & Quantities"
              subtitle="Pick ready FG Bag lots to deduct from inventory"
              rightSlot={
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 tabular-nums">
                    Total: {dispMetrics.totalBales} Bales · {dispMetrics.totalPcs.toLocaleString('en-IN')} PCS ·{' '}
                    {dispMetrics.totalNetKg} kg
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDispItems((prev) => [
                        ...prev,
                        { stockUnitId: '', qtyPcs: '', qtyBales: '1', netKg: '', ratePerPc: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Bale Lot
                  </button>
                </div>
              }
            >
              <div className="space-y-3">
                {dispItems.map((line, idx) => {
                  const chosen = fgBagUnits.find((u) => u.id === line.stockUnitId);
                  return (
                    <div key={idx} className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Dispatch Line #{idx + 1}
                        </span>
                        <div className="flex items-center gap-2">
                          {chosen && (
                            <span className="text-[11px] px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 font-semibold tabular-nums">
                              Avail: {chosen.remainingNos.toLocaleString('en-IN')} PCS ·{' '}
                              {fmtNum(chosen.remainingNetKg, 2)} kg
                            </span>
                          )}
                          {dispItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setDispItems((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                        <div className={showRates ? 'md:col-span-5' : 'md:col-span-6'}>
                          <ErpField label="Finished Bag Bale / Lot" required>
                            <ErpSearchSelect
                              options={dispatchBaleOptions}
                              value={line.stockUnitId}
                              onChange={(val) => {
                                const unit = fgBagUnits.find((u) => u.id === val);
                                setDispItems((prev) =>
                                  prev.map((x, i) =>
                                    i === idx
                                      ? {
                                          ...x,
                                          stockUnitId: val,
                                          qtyPcs: unit ? String(unit.remainingNos) : '',
                                          qtyBales: unit ? String(parseBalesCount(unit.companyName)) : '1',
                                          netKg: unit ? String(Number(unit.remainingNetKg)) : '',
                                        }
                                      : x
                                  )
                                );
                              }}
                              placeholder="Search Bale No / Bag SKU..."
                              required
                            />
                          </ErpField>
                        </div>
                        <div className="md:col-span-2">
                          <ErpField label="Dispatch PCS" required>
                            <ErpInput
                              type="number"
                              min="1"
                              unit="PCS"
                              value={line.qtyPcs}
                              onChange={(e) =>
                                setDispItems((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, qtyPcs: e.target.value } : x))
                                )
                              }
                              required
                            />
                          </ErpField>
                        </div>
                        <div className="md:col-span-2">
                          <ErpField label="Bales" required>
                            <ErpInput
                              type="number"
                              min="1"
                              unit="Bale"
                              value={line.qtyBales}
                              onChange={(e) =>
                                setDispItems((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, qtyBales: e.target.value } : x))
                                )
                              }
                              required
                            />
                          </ErpField>
                        </div>
                        <div className="md:col-span-2">
                          <ErpField label="Net Kg" required>
                            <ErpInput
                              type="number"
                              step="0.001"
                              min="0.001"
                              unit="kg"
                              value={line.netKg}
                              onChange={(e) =>
                                setDispItems((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, netKg: e.target.value } : x))
                                )
                              }
                              required
                            />
                          </ErpField>
                        </div>
                        {showRates && (
                          <div className="md:col-span-1">
                            <ErpField label="Rs/Pc">
                              <ErpInput
                                type="number"
                                step="0.01"
                                min="0"
                                value={line.ratePerPc}
                                onChange={(e) =>
                                  setDispItems((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, ratePerPc: e.target.value } : x))
                                  )
                                }
                                placeholder="Opt"
                              />
                            </ErpField>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <ErpField label="Gate Pass / Loading Remarks">
                <ErpInput
                  value={dispRemarks}
                  onChange={(e) => setDispRemarks(e.target.value)}
                  placeholder="Optional sealing, moisture check or delivery instruction..."
                />
              </ErpField>
            </ErpFormSection>

            <ErpFormFooter
              onReset={resetDispatchForm}
              submitLabel="Release Dispatch Challan"
              submitting={submitting}
              submitColor="emerald"
              leftNote="Deducts FG Bale Stock & Opens Printable Challan"
            />
          </ErpFormShell>
        </div>
      )}

      {/* TAB 5: Customer Liner Order vs Buffer Tracker */}
      {tab === 'liner_tracker' && (
        <ErpTableCard
          pagination={linerPagination}
          itemLabel="liner buffer specs"
          header={
            <div className="p-4 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Customer Liner Order & Safety Buffer Tracker</h3>
                <p className="text-xs text-slate-500">
                  Party-wise Liner Size & Grammage specifications imported from LINER sheet with live Buffer Target updates
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={linerSearch}
                    onChange={(e) => setLinerSearch(e.target.value)}
                    placeholder="Search Party, Code or Liner Size..."
                    className="h-9 w-64 rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <ErpExcelButton
                  compact
                  disabled={filteredLiners.length === 0}
                  onClick={() =>
                    downloadExcelWorkbook({
                      fileName: `JPS_Liner_Tracker_${getExportDateStamp()}.xlsx`,
                      sheets: [
                        {
                          name: 'Liner Specs',
                          title: 'JPS Cloud ERP — Customer Liner Order & Buffer Tracker',
                          subtitle: `Exported: ${getExportDateStamp()} · Total Specs: ${filteredLiners.length}`,
                          headers: ['S/N', 'Party Code', 'Customer', 'Liner Size', 'Weight (Gms)', 'Order Buffer (kg)', 'Notes'],
                          rows: filteredLiners.map((l, i) => [
                            i + 1,
                            l.party?.partyCode || '',
                            l.party?.name || '',
                            l.sizeLabel,
                            Number(l.weightGms || 0),
                            Number(l.orderBufferKg || 0),
                            l.notes || '',
                          ]),
                        },
                      ],
                    })
                  }
                />
              </div>
            </div>
          }
        >
          {loading ? (
            <div className="p-10 text-center text-sm text-slate-400">Loading customer liner specifications...</div>
          ) : (
            <table className="w-full text-sm text-left">
              <thead className={ERP_STICKY_THEAD_CLS}>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-4 font-semibold">Party / Customer</th>
                  <th className="py-2.5 px-4 font-semibold">Liner Size</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Weight (Gms)</th>
                  <th className="py-2.5 px-4 font-semibold">Order / Buffer Target (Kg)</th>
                  <th className="py-2.5 px-4 font-semibold">Schedule / Remarks</th>
                  {canConvert && <th className="py-2.5 px-4 font-semibold text-right">Update</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {linerPagination.pagedItems.length === 0 ? (
                  <tr>
                    <td colSpan={canConvert ? 6 : 5} className="p-8 text-center text-xs text-slate-400">
                      No liner specifications found.
                    </td>
                  </tr>
                ) : (
                  linerPagination.pagedItems.map((l) => {
                    const draft = linerEdits[l.id] ?? { bufferKg: String(Number(l.orderBufferKg)), notes: l.notes ?? '' };
                    const isDirty =
                      Number(draft.bufferKg) !== Number(l.orderBufferKg) || (draft.notes ?? '') !== (l.notes ?? '');
                    return (
                      <tr key={l.id} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4 text-xs">
                          <div className="font-semibold text-slate-900">{l.party.name}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {l.party.partyCode} {l.party.city ? `· ${l.party.city}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs font-semibold text-indigo-700">
                          {l.sizeLabel}
                        </td>
                        <td className="py-2.5 px-4 text-right font-semibold text-slate-800 tabular-nums">
                          {l.weightGms} g
                        </td>
                        <td className="py-2.5 px-4">
                          {canConvert ? (
                            <div className="flex items-center gap-1.5 max-w-[160px]">
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                value={draft.bufferKg}
                                onChange={(e) =>
                                  setLinerEdits((prev) => ({
                                    ...prev,
                                    [l.id]: { ...draft, bufferKg: e.target.value },
                                  }))
                                }
                                className={`${ERP_CONTROL_CLS} !h-8 text-xs text-right tabular-nums`}
                              />
                              <span className="text-[11px] text-slate-400">kg</span>
                            </div>
                          ) : (
                            <span className="font-semibold tabular-nums">{fmtNum(l.orderBufferKg, 2)} kg</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          {canConvert ? (
                            <input
                              type="text"
                              value={draft.notes}
                              onChange={(e) =>
                                setLinerEdits((prev) => ({
                                  ...prev,
                                  [l.id]: { ...draft, notes: e.target.value },
                                }))
                              }
                              placeholder="Dispatch or buffer note..."
                              className={`${ERP_CONTROL_CLS} !h-8 text-xs`}
                            />
                          ) : (
                            <span className="text-xs text-slate-600">{l.notes || '—'}</span>
                          )}
                        </td>
                        {canConvert && (
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              disabled={!isDirty || savingLinerId === l.id}
                              onClick={() => handleSaveLinerBuffer(l)}
                              className={`inline-flex items-center gap-1 h-8 px-3 rounded-lg text-xs font-semibold transition-colors ${
                                isDirty
                                  ? 'bg-purple-600 hover:bg-purple-700 text-white'
                                  : 'bg-slate-100 text-slate-400 cursor-default'
                              }`}
                            >
                              {isDirty ? <Save className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                              {savingLinerId === l.id ? 'Saving...' : isDirty ? 'Save' : 'Saved'}
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </ErpTableCard>
      )}

      {/* Printable A4 Delivery Challan / Packing Slip Modal (Reuses #po-print-modal-* CSS for crisp non-cropping A4 output) */}
      {printChallan && (
        <div
          id="po-print-modal-backdrop"
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-5"
        >
          <div
            id="po-print-modal-card"
            className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-white">
              <span className="text-sm font-bold text-slate-800">
                Delivery Challan & Packing Slip — {printChallan.challanNumber}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                >
                  <Printer className="w-3.5 h-3.5" /> Print / Save PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPrintChallan(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div id="po-print-modal-scroll" className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-100/70">
              <div
                id="po-printable-sheet"
                className="bg-white text-slate-900 text-xs space-y-3 p-4 sm:p-5 border border-slate-200 shadow-xs"
              >
                <div className="border-2 border-black">
                  {/* Consignor Letterhead */}
                  <div className="px-3.5 py-2.5 border-b-2 border-black bg-slate-50 flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5 max-w-lg">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        CONSIGNOR / DISPATCHED FROM
                      </div>
                      <div className="text-base font-extrabold uppercase tracking-tight text-black">
                        {consignorName}
                      </div>
                      {companyProfile?.tradeName && (
                        <div className="text-[11px] font-medium text-slate-700">{companyProfile.tradeName}</div>
                      )}
                      {consignorAddr && <div className="text-[11px] text-slate-700">{consignorAddr}</div>}
                      <div className="text-[11px] text-slate-800 flex flex-wrap gap-x-3">
                        {companyProfile?.gstin && (
                          <span>
                            <strong>GSTIN:</strong> {companyProfile.gstin}
                          </span>
                        )}
                        {companyProfile?.phone && (
                          <span>
                            <strong>Ph:</strong> {companyProfile.phone}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-right space-y-1">
                      <div className="text-base font-extrabold uppercase tracking-wide border-2 border-black px-3 py-1 inline-block bg-white">
                        DELIVERY CHALLAN
                      </div>
                      <div className="text-[10px] font-bold uppercase text-slate-600">
                        FINISHED WOVEN BAGS PACKING SLIP
                      </div>
                    </div>
                  </div>

                  {/* Consignee & Dispatch Transport Info */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 border-b border-black">
                    <div className="p-3 sm:border-r border-black space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        TO — CONSIGNEE / BUYER
                      </div>
                      <div className="text-sm font-bold text-black">
                        {printChallan.customerName}{' '}
                        <span className="text-[10px] font-mono font-normal text-slate-600">
                          ({printChallan.customer?.partyCode})
                        </span>
                      </div>
                      {(printChallan.customerAddress || formatPartyAddr(printChallan.customer)) && (
                        <div className="text-[11px] text-slate-700 leading-snug">
                          {printChallan.customerAddress || formatPartyAddr(printChallan.customer)}
                        </div>
                      )}
                      {(printChallan.customerGstin || printChallan.customer?.gstin) && (
                        <div className="text-[11px]">
                          <strong>GSTIN:</strong>{' '}
                          <span className="font-mono">
                            {printChallan.customerGstin || printChallan.customer?.gstin}
                          </span>
                        </div>
                      )}
                      {printChallan.customer?.contacts?.[0] && (
                        <div className="text-[11px] text-slate-700">
                          <strong>Contact:</strong> {printChallan.customer.contacts[0].name}{' '}
                          {printChallan.customer.contacts[0].phone
                            ? `(${printChallan.customer.contacts[0].phone})`
                            : ''}
                        </div>
                      )}
                    </div>

                    <div className="p-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                      <div>
                        <span className="text-slate-500">CHALLAN NO:</span>{' '}
                        <strong className="font-mono text-black">{printChallan.challanNumber}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">DATE:</span>{' '}
                        <strong>{printChallan.dispatchDate.slice(0, 10)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">VEHICLE NO:</span>{' '}
                        <strong className="font-mono">{printChallan.vehicleNo || '—'}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">LR / GR NO:</span>{' '}
                        <strong>{printChallan.lrNo || '—'}</strong>
                      </div>
                      <div className="col-span-2">
                        <span className="text-slate-500">TRANSPORTER:</span>{' '}
                        <strong>{printChallan.transporterName || 'Self / Ex-Factory'}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">E-WAY BILL:</span>{' '}
                        <strong className="font-mono">{printChallan.ewayBillNo || '—'}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">FREIGHT:</span>{' '}
                        <strong>{printChallan.freightTerms || '—'}</strong>
                      </div>
                    </div>
                  </div>

                  {/* Line Items Table */}
                  <table className="w-full text-[11px] border-collapse">
                    <thead>
                      <tr className="bg-slate-100 border-b border-black text-left">
                        <th className="py-2 px-2.5 border-r border-black w-10">S.No</th>
                        <th className="py-2 px-2.5 border-r border-black">Bale / Lot No</th>
                        <th className="py-2 px-2.5 border-r border-black">Finished Bag Description & SKU</th>
                        <th className="py-2 px-2.5 border-r border-black text-right">Bales</th>
                        <th className="py-2 px-2.5 border-r border-black text-right">Qty (PCS)</th>
                        <th className="py-2 px-2.5 border-r border-black text-right">Net Wt (Kg)</th>
                        <th className="py-2 px-2.5 text-right">Avg Bag (g)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {printChallan.items.map((it) => {
                        const wt = Number(it.netKg);
                        const avgG = it.qtyPcs > 0 && wt > 0 ? (wt * 1000) / it.qtyPcs : 0;
                        return (
                          <tr key={it.id} className="border-b border-slate-300">
                            <td className="py-2 px-2.5 border-r border-black font-semibold">{it.sNo}</td>
                            <td className="py-2 px-2.5 border-r border-black font-mono font-bold">
                              {it.stockUnit.rollNo}
                            </td>
                            <td className="py-2 px-2.5 border-r border-black">
                              <div className="font-semibold text-black">{it.item.displayName}</div>
                              <div className="text-[10px] text-slate-600 font-mono">{it.item.skuCode}</div>
                            </td>
                            <td className="py-2 px-2.5 border-r border-black text-right tabular-nums">
                              {it.qtyBales}
                            </td>
                            <td className="py-2 px-2.5 border-r border-black text-right font-bold tabular-nums">
                              {it.qtyPcs.toLocaleString('en-IN')}
                            </td>
                            <td className="py-2 px-2.5 border-r border-black text-right font-semibold tabular-nums">
                              {fmtNum(wt, 3)}
                            </td>
                            <td className="py-2 px-2.5 text-right tabular-nums">
                              {avgG > 0 ? `${avgG.toFixed(1)} g` : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-50 border-t-2 border-b border-black font-bold text-black">
                        <td colSpan={3} className="py-2 px-2.5 border-r border-black text-right uppercase">
                          Total Dispatch Summary
                        </td>
                        <td className="py-2 px-2.5 border-r border-black text-right tabular-nums">
                          {printChallan.totalBales} Bales
                        </td>
                        <td className="py-2 px-2.5 border-r border-black text-right tabular-nums">
                          {printChallan.totalPcs.toLocaleString('en-IN')} PCS
                        </td>
                        <td className="py-2 px-2.5 border-r border-black text-right tabular-nums">
                          {fmtNum(printChallan.totalNetKg, 3)} Kg
                        </td>
                        <td className="py-2 px-2.5 text-right tabular-nums">
                          {printChallan.totalPcs > 0
                            ? `${((Number(printChallan.totalNetKg) * 1000) / printChallan.totalPcs).toFixed(1)} g`
                            : '—'}
                        </td>
                      </tr>
                    </tfoot>
                  </table>

                  {/* Footer & Signatures */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 text-[11px]">
                    <div className="p-3 border-b sm:border-b-0 sm:border-r border-black space-y-1">
                      <div className="font-bold uppercase text-[10px] text-slate-600">Remarks & Gate Pass</div>
                      <div className="text-slate-700 min-h-[28px]">
                        {printChallan.remarks || 'Goods checked & dispatched in sound condition.'}
                      </div>
                      <div className="pt-3 text-[10px] text-slate-500">
                        Prepared By: {printChallan.dispatchedBy?.name ?? 'Dispatch Desk'}
                      </div>
                    </div>
                    <div className="p-3 border-b sm:border-b-0 sm:border-r border-black flex flex-col justify-between min-h-[72px]">
                      <div className="font-bold uppercase text-[10px] text-slate-600">Receiver / Driver Sign</div>
                      <div className="border-t border-slate-400 pt-1 text-[10px] text-slate-500">
                        Received Bales in Good Condition
                      </div>
                    </div>
                    <div className="p-3 flex flex-col justify-between min-h-[72px]">
                      <div className="font-bold uppercase text-[10px] text-slate-600 text-right">
                        For {consignorName}
                      </div>
                      <div className="border-t border-slate-400 pt-1 text-[10px] text-slate-500 text-right">
                        Authorized Signatory (Dispatch)
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
