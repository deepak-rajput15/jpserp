import React, { useEffect, useMemo, useState } from 'react';
import {
  CATEGORY_BY_CODE,
  DEPARTMENT_LABELS,
  hasPermission,
  type DepartmentCode,
} from '@jps/shared';
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Plus,
  Search,
  Trash2,
  Send,
  Share2,
  Download,
  Copy,
  Check,
  Printer,
  PackageCheck,
  Edit3,
  X,
  Clock,
  Settings,
  Building2,
  Phone,
  Mail,
  MapPin,
  User,
  MessageCircle,
  ExternalLink,
  Smartphone,
} from 'lucide-react';
import { apiFetch, apiFetchBlob, type SessionUser } from '../lib/api';
import { formatBuyerAddress, type CompanyProfile } from './CompanySettingsView';
import { UserAvatar } from './erp/UserAvatar';
import {
  ErpBanner,
  ErpField,
  ErpFormFooter,
  ErpFormModal,
  ErpFormSection,
  ErpFormShell,
  ErpInput,
  ErpSearchSelect,
  ErpSelect,
  ErpTextarea,
  erpControlClass,
} from './erp/ErpFormKit';
import { ERP_STICKY_THEAD_CLS, ErpExcelButton, ErpTableCard, usePagination } from './erp/ErpTableKit';
import { downloadExcelWorkbook, getExportDateStamp } from '../lib/excelExport';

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

interface GrnLineInput {
  poItemId: string;
  sNo: number;
  label: string;
  masterName: string;
  uom: string;
  orderedQty: number;
  alreadyRecdQty: number;
  pendingQty: number;
  selected: boolean;
  qtyReceived: string;
  grossKg: string;
  coreKg: string;
  rollNo: string;
  remark: string;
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
  suppliedCategories?: string[];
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
  PENDING_APPROVAL: { label: 'Pending Approval', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  APPROVED_TO_SEND: { label: 'Ready to Send', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  RELEASED: { label: 'Released', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  PARTIAL_RECEIVED: { label: 'Partial Recd', cls: 'bg-purple-50 text-purple-800 border-purple-200' },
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
  const [poSearch, setPoSearch] = useState<string>('');
  const [expandedPoIds, setExpandedPoIds] = useState<Record<string, boolean>>({});
  const [orders, setOrders] = useState<PurchaseOrderRow[]>([]);
  const [items, setItems] = useState<ItemOption[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Modals
  const [printPo, setPrintPo] = useState<PurchaseOrderRow | null>(null);
  const [amendPo, setAmendPo] = useState<PurchaseOrderRow | null>(null);
  const [amendError, setAmendError] = useState('');
  const [amendNote, setAmendNote] = useState('');
  const [amendDeliveryDate, setAmendDeliveryDate] = useState('');
  const [amendPaymentTerms, setAmendPaymentTerms] = useState('');
  const [amendFreightTerms, setAmendFreightTerms] = useState('');
  const [amendGstType, setAmendGstType] = useState<GstType>('INTRA');
  const [amendFreightCharges, setAmendFreightCharges] = useState('0');
  const [amendLines, setAmendLines] = useState<EditablePoLine[]>([]);

  const [receivePo, setReceivePo] = useState<PurchaseOrderRow | null>(null);
  const [grnError, setGrnError] = useState('');
  const [grnInvoice, setGrnInvoice] = useState('');
  const [grnDate, setGrnDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [grnRemark, setGrnRemark] = useState('');
  const [grnLines, setGrnLines] = useState<GrnLineInput[]>([]);

  // Release / Email / WhatsApp Share Modal State
  const [sharePo, setSharePo] = useState<PurchaseOrderRow | null>(null);
  const [mailStatus, setMailStatus] = useState<{ smtpConfigured: boolean; fromAddress: string | null } | null>(null);
  const [shareError, setShareError] = useState('');
  const [shareSuccess, setShareSuccess] = useState('');
  const [shareEmailTo, setShareEmailTo] = useState('');
  const [shareEmailCc, setShareEmailCc] = useState('');
  const [shareEmailSubject, setShareEmailSubject] = useState('');
  const [shareEmailMsg, setShareEmailMsg] = useState('');
  const [shareWhatsappPhone, setShareWhatsappPhone] = useState('');
  const [waDownloadPdf, setWaDownloadPdf] = useState(true);
  const [shareBusy, setShareBusy] = useState<'release' | 'email' | 'whatsapp' | 'pdf' | 'native' | 'mailto' | 'gmail' | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  // Create Form State
  const [concernedDept, setConcernedDept] = useState<DepartmentCode>(user.departmentCode);
  const [supplierId, setSupplierId] = useState('');
  const [supplierContact, setSupplierContact] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [supplierEmail, setSupplierEmail] = useState('');
  const [supplierGstin, setSupplierGstin] = useState('');
  const [supplierAddress, setSupplierAddress] = useState('');
  const [showVendorOverride, setShowVendorOverride] = useState(false);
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

  const filteredOrders = useMemo(() => {
    const q = poSearch.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter((po) => {
      if (po.poNumber.toLowerCase().includes(q)) return true;
      if (po.supplier.name.toLowerCase().includes(q)) return true;
      if (po.supplier.partyCode.toLowerCase().includes(q)) return true;
      if ((po.referenceNo || '').toLowerCase().includes(q)) return true;
      return po.items.some(
        (it) =>
          (it.descriptionOverride || it.item.displayName).toLowerCase().includes(q) ||
          it.item.skuCode.toLowerCase().includes(q)
      );
    });
  }, [orders, poSearch]);

  const poPagination = usePagination(filteredOrders, 25);

  const togglePoExpand = (id: string) => {
    setExpandedPoIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const allPagedExpanded =
    poPagination.pagedItems.length > 0 &&
    poPagination.pagedItems.every((po) => Boolean(expandedPoIds[po.id]));

  const toggleExpandAllPaged = () => {
    if (allPagedExpanded) {
      setExpandedPoIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const po of poPagination.pagedItems) next[po.id] = true;
      setExpandedPoIds(next);
    }
  };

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
      apiFetch<{ smtpConfigured: boolean; fromAddress: string | null }>('/api/v1/purchase-orders/mail-status')
        .then(setMailStatus)
        .catch(() => {});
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
    setShowVendorOverride(false);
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
    setAmendError('');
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
    setAmendError('');
    setSubmitting(true);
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
            unitPrice:
              l.pricingMode === 'BLANK'
                ? null
                : l.unitPrice.trim() !== ''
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
        text: `PO ${res.purchaseOrder.poNumber} approved — Ready to Send to vendor!`,
      });
      setAmendPo(null);
      await loadOrders();
    } catch (err) {
      setAmendError(err instanceof Error ? err.message : 'Approve failed');
    } finally {
      setSubmitting(false);
    }
  }

  function formatWhatsAppDigits(raw?: string | null): string {
    const digits = (raw || '').replace(/\D+/g, '');
    if (!digits) return '';
    if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
    if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
    return digits;
  }

  function buildPoShareSummary(po: PurchaseOrderRow): string {
    const showMoney = user.effectiveCanViewRates;
    const buyerName = companyProfile?.legalName || 'JPS Packaging Pvt. Ltd.';
    const totals = computePoTotals(po.items, po.freightCharges);
    const poDateStr = po.poDate.slice(0, 10).split('-').reverse().join('-');
    const dueStr = po.expectedDeliveryDate
      ? po.expectedDeliveryDate.slice(0, 10).split('-').reverse().join('-')
      : 'As Scheduled';

    const itemLines = po.items.map((it) => {
      const desc = it.descriptionOverride || it.item.displayName;
      const qty = `${Number(it.orderedQty)} ${it.uom}`;
      const ratePart =
        showMoney && it.pricingMode !== 'BLANK' && it.unitPrice != null
          ? ` @ Rs. ${formatInr(Number(it.unitPrice))}`
          : '';
      return `${it.sNo}. ${desc} — *${qty}*${ratePart}`;
    });

    return [
      `*PURCHASE ORDER: ${po.poNumber}*`,
      `From: ${buyerName}`,
      `To: ${po.supplier.name} (${po.supplier.partyCode})`,
      `Date: ${poDateStr} | Delivery Due: ${dueStr}`,
      '',
      '*Items:*',
      ...itemLines,
      '',
      showMoney && totals.grandTotal > 0
        ? `*Grand Total (incl. GST):* Rs. ${formatInr(totals.grandTotal)}${totals.hasOpenRate ? ' *' : ''}`
        : null,
      `Payment Terms: ${po.paymentTerms || 'As per agreement'}`,
      `Freight Terms: ${po.freightTerms || 'As per agreement'}`,
      '',
      `Kindly confirm receipt & dispatch schedule. Mention PO *${po.poNumber}* on Invoice/E-Way Bill.`,
      po.queryContactName
        ? `Query: ${po.queryContactName}${po.queryContactPhone ? ` (${po.queryContactPhone})` : ''}`
        : null,
    ]
      .filter((line): line is string => line !== null)
      .join('\n');
  }

  async function downloadPoPdfBlob(po: PurchaseOrderRow) {
    const { blob, filename } = await apiFetchBlob(`/api/v1/purchase-orders/${po.id}/pdf`);
    const resolvedName = filename || `PO-${po.poNumber.replace(/[^A-Za-z0-9_-]+/g, '-')}.pdf`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = resolvedName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { blob, filename: resolvedName };
  }

  function openShareModal(po: PurchaseOrderRow) {
    const buyerName = companyProfile?.legalName || 'JPS Packaging Pvt. Ltd.';
    const defaultEmail =
      po.supplierEmail ||
      po.supplier.email ||
      po.supplier.contacts?.find((c) => c.email)?.email ||
      '';
    const defaultPhone = po.supplierPhone || po.supplier.contacts?.[0]?.phone || '';
    setSharePo(po);
    setShareError('');
    setShareSuccess('');
    setCopiedSummary(false);
    setShareBusy(null);
    setShareEmailTo(defaultEmail);
    setShareEmailCc('');
    setShareEmailSubject(`Purchase Order ${po.poNumber} from ${buyerName}`);
    setShareEmailMsg(
      `Please find attached official Purchase Order ${po.poNumber} for ${po.items.length} item${po.items.length > 1 ? 's' : ''}. Kindly confirm acceptance and delivery schedule.`
    );
    setShareWhatsappPhone(defaultPhone);
    if (!mailStatus) {
      apiFetch<{ smtpConfigured: boolean; fromAddress: string | null }>('/api/v1/purchase-orders/mail-status')
        .then(setMailStatus)
        .catch(() => {});
    }
  }

  async function ensurePoReleased(po: PurchaseOrderRow): Promise<PurchaseOrderRow> {
    if (po.status !== 'APPROVED_TO_SEND') return po;
    const res = await apiFetch<{ purchaseOrder: PurchaseOrderRow }>(`/api/v1/purchase-orders/${po.id}/send`, {
      method: 'POST',
    });
    const merged: PurchaseOrderRow = {
      ...po,
      ...res.purchaseOrder,
      receipts: po.receipts,
    };
    setSharePo(merged);
    setBanner({
      type: 'ok',
      text: `PO ${merged.poNumber} released to ${merged.supplier.name}!`,
    });
    await loadOrders();
    return merged;
  }

  async function handleReleaseOnly() {
    if (!sharePo) return;
    setShareError('');
    setShareSuccess('');
    setShareBusy('release');
    try {
      const updated = await ensurePoReleased(sharePo);
      setShareSuccess(`PO ${updated.poNumber} is now RELEASED. Store GRN is unlocked & ready to share.`);
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Release PO failed');
    } finally {
      setShareBusy(null);
    }
  }

  async function handleSendEmailDirect(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!sharePo) return;
    setShareError('');
    setShareSuccess('');

    const to = shareEmailTo.trim();
    if (!to) {
      setShareError('Please enter Vendor Recipient Email.');
      return;
    }
    const cc = shareEmailCc
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    setShareBusy('email');
    try {
      const res = await apiFetch<{
        ok: boolean;
        messageId: string;
        accepted: string[];
        purchaseOrder: PurchaseOrderRow;
      }>(`/api/v1/purchase-orders/${sharePo.id}/email`, {
        method: 'POST',
        body: JSON.stringify({
          to,
          cc: cc.length > 0 ? cc : undefined,
          subject: shareEmailSubject.trim() || undefined,
          message: shareEmailMsg.trim() || undefined,
          autoRelease: sharePo.status === 'APPROVED_TO_SEND',
        }),
      });
      const merged: PurchaseOrderRow = {
        ...sharePo,
        ...res.purchaseOrder,
        receipts: sharePo.receipts,
      };
      setSharePo(merged);
      setShareSuccess(`Official PO PDF emailed to ${to}${cc.length ? ` (CC: ${cc.join(', ')})` : ''}!`);
      setBanner({
        type: 'ok',
        text: `PO ${merged.poNumber} emailed to ${to} with PDF attached!`,
      });
      await loadOrders();
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Failed to send email');
    } finally {
      setShareBusy(null);
    }
  }

  async function handleDownloadPoPdf(po: PurchaseOrderRow) {
    setShareError('');
    setShareBusy('pdf');
    try {
      const { filename } = await downloadPoPdfBlob(po);
      setShareSuccess(`Downloaded ${filename}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF download failed';
      if (sharePo) setShareError(msg);
      else setBanner({ type: 'err', text: msg });
    } finally {
      setShareBusy(null);
    }
  }

  async function handleShareWhatsApp() {
    if (!sharePo) return;
    setShareError('');
    setShareSuccess('');
    setShareBusy('whatsapp');
    try {
      const activePo = sharePo.status === 'APPROVED_TO_SEND' ? await ensurePoReleased(sharePo) : sharePo;
      if (waDownloadPdf) {
        await downloadPoPdfBlob(activePo);
      }
      const text = buildPoShareSummary(activePo);
      const digits = formatWhatsAppDigits(shareWhatsappPhone);
      const waUrl = digits
        ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
        : `https://wa.me/?text=${encodeURIComponent(text)}`;
      window.open(waUrl, '_blank', 'noopener,noreferrer');
      setShareSuccess(
        waDownloadPdf
          ? 'WhatsApp opened & PO PDF downloaded — drop/attach the downloaded PDF directly in the chat!'
          : 'WhatsApp chat opened with formatted PO details!'
      );
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'WhatsApp share failed');
    } finally {
      setShareBusy(null);
    }
  }

  async function handleNativeShare() {
    if (!sharePo) return;
    setShareError('');
    setShareSuccess('');
    setShareBusy('native');
    try {
      const activePo = sharePo.status === 'APPROVED_TO_SEND' ? await ensurePoReleased(sharePo) : sharePo;
      const { blob, filename } = await downloadPoPdfBlob(activePo);
      const file = new File([blob], filename, { type: 'application/pdf' });
      const text = buildPoShareSummary(activePo).replace(/\*/g, '');
      const nav = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
      };
      if (typeof nav.share === 'function') {
        if (nav.canShare?.({ files: [file] })) {
          await nav.share({
            title: `Purchase Order ${activePo.poNumber}`,
            text,
            files: [file],
          });
          setShareSuccess(`Shared ${filename} cleanly via device share sheet!`);
          return;
        }
        await nav.share({ title: `Purchase Order ${activePo.poNumber}`, text });
        setShareSuccess(`Shared PO summary (${filename} also downloaded for attachment).`);
        return;
      }
      setShareSuccess(`${filename} downloaded — your browser does not support native file share; attach it in WhatsApp or Mail.`);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setShareError(err instanceof Error ? err.message : 'Native share failed');
    } finally {
      setShareBusy(null);
    }
  }

  async function handleExternalMailCompose(mode: 'mailto' | 'gmail') {
    if (!sharePo) return;
    setShareError('');
    setShareSuccess('');
    setShareBusy(mode);
    try {
      const activePo = sharePo.status === 'APPROVED_TO_SEND' ? await ensurePoReleased(sharePo) : sharePo;
      const { filename } = await downloadPoPdfBlob(activePo);
      const plainSummary = `${shareEmailMsg.trim()}\n\n${buildPoShareSummary(activePo).replace(/\*/g, '')}`;
      const to = shareEmailTo.trim();
      const cc = shareEmailCc
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .join(',');
      if (mode === 'gmail') {
        const gmailUrl = new URL('https://mail.google.com/mail/');
        gmailUrl.searchParams.set('view', 'cm');
        gmailUrl.searchParams.set('fs', '1');
        if (to) gmailUrl.searchParams.set('to', to);
        if (cc) gmailUrl.searchParams.set('cc', cc);
        gmailUrl.searchParams.set('su', shareEmailSubject.trim() || `Purchase Order ${activePo.poNumber}`);
        gmailUrl.searchParams.set('body', plainSummary);
        window.open(gmailUrl.toString(), '_blank', 'noopener,noreferrer');
      } else {
        const mailtoUrl = `mailto:${encodeURIComponent(to)}?${[
          cc ? `cc=${encodeURIComponent(cc)}` : null,
          `subject=${encodeURIComponent(shareEmailSubject.trim() || `Purchase Order ${activePo.poNumber}`)}`,
          `body=${encodeURIComponent(plainSummary)}`,
        ]
          .filter(Boolean)
          .join('&')}`;
        window.location.href = mailtoUrl;
      }
      setShareSuccess(`Mail compose opened & ${filename} downloaded — simply attach ${filename} before clicking Send.`);
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Unable to open mail app');
    } finally {
      setShareBusy(null);
    }
  }

  async function handleCopySummary() {
    if (!sharePo) return;
    const text = buildPoShareSummary(sharePo);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      setShareError('Clipboard permission blocked.');
    }
  }

  function openReceiveModal(po: PurchaseOrderRow) {
    const hasPending = po.items.some((i) => Number(i.pendingQty) > 0.0001);
    setReceivePo(po);
    setGrnError('');
    setGrnInvoice('');
    setGrnDate(new Date().toISOString().slice(0, 10));
    setGrnRemark('');
    setGrnLines(
      po.items.map((it, idx) => {
        const ord = Number(it.orderedQty);
        const recd = Number(it.receivedQty);
        const pend = Number(it.pendingQty);
        const shouldSelect = hasPending ? pend > 0.0001 : idx === 0;
        return {
          poItemId: it.id,
          sNo: it.sNo,
          label: it.descriptionOverride || it.item.displayName,
          masterName: it.item.displayName,
          uom: it.uom,
          orderedQty: ord,
          alreadyRecdQty: recd,
          pendingQty: pend,
          selected: shouldSelect,
          qtyReceived: pend > 0.0001 ? String(pend) : '',
          grossKg: '',
          coreKg: '0',
          rollNo: '',
          remark: '',
        };
      })
    );
  }

  function updateGrnLine(idx: number, patch: Partial<GrnLineInput>) {
    setGrnLines((prev) =>
      prev.map((row, rIdx) => {
        if (rIdx !== idx) return row;
        const nextRow = { ...row, ...patch };
        if (patch.selected === true && !nextRow.qtyReceived && nextRow.pendingQty > 0.0001) {
          nextRow.qtyReceived = String(nextRow.pendingQty);
        }
        return nextRow;
      })
    );
  }

  function toggleAllPendingGrn(selectPending: boolean) {
    setGrnLines((prev) =>
      prev.map((row) => {
        const nextSelected = selectPending ? row.pendingQty > 0.0001 : false;
        return {
          ...row,
          selected: nextSelected,
          qtyReceived: nextSelected && !row.qtyReceived && row.pendingQty > 0.0001 ? String(row.pendingQty) : row.qtyReceived,
        };
      })
    );
  }

  async function handleReceiveGrn(e: React.FormEvent) {
    e.preventDefault();
    if (!receivePo) return;
    setBanner(null);
    setGrnError('');

    if (!grnInvoice.trim()) {
      setGrnError('Please enter Invoice / Challan detail.');
      return;
    }

    const chosen = grnLines.filter((l) => l.selected);
    if (chosen.length === 0) {
      setGrnError('Select at least one PO line item to receive.');
      return;
    }

    for (const l of chosen) {
      const qty = Number(l.qtyReceived);
      if (!Number.isFinite(qty) || qty <= 0) {
        setGrnError(`Item #${l.sNo} (${l.label}): Qty Recd must be greater than 0.`);
        return;
      }
      const gross = Number(l.grossKg);
      if (l.grossKg.trim() === '' || !Number.isFinite(gross) || gross <= 0) {
        setGrnError(`Item #${l.sNo} (${l.label}): Please enter Gross Kg (> 0).`);
        return;
      }
      const core = l.coreKg.trim() === '' ? 0 : Number(l.coreKg);
      if (!Number.isFinite(core) || core < 0) {
        setGrnError(`Item #${l.sNo} (${l.label}): Core / Tare Kg cannot be negative.`);
        return;
      }
      if (gross <= core) {
        setGrnError(`Item #${l.sNo} (${l.label}): Gross Kg (${gross} kg) must exceed Core Kg (${core} kg).`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        purchaseOrder: PurchaseOrderRow;
        stockUnits?: Array<{ rollNo: string }>;
        stockUnit?: { rollNo: string };
      }>(`/api/v1/purchase-orders/${receivePo.id}/receive`, {
        method: 'POST',
        body: JSON.stringify({
          receivedDate: grnDate || undefined,
          invoiceDetail: grnInvoice.trim(),
          remark: grnRemark.trim() || undefined,
          items: chosen.map((l) => ({
            poItemId: l.poItemId,
            qtyReceived: Number(l.qtyReceived),
            grossKg: Number(l.grossKg),
            coreKg: l.coreKg.trim() === '' ? 0 : Number(l.coreKg),
            rollNo: l.rollNo.trim() || undefined,
            remark: l.remark.trim() || undefined,
          })),
        }),
      });
      const lots = res.stockUnits?.map((u) => u.rollNo) || (res.stockUnit ? [res.stockUnit.rollNo] : []);
      setBanner({
        type: 'ok',
        text: `GRN saved for ${res.purchaseOrder.poNumber} (${chosen.length} item${chosen.length > 1 ? 's' : ''})! Store Lot${lots.length > 1 ? 's' : ''}: ${lots.join(', ')}`,
      });
      setReceivePo(null);
      await loadOrders();
    } catch (err) {
      setGrnError(err instanceof Error ? err.message : 'Receive GRN failed');
    } finally {
      setSubmitting(false);
    }
  }

  const supplierOptions = suppliers.map((s) => {
    const primary = s.contacts?.find((c) => c.isPrimary) || s.contacts?.[0];
    const loc = [s.city, s.pincode].filter(Boolean).join(' - ');
    const rmNames = (s.suppliedCategories ?? [])
      .map((code) => {
        const c = CATEGORY_BY_CODE.get(code);
        return c ? c.name : code;
      })
      .join(', ');
    const subParts = [s.partyCode, rmNames ? `RM: ${rmNames}` : null, loc, s.gstin, primary?.phone].filter(Boolean);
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
    <div className="h-full min-h-0 flex flex-col gap-2.5">
      {/* Fixed Top Bar Switcher */}
      <div className="shrink-0 bg-white rounded-xl border border-slate-200/90 py-2.5 px-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => { setBanner(null); setTab('list'); }}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'list' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <FileText className="w-3.5 h-3.5" /> All Purchase Orders ({orders.length})
          </button>
          {canCreate && (
            <button
              onClick={() => { setBanner(null); setTab('create'); }}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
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
              uiSize="sm"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              wrapperClassName="min-w-[165px]"
            >
              <option value="ALL">All Statuses</option>
              <option value="PENDING_APPROVAL">Pending Admin Approval</option>
              <option value="APPROVED_TO_SEND">Approved — Ready to Send</option>
              <option value="RELEASED">Released</option>
              <option value="PARTIAL_RECEIVED">Partial Received</option>
              <option value="COMPLETED">Completed</option>
            </ErpSelect>
            <ErpSelect
              uiSize="sm"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              wrapperClassName="min-w-[175px]"
            >
              <option value="ALL">All Departments</option>
              {Object.entries(DEPARTMENT_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </ErpSelect>
            <div className="relative w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={poSearch}
                onChange={(e) => setPoSearch(e.target.value)}
                placeholder="Search PO, Supplier, Item..."
                className={`${erpControlClass('sm')} w-full pl-8 pr-2.5`}
              />
            </div>
          </div>
        )}
      </div>

      <ErpBanner banner={banner} />

      {/* TAB 1: COMPACT PO REGISTER (1 Row / PO + Expandable 10+ Item Drawer + Fixed Headers + Pagination) */}
      {tab === 'list' && (
        <ErpTableCard
          pagination={poPagination}
          itemLabel="purchase orders"
          header={
            <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="font-bold text-slate-800">
                Purchase Order Register ({filteredOrders.length})
              </span>
              <div className="flex items-center gap-2">
                <span className="hidden xl:inline text-[11px] text-slate-500">
                  Admin OK/Amend → Send PO → Store GRN • Click any row to expand line items
                </span>
                <ErpExcelButton
                  compact
                  disabled={filteredOrders.length === 0}
                  onClick={() => {
                    const showRates = user.effectiveCanViewRates;
                    downloadExcelWorkbook({
                      fileName: `JPS_Purchase_Orders_${getExportDateStamp()}.xlsx`,
                      sheets: [
                        {
                          name: 'PO Register',
                          title: 'JPS Cloud ERP — Purchase Order Register',
                          subtitle: `Exported: ${getExportDateStamp()} · Total POs: ${filteredOrders.length}${showRates ? '' : ' · Rates Hidden'}`,
                          headers: [
                            'S/N',
                            'PO Number',
                            'PO Date',
                            'Supplier',
                            'Supplier Code',
                            'Department',
                            'Status',
                            'Line Items',
                            'Ordered Qty',
                            'Received Qty',
                            'Pending Qty',
                            'GRN Count',
                            ...(showRates ? ['Freight (INR)', 'Grand Total (INR)'] : []),
                            'Requested By',
                            'Approved By',
                            'Remarks',
                          ],
                          rows: filteredOrders.map((po, i) => {
                            const ordQty = po.items.reduce((s, it) => s + Number(it.orderedQty || 0), 0);
                            const recQty = po.items.reduce((s, it) => s + Number(it.receivedQty || 0), 0);
                            const pendQty = po.items.reduce((s, it) => s + Number(it.pendingQty || 0), 0);
                            const sub = po.items.reduce(
                              (s, it) => s + (it.unitPrice != null ? Number(it.unitPrice) * Number(it.orderedQty || 0) : 0),
                              0
                            );
                            const gst = po.items.reduce(
                              (s, it) =>
                                s +
                                (it.unitPrice != null
                                  ? (Number(it.unitPrice) * Number(it.orderedQty || 0) * Number(it.gstRate || 0)) / 100
                                  : 0),
                              0
                            );
                            const fr = Number(po.freightCharges || 0);
                            return [
                              i + 1,
                              po.poNumber,
                              po.poDate.slice(0, 10),
                              po.supplier.name,
                              po.supplier.partyCode,
                              DEPARTMENT_LABELS[po.concernedDepartment] || po.concernedDepartment,
                              po.status,
                              po.items.length,
                              Number(ordQty.toFixed(3)),
                              Number(recQty.toFixed(3)),
                              Number(pendQty.toFixed(3)),
                              po.receipts.length,
                              ...(showRates ? [fr, Number((sub + gst + fr).toFixed(2))] : []),
                              po.requestedBy?.name || '',
                              po.approvedBy?.name || '',
                              po.remarks || '',
                            ];
                          }),
                        },
                        {
                          name: 'PO Line Items',
                          title: 'JPS Cloud ERP — Purchase Order Line Items',
                          subtitle: `Exported: ${getExportDateStamp()}`,
                          headers: [
                            'PO Number',
                            'PO Date',
                            'Supplier',
                            'Status',
                            'S.No',
                            'SKU',
                            'Item Description',
                            'HSN',
                            'Ordered Qty',
                            'UOM',
                            'Received Qty',
                            'Pending Qty',
                            ...(showRates ? ['Pricing Mode', 'Unit Price (INR)', 'GST %', 'Line Total (INR)'] : []),
                          ],
                          rows: filteredOrders.flatMap((po) =>
                            po.items.map((it) => {
                              const taxable = it.unitPrice != null ? Number(it.unitPrice) * Number(it.orderedQty || 0) : null;
                              const total =
                                taxable != null ? Number((taxable * (1 + Number(it.gstRate || 0) / 100)).toFixed(2)) : null;
                              return [
                                po.poNumber,
                                po.poDate.slice(0, 10),
                                po.supplier.name,
                                po.status,
                                it.sNo,
                                it.item.skuCode,
                                it.descriptionOverride || it.item.displayName,
                                it.hsnCode || '',
                                Number(it.orderedQty || 0),
                                it.uom,
                                Number(it.receivedQty || 0),
                                Number(it.pendingQty || 0),
                                ...(showRates
                                  ? [
                                      it.pricingMode,
                                      it.unitPrice != null ? Number(it.unitPrice) : null,
                                      Number(it.gstRate || 0),
                                      total,
                                    ]
                                  : []),
                              ];
                            })
                          ),
                        },
                      ],
                    });
                  }}
                />
                {poPagination.pagedItems.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleExpandAllPaged}
                    className="h-7 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                  >
                    {allPagedExpanded ? 'Collapse All Lines' : 'Expand All Lines'}
                  </button>
                )}
              </div>
            </div>
          }
        >
          <table className="w-full min-w-[960px] table-fixed text-left border-collapse text-xs">
            <thead className={ERP_STICKY_THEAD_CLS}>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
                <th className="w-[148px] py-2 px-2 font-semibold truncate">PO &amp; Date</th>
                <th className="py-2 px-2 font-semibold truncate">Supplier &amp; Dept</th>
                <th className="py-2 px-2 font-semibold truncate">Line Items</th>
                <th className="w-[128px] py-2 px-2 pr-3 font-semibold text-right truncate">Qty / GRNs</th>
                {user.effectiveCanViewRates && (
                  <th className="w-[114px] py-2 px-2 pl-3 font-semibold text-right truncate">Grand Total</th>
                )}
                <th className="w-[124px] py-2 px-2 font-semibold truncate">Status &amp; Owner</th>
                <th className="w-[186px] py-2 px-2 font-semibold text-right truncate">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {poPagination.pagedItems.length === 0 ? (
                <tr>
                  <td colSpan={user.effectiveCanViewRates ? 7 : 6} className="py-12 text-center text-sm text-slate-400">
                    No Purchase Orders matching current filters.
                  </td>
                </tr>
              ) : (
                poPagination.pagedItems.map((po) => {
                  const badge = STATUS_BADGE[po.status];
                  const isExpanded = Boolean(expandedPoIds[po.id]);
                  const totalOrd = po.items.reduce((s, i) => s + Number(i.orderedQty), 0);
                  const totalPend = po.items.reduce((s, i) => s + Number(i.pendingQty), 0);
                  const totals = computePoTotals(po.items, po.freightCharges);
                  const firstDesc = po.items[0]
                    ? po.items[0].descriptionOverride || po.items[0].item.displayName
                    : 'No items';
                  const extraCount = po.items.length - 1;
                  const colCount = user.effectiveCanViewRates ? 7 : 6;

                  return (
                    <React.Fragment key={po.id}>
                      <tr
                        onClick={() => togglePoExpand(po.id)}
                        className={`cursor-pointer transition-colors ${
                          isExpanded ? 'bg-indigo-50/40' : 'hover:bg-slate-50/90'
                        }`}
                      >
                        <td className="py-2 px-2 align-middle overflow-hidden">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="p-0.5 rounded hover:bg-slate-200/70 text-slate-500 shrink-0">
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5 text-indigo-600" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="font-mono font-bold text-indigo-700 leading-tight truncate" title={po.poNumber}>
                                {po.poNumber}
                              </div>
                              <div className="text-[10px] text-slate-400 tabular-nums leading-tight truncate">
                                {po.poDate.slice(0, 10)}
                                {po.referenceNo ? ` • ${po.referenceNo}` : ''}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-2 px-2 align-middle overflow-hidden">
                          <div className="font-semibold text-slate-900 truncate" title={`${po.supplier.name} (${po.supplier.partyCode})`}>
                            {po.supplier.name}{' '}
                            <span className="font-mono text-[10px] font-normal text-slate-500">
                              ({po.supplier.partyCode})
                            </span>
                          </div>
                          <div className="flex items-center gap-1 mt-0.5 min-w-0">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-medium text-slate-700 truncate max-w-full">
                              {DEPARTMENT_LABELS[po.concernedDepartment]}
                            </span>
                          </div>
                          {(po.supplierContactName || po.supplierPhone) && (
                            <div className="text-[10px] text-slate-400 truncate mt-0.5">
                              {[po.supplierContactName, po.supplierPhone].filter(Boolean).join(' • ')}
                            </div>
                          )}
                        </td>

                        <td className="py-2 px-2 align-middle overflow-hidden">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold shrink-0">
                              {po.items.length} {po.items.length === 1 ? 'Item' : 'Items'}
                            </span>
                            <span className="text-[11px] text-slate-700 truncate min-w-0" title={firstDesc}>
                              {firstDesc}
                            </span>
                          </div>
                          {extraCount > 0 && (
                            <div className="text-[10px] text-indigo-600 font-medium mt-0.5 truncate">
                              +{extraCount} more · click to view
                            </div>
                          )}
                        </td>

                        <td className="py-2 px-2 pr-3 align-middle text-right font-mono tabular-nums overflow-hidden border-r border-slate-100">
                          <div className="flex items-center justify-end gap-1 font-semibold text-slate-800 whitespace-nowrap">
                            <span>{totalOrd} ord</span>
                            <span className="px-1 py-0 rounded bg-slate-100 text-[9.5px] font-medium text-slate-500">
                              {po.receipts.length} GRN
                            </span>
                          </div>
                          <div className="text-[10px] whitespace-nowrap mt-0.5">
                            {totalPend > 0 ? (
                              <span className="text-amber-700 font-semibold">{totalPend} pend</span>
                            ) : (
                              <span className="text-emerald-700 font-semibold">All Recd</span>
                            )}
                          </div>
                        </td>

                        {user.effectiveCanViewRates && (
                          <td className="py-2 px-2 pl-3 align-middle text-right font-mono font-bold text-slate-900 tabular-nums overflow-hidden">
                            <div className="truncate">
                              {totals.grandTotal > 0 ? `₹${formatInr(totals.grandTotal)}` : '—'}
                            </div>
                            {totals.hasOpenRate && (
                              <div className="text-[10px] font-sans font-normal text-slate-400 truncate">
                                {totals.grandTotal > 0 ? '+ open rate' : 'Open / Blank'}
                              </div>
                            )}
                          </td>
                        )}

                        <td className="py-2 px-2 align-middle overflow-hidden">
                          <span
                            className={`inline-block max-w-full truncate px-2 py-0.5 rounded-full text-[10px] font-semibold border ${badge.cls}`}
                            title={badge.label}
                          >
                            {badge.label}
                          </span>
                          <div className="flex items-center gap-1 mt-1 text-[10px] text-slate-500 min-w-0">
                            {po.requestedBy && (
                              <UserAvatar
                                name={po.requestedBy.name}
                                avatarUrl={po.requestedBy.avatarUrl}
                                size="xs"
                              />
                            )}
                            <span className="truncate min-w-0" title={po.requestedBy?.name || '—'}>
                              {po.requestedBy?.name || '—'}
                            </span>
                          </div>
                        </td>

                        <td
                          className="py-2 px-2 align-middle text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex flex-wrap items-center justify-end gap-1">
                            {canApproveAmend && (po.status === 'PENDING_APPROVAL' || po.status === 'APPROVED_TO_SEND') && (
                              <button
                                onClick={() => openAmendModal(po)}
                                className="inline-flex items-center gap-1 h-6 px-1.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[10.5px] font-semibold cursor-pointer whitespace-nowrap"
                              >
                                <Edit3 className="w-3 h-3" />
                                {po.status === 'PENDING_APPROVAL' ? 'OK / Amend' : 'Amend'}
                              </button>
                            )}

                            {canSend && po.status === 'APPROVED_TO_SEND' && (
                              <button
                                onClick={() => openShareModal(po)}
                                title="Release PO & Send via Email / WhatsApp"
                                className="inline-flex items-center gap-1 h-6 px-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-[10.5px] font-semibold cursor-pointer whitespace-nowrap"
                              >
                                <Send className="w-3 h-3" /> Send PO
                              </button>
                            )}

                            {canSend && (po.status === 'RELEASED' || po.status === 'PARTIAL_RECEIVED' || po.status === 'COMPLETED') && (
                              <button
                                onClick={() => openShareModal(po)}
                                title="Share PO via Email / WhatsApp / PDF"
                                className="inline-flex items-center gap-1 h-6 px-1.5 rounded-md bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-[10.5px] font-semibold cursor-pointer whitespace-nowrap"
                              >
                                <Share2 className="w-3 h-3" /> Share
                              </button>
                            )}

                            {canReceive && (po.status === 'RELEASED' || po.status === 'PARTIAL_RECEIVED') && (
                              <button
                                onClick={() => openReceiveModal(po)}
                                className="inline-flex items-center gap-1 h-6 px-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-semibold cursor-pointer whitespace-nowrap"
                              >
                                <PackageCheck className="w-3 h-3" /> Receive
                              </button>
                            )}

                            <button
                              onClick={() => setPrintPo(po)}
                              title="Print / Download PO PDF"
                              className="inline-flex items-center gap-1 h-6 px-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[10.5px] font-semibold cursor-pointer whitespace-nowrap"
                            >
                              <Printer className="w-3 h-3" /> PDF
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* EXPANDED LINE-ITEMS & SUPPLIER DETAILS DRAWER (SCROLLABLE FOR 10+ ITEMS) */}
                      {isExpanded && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={colCount} className="p-2.5 sm:px-4 sm:py-3">
                            <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden min-w-0 space-y-0">
                              {/* Meta Strip */}
                              <div className="px-3.5 py-2 bg-slate-50/90 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                                <div>
                                  <strong>Supplier:</strong> {po.supplier.name}
                                  {(po.supplierGstin || po.supplier.gstin) ? ` • GSTIN: ${po.supplierGstin || po.supplier.gstin}` : ''}
                                  {(po.supplierEmail || po.supplier.email) ? ` • ${po.supplierEmail || po.supplier.email}` : ''}
                                  {(po.supplierAddress || formatPartyAddress(po.supplier)) ? ` • ${po.supplierAddress || formatPartyAddress(po.supplier)}` : ''}
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <span>
                                    Approved: <strong>{po.approvedBy?.name || 'Pending'}</strong> · Sent: <strong>{po.sentBy?.name || 'Pending'}</strong>
                                  </span>
                                  {po.paymentTerms && (
                                    <span className="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-700">
                                      Payment: {po.paymentTerms}
                                    </span>
                                  )}
                                  {po.amendmentNote && (
                                    <span className="px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-800 font-medium">
                                      Note: {po.amendmentNote}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Scrollable Line Items Table (caps height cleanly even for 20+ items!) */}
                              <div className="max-h-60 overflow-y-auto overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                  <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
                                    <tr>
                                      <th className="py-1.5 px-3">S.No</th>
                                      <th className="py-1.5 px-3">Description</th>
                                      <th className="py-1.5 px-3">HSN</th>
                                      <th className="py-1.5 px-3 text-right">Unit Price</th>
                                      <th className="py-1.5 px-3 text-right">Ordered</th>
                                      <th className="py-1.5 px-3 text-right">GST</th>
                                      <th className="py-1.5 px-3 text-right">Line Total</th>
                                      <th className="py-1.5 px-3 text-right">Recd / Pending</th>
                                      <th className="py-1.5 px-3">Tolerance</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {po.items.map((it) => {
                                      const taxable =
                                        it.pricingMode !== 'BLANK' && it.unitPrice != null
                                          ? Number(it.unitPrice) * Number(it.orderedQty)
                                          : null;
                                      const gstPct = Number(it.gstRate ?? 18);
                                      const lineTot = taxable != null ? taxable * (1 + gstPct / 100) : null;
                                      return (
                                        <tr key={it.id} className="hover:bg-slate-50/80">
                                          <td className="py-1.5 px-3 font-mono">{it.sNo}</td>
                                          <td className="py-1.5 px-3 font-medium text-slate-800">
                                            <div>{it.descriptionOverride || it.item.displayName}</div>
                                            {it.descriptionOverride && it.descriptionOverride !== it.item.displayName && (
                                              <div className="text-[10px] text-slate-500 font-normal mt-0.5">
                                                Master Stock SKU: <span className="font-mono text-indigo-700">{it.item.displayName}</span>
                                              </div>
                                            )}
                                          </td>
                                          <td className="py-1.5 px-3 font-mono text-slate-500">{it.hsnCode || '—'}</td>
                                          <td className="py-1.5 px-3 text-right font-mono">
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
                                          <td className="py-1.5 px-3 text-right font-mono">{Number(it.orderedQty)} {it.uom}</td>
                                          <td className="py-1.5 px-3 text-right font-mono text-slate-600">{gstPct}%</td>
                                          <td className="py-1.5 px-3 text-right font-mono font-semibold text-slate-800">
                                            {it.pricingMode === 'BLANK'
                                              ? null
                                              : lineTot != null && user.effectiveCanViewRates
                                                ? `₹${formatInr(lineTot)}`
                                                : user.effectiveCanViewRates ? '' : 'Masked'}
                                          </td>
                                          <td className="py-1.5 px-3 text-right font-mono">
                                            <span className="text-emerald-700">{Number(it.receivedQty)}</span> /{' '}
                                            <span className={Number(it.pendingQty) > 0 ? 'text-amber-700 font-bold' : 'text-slate-400'}>
                                              {Number(it.pendingQty)}
                                            </span>
                                          </td>
                                          <td className="py-1.5 px-3 text-slate-500">{it.tolerance || '—'}</td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>

                              {po.receipts.length > 0 && (
                                <div className="px-3.5 py-2 bg-emerald-50/50 border-t border-slate-200/80 flex flex-wrap items-center gap-2 text-[11px] text-emerald-900">
                                  <span className="font-semibold">GRNs Received ({po.receipts.length}):</span>
                                  {po.receipts.map((rec) => (
                                    <span key={rec.id} className="px-2 py-0.5 rounded bg-white border border-emerald-200 font-mono text-[10px]">
                                      {rec.poItem ? `#${rec.poItem.sNo} ` : ''}
                                      {rec.invoiceDetail} • Qty {Number(rec.qtyReceived)} {rec.stockUnit?.rollNo ? `(${rec.stockUnit.rollNo})` : ''}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </ErpTableCard>
      )}

      {/* TAB 2: UNIFIED PREMIUM RAISE PO FORM */}
      {tab === 'create' && (
        <div className="flex-1 min-h-0 overflow-y-auto pr-0.5 pb-6">
          <ErpFormShell
            title="Raise Purchase Order"
            subtitle="Concerned Department submits PO → Admin OK/Amend → Purchase releases PO"
            badge={`Buyer: ${companyProfile?.legalName || 'JPS Packaging Pvt. Ltd.'}`}
            icon={<FileText className="w-4 h-4" />}
            rightAction={
              canEditCompany && onOpenCompanySettings ? (
                <button
                  type="button"
                  onClick={onOpenCompanySettings}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer shadow-2xs transition-colors"
                >
                  <Settings className="w-3.5 h-3.5" /> Edit Buyer Header
                </button>
              ) : undefined
            }
            onSubmit={handleSubmitPo}
          >
            <ErpFormSection
              step={1}
              compact
              title="Department, Supplier & Commercial Schedule"
              subtitle="Vendor details & GST Supply Type (CGST+SGST vs IGST) auto-load cleanly when you select a supplier"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
                <ErpField label="Concerned Department" required className="lg:col-span-3">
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
                  className="lg:col-span-5"
                >
                  <ErpSearchSelect
                    required
                    options={supplierOptions}
                    value={supplierId}
                    placeholder="Search supplier by name, code, city, PIN or GST..."
                    onChange={async (sid) => {
                      setSupplierId(sid);
                      setShowVendorOverride(false);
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

                <ErpField label="PO Number" hint="Auto if blank" className="lg:col-span-2">
                  <ErpInput
                    type="text"
                    value={poNumber}
                    onChange={(e) => setPoNumber(e.target.value)}
                    placeholder="e.g. PO-24-25-015"
                    className="uppercase placeholder:normal-case font-mono"
                  />
                </ErpField>

                <ErpField label="PO Date" required className="lg:col-span-2">
                  <ErpInput
                    type="date"
                    required
                    value={poDate}
                    onChange={(e) => setPoDate(e.target.value)}
                  />
                </ErpField>
              </div>

              {/* Verified Vendor Identity Card (replaces 5 flat input rows with clean summary + optional override) */}
              {selectedSupplier ? (
                <div className="rounded-xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/60 via-slate-50/80 to-white px-3.5 py-2.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                        <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                        {selectedSupplier.name}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-indigo-200/80 font-mono text-[11px] font-semibold text-indigo-700">
                        {selectedSupplier.partyCode}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono text-[11px] text-slate-700">
                        GSTIN: {supplierGstin || 'Unregistered'}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-700">
                        {gstType === 'INTRA' ? 'Intra-State (CGST + SGST)' : 'Inter-State (IGST)'}
                      </span>
                      {(selectedSupplier.suppliedCategories?.length ?? 0) > 0 &&
                        selectedSupplier.suppliedCategories!.map((code) => {
                          const cat = CATEGORY_BY_CODE.get(code);
                          return (
                            <span
                              key={code}
                              className="px-2 py-0.5 rounded-full bg-violet-50 border border-violet-200 text-[10px] font-semibold text-violet-700"
                            >
                              {cat ? cat.name : code}
                            </span>
                          );
                        })}
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowVendorOverride((v) => !v)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer transition-colors"
                    >
                      <Edit3 className="w-3 h-3" />
                      {showVendorOverride ? 'Done Editing' : 'Edit Vendor Info'}
                    </button>
                  </div>

                  {!showVendorOverride ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2 text-xs text-slate-600">
                      <div className="lg:col-span-3 flex items-center gap-1.5 min-w-0">
                        <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate" title={supplierContact || 'No contact name'}>
                          {supplierContact || '—'}
                        </span>
                      </div>
                      <div className="lg:col-span-2 flex items-center gap-1.5 min-w-0 font-mono">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{supplierPhone || '—'}</span>
                      </div>
                      <div className="lg:col-span-3 flex items-center gap-1.5 min-w-0">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate" title={supplierEmail || 'No email'}>
                          {supplierEmail || '—'}
                        </span>
                      </div>
                      <div className="lg:col-span-4 flex items-center gap-1.5 min-w-0">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate" title={supplierAddress || 'No address'}>
                          {supplierAddress || '—'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-indigo-200/60 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                      <ErpField label="Contact Person" className="lg:col-span-3">
                        <ErpInput
                          type="text"
                          value={supplierContact}
                          onChange={(e) => setSupplierContact(e.target.value)}
                          placeholder="e.g. MR VIKRANT GOLA"
                          className="!h-9 !text-xs !bg-white"
                        />
                      </ErpField>
                      <ErpField label="Contact Phone" className="lg:col-span-3">
                        <ErpInput
                          type="text"
                          value={supplierPhone}
                          onChange={(e) => setSupplierPhone(e.target.value)}
                          placeholder="98XXXXXXXX"
                          className="!h-9 !text-xs !bg-white font-mono"
                        />
                      </ErpField>
                      <ErpField label="Email" className="lg:col-span-3">
                        <ErpInput
                          type="email"
                          value={supplierEmail}
                          onChange={(e) => setSupplierEmail(e.target.value)}
                          placeholder="supplier@domain.com"
                          className="!h-9 !text-xs !bg-white"
                        />
                      </ErpField>
                      <ErpField label="GSTIN" className="lg:col-span-3">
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
                          placeholder="24AABCS1429B1Z5"
                          className="!h-9 !text-xs uppercase placeholder:normal-case font-mono !bg-white"
                        />
                      </ErpField>
                      <ErpField label="Address & PIN" className="sm:col-span-2 lg:col-span-12">
                        <ErpInput
                          type="text"
                          value={supplierAddress}
                          onChange={(e) => setSupplierAddress(e.target.value)}
                          placeholder="Street / Plot, Industrial Area, City, State - PIN"
                          className="!h-9 !text-xs !bg-white"
                        />
                      </ErpField>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3.5 py-2.5 flex items-center gap-2 text-xs text-slate-500">
                  <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>Select a Vendor above to verify Contact Person, Phone, Email, GSTIN, Address &amp; PIN automatically.</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
                <ErpField label="Expected Delivery Date" className="lg:col-span-3">
                  <ErpInput
                    type="date"
                    value={expectedDeliveryDate}
                    onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                  />
                </ErpField>

                <ErpField label="Quotation / PR Ref No." className="lg:col-span-3">
                  <ErpInput
                    type="text"
                    value={referenceNo}
                    onChange={(e) => setReferenceNo(e.target.value)}
                    placeholder="e.g. QTN-441 / Verbal"
                  />
                </ErpField>

                <ErpField label="Payment Terms" className="lg:col-span-3">
                  <ErpInput
                    type="text"
                    value={paymentTerms}
                    onChange={(e) => setPaymentTerms(e.target.value)}
                    placeholder="e.g. 30 Days from GRN"
                  />
                </ErpField>

                <ErpField label="Freight / Dispatch Terms" className="lg:col-span-3">
                  <ErpInput
                    type="text"
                    value={freightTerms}
                    onChange={(e) => setFreightTerms(e.target.value)}
                    placeholder="e.g. FOR Factory Gate"
                  />
                </ErpField>

                <ErpField label="GST Supply Type" hint="Auto from GSTIN" className="lg:col-span-4">
                  <ErpSelect
                    value={gstType}
                    onChange={(e) => setGstType(e.target.value as GstType)}
                  >
                    <option value="INTRA">Intra-State (CGST + SGST)</option>
                    <option value="INTER">Inter-State (IGST)</option>
                  </ErpSelect>
                </ErpField>

                <ErpField label="Ship-To / Factory Delivery Address" className="lg:col-span-8">
                  <ErpInput
                    type="text"
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="Factory / Store receiving address printed under Ship To"
                  />
                </ErpField>
              </div>
            </ErpFormSection>

            <ErpFormSection
              step={2}
              compact
              title="Material Line Items, HSN & Unit Pricing"
              subtitle="Per line choose: Last Purchase, JPS Decided, or Blank"
              rightSlot={
                <div className="flex items-center gap-2.5">
                  {user.effectiveCanViewRates && createTotals.grandTotal > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-mono font-bold text-emerald-800">
                      Est. Total: ₹{formatInr(createTotals.grandTotal)}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setLines([...lines, { ...EMPTY_LINE }])}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-xs font-semibold text-indigo-700 cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Line Item
                  </button>
                </div>
              }
            >
              <div className="space-y-2.5">
                {lines.map((line, idx) => {
                  const selectedItem = items.find((it) => it.id === line.itemId);
                  const lineTaxable =
                    line.pricingMode !== 'BLANK' && line.unitPrice && line.orderedQty
                      ? (Number(line.unitPrice) || 0) * (Number(line.orderedQty) || 0)
                      : 0;
                  const lineGstAmt = (lineTaxable * (Number(line.gstRate) || 0)) / 100;
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200/90 bg-white shadow-2xs"
                    >
                      <div className="px-3.5 py-2 rounded-t-xl bg-slate-50/95 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200/80 text-[11px] font-bold text-indigo-700 font-mono">
                            LINE #{String(idx + 1).padStart(2, '0')}
                          </span>
                          {selectedItem && (
                            <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[10.5px] font-mono text-slate-600">
                              {selectedItem.skuCode} • {selectedItem.category.name}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2.5">
                          {user.effectiveCanViewRates && lineTaxable > 0 && (
                            <span className="text-[11px] font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                              Taxable ₹{formatInr(lineTaxable)} + GST ({line.gstRate}%) ₹{formatInr(lineGstAmt)} = <strong>₹{formatInr(lineTaxable + lineGstAmt)}</strong>
                            </span>
                          )}
                          {lines.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold text-red-600 hover:bg-red-50 cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Remove
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="p-3 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                          <ErpField label="Master Material" required className="lg:col-span-4">
                            <ErpSearchSelect
                              required
                              options={itemOptions}
                              value={line.itemId}
                              placeholder="Search items by name or SKU..."
                              className="!h-9 !text-xs"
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

                          <ErpField label="PO Print Description" hint="Optional" className="lg:col-span-3">
                            <ErpInput
                              type="text"
                              value={line.descriptionOverride}
                              onChange={(e) => updateCreateLine(idx, { descriptionOverride: e.target.value })}
                              placeholder="Same as master item"
                              className="!h-9 !text-xs"
                            />
                          </ErpField>

                          <ErpField label="HSN Code" className="lg:col-span-2">
                            <ErpInput
                              type="text"
                              value={line.hsnCode}
                              onChange={(e) => updateCreateLine(idx, { hsnCode: e.target.value })}
                              placeholder="e.g. 3901"
                              className="!h-9 !text-xs font-mono"
                            />
                          </ErpField>

                          <ErpField label="Order Qty & UOM" required className="lg:col-span-3">
                            <div className="flex items-center gap-1.5">
                              <div className="flex-1 min-w-0">
                                <ErpInput
                                  type="number"
                                  step="0.001"
                                  required
                                  value={line.orderedQty}
                                  onChange={(e) => updateCreateLine(idx, { orderedQty: e.target.value })}
                                  placeholder="0.00"
                                  className="!h-9 !text-xs font-mono"
                                />
                              </div>
                              <ErpSelect
                                uiSize="sm"
                                wrapperClassName="w-24 shrink-0"
                                className="!h-9"
                                value={line.uom}
                                onChange={(e) => updateCreateLine(idx, { uom: e.target.value })}
                              >
                                {['NOS', 'KG', 'ROLL', 'DRUM', 'REEL', 'BAG', 'MTR', 'PCS'].map((u) => (
                                  <option key={u} value={u}>{u}</option>
                                ))}
                              </ErpSelect>
                            </div>
                          </ErpField>
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-end">
                          <ErpField
                            label="Unit Price"
                            hint={line.pricingMode === 'BLANK' ? undefined : line.priceHint || undefined}
                            className="lg:col-span-8"
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                              <div className="sm:col-span-7 grid grid-cols-3 gap-1 bg-slate-100 border border-slate-200/80 p-0.5 rounded-xl">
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
                                    className={`h-8 px-1.5 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                                      line.pricingMode === pm.id
                                        ? 'bg-indigo-600 text-white shadow-xs'
                                        : 'text-slate-600 hover:bg-white'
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
                                  className="!h-9 !text-xs font-mono"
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
                              className="!h-9 !text-xs"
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
                              className="!h-9 !text-xs"
                            />
                          </ErpField>
                        </div>
                      </div>
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={() => setLines([...lines, { ...EMPTY_LINE }])}
                  className="w-full h-9 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/35 hover:bg-indigo-50/75 text-xs font-semibold text-indigo-700 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Another Line Item
                </button>
              </div>
            </ErpFormSection>

            <ErpFormSection
              step={3}
              compact
              title="Commercial Footer, Terms & Order Summary"
              subtitle="Contact helpline, forwarding charges, PO legal terms & live cost summary"
              tinted
            >
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <div className="lg:col-span-8 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <ErpField label="Query Contact Name">
                      <ErpInput
                        type="text"
                        value={queryContactName}
                        onChange={(e) => setQueryContactName(e.target.value)}
                        className="!h-9 !text-xs"
                      />
                    </ErpField>
                    <ErpField label="Query Contact Mobile">
                      <ErpInput
                        type="text"
                        value={queryContactPhone}
                        onChange={(e) => setQueryContactPhone(e.target.value)}
                        className="!h-9 !text-xs font-mono"
                      />
                    </ErpField>
                    <ErpField label="Freight Charges">
                      <ErpInput
                        type="number"
                        step="0.01"
                        unit="Rs."
                        className="!h-9 !text-xs font-mono"
                        disabled={!user.effectiveCanViewRates}
                        value={user.effectiveCanViewRates ? freightCharges : '0'}
                        onChange={(e) => setFreightCharges(e.target.value)}
                      />
                    </ErpField>
                    <ErpField label="Internal Remarks">
                      <ErpInput
                        type="text"
                        value={remarks}
                        onChange={(e) => setRemarks(e.target.value)}
                        placeholder="Urgent / dispatch note..."
                        className="!h-9 !text-xs"
                      />
                    </ErpField>
                  </div>

                  <ErpField label="PO Terms & Conditions">
                    <ErpTextarea
                      rows={3}
                      value={termsAndConditions}
                      onChange={(e) => setTermsAndConditions(e.target.value)}
                      placeholder="Standard Terms & Conditions for Vendor..."
                      className="!text-xs"
                    />
                  </ErpField>
                </div>

                <div className="lg:col-span-4 rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs space-y-2.5 text-xs">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                    <span className="font-bold text-slate-900">PO Order Summary</span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold">
                      {lines.length} {lines.length === 1 ? 'Line' : 'Lines'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-600">
                    <span>Total Ordered Quantity</span>
                    <span className="font-mono font-semibold text-slate-800">
                      {lines.reduce((s, l) => s + (Number(l.orderedQty) || 0), 0)} units
                    </span>
                  </div>

                  {user.effectiveCanViewRates && (
                    <>
                      <div className="flex items-center justify-between text-slate-600">
                        <span>Taxable Subtotal</span>
                        <span className="font-mono font-medium text-slate-800">₹{formatInr(createTotals.taxableSubtotal)}</span>
                      </div>
                      <div className="flex items-center justify-between text-slate-600">
                        <span>GST ({gstType === 'INTRA' ? 'CGST + SGST' : 'IGST'})</span>
                        <span className="font-mono font-medium text-slate-800">₹{formatInr(createTotals.totalGst)}</span>
                      </div>
                      <div className="flex items-center justify-between text-slate-600">
                        <span>Freight &amp; Forwarding</span>
                        <span className="font-mono font-medium text-slate-800">₹{formatInr(createTotals.freight)}</span>
                      </div>
                      <div className="pt-2.5 border-t border-slate-200 flex items-center justify-between">
                        <span className="font-bold text-slate-900">Est. Grand Total</span>
                        <span className="text-sm font-mono font-bold text-indigo-700">
                          ₹{formatInr(createTotals.grandTotal)}
                        </span>
                      </div>
                      {createTotals.hasOpenRate && (
                        <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200/80 text-[11px] text-amber-800">
                          Includes Blank / Open-rate line item(s)
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </ErpFormSection>

            <ErpFormFooter
              onReset={resetCreateForm}
              submitLabel="Submit PO for Approval"
              submitting={submitting}
              leftNote="Status starts as Pending Admin Approval"
            />
          </ErpFormShell>
        </div>
      )}

      {/* MODAL 1: OWNER / ADMIN OK / AMEND */}
      {amendPo && (
        <ErpFormModal
          title={`Review & Approve PO (${amendPo.poNumber})`}
          badge={DEPARTMENT_LABELS[amendPo.concernedDepartment]}
          subtitle={`Supplier: ${amendPo.supplier.name}`}
          icon={<Edit3 className="w-4 h-4" />}
          maxWidth="4xl"
          error={amendError || null}
          onClose={() => setAmendPo(null)}
          onSubmit={handleApproveOrAmend}
          submitLabel="Confirm OK / Amend (Enable Send PO)"
          submitColor="emerald"
          submitting={submitting}
          footerNote="Approved PO moves to Send stage for Purchase dispatch"
        >
          <ErpFormSection
            step={1}
            title="Delivery, GST & Payment Terms"
          >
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
          </ErpFormSection>

          <ErpFormSection
            step={2}
            tinted
            title="Verify Line Rates, Quantities & Approval Note"
          >
            <div className="space-y-2.5">
              {amendLines.map((al, idx) => (
                <div key={idx} className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                    <span className="font-bold text-slate-900">
                      #{idx + 1}{' '}
                      {al.descriptionOverride || items.find((i) => i.id === al.itemId)?.displayName || 'Item'}
                    </span>
                    {al.unitPrice.trim() !== '' && al.pricingMode !== 'BLANK' && (
                      <span className="font-mono text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        Line Total (incl. GST): ₹
                        {formatInr(
                          (Number(al.unitPrice) || 0) *
                            (Number(al.orderedQty) || 0) *
                            (1 + (Number(al.gstRate) || 0) / 100)
                        )}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 items-end">
                    <div className="sm:col-span-2">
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
                    <div className="col-span-2 sm:col-span-4">
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="text-[11px] font-semibold text-slate-500">Unit Price</span>
                        <span className="text-[10px] text-slate-400 truncate max-w-[175px]">
                          {al.pricingMode === 'LAST_PURCHASE'
                            ? 'DB auto (use JPS Decided to edit)'
                            : al.pricingMode === 'JPS_DECIDED'
                              ? 'Enter rate'
                              : ''}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <ErpSelect
                          value={al.pricingMode}
                          onChange={async (e) => {
                            const nextMode = e.target.value as PricingMode;
                            const updated = [...amendLines];
                            updated[idx] = {
                              ...updated[idx],
                              pricingMode: nextMode,
                              ...(nextMode === 'BLANK' ? { unitPrice: '', priceHint: '' } : {}),
                            };
                            setAmendLines(updated);
                            if (nextMode !== 'BLANK' && amendPo) {
                              const info = await fetchLineRateHint(updated[idx].itemId, amendPo.supplierId, nextMode);
                              setAmendLines((curr) =>
                                curr.map((row, rIdx) => {
                                  if (rIdx !== idx) return row;
                                  if (nextMode === 'LAST_PURCHASE') {
                                    return { ...row, unitPrice: info.price, priceHint: info.hint };
                                  }
                                  return {
                                    ...row,
                                    unitPrice: row.unitPrice || info.price,
                                    priceHint: info.hint,
                                  };
                                })
                              );
                            }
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
                          disabled={al.pricingMode === 'BLANK' || al.pricingMode === 'LAST_PURCHASE'}
                          value={al.pricingMode === 'BLANK' ? '' : al.unitPrice}
                          onChange={(e) => {
                            const next = [...amendLines];
                            next[idx].unitPrice = e.target.value;
                            setAmendLines(next);
                          }}
                          placeholder={
                            al.pricingMode === 'BLANK'
                              ? ''
                              : al.pricingMode === 'LAST_PURCHASE'
                                ? 'No prior rate'
                                : 'Enter rate'
                          }
                          className="!h-9 !text-xs font-mono"
                        />
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-[11px] font-semibold text-slate-500 block mb-1">GST %</span>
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
                        className="!h-9 !text-xs font-mono"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-[11px] font-semibold text-slate-500 block mb-1">Tolerance</span>
                      <ErpInput
                        type="text"
                        value={al.tolerance}
                        onChange={(e) => {
                          const next = [...amendLines];
                          next[idx].tolerance = e.target.value;
                          setAmendLines(next);
                        }}
                        placeholder="e.g. ±5%"
                        className="!h-9 !text-xs"
                      />
                    </div>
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
          </ErpFormSection>
        </ErpFormModal>
      )}

      {/* MODAL 2: STORE GRN RECEIVE (BATCH MULTI-ITEM) */}
      {receivePo && (() => {
        const selectedLines = grnLines.filter((l) => l.selected);
        const totalQty = selectedLines.reduce((s, l) => s + (Number(l.qtyReceived) || 0), 0);
        const totalGross = selectedLines.reduce((s, l) => s + (Number(l.grossKg) || 0), 0);
        const totalCore = selectedLines.reduce((s, l) => s + (Number(l.coreKg) || 0), 0);
        const totalNet = Number((totalGross - totalCore).toFixed(3));
        const pendingCount = grnLines.filter((l) => l.pendingQty > 0.0001).length;

        return (
          <ErpFormModal
            title={`Receive Material (GRN) — ${receivePo.poNumber}`}
            subtitle={`Supplier: ${receivePo.supplier.name} • Enter receipt & weights for multiple PO items together`}
            badge={`${selectedLines.length} / ${grnLines.length} Items`}
            icon={<PackageCheck className="w-4 h-4" />}
            maxWidth="4xl"
            error={grnError}
            submitting={submitting}
            onClose={() => setReceivePo(null)}
            onSubmit={handleReceiveGrn}
            submitLabel={selectedLines.length > 1 ? `Save GRN (${selectedLines.length} Items)` : 'Save GRN & Update Stock'}
            submitColor="emerald"
            footerNote="All selected items update PO receipts & create live Store StockUnits atomically"
          >
            <ErpFormSection step={1} title="Invoice / Challan & Receipt Header">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-5">
                  <ErpField label="Invoice / Challan Detail" required>
                    <ErpInput
                      type="text"
                      required
                      value={grnInvoice}
                      onChange={(e) => setGrnInvoice(e.target.value)}
                      placeholder="e.g. INV-8841 / 12-Dec-26"
                    />
                  </ErpField>
                </div>
                <div className="sm:col-span-3">
                  <ErpField label="Receipt Date">
                    <ErpInput
                      type="date"
                      value={grnDate}
                      onChange={(e) => setGrnDate(e.target.value)}
                    />
                  </ErpField>
                </div>
                <div className="sm:col-span-4">
                  <ErpField label="Common GRN Remark">
                    <ErpInput
                      type="text"
                      value={grnRemark}
                      onChange={(e) => setGrnRemark(e.target.value)}
                      placeholder="Optional note (default for items)"
                    />
                  </ErpField>
                </div>
              </div>
            </ErpFormSection>

            <ErpFormSection step={2} title="PO Line Items to Receive (Weight & Qty per Item)">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold">
                    Selected: {selectedLines.length} of {grnLines.length}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-mono">
                    Qty: {Number(totalQty.toFixed(3))}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-mono">
                    Gross: {Number(totalGross.toFixed(3))} kg
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-mono">
                    Core: {Number(totalCore.toFixed(3))} kg
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-lg font-mono font-bold ${
                      totalNet > 0
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    Total Net Added: {totalNet > 0 ? `${totalNet} kg` : '0 kg'}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {pendingCount > 0 && (
                    <button
                      type="button"
                      onClick={() => toggleAllPendingGrn(true)}
                      className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-semibold text-emerald-700 transition-colors cursor-pointer"
                    >
                      Select All Pending ({pendingCount})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => toggleAllPendingGrn(false)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-600 transition-colors cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {grnLines.map((gl, idx) => {
                  const g = Number(gl.grossKg) || 0;
                  const c = Number(gl.coreKg) || 0;
                  const net = Number((g - c).toFixed(3));
                  const hasGross = gl.grossKg.trim() !== '';
                  const invalid = gl.selected && hasGross && net <= 0;

                  return (
                    <div
                      key={gl.poItemId}
                      className={`rounded-xl border p-3 transition-all ${
                        gl.selected
                          ? invalid
                            ? 'border-red-300 bg-red-50/30 shadow-2xs'
                            : 'border-emerald-300/80 bg-emerald-50/25 shadow-2xs'
                          : 'border-slate-200 bg-slate-50/60 opacity-75 hover:opacity-100'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-0">
                          <input
                            type="checkbox"
                            checked={gl.selected}
                            onChange={(e) => updateGrnLine(idx, { selected: e.target.checked })}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-700 font-mono text-[10px] font-bold">
                                #{gl.sNo}
                              </span>
                              <span className="text-xs font-bold text-slate-900 break-words">
                                {gl.label}
                              </span>
                              {gl.label !== gl.masterName && (
                                <span className="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200/70 text-[10px] font-medium text-indigo-700">
                                  Master: {gl.masterName}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-2 font-mono">
                              <span>Ord: {gl.orderedQty} {gl.uom}</span>
                              <span>• Recd: {gl.alreadyRecdQty}</span>
                              <span className={gl.pendingQty > 0.0001 ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                                • Pend: {gl.pendingQty} {gl.uom}
                              </span>
                            </div>
                          </div>
                        </label>

                        <div className="shrink-0">
                          {!gl.selected ? (
                            <span className="px-2 py-0.5 rounded-full bg-slate-200/80 text-slate-600 text-[10px] font-semibold">
                              {gl.pendingQty <= 0.0001 ? 'Completed' : 'Not Selected'}
                            </span>
                          ) : !hasGross ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-[10px] font-semibold">
                              Enter Gross Kg
                            </span>
                          ) : invalid ? (
                            <span className="px-2 py-0.5 rounded-full bg-red-100 border border-red-200 text-red-700 text-[10px] font-mono font-bold">
                              Gross ({g}) must exceed Core ({c})
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-mono font-bold">
                              Net = {net} kg ({g} − {c})
                            </span>
                          )}
                        </div>
                      </div>

                      {gl.selected && (
                        <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 mt-3 pt-2.5 border-t border-slate-200/80 items-end">
                          <div className="sm:col-span-2">
                            <ErpField label={`Qty (${gl.uom})`} required>
                              <ErpInput
                                type="number"
                                step="0.001"
                                min="0.001"
                                required
                                value={gl.qtyReceived}
                                onChange={(e) => updateGrnLine(idx, { qtyReceived: e.target.value })}
                                className="!h-9 !text-xs font-mono"
                              />
                            </ErpField>
                          </div>
                          <div className="sm:col-span-3">
                            <ErpField label="Gross Kg" required>
                              <ErpInput
                                type="number"
                                step="0.001"
                                min="0.001"
                                required
                                value={gl.grossKg}
                                onChange={(e) => updateGrnLine(idx, { grossKg: e.target.value })}
                                placeholder="Weighed wt"
                                unit="Kg"
                                className="!h-9 !text-xs font-mono"
                              />
                            </ErpField>
                          </div>
                          <div className="sm:col-span-2">
                            <ErpField label="Core / Tare">
                              <ErpInput
                                type="number"
                                step="0.001"
                                min="0"
                                value={gl.coreKg}
                                onChange={(e) => updateGrnLine(idx, { coreKg: e.target.value })}
                                unit="Kg"
                                className="!h-9 !text-xs font-mono"
                              />
                            </ErpField>
                          </div>
                          <div className="sm:col-span-2">
                            <ErpField label="Roll / Lot No">
                              <ErpInput
                                type="text"
                                value={gl.rollNo}
                                onChange={(e) => updateGrnLine(idx, { rollNo: e.target.value })}
                                placeholder="Auto if blank"
                                className="!h-9 !text-xs font-mono"
                              />
                            </ErpField>
                          </div>
                          <div className="col-span-2 sm:col-span-3">
                            <ErpField label="Item Remark">
                              <ErpInput
                                type="text"
                                value={gl.remark}
                                onChange={(e) => updateGrnLine(idx, { remark: e.target.value })}
                                placeholder="Optional line note"
                                className="!h-9 !text-xs"
                              />
                            </ErpField>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </ErpFormSection>
          </ErpFormModal>
        );
      })()}

      {/* MODAL 4: RELEASE, EMAIL & WHATSAPP SHARE PO */}
      {sharePo && (() => {
        const shareTotals = computePoTotals(sharePo.items, sharePo.freightCharges);
        const shareSummaryPreview = buildPoShareSummary(sharePo);
        const smtpReady = Boolean(mailStatus?.smtpConfigured);
        const vendorContactLabel =
          [sharePo.supplierContactName, sharePo.supplierPhone || sharePo.supplier.contacts?.[0]?.phone]
            .filter(Boolean)
            .join(' • ') || 'Contact not set';

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[3px] flex items-center justify-center p-3 sm:p-5"
            onClick={() => setSharePo(null)}
          >
            <div
              className="bg-white rounded-2xl max-w-5xl w-full max-h-[92vh] border border-slate-200/80 ring-1 ring-slate-900/5 shadow-[0_24px_60px_-15px_rgba(15,23,42,0.3)] flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="h-1 shrink-0 bg-gradient-to-r from-emerald-500 via-indigo-600 to-violet-500" />

              {/* Header */}
              <div className="px-5 py-3.5 bg-gradient-to-r from-slate-50/95 via-white to-indigo-50/35 border-b border-slate-200/80 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-50 to-emerald-50 border border-indigo-200/70 text-indigo-600 flex items-center justify-center shrink-0">
                    <Share2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h3 className="text-base font-bold text-slate-900 tracking-tight">
                        {sharePo.status === 'APPROVED_TO_SEND'
                          ? `Release & Dispatch PO — ${sharePo.poNumber}`
                          : `Share & Email PO — ${sharePo.poNumber}`}
                      </h3>
                      <span
                        className={`px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${STATUS_BADGE[sharePo.status].cls}`}
                      >
                        {STATUS_BADGE[sharePo.status].label}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 truncate">
                      {sharePo.supplier.name} ({sharePo.supplier.partyCode}) • {vendorContactLabel}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSharePo(null)}
                  aria-label="Close modal"
                  className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* PO Snapshot + Quick Document Actions Strip */}
              <div className="px-5 py-2.5 bg-slate-50/90 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200/90 font-semibold text-slate-700">
                    {sharePo.items.length} Item{sharePo.items.length > 1 ? 's' : ''}
                  </span>
                  {user.effectiveCanViewRates && shareTotals.grandTotal > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200/80 font-mono font-bold text-indigo-800">
                      Total: ₹{formatInr(shareTotals.grandTotal)}
                    </span>
                  )}
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200/90 text-slate-600 hidden sm:inline-block">
                    {sharePo.paymentTerms || 'As per agreement'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const target = sharePo;
                      setSharePo(null);
                      setPrintPo(target);
                    }}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" /> View Print PO
                  </button>
                  <button
                    type="button"
                    disabled={shareBusy !== null}
                    onClick={() => handleDownloadPoPdf(sharePo)}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {shareBusy === 'pdf' ? 'Downloading...' : 'Download .PDF'}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    {copiedSummary ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedSummary ? 'Copied!' : 'Copy Summary'}
                  </button>
                </div>
              </div>

              {/* Scrollable Body */}
              <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50/40 p-4 sm:p-5 space-y-3.5">
                {shareError && <ErpBanner banner={{ type: 'err', text: shareError }} />}
                {shareSuccess && <ErpBanner banner={{ type: 'ok', text: shareSuccess }} />}

                {sharePo.status === 'APPROVED_TO_SEND' && (
                  <div className="px-4 py-2.5 rounded-xl bg-sky-50 border border-sky-200/80 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-sky-900">
                      <span className="font-bold">Ready to Send:</span> Sharing on WhatsApp or Email automatically releases this PO and unlocks Store GRN — or click Release Only.
                    </div>
                    <button
                      type="button"
                      disabled={shareBusy !== null}
                      onClick={handleReleaseOnly}
                      className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {shareBusy === 'release' ? 'Releasing...' : 'Release PO Only'}
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                  {/* LEFT CARD: WHATSAPP & MOBILE SHARE */}
                  <div className="lg:col-span-5 rounded-2xl border border-emerald-200/80 bg-white shadow-2xs p-4 flex flex-col justify-between gap-3">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center shrink-0">
                            <MessageCircle className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-slate-900">WhatsApp &amp; Mobile</h4>
                            <p className="text-[11px] text-slate-500">Direct chat + attached PO PDF</p>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-700">
                          Instant
                        </span>
                      </div>

                      <ErpField label="Vendor WhatsApp Number">
                        <ErpInput
                          type="tel"
                          value={shareWhatsappPhone}
                          onChange={(e) => setShareWhatsappPhone(e.target.value)}
                          placeholder="10-digit mobile or with country code"
                          icon={<Phone className="w-3.5 h-3.5" />}
                          unit={formatWhatsAppDigits(shareWhatsappPhone).startsWith('91') ? '+91' : undefined}
                        />
                      </ErpField>

                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                          WhatsApp Message Preview
                        </div>
                        <div className="rounded-xl border border-slate-200/90 bg-slate-50/80 p-2.5 text-[11px] leading-relaxed text-slate-700 font-mono whitespace-pre-wrap max-h-32 overflow-y-auto">
                          {shareSummaryPreview}
                        </div>
                      </div>

                      <label className="inline-flex items-start gap-2 text-xs text-slate-600 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={waDownloadPdf}
                          onChange={(e) => setWaDownloadPdf(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0"
                        />
                        <span>
                          Auto-download <span className="font-mono font-semibold text-slate-800">.PDF</span> on click so you can drop it in WhatsApp chat
                        </span>
                      </label>
                    </div>

                    <div className="space-y-2 pt-1">
                      <button
                        type="button"
                        disabled={shareBusy !== null}
                        onClick={handleShareWhatsApp}
                        className="w-full inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs sm:text-sm font-semibold shadow-sm shadow-emerald-500/20 cursor-pointer disabled:opacity-50"
                      >
                        <MessageCircle className="w-4 h-4" />
                        {shareBusy === 'whatsapp'
                          ? 'Opening WhatsApp...'
                          : sharePo.status === 'APPROVED_TO_SEND'
                            ? 'Release & Share on WhatsApp'
                            : 'Share on WhatsApp'}
                      </button>

                      <button
                        type="button"
                        disabled={shareBusy !== null}
                        onClick={handleNativeShare}
                        title="Share PDF directly via Phone / Mac Share Sheet"
                        className="w-full inline-flex items-center justify-center gap-2 h-9 px-3.5 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        {shareBusy === 'native' ? 'Preparing PDF...' : 'Mobile Share Sheet (Send PDF File)'}
                      </button>
                    </div>
                  </div>

                  {/* RIGHT CARD: EMAIL PURCHASE ORDER */}
                  <form
                    onSubmit={handleSendEmailDirect}
                    className="lg:col-span-7 rounded-2xl border border-slate-200/90 bg-white shadow-2xs p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center shrink-0">
                            <Mail className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-slate-900">Email Purchase Order</h4>
                            <p className="text-[11px] text-slate-500">Official PO with PDF sent to vendor inbox</p>
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                            smtpReady
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-sky-50 border-sky-200 text-sky-700'
                          }`}
                        >
                          {smtpReady
                            ? `Direct SMTP Ready${mailStatus?.fromAddress ? ` (${mailStatus.fromAddress})` : ''}`
                            : 'Gmail / Mail App Mode'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <ErpField label="Vendor Recipient Email" required>
                          <ErpInput
                            type="email"
                            required
                            value={shareEmailTo}
                            onChange={(e) => setShareEmailTo(e.target.value)}
                            placeholder="vendor@company.com"
                            icon={<Mail className="w-3.5 h-3.5" />}
                          />
                        </ErpField>
                        <ErpField label="CC Emails (Optional)">
                          <ErpInput
                            type="text"
                            value={shareEmailCc}
                            onChange={(e) => setShareEmailCc(e.target.value)}
                            placeholder="accounts@jps.com, md@jps.com"
                          />
                        </ErpField>
                      </div>

                      <ErpField label="Email Subject" required>
                        <ErpInput
                          type="text"
                          required
                          value={shareEmailSubject}
                          onChange={(e) => setShareEmailSubject(e.target.value)}
                        />
                      </ErpField>

                      <ErpField label="Cover Note to Vendor">
                        <ErpTextarea
                          rows={2}
                          value={shareEmailMsg}
                          onChange={(e) => setShareEmailMsg(e.target.value)}
                          placeholder="Write a cover note for the supplier..."
                        />
                      </ErpField>
                    </div>

                    <div className="space-y-2 pt-1">
                      {smtpReady ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="submit"
                            disabled={shareBusy !== null}
                            className="flex-1 min-w-[190px] inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-xs sm:text-sm font-semibold shadow-sm shadow-indigo-500/20 cursor-pointer disabled:opacity-50"
                          >
                            <Mail className="w-4 h-4" />
                            {shareBusy === 'email'
                              ? 'Sending Email + PDF...'
                              : sharePo.status === 'APPROVED_TO_SEND'
                                ? 'Release & Send Email (PDF)'
                                : 'Send Email with .PDF'}
                          </button>
                          <button
                            type="button"
                            disabled={shareBusy !== null}
                            onClick={() => handleExternalMailCompose('gmail')}
                            className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <ExternalLink className="w-3.5 h-3.5" /> Gmail
                          </button>
                          <button
                            type="button"
                            disabled={shareBusy !== null}
                            onClick={() => handleExternalMailCompose('mailto')}
                            className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <Mail className="w-3.5 h-3.5" /> Mail App
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={shareBusy !== null}
                              onClick={() => handleExternalMailCompose('gmail')}
                              className="flex-1 min-w-[180px] inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-xs sm:text-sm font-semibold shadow-sm shadow-indigo-500/20 cursor-pointer disabled:opacity-50"
                            >
                              <ExternalLink className="w-4 h-4" />
                              {shareBusy === 'gmail' ? 'Opening Gmail...' : 'Open in Gmail + .PDF'}
                            </button>
                            <button
                              type="button"
                              disabled={shareBusy !== null}
                              onClick={() => handleExternalMailCompose('mailto')}
                              className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              <Mail className="w-3.5 h-3.5" />
                              {shareBusy === 'mailto' ? 'Opening...' : 'Default Mail App + .PDF'}
                            </button>
                          </div>
                          <p className="text-[11px] text-slate-500 leading-snug">
                            Clicking Gmail / Mail App downloads <span className="font-mono font-semibold text-slate-700">PO-{sharePo.poNumber}.pdf</span> to attach cleanly. For 1-click auto-send, set <span className="font-mono">SMTP_HOST/USER/PASS</span> in <span className="font-mono">apps/api/.env</span>.
                          </p>
                        </>
                      )}
                    </div>
                  </form>
                </div>
              </div>

              <div className="shrink-0 px-5 py-3 bg-slate-50 border-t border-slate-200/80 flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  PO status &amp; email dispatches are automatically tracked in audit history.
                </span>
                <button
                  type="button"
                  onClick={() => setSharePo(null)}
                  className="h-9 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Done / Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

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
                <div className="flex flex-wrap items-center gap-2">
                  {canEditCompany && onOpenCompanySettings && (
                    <button
                      type="button"
                      onClick={() => {
                        setPrintPo(null);
                        onOpenCompanySettings();
                      }}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5" /> Edit Company Header
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDownloadPoPdf(printPo)}
                    disabled={shareBusy === 'pdf'}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" /> {shareBusy === 'pdf' ? 'Downloading...' : 'Download .PDF'}
                  </button>
                  {canSend && (printPo.status === 'APPROVED_TO_SEND' || printPo.status === 'RELEASED' || printPo.status === 'PARTIAL_RECEIVED' || printPo.status === 'COMPLETED') && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = printPo;
                        setPrintPo(null);
                        openShareModal(target);
                      }}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" /> Email / WhatsApp
                    </button>
                  )}
                  <button
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print / Save PDF
                  </button>
                  <button onClick={() => setPrintPo(null)} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer">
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
