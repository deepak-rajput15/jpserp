import React, { useEffect, useState } from 'react';
import {
  DEPARTMENT_LABELS,
  hasPermission,
  type DepartmentCode,
} from '@jps/shared';
import {
  FileText,
  Plus,
  Trash2,
  Send,
  Printer,
  PackageCheck,
  Edit3,
  X,
  Clock,
  Settings,
} from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';
import { formatBuyerAddress, type CompanyProfile } from './CompanySettingsView';
import { UserAvatar } from './erp/UserAvatar';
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
} from './erp/ErpFormKit';
import { ErpPagination, usePagination } from './erp/ErpTableKit';

type PoTab = 'list' | 'create';
type PricingMode = 'LAST_PURCHASE' | 'JPS_DECIDED' | 'BLANK';
type GstType = 'INTRA' | 'INTER';

interface PoItemRow {
  id: string;
  sNo: number;
  itemId: string;
  descriptionOverride: string | null;
  hsnCode: string | null;
  pricingMode: PricingMode;
  unitPrice: string | null;
  gstRate: string;
  priceSourceNote: string | null;
  orderedQty: string;
  uom: string;
  receivedQty: string;
  pendingQty: string;
  tolerance: string | null;
  item: { id: string; skuCode: string; displayName: string };
}

interface PoReceiptRow {
  id: string;
  poItemId: string;
  invoiceDetail: string;
  qtyReceived: string;
  qtyPendingAfter: string;
  receivedDate: string;
  remark: string | null;
  poItem?: { sNo: number; descriptionOverride: string | null; item: { displayName: string } };
  stockUnit?: { rollNo: string } | null;
}

interface PurchaseOrderRow {
  id: string;
  poNumber: string;
  poDate: string;
  expectedDeliveryDate: string | null;
  concernedDepartment: DepartmentCode;
  supplierId: string;
  supplierContactName: string | null;
  supplierPhone: string | null;
  supplierEmail: string | null;
  supplierGstin: string | null;
  supplierAddress: string | null;
  paymentTerms: string | null;
  freightTerms: string | null;
  deliveryAddress: string | null;
  referenceNo: string | null;
  gstType: GstType;
  freightCharges: string;
  termsAndConditions: string | null;
  queryContactName: string | null;
  queryContactPhone: string | null;
  status: 'PENDING_APPROVAL' | 'APPROVED_TO_SEND' | 'RELEASED' | 'PARTIAL_RECEIVED' | 'COMPLETED' | 'CANCELLED';
  amendmentNote: string | null;
  remarks: string | null;
  supplier: {
    id: string;
    name: string;
    partyCode: string;
    email?: string | null;
    address?: string | null;
    city: string | null;
    state?: string | null;
    pincode?: string | null;
    gstin: string | null;
    contacts?: Array<{ name: string; phone: string; email?: string | null; isPrimary?: boolean }>;
  };
  requestedBy: { empCode: string; name: string; tier: string; avatarUrl?: string | null } | null;
  approvedBy: { empCode: string; name: string; avatarUrl?: string | null } | null;
  sentBy: { empCode: string; name: string; avatarUrl?: string | null } | null;
  items: PoItemRow[];
  receipts: PoReceiptRow[];
}

interface ItemOption {
  id: string;
  skuCode: string;
  displayName: string;
  aliases?: string[];
  baseUom: string;
  attributes?: Record<string, unknown>;
  category: { code: string; name: string; group: string };
}

interface SupplierOption {
  id: string;
  name: string;
  partyCode: string;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  gstin: string | null;
  contacts: Array<{ name: string; phone: string; email?: string | null; isPrimary?: boolean }>;
}

function formatPartyAddress(p?: {
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
} | null): string {
  if (!p) return '';
  const base = [p.address, p.city, p.state]
    .filter((x): x is string => Boolean(x && x.trim().length > 0))
    .join(', ');
  if (p.pincode && p.pincode.trim()) {
    return base ? `${base} - ${p.pincode.trim()}` : `PIN: ${p.pincode.trim()}`;
  }
  return base;
}

interface EditablePoLine {
  itemId: string;
  descriptionOverride: string;
  hsnCode: string;
  pricingMode: PricingMode;
  unitPrice: string;
  gstRate: string;
  priceHint: string;
  orderedQty: string;
  uom: string;
  tolerance: string;
}

const STATUS_BADGE: Record<PurchaseOrderRow['status'], { label: string; cls: string }> = {
  PENDING_APPROVAL: { label: 'Pending Admin Approval', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  APPROVED_TO_SEND: { label: 'Approved — Ready to Send', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  RELEASED: { label: 'Released to Vendor', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  PARTIAL_RECEIVED: { label: 'Partial Received', cls: 'bg-purple-50 text-purple-800 border-purple-200' },
  COMPLETED: { label: 'Completed', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-red-50 text-red-700 border-red-200' },
};

const EMPTY_LINE: EditablePoLine = {
  itemId: '',
  descriptionOverride: '',
  hsnCode: '',
  pricingMode: 'LAST_PURCHASE',
  unitPrice: '',
  gstRate: '18',
  priceHint: '',
  orderedQty: '',
  uom: 'NOS',
  tolerance: '',
};

function detectGstType(
  buyerGstin?: string | null,
  buyerState?: string | null,
  supplierGstin?: string | null,
  supplierState?: string | null
): GstType {
  const bCode = buyerGstin?.trim().slice(0, 2);
  const sCode = supplierGstin?.trim().slice(0, 2);
  if (bCode && sCode && /^\d{2}$/.test(bCode) && /^\d{2}$/.test(sCode)) {
    return bCode === sCode ? 'INTRA' : 'INTER';
  }
  if (buyerState && supplierState) {
    return buyerState.trim().toLowerCase() === supplierState.trim().toLowerCase() ? 'INTRA' : 'INTER';
  }
  return 'INTRA';
}

function formatInr(val: number): string {
  return val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function amountInWordsInr(num: number): string {
  const rounded = Math.round(num);
  if (rounded <= 0) return 'Zero Rupees Only';
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const twoDigits = (n: number) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ' ' + ones[n % 10] : ''}`);
  const threeDigits = (n: number) =>
    n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ' ' + twoDigits(n % 100) : ''}` : twoDigits(n);

  const parts: string[] = [];
  const crore = Math.floor(rounded / 10000000);
  const lakh = Math.floor((rounded % 10000000) / 100000);
  const thousand = Math.floor((rounded % 100000) / 1000);
  const rest = rounded % 1000;
  if (crore) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rest) parts.push(threeDigits(rest));
  return `INR ${parts.join(' ')} Only`;
}

function computePoTotals(
  poLines: Array<{ pricingMode: PricingMode; unitPrice: string | number | null; orderedQty: string | number; gstRate: string | number }>,
  freightCharges: string | number
) {
  let taxableSubtotal = 0;
  let totalGst = 0;
  let hasOpenRate = false;
  for (const l of poLines) {
    if (l.pricingMode === 'BLANK' || l.unitPrice == null || l.unitPrice === '') {
      hasOpenRate = true;
      continue;
    }
    const rate = Number(l.unitPrice) || 0;
    const qty = Number(l.orderedQty) || 0;
    const gstPct = Number(l.gstRate) || 0;
    const taxable = rate * qty;
    taxableSubtotal += taxable;
    totalGst += (taxable * gstPct) / 100;
  }
  const freight = Number(freightCharges) || 0;
  return {
    taxableSubtotal,
    totalGst,
    freight,
    grandTotal: taxableSubtotal + totalGst + freight,
    hasOpenRate,
  };
}

export function PurchaseOrdersView({
  user,
  onOpenCompanySettings,
}: {
  user: SessionUser;
  onOpenCompanySettings?: () => void;
}) {
  const [tab, setTab] = useState<PoTab>('list');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [orders, setOrders] = useState<PurchaseOrderRow[]>([]);
  const [items, setItems] = useState<ItemOption[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Modals
  const [printPo, setPrintPo] = useState<PurchaseOrderRow | null>(null);
  const [amendPo, setAmendPo] = useState<PurchaseOrderRow | null>(null);
  const [amendNote, setAmendNote] = useState('');
  const [amendDeliveryDate, setAmendDeliveryDate] = useState('');
  const [amendPaymentTerms, setAmendPaymentTerms] = useState('');
  const [amendFreightTerms, setAmendFreightTerms] = useState('');
  const [amendGstType, setAmendGstType] = useState<GstType>('INTRA');
  const [amendFreightCharges, setAmendFreightCharges] = useState('0');
  const [amendLines, setAmendLines] = useState<EditablePoLine[]>([]);

  const [receivePo, setReceivePo] = useState<PurchaseOrderRow | null>(null);
  const [grnPoItemId, setGrnPoItemId] = useState('');
  const [grnInvoice, setGrnInvoice] = useState('');
  const [grnQty, setGrnQty] = useState('');
  const [grnGross, setGrnGross] = useState('');
  const [grnCore, setGrnCore] = useState('0');
  const [grnRollNo, setGrnRollNo] = useState('');
  const [grnRemark, setGrnRemark] = useState('');

  // Create Form State
  const [concernedDept, setConcernedDept] = useState<DepartmentCode>(user.departmentCode);
  const [supplierId, setSupplierId] = useState('');
  const [supplierContact, setSupplierContact] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [supplierEmail, setSupplierEmail] = useState('');
  const [supplierGstin, setSupplierGstin] = useState('');
  const [supplierAddress, setSupplierAddress] = useState('');
  const [poNumber, setPoNumber] = useState('');
  const [poDate, setPoDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [freightTerms, setFreightTerms] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [gstType, setGstType] = useState<GstType>('INTRA');
  const [freightCharges, setFreightCharges] = useState('0');
  const [termsAndConditions, setTermsAndConditions] = useState('');
  const [queryContactName, setQueryContactName] = useState(user.name);
  const [queryContactPhone, setQueryContactPhone] = useState(user.phone || '9871541751');
  const [remarks, setRemarks] = useState('');
  const [lines, setLines] = useState<EditablePoLine[]>([{ ...EMPTY_LINE }]);

  const canCreate = hasPermission(user, 'PO_CREATE');
  const canApproveAmend = hasPermission(user, 'PO_APPROVE_AMEND');
  const canSend = hasPermission(user, 'PO_SEND');
  const canReceive = hasPermission(user, 'PO_RECEIVE');
  const canEditCompany = hasPermission(user, 'COMPANY_SETTINGS_EDIT');
  const poPagination = usePagination(orders, 10);

  async function loadOrders() {
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (deptFilter !== 'ALL') qs.set('concernedDepartment', deptFilter);
      const res = await apiFetch<{ purchaseOrders: PurchaseOrderRow[] }>(`/api/v1/purchase-orders?${qs.toString()}`);
      setOrders(res.purchaseOrders);
      poPagination.resetPage();
    } catch (e) {
      setBanner({ type: 'err', text: e instanceof Error ? e.message : 'Failed to load POs' });
    }
  }

  async function loadCatalogs() {
    try {
      const [iRes, pRes, cRes] = await Promise.all([
        apiFetch<{ items: ItemOption[] }>('/api/v1/items?limit=500'),
        apiFetch<{ parties: SupplierOption[] }>('/api/v1/parties?role=VENDOR'),
        apiFetch<{ companyProfile: CompanyProfile }>('/api/v1/company-profile'),
      ]);
      setItems(iRes.items);
      setSuppliers(pRes.parties);
      const cp = cRes.companyProfile;
      setCompanyProfile(cp);
      setPaymentTerms((prev) => prev || cp.defaultPaymentTerms || '');
      setFreightTerms((prev) => prev || cp.defaultFreightTerms || '');
      setDeliveryAddress((prev) => prev || cp.shipToAddress || formatBuyerAddress(cp));
      setTermsAndConditions((prev) => prev || cp.defaultPoTerms || '');
    } catch {
      // handled on submit
    }
  }

  useEffect(() => {
    loadOrders();
  }, [statusFilter, deptFilter]);

  useEffect(() => {
    loadCatalogs();
  }, []);

  async function fetchLineRateHint(itemId: string, suppId: string, mode: PricingMode): Promise<{ price: string; hint: string }> {
    if (mode === 'BLANK') return { price: '', hint: '' };
    if (!itemId || !suppId) return { price: '', hint: 'Pick Supplier & Item' };
    try {
      const r = await apiFetch<{
        lastPurchaseRate: number | null;
        lastPurchaseNote: string;
        jpsDecidedRate: number | null;
        jpsDecidedNote: string;
      }>(`/api/v1/purchase-orders/last-rate?itemId=${itemId}&supplierId=${suppId}`);
      if (mode === 'LAST_PURCHASE') {
        return {
          price: r.lastPurchaseRate != null ? String(r.lastPurchaseRate) : '',
          hint: r.lastPurchaseNote,
        };
      }
      return {
        price: r.jpsDecidedRate != null ? String(r.jpsDecidedRate) : '',
        hint: r.jpsDecidedNote,
      };
    } catch {
      return { price: '', hint: '' };
    }
  }

  async function updateCreateLine(idx: number, patch: Partial<EditablePoLine>, lookupSupplierId?: string) {
    const next = [...lines];
    next[idx] = { ...next[idx], ...patch };
    const activeSupp = lookupSupplierId ?? supplierId;
    if (patch.itemId !== undefined || patch.pricingMode !== undefined || lookupSupplierId) {
      const info = await fetchLineRateHint(next[idx].itemId, activeSupp, next[idx].pricingMode);
      next[idx].priceHint = info.hint;
      if (next[idx].pricingMode === 'BLANK') {
        next[idx].unitPrice = '';
      } else if (info.price && (patch.itemId !== undefined || patch.pricingMode === 'LAST_PURCHASE')) {
        next[idx].unitPrice = info.price;
      }
    }
    setLines(next);
  }

  function resetCreateForm() {
    setPoNumber('');
    setExpectedDeliveryDate('');
    setReferenceNo('');
    setSupplierId('');
    setSupplierContact('');
    setSupplierPhone('');
    setSupplierEmail('');
    setSupplierGstin('');
    setSupplierAddress('');
    setGstType('INTRA');
    setFreightCharges('0');
    setPaymentTerms(companyProfile?.defaultPaymentTerms || '');
    setFreightTerms(companyProfile?.defaultFreightTerms || '');
    setDeliveryAddress(companyProfile?.shipToAddress || formatBuyerAddress(companyProfile));
    setTermsAndConditions(companyProfile?.defaultPoTerms || '');
    setRemarks('');
    setLines([{ ...EMPTY_LINE }]);
  }

  async function handleSubmitPo(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ purchaseOrder: PurchaseOrderRow }>('/api/v1/purchase-orders', {
        method: 'POST',
        body: JSON.stringify({
          poNumber,
          poDate,
          expectedDeliveryDate: expectedDeliveryDate || null,
          concernedDepartment: concernedDept,
          supplierId,
          supplierContactName: supplierContact,
          supplierPhone,
          supplierEmail,
          supplierGstin,
          supplierAddress,
          paymentTerms,
          freightTerms,
          deliveryAddress,
          referenceNo,
          gstType,
          freightCharges: Number(freightCharges) || 0,
          termsAndConditions,
          queryContactName,
          queryContactPhone,
          remarks,
          items: lines.map((l) => ({
            itemId: l.itemId,
            descriptionOverride: l.descriptionOverride,
            hsnCode: l.hsnCode,
            pricingMode: l.pricingMode,
            unitPrice:
              l.pricingMode === 'BLANK'
                ? null
                : l.unitPrice
                  ? Number(l.unitPrice)
                  : null,
            gstRate: Number(l.gstRate) || 0,
            orderedQty: Number(l.orderedQty),
            uom: l.uom,
            tolerance: l.tolerance,
          })),
        }),
      });
      setBanner({
        type: 'ok',
        text: `PO ${res.purchaseOrder.poNumber} raised for ${DEPARTMENT_LABELS[res.purchaseOrder.concernedDepartment]} — awaiting Admin approval!`,
      });
      resetCreateForm();
      setTab('list');
      await loadOrders();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create PO' });
    } finally {
      setSubmitting(false);
    }
  }

  function openAmendModal(po: PurchaseOrderRow) {
    setAmendPo(po);
    setAmendNote(po.amendmentNote || '');
    setAmendDeliveryDate(po.expectedDeliveryDate ? po.expectedDeliveryDate.slice(0, 10) : '');
    setAmendPaymentTerms(po.paymentTerms || '');
    setAmendFreightTerms(po.freightTerms || '');
    setAmendGstType(po.gstType || 'INTRA');
    setAmendFreightCharges(String(po.freightCharges ?? 0));
    setAmendLines(
      po.items.map((it) => ({
        itemId: it.itemId,
        descriptionOverride: it.descriptionOverride || '',
        hsnCode: it.hsnCode || '',
        pricingMode: it.pricingMode,
        unitPrice: it.unitPrice != null ? String(it.unitPrice) : '',
        gstRate: it.gstRate != null ? String(Number(it.gstRate)) : '18',
        priceHint: it.priceSourceNote || '',
        orderedQty: String(it.orderedQty),
        uom: it.uom,
        tolerance: it.tolerance || '',
      }))
    );
  }

  async function handleApproveOrAmend(e: React.FormEvent) {
    e.preventDefault();
    if (!amendPo) return;
    setBanner(null);
    try {
      const res = await apiFetch<{ purchaseOrder: PurchaseOrderRow }>(`/api/v1/purchase-orders/${amendPo.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          amendmentNote: amendNote || 'Approved by Admin',
          expectedDeliveryDate: amendDeliveryDate || null,
          paymentTerms: amendPaymentTerms,
          freightTerms: amendFreightTerms,
          gstType: amendGstType,
          freightCharges: Number(amendFreightCharges) || 0,
          items: amendLines.map((l) => ({
            itemId: l.itemId,
            descriptionOverride: l.descriptionOverride,
            hsnCode: l.hsnCode,
            pricingMode: l.pricingMode,
            unitPrice: l.pricingMode === 'BLANK' ? null : l.unitPrice ? Number(l.unitPrice) : null,
            gstRate: Number(l.gstRate) || 0,
            orderedQty: Number(l.orderedQty),
            uom: l.uom,
            tolerance: l.tolerance,
          })),
        }),
      });
      setBanner({
        type: 'ok',
        text: `PO ${res.purchaseOrder.poNumber} approved — Ready to Send to vendor!`,
      });
      setAmendPo(null);
      await loadOrders();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Approve failed' });
    }
  }

  async function handleSendPo(po: PurchaseOrderRow) {
    setBanner(null);
    try {
      const res = await apiFetch<{ purchaseOrder: PurchaseOrderRow }>(`/api/v1/purchase-orders/${po.id}/send`, {
        method: 'POST',
      });
      setBanner({
        type: 'ok',
        text: `PO ${res.purchaseOrder.poNumber} sent & RELEASED to ${po.supplier.name}!`,
      });
      await loadOrders();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Send PO failed' });
    }
  }

  function openReceiveModal(po: PurchaseOrderRow) {
    setReceivePo(po);
    const firstPending = po.items.find((i) => Number(i.pendingQty) > 0) ?? po.items[0];
    setGrnPoItemId(firstPending?.id || '');
    setGrnQty(firstPending ? String(firstPending.pendingQty) : '');
    setGrnInvoice('');
    setGrnGross('');
    setGrnCore('0');
    setGrnRollNo('');
    setGrnRemark('');
  }

  async function handleReceiveGrn(e: React.FormEvent) {
    e.preventDefault();
    if (!receivePo) return;
    setBanner(null);
    try {
      const res = await apiFetch<{ purchaseOrder: PurchaseOrderRow; stockUnit: { rollNo: string } }>(
        `/api/v1/purchase-orders/${receivePo.id}/receive`,
        {
          method: 'POST',
          body: JSON.stringify({
            poItemId: grnPoItemId,
            invoiceDetail: grnInvoice,
            qtyReceived: Number(grnQty),
            grossKg: Number(grnGross),
            coreKg: Number(grnCore) || 0,
            rollNo: grnRollNo,
            remark: grnRemark,
          }),
        }
      );
      setBanner({
        type: 'ok',
        text: `Material Received against ${res.purchaseOrder.poNumber}! Store Lot: ${res.stockUnit.rollNo}`,
      });
      setReceivePo(null);
      await loadOrders();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Receive GRN failed' });
    }
  }

  const supplierOptions = suppliers.map((s) => {
    const primary = s.contacts?.find((c) => c.isPrimary) || s.contacts?.[0];
    const loc = [s.city, s.pincode].filter(Boolean).join(' - ');
    const subParts = [s.partyCode, loc, s.gstin, primary?.phone].filter(Boolean);
    return {
      value: s.id,
      label: s.name,
      sublabel: subParts.join(' • '),
    };
  });
  const selectedSupplier = suppliers.find((s) => s.id === supplierId) || null;

  const itemOptions = items.map((it) => ({
    value: it.id,
    label: it.displayName,
    sublabel: `${it.skuCode} • ${it.category.name}${it.aliases?.length ? ` • Aliases: ${it.aliases.join(', ')}` : ''}`,
  }));

  const createTotals = computePoTotals(lines, freightCharges);

  return (
    <div className={tab === 'list' ? 'h-full min-h-0 flex flex-col gap-4' : 'space-y-5 pb-6'}>
      {/* Fixed Top Bar Switcher */}
      <div className="shrink-0 bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => { setBanner(null); setTab('list'); }}
            className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold transition-colors ${
              tab === 'list' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <FileText className="w-3.5 h-3.5" /> All Purchase Orders ({orders.length})
          </button>
          {canCreate && (
            <button
              onClick={() => { setBanner(null); setTab('create'); }}
              className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'create' ? 'bg-indigo-600 text-white' : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
              }`}
            >
              <Plus className="w-3.5 h-3.5" /> Raise New PO
            </button>
          )}
        </div>

        {tab === 'list' && (
          <div className="flex flex-wrap items-center gap-2">
            <ErpSelect
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="!h-9 !text-xs min-w-[175px]"
            >
              <option value="ALL">All Statuses</option>
              <option value="PENDING_APPROVAL">Pending Admin Approval</option>
              <option value="APPROVED_TO_SEND">Approved — Ready to Send</option>
              <option value="RELEASED">Released</option>
              <option value="PARTIAL_RECEIVED">Partial Received</option>
              <option value="COMPLETED">Completed</option>
            </ErpSelect>
            <ErpSelect
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="!h-9 !text-xs min-w-[190px]"
            >
              <option value="ALL">All Departments</option>
              {Object.entries(DEPARTMENT_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </ErpSelect>
          </div>
        )}
      </div>

      <ErpBanner banner={banner} />

      {/* TAB 1: PO LIST (Fixed Header + Scrollable Cards + Pinned Pagination) */}
      {tab === 'list' && (
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs flex-1 min-h-[240px] flex flex-col overflow-hidden">
          <div className="shrink-0 px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
            <span className="font-bold text-slate-800">Purchase Order Register ({orders.length})</span>
            <span>Admin OK/Amend → Send PO → Store GRN</span>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3 bg-slate-50/40">
            {poPagination.pagedItems.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-400">
                No Purchase Orders matching current filters.
              </div>
            ) : (
              poPagination.pagedItems.map((po) => {
              const badge = STATUS_BADGE[po.status];
              const totalOrd = po.items.reduce((s, i) => s + Number(i.orderedQty), 0);
              const totalPend = po.items.reduce((s, i) => s + Number(i.pendingQty), 0);
              return (
                <div key={po.id} className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 space-y-3">
                  <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-bold font-mono text-indigo-700">{po.poNumber}</span>
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${badge.cls}`}>
                          {badge.label}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[11px] font-medium text-slate-700">
                          Dept: {DEPARTMENT_LABELS[po.concernedDepartment]}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 mt-1 space-y-0.5">
                        <div>
                          Supplier: <strong>{po.supplier.name}</strong>{' '}
                          <span className="font-mono text-[11px] text-slate-500">({po.supplier.partyCode})</span>
                          {(po.supplierGstin || po.supplier.gstin) ? ` • GSTIN: ${po.supplierGstin || po.supplier.gstin}` : ''}
                          {' • '}Date: {po.poDate.slice(0, 10)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {po.supplierContactName ? `Contact: ${po.supplierContactName}` : 'Contact: —'}
                          {(po.supplierPhone || po.supplier.contacts?.[0]?.phone) ? ` (${po.supplierPhone || po.supplier.contacts?.[0]?.phone})` : ''}
                          {(po.supplierEmail || po.supplier.email) ? ` • ${po.supplierEmail || po.supplier.email}` : ''}
                          {(po.supplierAddress || formatPartyAddress(po.supplier)) ? ` • ${po.supplierAddress || formatPartyAddress(po.supplier)}` : ''}
                        </div>
                      </div>
                      {po.amendmentNote && (
                        <div className="text-xs text-sky-700 mt-1 bg-sky-50 inline-block px-2 py-0.5 rounded">
                          Approval Note: {po.amendmentNote}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap md:flex-nowrap items-center gap-2 shrink-0">
                      {canApproveAmend && (po.status === 'PENDING_APPROVAL' || po.status === 'APPROVED_TO_SEND') && (
                        <button
                          onClick={() => openAmendModal(po)}
                          className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          {po.status === 'PENDING_APPROVAL' ? 'OK / Amend' : 'Amend'}
                        </button>
                      )}

                      {canSend && po.status === 'APPROVED_TO_SEND' && (
                        <button
                          onClick={() => handleSendPo(po)}
                          className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                        >
                          <Send className="w-3.5 h-3.5" /> Send PO
                        </button>
                      )}
                      {po.status === 'PENDING_APPROVAL' && !canApproveAmend && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-500 text-xs whitespace-nowrap shrink-0">
                          <Clock className="w-3.5 h-3.5" /> Awaiting Approval
                        </span>
                      )}

                      {canReceive && (po.status === 'RELEASED' || po.status === 'PARTIAL_RECEIVED') && (
                        <button
                          onClick={() => openReceiveModal(po)}
                          className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                        >
                          <PackageCheck className="w-3.5 h-3.5" /> Receive (GRN)
                        </button>
                      )}

                      <button
                        onClick={() => setPrintPo(po)}
                        className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        <Printer className="w-3.5 h-3.5" /> Print / PDF
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-slate-100 rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-100 text-slate-500">
                          <th className="py-2 px-3">S.No</th>
                          <th className="py-2 px-3">Description</th>
                          <th className="py-2 px-3">HSN</th>
                          <th className="py-2 px-3 text-right">Unit Price</th>
                          <th className="py-2 px-3 text-right">Ordered</th>
                          <th className="py-2 px-3 text-right">GST</th>
                          <th className="py-2 px-3 text-right">Line Total</th>
                          <th className="py-2 px-3 text-right">Recd / Pending</th>
                          <th className="py-2 px-3">Tolerance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {po.items.map((it) => {
                          const taxable = it.pricingMode !== 'BLANK' && it.unitPrice != null
                            ? Number(it.unitPrice) * Number(it.orderedQty)
                            : null;
                          const gstPct = Number(it.gstRate ?? 18);
                          const lineTot = taxable != null ? taxable * (1 + gstPct / 100) : null;
                          return (
                            <tr key={it.id}>
                              <td className="py-2 px-3 font-mono">{it.sNo}</td>
                              <td className="py-2 px-3 font-medium text-slate-800">
                                {it.descriptionOverride || it.item.displayName}
                              </td>
                              <td className="py-2 px-3 font-mono text-slate-500">{it.hsnCode || '—'}</td>
                              <td className="py-2 px-3 text-right font-mono">
                                {it.pricingMode === 'BLANK' ? null : (
                                  <div className="inline-flex items-center justify-end gap-1.5">
                                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-sans font-medium text-slate-600">
                                      {it.pricingMode === 'LAST_PURCHASE' ? 'Last Purchase' : 'JPS Decided'}
                                    </span>
                                    <span className="font-semibold text-slate-900">
                                      {it.unitPrice != null
                                        ? `₹${it.unitPrice}`
                                        : user.effectiveCanViewRates
                                          ? ''
                                          : 'Masked'}
                                    </span>
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right font-mono">{Number(it.orderedQty)} {it.uom}</td>
                              <td className="py-2 px-3 text-right font-mono text-slate-600">{gstPct}%</td>
                              <td className="py-2 px-3 text-right font-mono font-semibold text-slate-800">
                                {it.pricingMode === 'BLANK'
                                  ? null
                                  : lineTot != null && user.effectiveCanViewRates
                                    ? `₹${formatInr(lineTot)}`
                                    : user.effectiveCanViewRates ? '' : 'Masked'}
                              </td>
                              <td className="py-2 px-3 text-right font-mono">
                                <span className="text-emerald-700">{Number(it.receivedQty)}</span> /{' '}
                                <span className={Number(it.pendingQty) > 0 ? 'text-amber-700 font-bold' : 'text-slate-400'}>
                                  {Number(it.pendingQty)}
                                </span>
                              </td>
                              <td className="py-2 px-3 text-slate-500">{it.tolerance || '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1">
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      {po.requestedBy && (
                        <UserAvatar
                          name={po.requestedBy.name}
                          avatarUrl={po.requestedBy.avatarUrl}
                          size="xs"
                        />
                      )}
                      <span>
                        Requested: {po.requestedBy?.name || '—'} • Approved: {po.approvedBy?.name || 'Pending'} • Sent: {po.sentBy?.name || 'Pending'}
                        {po.paymentTerms ? ` • Payment: ${po.paymentTerms}` : ''}
                      </span>
                    </span>
                    <span className="font-mono text-slate-700">
                      Total Ordered: {totalOrd} | Pending: {totalPend}
                      {user.effectiveCanViewRates && (() => {
                        const t = computePoTotals(po.items, po.freightCharges);
                        return t.grandTotal > 0 ? ` | Grand Total: ₹${formatInr(t.grandTotal)}` : '';
                      })()}
                      {` | GRNs: ${po.receipts.length}`}
                    </span>
                  </div>
                </div>
              );
            })
            )}
          </div>
          <ErpPagination pagination={poPagination} itemLabel="purchase orders" />
        </div>
      )}

      {/* TAB 2: UNIFIED PREMIUM RAISE PO FORM */}
      {tab === 'create' && (
        <ErpFormShell
          title="Raise Purchase Order"
          subtitle="Concerned Department submits PO → Admin OK/Amend → Purchase releases PO"
          badge={`Buyer: ${companyProfile?.legalName || 'JPS Packaging Pvt. Ltd.'}`}
          rightAction={
            canEditCompany && onOpenCompanySettings ? (
              <button
                type="button"
                onClick={onOpenCompanySettings}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700"
              >
                <Settings className="w-3.5 h-3.5" /> Edit Buyer Header
              </button>
            ) : undefined
          }
          onSubmit={handleSubmitPo}
        >
          <ErpFormSection
            step={1}
            title="Department, Supplier & Commercial Schedule"
            subtitle="Vendor contact, GSTIN, Address & PIN auto-fetch; GST Type (CGST+SGST vs IGST) detects automatically"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <ErpField label="Concerned Department" required>
                <ErpSelect
                  value={concernedDept}
                  onChange={(e) => setConcernedDept(e.target.value as DepartmentCode)}
                >
                  {Object.entries(DEPARTMENT_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </ErpSelect>
              </ErpField>

              <ErpField
                label="Supplier (Vendor)"
                required
                hint={selectedSupplier ? selectedSupplier.partyCode : undefined}
              >
                <ErpSearchSelect
                  required
                  options={supplierOptions}
                  value={supplierId}
                  placeholder="Search name, code, city, PIN or GST..."
                  onChange={async (sid) => {
                    setSupplierId(sid);
                    const found = suppliers.find((s) => s.id === sid);
                    const primary = found?.contacts?.find((c) => c.isPrimary) || found?.contacts?.[0];
                    setSupplierContact(primary?.name || '');
                    setSupplierPhone(primary?.phone || '');
                    setSupplierEmail(found?.email || primary?.email || '');
                    setSupplierGstin(found?.gstin || '');
                    setSupplierAddress(formatPartyAddress(found));
                    setGstType(
                      detectGstType(
                        companyProfile?.gstin,
                        companyProfile?.state,
                        found?.gstin,
                        found?.state
                      )
                    );
                    for (let i = 0; i < lines.length; i++) {
                      await updateCreateLine(i, {}, sid);
                    }
                  }}
                />
              </ErpField>

              <ErpField label="PO Number" hint="Auto-generated if blank">
                <ErpInput
                  type="text"
                  value={poNumber}
                  onChange={(e) => setPoNumber(e.target.value)}
                  placeholder="e.g. JPS/PO/24-25/015"
                  className="uppercase font-mono"
                />
              </ErpField>

              <ErpField label="PO Date" required>
                <ErpInput
                  type="date"
                  required
                  value={poDate}
                  onChange={(e) => setPoDate(e.target.value)}
                />
              </ErpField>
            </div>

            <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <ErpField label="Expected Delivery Date">
                <ErpInput
                  type="date"
                  value={expectedDeliveryDate}
                  onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                />
              </ErpField>

              <ErpField label="Quotation / PR Ref No.">
                <ErpInput
                  type="text"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder="e.g. QTN-441 / Verbal"
                />
              </ErpField>

              <ErpField label="Payment Terms">
                <ErpInput
                  type="text"
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  placeholder="e.g. 30 Days from GRN"
                />
              </ErpField>

              <ErpField label="Freight / Dispatch Terms">
                <ErpInput
                  type="text"
                  value={freightTerms}
                  onChange={(e) => setFreightTerms(e.target.value)}
                  placeholder="e.g. FOR Factory Gate"
                />
              </ErpField>

              <ErpField label="GST Tax Supply Type" hint="Auto from GSTIN state">
                <ErpSelect
                  value={gstType}
                  onChange={(e) => setGstType(e.target.value as GstType)}
                >
                  <option value="INTRA">Intra-State (CGST + SGST)</option>
                  <option value="INTER">Inter-State (IGST)</option>
                </ErpSelect>
              </ErpField>

              <ErpField label="Ship-To / Factory Delivery Address" className="sm:col-span-2 lg:col-span-3">
                <ErpInput
                  type="text"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="Factory / Store receiving address printed under Ship To"
                />
              </ErpField>
            </div>

            <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <ErpField label="Supplier Contact Person" hint={selectedSupplier ? 'Auto-fetched' : undefined}>
                <ErpInput
                  type="text"
                  value={supplierContact}
                  onChange={(e) => setSupplierContact(e.target.value)}
                  placeholder="e.g. MR VIKRANT GOLA"
                />
              </ErpField>

              <ErpField label="Supplier Contact Number" hint={selectedSupplier ? 'Auto-fetched' : undefined}>
                <ErpInput
                  type="text"
                  value={supplierPhone}
                  onChange={(e) => setSupplierPhone(e.target.value)}
                  placeholder="e.g. +91-9811100001"
                />
              </ErpField>

              <ErpField label="Supplier Email" hint={selectedSupplier ? 'Auto-fetched' : undefined}>
                <ErpInput
                  type="email"
                  value={supplierEmail}
                  onChange={(e) => setSupplierEmail(e.target.value)}
                  placeholder="supplier@domain.com"
                />
              </ErpField>

              <ErpField label="Supplier GSTIN" hint={selectedSupplier ? 'Auto-fetched' : undefined}>
                <ErpInput
                  type="text"
                  value={supplierGstin}
                  onChange={(e) => {
                    setSupplierGstin(e.target.value);
                    setGstType(
                      detectGstType(
                        companyProfile?.gstin,
                        companyProfile?.state,
                        e.target.value,
                        selectedSupplier?.state
                      )
                    );
                  }}
                  placeholder="e.g. 24AABCS1429B1Z5"
                  className="uppercase font-mono"
                />
              </ErpField>

              <ErpField
                label="Supplier Address, City, State & PIN"
                hint={selectedSupplier ? 'Auto-fetched' : undefined}
                className="sm:col-span-2 lg:col-span-2"
              >
                <ErpInput
                  type="text"
                  value={supplierAddress}
                  onChange={(e) => setSupplierAddress(e.target.value)}
                  placeholder="Street / Plot, Industrial Area, City, State - PIN"
                />
              </ErpField>
            </div>
          </ErpFormSection>

          <ErpFormSection
            step={2}
            title="Material Line Items, HSN & Unit Pricing"
            subtitle="Per line choose: Last Purchase, JPS Decided, or Blank"
            rightSlot={
              <div className="flex items-center gap-2.5">
                {user.effectiveCanViewRates && createTotals.grandTotal > 0 && (
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-mono font-bold text-emerald-800">
                    Est. Grand Total: ₹{formatInr(createTotals.grandTotal)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setLines([...lines, { ...EMPTY_LINE }])}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-xs font-semibold text-indigo-700"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Line Item
                </button>
              </div>
            }
          >
            <div className="space-y-3">
              {lines.map((line, idx) => {
                const lineTaxable =
                  line.pricingMode !== 'BLANK' && line.unitPrice && line.orderedQty
                    ? (Number(line.unitPrice) || 0) * (Number(line.orderedQty) || 0)
                    : 0;
                const lineGstAmt = (lineTaxable * (Number(line.gstRate) || 0)) / 100;
                return (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3.5"
                  >
                    <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-bold text-slate-700 font-mono">
                          LINE #{String(idx + 1).padStart(2, '0')}
                        </span>
                        {user.effectiveCanViewRates && lineTaxable > 0 && (
                          <span className="text-[11px] font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                            Taxable: ₹{formatInr(lineTaxable)} + GST ({line.gstRate}%): ₹{formatInr(lineGstAmt)} = ₹{formatInr(lineTaxable + lineGstAmt)}
                          </span>
                        )}
                      </div>
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                          className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remove
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
                      <ErpField label="Master Material" required className="lg:col-span-4">
                        <ErpSearchSelect
                          required
                          options={itemOptions}
                          value={line.itemId}
                          placeholder="Search items by name or SKU..."
                          onChange={(val) => {
                            const found = items.find((it) => it.id === val);
                            const attrHsn = found?.attributes?.hsnCode ? String(found.attributes.hsnCode) : '';
                            const defaultHsn =
                              attrHsn ||
                              (found?.category.code === 'INK'
                                ? '3215.1990'
                                : found?.category.code === 'PLASTIC_GRANULES'
                                  ? '3901'
                                  : '');
                            updateCreateLine(idx, {
                              itemId: val,
                              uom: found?.baseUom || 'NOS',
                              hsnCode: line.hsnCode || defaultHsn,
                            });
                          }}
                        />
                      </ErpField>

                      <ErpField label="PO Print Description" hint="Optional" className="lg:col-span-2">
                        <ErpInput
                          type="text"
                          value={line.descriptionOverride}
                          onChange={(e) => updateCreateLine(idx, { descriptionOverride: e.target.value })}
                          placeholder="Same as master"
                        />
                      </ErpField>

                      <ErpField label="HSN Code" className="lg:col-span-2">
                        <ErpInput
                          type="text"
                          value={line.hsnCode}
                          onChange={(e) => updateCreateLine(idx, { hsnCode: e.target.value })}
                          placeholder="e.g. 3901"
                          className="font-mono"
                        />
                      </ErpField>

                      <ErpField label="Order Qty" required className="lg:col-span-2">
                        <ErpInput
                          type="number"
                          step="0.001"
                          required
                          value={line.orderedQty}
                          onChange={(e) => updateCreateLine(idx, { orderedQty: e.target.value })}
                          placeholder="0.00"
                        />
                      </ErpField>

                      <ErpField label="UOM" required className="lg:col-span-2">
                        <ErpSelect
                          value={line.uom}
                          onChange={(e) => updateCreateLine(idx, { uom: e.target.value })}
                        >
                          {['NOS', 'KG', 'ROLL', 'DRUM', 'REEL', 'BAG', 'MTR', 'PCS'].map((u) => (
                            <option key={u} value={u}>{u}</option>
                          ))}
                        </ErpSelect>
                      </ErpField>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-1 items-end">
                      <ErpField
                        label="Unit Price"
                        hint={line.pricingMode === 'BLANK' ? undefined : line.priceHint || undefined}
                        className="lg:col-span-8"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <div className="sm:col-span-7 grid grid-cols-3 gap-1.5 bg-slate-200/60 p-1 rounded-xl">
                            {(
                              [
                                { id: 'LAST_PURCHASE', label: 'Last Purchase' },
                                { id: 'JPS_DECIDED', label: 'JPS Decided' },
                                { id: 'BLANK', label: 'Blank' },
                              ] as const
                            ).map((pm) => (
                              <button
                                key={pm.id}
                                type="button"
                                onClick={() => updateCreateLine(idx, { pricingMode: pm.id })}
                                className={`h-8 px-2 rounded-lg text-xs font-semibold transition-all ${
                                  line.pricingMode === pm.id
                                    ? 'bg-indigo-600 text-white shadow-xs'
                                    : 'text-slate-600 hover:bg-white/70'
                                }`}
                              >
                                {pm.label}
                              </button>
                            ))}
                          </div>

                          <div className="sm:col-span-5">
                            <ErpInput
                              type="number"
                              step="0.01"
                              unit={line.pricingMode === 'BLANK' ? undefined : 'Rs.'}
                              disabled={
                                line.pricingMode === 'BLANK' ||
                                line.pricingMode === 'LAST_PURCHASE' ||
                                !user.effectiveCanViewRates
                              }
                              value={
                                line.pricingMode === 'BLANK'
                                  ? ''
                                  : !user.effectiveCanViewRates
                                    ? ''
                                    : line.unitPrice
                              }
                              onChange={(e) => updateCreateLine(idx, { unitPrice: e.target.value })}
                              placeholder={
                                line.pricingMode === 'BLANK'
                                  ? ''
                                  : !user.effectiveCanViewRates
                                    ? 'Admin / Auto'
                                    : '0.00'
                              }
                            />
                          </div>
                        </div>
                      </ErpField>

                      <ErpField label="GST %" className="lg:col-span-2">
                        <ErpSelect
                          value={line.gstRate}
                          onChange={(e) => updateCreateLine(idx, { gstRate: e.target.value })}
                        >
                          <option value="0">0%</option>
                          <option value="5">5%</option>
                          <option value="12">12%</option>
                          <option value="18">18%</option>
                          <option value="28">28%</option>
                        </ErpSelect>
                      </ErpField>

                      <ErpField label="Tolerance" className="lg:col-span-2">
                        <ErpInput
                          type="text"
                          value={line.tolerance}
                          onChange={(e) => updateCreateLine(idx, { tolerance: e.target.value })}
                          placeholder="e.g. ±5%"
                        />
                      </ErpField>
                    </div>
                  </div>
                );
              })}
            </div>
          </ErpFormSection>

          <ErpFormSection
            step={3}
            title="Freight, Query Contact & Terms & Conditions"
            subtitle="Commercial footer, contact helpline, and legal terms printed on the official PO PDF"
            tinted
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <ErpField label="Query Contact Name">
                <ErpInput
                  type="text"
                  value={queryContactName}
                  onChange={(e) => setQueryContactName(e.target.value)}
                />
              </ErpField>
              <ErpField label="Query Contact Mobile">
                <ErpInput
                  type="text"
                  value={queryContactPhone}
                  onChange={(e) => setQueryContactPhone(e.target.value)}
                />
              </ErpField>
              <ErpField label="Freight / Forwarding Charges">
                <ErpInput
                  type="number"
                  step="0.01"
                  unit="Rs."
                  disabled={!user.effectiveCanViewRates}
                  value={user.effectiveCanViewRates ? freightCharges : '0'}
                  onChange={(e) => setFreightCharges(e.target.value)}
                />
              </ErpField>
              <ErpField label="Delivery / Internal Remarks">
                <ErpInput
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Urgent / dispatch note..."
                />
              </ErpField>
              <ErpField label="PO Terms & Conditions" className="sm:col-span-2 lg:col-span-4">
                <textarea
                  rows={3}
                  value={termsAndConditions}
                  onChange={(e) => setTermsAndConditions(e.target.value)}
                  className={`${ERP_CONTROL_CLS} !h-auto py-2.5 leading-relaxed`}
                  placeholder="Standard Terms & Conditions for Vendor..."
                />
              </ErpField>
            </div>
          </ErpFormSection>

          <ErpFormFooter
            onReset={resetCreateForm}
            submitLabel="Submit PO for Approval"
            submitting={submitting}
            leftNote="Status starts as Pending Admin Approval"
          />
        </ErpFormShell>
      )}

      {/* MODAL 1: TIER 1 OK / AMEND */}
      {amendPo && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-base font-bold">Review &amp; Approve PO ({amendPo.poNumber})</h3>
                <p className="text-xs text-slate-500">Supplier: {amendPo.supplier.name} • Dept: {DEPARTMENT_LABELS[amendPo.concernedDepartment]}</p>
              </div>
              <button onClick={() => setAmendPo(null)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>

            <form onSubmit={handleApproveOrAmend} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <ErpField label="Delivery Due Date">
                  <ErpInput type="date" value={amendDeliveryDate} onChange={(e) => setAmendDeliveryDate(e.target.value)} className="!h-9 !text-xs" />
                </ErpField>
                <ErpField label="GST Mode">
                  <ErpSelect value={amendGstType} onChange={(e) => setAmendGstType(e.target.value as GstType)} className="!h-9 !text-xs">
                    <option value="INTRA">Intra-State (CGST+SGST)</option>
                    <option value="INTER">Inter-State (IGST)</option>
                  </ErpSelect>
                </ErpField>
                <ErpField label="Payment Terms">
                  <ErpInput type="text" value={amendPaymentTerms} onChange={(e) => setAmendPaymentTerms(e.target.value)} className="!h-9 !text-xs" />
                </ErpField>
                <ErpField label="Freight Charges (Rs.)">
                  <ErpInput type="number" step="0.01" value={amendFreightCharges} onChange={(e) => setAmendFreightCharges(e.target.value)} className="!h-9 !text-xs" />
                </ErpField>
              </div>
              <ErpField label="Freight / Dispatch Terms">
                <ErpInput type="text" value={amendFreightTerms} onChange={(e) => setAmendFreightTerms(e.target.value)} className="!h-9 !text-xs" />
              </ErpField>

              <div className="space-y-2.5">
                {amendLines.map((al, idx) => (
                  <div key={idx} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end text-xs">
                    <div className="sm:col-span-3 font-semibold text-slate-800">
                      {al.descriptionOverride || items.find((i) => i.id === al.itemId)?.displayName || 'Item'}
                    </div>
                    <div className="sm:col-span-1">
                      <span className="text-[11px] font-semibold text-slate-500 block mb-1">HSN</span>
                      <ErpInput
                        type="text"
                        value={al.hsnCode}
                        onChange={(e) => {
                          const next = [...amendLines];
                          next[idx].hsnCode = e.target.value;
                          setAmendLines(next);
                        }}
                        className="!h-9 !text-xs font-mono"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <span className="text-[11px] font-semibold text-slate-500 block mb-1">Unit Price</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        <ErpSelect
                          value={al.pricingMode}
                          onChange={(e) => {
                            const next = [...amendLines];
                            next[idx].pricingMode = e.target.value as PricingMode;
                            if (next[idx].pricingMode === 'BLANK') next[idx].unitPrice = '';
                            setAmendLines(next);
                          }}
                          className="!h-9 !text-xs"
                        >
                          <option value="LAST_PURCHASE">Last Purchase</option>
                          <option value="JPS_DECIDED">JPS Decided</option>
                          <option value="BLANK">Blank</option>
                        </ErpSelect>
                        <ErpInput
                          type="number"
                          step="0.01"
                          disabled={al.pricingMode === 'BLANK'}
                          value={al.pricingMode === 'BLANK' ? '' : al.unitPrice}
                          onChange={(e) => {
                            const next = [...amendLines];
                            next[idx].unitPrice = e.target.value;
                            setAmendLines(next);
                          }}
                          placeholder={al.pricingMode === 'BLANK' ? '' : 'Rate'}
                          className="!h-9 !text-xs"
                        />
                      </div>
                    </div>
                    <div className="sm:col-span-1">
                      <span className="text-[11px] font-semibold text-slate-500 block mb-1">GST%</span>
                      <ErpSelect
                        value={al.gstRate}
                        onChange={(e) => {
                          const next = [...amendLines];
                          next[idx].gstRate = e.target.value;
                          setAmendLines(next);
                        }}
                        className="!h-9 !text-xs"
                      >
                        {['0', '5', '12', '18', '28'].map((g) => (
                          <option key={g} value={g}>{g}%</option>
                        ))}
                      </ErpSelect>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-[11px] font-semibold text-slate-500 block mb-1">Qty ({al.uom})</span>
                      <ErpInput
                        type="number"
                        step="0.001"
                        required
                        value={al.orderedQty}
                        onChange={(e) => {
                          const next = [...amendLines];
                          next[idx].orderedQty = e.target.value;
                          setAmendLines(next);
                        }}
                        className="!h-9 !text-xs"
                      />
                    </div>
                    <div className="sm:col-span-1">
                      <span className="text-[11px] font-semibold text-slate-500 block mb-1">Tol.</span>
                      <ErpInput
                        type="text"
                        value={al.tolerance}
                        onChange={(e) => {
                          const next = [...amendLines];
                          next[idx].tolerance = e.target.value;
                          setAmendLines(next);
                        }}
                        className="!h-9 !text-xs"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <ErpField label="Amendment / Approval Note">
                <ErpInput
                  type="text"
                  value={amendNote}
                  onChange={(e) => setAmendNote(e.target.value)}
                  placeholder="e.g. Approved — ready to dispatch PO to vendor"
                />
              </ErpField>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAmendPo(null)} className="h-9 px-4 rounded-lg border text-xs font-semibold">Cancel</button>
                <button type="submit" className="h-9 px-5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold">
                  Confirm OK / Amend (Enable Send PO)
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: STORE GRN RECEIVE */}
      {receivePo && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-base font-bold">Receive Material (GRN) — {receivePo.poNumber}</h3>
                <p className="text-xs text-slate-500">Updates PO Internal Use table &amp; creates Module 2 Store StockUnit</p>
              </div>
              <button onClick={() => setReceivePo(null)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <form onSubmit={handleReceiveGrn} className="space-y-3">
              <ErpField label="PO Line Item" required>
                <ErpSelect required value={grnPoItemId} onChange={(e) => setGrnPoItemId(e.target.value)}>
                  {receivePo.items.map((it) => (
                    <option key={it.id} value={it.id}>
                      #{it.sNo} {it.descriptionOverride || it.item.displayName} (Pending: {it.pendingQty} {it.uom})
                    </option>
                  ))}
                </ErpSelect>
              </ErpField>
              <ErpField label="Invoice / Challan Detail" required>
                <ErpInput type="text" required value={grnInvoice} onChange={(e) => setGrnInvoice(e.target.value)} placeholder="e.g. INV-8841 / 09-Dec-26" />
              </ErpField>
              <div className="grid grid-cols-3 gap-2.5">
                <ErpField label="Qty Recd" required>
                  <ErpInput type="number" step="0.001" required value={grnQty} onChange={(e) => setGrnQty(e.target.value)} />
                </ErpField>
                <ErpField label="Gross Kg" required>
                  <ErpInput type="number" step="0.001" required value={grnGross} onChange={(e) => setGrnGross(e.target.value)} unit="Kg" />
                </ErpField>
                <ErpField label="Core Kg">
                  <ErpInput type="number" step="0.001" value={grnCore} onChange={(e) => setGrnCore(e.target.value)} unit="Kg" />
                </ErpField>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <ErpField label="Roll / Lot No">
                  <ErpInput type="text" value={grnRollNo} onChange={(e) => setGrnRollNo(e.target.value)} placeholder="Auto if blank" />
                </ErpField>
                <ErpField label="Remark">
                  <ErpInput type="text" value={grnRemark} onChange={(e) => setGrnRemark(e.target.value)} />
                </ErpField>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setReceivePo(null)} className="h-9 px-4 rounded-lg border text-xs font-semibold">Cancel</button>
                <button type="submit" className="h-9 px-5 rounded-lg bg-emerald-600 text-white text-xs font-semibold">Save GRN &amp; Update Stock</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: COMPLETE GST PURCHASE ORDER PDF + REVEX INTERNAL RECEIPT TABLE */}
      {printPo && (() => {
        const buyerName = companyProfile?.legalName || 'JPS Packaging Pvt. Ltd.';
        const buyerTrade = companyProfile?.tradeName;
        const buyerAddr = formatBuyerAddress(companyProfile);
        const shipToAddr = printPo.deliveryAddress || companyProfile?.shipToAddress || buyerAddr;
        const pTotals = computePoTotals(printPo.items, printPo.freightCharges);
        const showMoney = user.effectiveCanViewRates;
        return (
          <div id="po-print-modal-backdrop" className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-5">
            <div id="po-print-modal-card" className="bg-white rounded-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-white">
                <span className="text-sm font-bold text-slate-800">Official Purchase Order (GST Format + Internal GRN Table)</span>
                <div className="flex items-center gap-2">
                  {canEditCompany && onOpenCompanySettings && (
                    <button
                      type="button"
                      onClick={() => {
                        setPrintPo(null);
                        onOpenCompanySettings();
                      }}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                    >
                      <Settings className="w-3.5 h-3.5" /> Edit Company Header
                    </button>
                  )}
                  <button
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print / Save PDF
                  </button>
                  <button onClick={() => setPrintPo(null)} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div id="po-print-modal-scroll" className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-100/70">
                <div id="po-printable-sheet" className="bg-white text-slate-900 text-xs space-y-3 p-4 sm:p-5 border border-slate-200 shadow-xs">
                <div className="border-2 border-black">
                  {/* Top Letterhead Banner (ISSUED BY / BUYER) */}
                  <div className="px-3.5 py-2.5 border-b-2 border-black bg-slate-50 flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5 max-w-xl">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        ISSUED BY (BUYER)
                      </div>
                      <div className="text-base font-extrabold uppercase tracking-tight text-black">
                        {buyerName}
                      </div>
                      {buyerTrade && <div className="text-[11px] font-medium text-slate-700">{buyerTrade}</div>}
                      {buyerAddr && <div className="text-[11px] text-slate-700">{buyerAddr}</div>}
                      <div className="text-[11px] text-slate-800 flex flex-wrap gap-x-3">
                        {companyProfile?.gstin && <span><strong>GSTIN:</strong> {companyProfile.gstin}</span>}
                        {companyProfile?.pan && <span><strong>PAN:</strong> {companyProfile.pan}</span>}
                        {companyProfile?.phone && <span><strong>Ph:</strong> {companyProfile.phone}</span>}
                        {companyProfile?.email && <span><strong>Email:</strong> {companyProfile.email}</span>}
                      </div>
                    </div>
                    <div className="text-right space-y-1">
                      <div className="text-base font-extrabold uppercase tracking-wide border-2 border-black px-3 py-1 inline-block bg-white">
                        PURCHASE ORDER
                      </div>
                      <div className="text-[10px] font-bold uppercase text-slate-600">
                        STATUS: {STATUS_BADGE[printPo.status].label}
                      </div>
                    </div>
                  </div>

                  {/* Row 1: SUPPLIER (TO) | PO META & COMMERCIAL TERMS */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 border-b border-black">
                    <div className="p-3 sm:border-r border-black space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        TO — SUPPLIER / VENDOR
                      </div>
                      <div className="text-sm font-bold text-black">
                        {printPo.supplier.name}{' '}
                        <span className="text-[10px] font-mono font-normal text-slate-600">({printPo.supplier.partyCode})</span>
                      </div>
                      {(printPo.supplierAddress || formatPartyAddress(printPo.supplier)) && (
                        <div className="text-[11px] text-slate-700 leading-snug">
                          {printPo.supplierAddress || formatPartyAddress(printPo.supplier)}
                        </div>
                      )}
                      {(printPo.supplierGstin || printPo.supplier.gstin) && (
                        <div className="text-[11px]">
                          <strong>GSTIN:</strong> <span className="font-mono">{printPo.supplierGstin || printPo.supplier.gstin}</span>
                        </div>
                      )}
                      <div className="text-[11px]">
                        <strong>Contact:</strong> {printPo.supplierContactName || '—'}
                        {(printPo.supplierPhone || printPo.supplier.contacts?.[0]?.phone)
                          ? ` • ${printPo.supplierPhone || printPo.supplier.contacts?.[0]?.phone}`
                          : ''}
                      </div>
                      {(printPo.supplierEmail || printPo.supplier.email) && (
                        <div className="text-[11px] text-blue-700 underline">{printPo.supplierEmail || printPo.supplier.email}</div>
                      )}
                    </div>

                    <div className="p-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] content-start">
                      <div><span className="font-bold">PO NO:</span> <span className="font-mono font-bold">{printPo.poNumber}</span></div>
                      <div><span className="font-bold">PO DATE:</span> {printPo.poDate.slice(0, 10).split('-').reverse().join('.')}</div>
                      <div><span className="font-bold">DEPT:</span> {DEPARTMENT_LABELS[printPo.concernedDepartment]}</div>
                      <div>
                        <span className="font-bold">DELIVERY DUE:</span>{' '}
                        {printPo.expectedDeliveryDate ? printPo.expectedDeliveryDate.slice(0, 10).split('-').reverse().join('.') : 'As Scheduled'}
                      </div>
                      <div><span className="font-bold">REF / QUOTE:</span> {printPo.referenceNo || '—'}</div>
                      <div><span className="font-bold">TAX MODE:</span> {printPo.gstType === 'INTER' ? 'IGST (Inter-State)' : 'CGST + SGST (Intra)'}</div>
                      <div className="col-span-2"><span className="font-bold">PAYMENT TERMS:</span> {printPo.paymentTerms || 'As per agreement'}</div>
                      <div className="col-span-2"><span className="font-bold">FREIGHT TERMS:</span> {printPo.freightTerms || 'As per agreement'}</div>
                    </div>
                  </div>

                  {/* Row 2: BILL TO (BUYER) | SHIP TO (DELIVERY AT FACTORY) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 border-b-2 border-black bg-slate-50/50 text-[11px]">
                    <div className="px-3 py-2 sm:border-r border-black space-y-0.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">BILL TO (BUYER)</div>
                      <div className="font-semibold">{buyerName}</div>
                      <div className="text-slate-700">{buyerAddr || '—'}</div>
                      {companyProfile?.gstin && <div><strong>GSTIN:</strong> {companyProfile.gstin}</div>}
                    </div>
                    <div className="px-3 py-2 space-y-0.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">SHIP TO (DELIVERY DESTINATION)</div>
                      <div className="font-semibold">{companyProfile?.shipToName || buyerName}</div>
                      <div className="text-slate-700">{shipToAddr || '—'}</div>
                      <div><strong>Receiving Contact:</strong> {printPo.queryContactName || 'Store'} {printPo.queryContactPhone ? `(${printPo.queryContactPhone})` : ''}</div>
                    </div>
                  </div>

                  {/* Line Items + HSN + GST Table */}
                  <table className="w-full border-collapse text-[11px]">
                    <thead>
                      <tr className="border-b border-black bg-slate-100 font-bold text-center">
                        <th className="border-r border-black py-1.5 px-1.5 w-10">S.No</th>
                        <th className="border-r border-black py-1.5 px-2 text-left">Material Description</th>
                        <th className="border-r border-black py-1.5 px-1.5 w-16">HSN</th>
                        <th className="border-r border-black py-1.5 px-1.5 w-20">Qty.</th>
                        <th className="border-r border-black py-1.5 px-1.5 w-20">Rate (Rs.)</th>
                        <th className="border-r border-black py-1.5 px-1.5 w-24">Taxable</th>
                        <th className="border-r border-black py-1.5 px-1.5 w-14">GST %</th>
                        <th className="border-r border-black py-1.5 px-1.5 w-24">Total (Rs.)</th>
                        <th className="py-1.5 px-1.5 w-16">Tol.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {printPo.items.map((it) => {
                        const isBlank = it.pricingMode === 'BLANK';
                        const hasRate = !isBlank && it.unitPrice != null && showMoney;
                        const taxable = hasRate ? Number(it.unitPrice) * Number(it.orderedQty) : null;
                        const gstPct = Number(it.gstRate ?? 18);
                        const lineTotal = taxable != null ? taxable * (1 + gstPct / 100) : null;
                        return (
                          <tr key={it.id} className="border-b border-slate-300">
                            <td className="border-r border-black py-1.5 px-1.5 text-center">{it.sNo}</td>
                            <td className="border-r border-black py-1.5 px-2 font-medium">{it.descriptionOverride || it.item.displayName}</td>
                            <td className="border-r border-black py-1.5 px-1.5 text-center font-mono">{it.hsnCode || '—'}</td>
                            <td className="border-r border-black py-1.5 px-1.5 text-center bg-yellow-100/70 font-semibold">
                              {Number(it.orderedQty)} {it.uom}
                            </td>
                            <td className="border-r border-black py-1.5 px-1.5 text-right font-mono">
                              {isBlank
                                ? ''
                                : hasRate
                                  ? formatInr(Number(it.unitPrice))
                                  : it.pricingMode === 'LAST_PURCHASE'
                                    ? 'Last Purchase'
                                    : ''}
                            </td>
                            <td className="border-r border-black py-1.5 px-1.5 text-right font-mono">
                              {taxable != null ? formatInr(taxable) : ''}
                            </td>
                            <td className="border-r border-black py-1.5 px-1.5 text-center font-mono">{gstPct}%</td>
                            <td className="border-r border-black py-1.5 px-1.5 text-right font-mono font-semibold">
                              {lineTotal != null ? formatInr(lineTotal) : ''}
                            </td>
                            <td className="py-1.5 px-1.5 text-center">{it.tolerance || ''}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  {/* Tax Totals & Terms Split Footer */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 border-t-2 border-black text-[11px]">
                    <div className="sm:col-span-7 p-2.5 sm:border-r border-black space-y-1.5">
                      {showMoney && pTotals.grandTotal > 0 && (
                        <div>
                          <span className="font-bold">AMOUNT IN WORDS:</span>{' '}
                          <span className="italic">{amountInWordsInr(pTotals.grandTotal)}</span>
                        </div>
                      )}
                      {printPo.remarks && (
                        <div>
                          <span className="font-bold">REMARKS:</span> {printPo.remarks}
                        </div>
                      )}
                      <div>
                        <div className="font-bold uppercase text-[10px] text-slate-600">Terms &amp; Conditions:</div>
                        <div className="whitespace-pre-line text-[10px] text-slate-700 leading-relaxed">
                          {printPo.termsAndConditions || companyProfile?.defaultPoTerms || '1. Mention PO No. on all Invoices & E-Way Bills.\n2. Supply strictly as per approved PO specifications.'}
                        </div>
                      </div>
                    </div>

                    <div className="sm:col-span-5 divide-y divide-slate-300">
                      <div className="px-3 py-1.5 flex justify-between">
                        <span>Taxable Subtotal</span>
                        <span className="font-mono font-semibold">
                          {showMoney && pTotals.taxableSubtotal > 0
                            ? `₹ ${formatInr(pTotals.taxableSubtotal)}${pTotals.hasOpenRate ? '*' : ''}`
                            : ''}
                        </span>
                      </div>
                      {printPo.gstType === 'INTER' ? (
                        <div className="px-3 py-1.5 flex justify-between">
                          <span>IGST Total</span>
                          <span className="font-mono">
                            {showMoney && pTotals.totalGst > 0 ? `₹ ${formatInr(pTotals.totalGst)}` : ''}
                          </span>
                        </div>
                      ) : (
                        <>
                          <div className="px-3 py-1.5 flex justify-between">
                            <span>CGST</span>
                            <span className="font-mono">
                              {showMoney && pTotals.totalGst > 0 ? `₹ ${formatInr(pTotals.totalGst / 2)}` : ''}
                            </span>
                          </div>
                          <div className="px-3 py-1.5 flex justify-between">
                            <span>SGST</span>
                            <span className="font-mono">
                              {showMoney && pTotals.totalGst > 0 ? `₹ ${formatInr(pTotals.totalGst / 2)}` : ''}
                            </span>
                          </div>
                        </>
                      )}
                      <div className="px-3 py-1.5 flex justify-between">
                        <span>Freight / Forwarding</span>
                        <span className="font-mono">
                          {showMoney && pTotals.freight > 0 ? `₹ ${formatInr(pTotals.freight)}` : ''}
                        </span>
                      </div>
                      <div className="px-3 py-2 flex justify-between bg-slate-100 font-bold text-xs">
                        <span>GRAND TOTAL (INR)</span>
                        <span className="font-mono">
                          {showMoney && pTotals.grandTotal > 0 ? `₹ ${formatInr(pTotals.grandTotal)}` : ''}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Internal Use Receipt Table (Preserved from REVEX Format) */}
                <div className="font-semibold text-xs pl-1">Detail Of Material Received ( Internal Use )</div>
                <div className="border-2 border-black">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-black font-bold text-center">
                        <th className="border-r border-black py-1.5 px-2 w-14">S. No.</th>
                        <th className="border-r border-black py-1.5 px-2">Invoice Detail/Material Description</th>
                        <th className="border-r border-black py-1.5 px-2 w-24">Qty Recd</th>
                        <th className="border-r border-black py-1.5 px-2 w-24">Qty Pending</th>
                        <th className="py-1.5 px-2 w-28">Remark</th>
                      </tr>
                    </thead>
                    <tbody>
                      {printPo.receipts.length === 0 ? (
                        <tr>
                          <td className="border-r border-black h-12"></td>
                          <td className="border-r border-black"></td>
                          <td className="border-r border-black"></td>
                          <td className="border-r border-black"></td>
                          <td></td>
                        </tr>
                      ) : (
                        printPo.receipts.map((rec, i) => (
                          <tr key={rec.id} className="border-b border-slate-300">
                            <td className="border-r border-black py-1.5 px-2 text-center">{i + 1}</td>
                            <td className="border-r border-black py-1.5 px-2">
                              {rec.invoiceDetail} — {rec.poItem?.descriptionOverride || rec.poItem?.item.displayName}
                            </td>
                            <td className="border-r border-black py-1.5 px-2 text-center font-mono">{Number(rec.qtyReceived)}</td>
                            <td className="border-r border-black py-1.5 px-2 text-center font-mono">{Number(rec.qtyPendingAfter)}</td>
                            <td className="py-1.5 px-2">{rec.remark || ''}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                  <div className="border-t-2 border-black px-2 py-1 text-[11px] font-bold">
                    In Case Of Query Please Contact {printPo.queryContactName || 'Store Desk'} {printPo.queryContactPhone ? `M - ${printPo.queryContactPhone}` : ''}
                  </div>
                </div>

                {/* Authorization Signatures Bar */}
                <div className="border border-black grid grid-cols-3 text-center text-[11px]">
                  <div className="p-2.5 border-r border-black space-y-5">
                    <div className="text-[10px] text-slate-500 uppercase font-bold">Prepared / Requested By</div>
                    <div className="font-semibold">{printPo.requestedBy?.name || 'Department User'}</div>
                  </div>
                  <div className="p-2.5 border-r border-black space-y-5">
                    <div className="text-[10px] text-slate-500 uppercase font-bold">Approved By</div>
                    <div className="font-semibold">{printPo.approvedBy?.name || 'Pending Approval'}</div>
                  </div>
                  <div className="p-2.5 space-y-5">
                    <div className="text-[10px] text-slate-500 uppercase font-bold">For {buyerName}</div>
                    <div className="font-semibold">
                      {printPo.sentBy?.name ? `${printPo.sentBy.name} (Released)` : 'Authorised Signatory'}
                    </div>
                  </div>
                </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
