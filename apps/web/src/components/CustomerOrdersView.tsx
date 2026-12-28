import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  computeCustomerPoMathAudit,
  derivePanFromGstin,
  hasPermission,
  inferUomPcsMultiplier,
  round2,
  suggestPartyCode,
} from '@jps/shared';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CheckCircle2,
  Coins,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  Layers,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiFetch, apiFetchBlob, type SessionUser } from '../lib/api';
import {
  ErpBanner,
  ErpField,
  ErpFormModal,
  ErpFormSection,
  ErpInput,
  ErpSearchSelect,
  ErpSelect,
  ErpTextarea,
  erpControlClass,
} from './erp/ErpFormKit';
import { ERP_THEAD_TR_CLS, ErpExcelButton, ErpPagination, usePagination } from './erp/ErpTableKit';
import { downloadExcelWorkbook, getExportDateStamp } from '../lib/excelExport';

interface PartyLite {
  id: string;
  partyCode: string;
  name: string;
  roles: string[];
  gstin?: string | null;
  pan?: string | null;
  city?: string | null;
  state?: string | null;
  address?: string | null;
}

interface ItemLite {
  id: string;
  skuCode: string;
  displayName: string;
  baseUom: string;
}

interface CustomerOrderItemRecord {
  id: string;
  sNo: number;
  itemId?: string | null;
  item?: { id: string; skuCode: string; displayName: string } | null;
  buyerItemCode?: string | null;
  hsnCode?: string | null;
  itemDescription: string;
  orderedQty: string | number;
  uom: string;
  pcsMultiplier: number;
  totalPcs: number;
  dispatchedPcs: number;
  unitRate?: string | number | null;
  taxableAmount?: string | number | null;
  gstRate: string | number;
  gstAmount?: string | number | null;
  lineTotal?: string | number | null;
  deliveryDate?: string | null;
  techSpecs?: Record<string, string>;
}

interface CustomerOrderRecord {
  id: string;
  poNumber: string;
  poDate: string;
  amendmentNo: string;
  amendmentDate?: string | null;
  deliveryDate?: string | null;
  customerId: string;
  customer: { id: string; partyCode: string; name: string; gstin?: string | null; city?: string | null; state?: string | null };
  buyerNameRaw?: string | null;
  buyerGstin?: string | null;
  buyerAddress?: string | null;
  shipToAddress?: string | null;
  paymentTerms?: string | null;
  incoterms?: string | null;
  status: string;
  subtotalAmount?: string | number | null;
  gstAmount?: string | number | null;
  grandTotal?: string | number | null;
  currency: string;
  remarks?: string | null;
  sourceType: string;
  aiConfidence?: string | number | null;
  aiModel?: string | null;
  aiMode?: string | null;
  aiWarnings: string[];
  sourceFile?: { id: string; fileName: string; mimeType: string; sizeBytes: number; pageCount: number } | null;
  uploadedBy?: { id: string; name: string; empCode: string } | null;
  verifiedBy?: { id: string; name: string; empCode: string } | null;
  verifiedAt?: string | null;
  items: CustomerOrderItemRecord[];
  _count?: { dispatches: number };
}

interface DraftLineState {
  sNo: number;
  itemId: string;
  matchedBy?: 'CUSTOMER_MAPPING' | 'FUZZY_SKU' | 'UNMATCHED' | 'MANUAL';
  buyerItemCode: string;
  hsnCode: string;
  itemDescription: string;
  orderedQty: string;
  uom: string;
  pcsMultiplier: string;
  unitRate: string;
  gstRate: string;
  deliveryDate: string;
  sizeLabel: string;
  weightGms: string;
  micron: string;
  denier: string;
  liner: string;
  qcNotes: string;
}

interface ExtractApiResponse {
  extraction: {
    normalizedFile: {
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      fileBase64: string;
      sourceType: 'AI_PDF' | 'AI_IMAGE';
      convertedFromHeic: boolean;
      pageCount: number;
      pagesSent: number[];
    };
    aiModel: string;
    aiMode: string;
    warnings: string[];
    draft: {
      poNumber: string;
      poDate: string;
      amendmentNo: string;
      amendmentDate: string;
      deliveryDate: string;
      buyerName: string;
      buyerGstin: string;
      buyerPan: string;
      buyerAddress: string;
      buyerCity: string;
      buyerState: string;
      buyerPincode: string;
      buyerEmail: string;
      buyerPhone: string;
      shipToAddress: string;
      paymentTerms: string;
      incoterms: string;
      currency: string;
      subtotalAmount: number;
      gstAmount: number;
      grandTotal: number;
      watermarkFlags: string[];
      uncertainFields: string[];
      confidence: number;
      remarks: string;
      items: Array<{
        sNo: number;
        buyerItemCode: string;
        hsnCode: string;
        itemDescription: string;
        orderedQty: number;
        uom: string;
        pcsMultiplier: number;
        unitRate: number;
        taxableAmount: number;
        gstRate: number;
        gstAmount: number;
        lineTotal: number;
        deliveryDate: string;
        techSpecs?: Record<string, string>;
      }>;
    };
    aiExtractedRaw: unknown;
    usage?: {
      promptTokens: number;
      candidatesTokens: number;
      thoughtsTokens: number;
      totalTokens: number;
      estimatedCostUsd: number | null;
      estimatedCostInr: number | null;
      latencyMs: number;
      thinkingBudget: number;
    };
  };
  usageLogId?: string;
  matching: {
    customerMatch: {
      matchedCustomer: PartyLite | null;
      matchMethod: 'GSTIN_EXACT' | 'NAME_EXACT' | 'NAME_FUZZY' | 'UNMATCHED';
      matchScore: number;
      newCustomerSuggestion: {
        name: string;
        partyCode: string;
        gstin: string;
        pan: string;
        city: string;
        state: string;
        pincode: string;
        address: string;
        email: string;
        phone: string;
        creditDays: number;
      } | null;
    };
    itemMatches: Array<{
      sNo: number;
      matchedItemId: string | null;
      matchedBy: 'CUSTOMER_MAPPING' | 'FUZZY_SKU' | 'UNMATCHED';
    }>;
    duplicateCheck: {
      exactDuplicateOrderId: string | null;
      existingAmendments: Array<{ id: string; poNumber: string; amendmentNo: string; status: string; poDate: string }>;
    };
  };
  capabilities: {
    canAutoCreateCustomer: boolean;
    canVerifyDirectly: boolean;
    canViewRates: boolean;
  };
}

interface AiStatusResponse {
  aiConfigured: boolean;
  aiModel: string;
  aiThinkingBudget: number;
  usdToInr: number;
  keySource: 'ENV' | 'COMPANY_SETTINGS' | 'NONE';
  keyHint: string | null;
}

interface AiUsagePeriodStats {
  calls: number;
  aiCalls: number;
  savedOrders: number;
  avgLatencyMs: number;
  promptTokens: number;
  candidatesTokens: number;
  thoughtsTokens: number;
  totalTokens: number;
  costUsd: number;
  costInr: number;
}

interface AiUsageResponse {
  pricing: {
    model: string;
    inputUsdPer1M: number;
    outputUsdPer1M: number;
    usdToInr: number;
    aiThinkingBudget: number;
  };
  summary: {
    today: AiUsagePeriodStats;
    thisMonth: AiUsagePeriodStats;
    allTime: AiUsagePeriodStats;
  };
  recentLogs: Array<{
    id: string;
    flowType?: 'CUSTOMER_PO' | 'VENDOR_INWARD' | string;
    createdAt: string;
    fileName: string;
    aiMode: string;
    pageCount: number;
    pagesSentCount: number;
    thinkingBudget: number;
    status: string;
    latencyMs: number;
    promptTokens: number;
    candidatesTokens: number;
    thoughtsTokens: number;
    totalTokens: number;
    estimatedCostUsd: string | number;
    estimatedCostInr: string | number;
    extractedPoNumber?: string | null;
    extractedBuyer?: string | null;
    customerOrder?: { id: string; poNumber: string; status: string } | null;
    vendorInwardDocument?: { id: string; invoiceNumber: string | null; fileName: string } | null;
    user?: { id: string; name: string; empCode: string } | null;
  }>;
}

const STATUS_BADGE: Record<string, string> = {
  DRAFT_REVIEW: 'bg-amber-50 text-amber-800 border-amber-200',
  CONFIRMED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  IN_PRODUCTION: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  PARTIAL_DISPATCHED: 'bg-sky-50 text-sky-700 border-sky-200',
  COMPLETED: 'bg-slate-100 text-slate-700 border-slate-300',
  CANCELLED: 'bg-rose-50 text-rose-700 border-rose-200',
};

const EMPTY_LINE = (sNo = 1): DraftLineState => ({
  sNo,
  itemId: '',
  matchedBy: 'MANUAL',
  buyerItemCode: '',
  hsnCode: '39232990',
  itemDescription: '',
  orderedQty: '',
  uom: 'NOS',
  pcsMultiplier: '1',
  unitRate: '',
  gstRate: '18',
  deliveryDate: '',
  sizeLabel: '',
  weightGms: '',
  micron: '',
  denier: '',
  liner: '',
  qcNotes: '',
});

function formatInr(val: unknown, canViewRates: boolean): string {
  if (!canViewRates || val === null || val === undefined || val === '') return '—';
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const idx = res.indexOf('base64,');
      resolve(idx >= 0 ? res.slice(idx + 7) : res);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file'));
    reader.readAsDataURL(file);
  });
}

function base64ToBlobUrl(b64: string, mimeType: string): string {
  const clean = b64.replace(/^data:[^;]+;base64,/i, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return URL.createObjectURL(new Blob([bytes], { type: mimeType || 'application/octet-stream' }));
}

export function CustomerOrdersView({ user }: { user: SessionUser }) {
  const canCreate = hasPermission(user, 'CUSTOMER_PO_CREATE');
  const canVerify = hasPermission(user, 'CUSTOMER_PO_VERIFY');
  const canAutoCreateParty = hasPermission(user, 'PARTY_CREATE');
  const canConfigAi = hasPermission(user, 'COMPANY_SETTINGS_EDIT');
  const canViewRates = user.effectiveCanViewRates;

  const [orders, setOrders] = useState<CustomerOrderRecord[]>([]);
  const [parties, setParties] = useState<PartyLite[]>([]);
  const [items, setItems] = useState<ItemLite[]>([]);
  const [aiStatus, setAiStatus] = useState<AiStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [customerFilter, setCustomerFilter] = useState('ALL');
  const [searchQ, setSearchQ] = useState('');

  // AI Setup & Costing Modal
  const [showAiConfig, setShowAiConfig] = useState(false);
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [clearStoredKey, setClearStoredKey] = useState(false);
  const [thinkingBudgetInput, setThinkingBudgetInput] = useState('0');
  const [savingAiKey, setSavingAiKey] = useState(false);
  const [aiUsage, setAiUsage] = useState<AiUsageResponse | null>(null);
  const [showAiUsageModal, setShowAiUsageModal] = useState(false);
  const [loadingAiUsage, setLoadingAiUsage] = useState(false);

  // Split-Screen Review / Intake / View Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Document Preview Pane state
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string>('');
  const [previewFileName, setPreviewFileName] = useState<string>('');
  const [previewPageMeta, setPreviewPageMeta] = useState<string>('');
  const [imgZoom, setImgZoom] = useState(1);
  const [imgRotate, setImgRotate] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Normalized upload & AI provenance stored when saving new order
  const [normalizedUpload, setNormalizedUpload] = useState<ExtractApiResponse['extraction']['normalizedFile'] | null>(null);
  const [aiModel, setAiModel] = useState('');
  const [aiMode, setAiMode] = useState('');
  const [aiConfidence, setAiConfidence] = useState<number | null>(null);
  const [aiWarnings, setAiWarnings] = useState<string[]>([]);
  const [uncertainFields, setUncertainFields] = useState<string[]>([]);
  const [duplicateInfo, setDuplicateInfo] = useState<ExtractApiResponse['matching']['duplicateCheck'] | null>(null);
  const [aiExtractedRaw, setAiExtractedRaw] = useState<unknown>(null);
  const [usageLogId, setUsageLogId] = useState<string | null>(null);
  const [extractUsage, setExtractUsage] = useState<ExtractApiResponse['extraction']['usage'] | null>(null);
  const [extractedDocTotals, setExtractedDocTotals] = useState<{
    subtotalAmount?: number;
    gstAmount?: number;
    grandTotal?: number;
  }>({});
  const [watermarkAck, setWatermarkAck] = useState(false);

  // Form Fields
  const [sourceType, setSourceType] = useState<'AI_PDF' | 'AI_IMAGE' | 'MANUAL'>('AI_PDF');
  const [customerMode, setCustomerMode] = useState<'EXISTING' | 'NEW'>('EXISTING');
  const [customerId, setCustomerId] = useState('');
  const [matchBadge, setMatchBadge] = useState('');
  const [newCustomer, setNewCustomer] = useState({
    name: '',
    partyCode: '',
    gstin: '',
    pan: '',
    city: '',
    state: '',
    pincode: '',
    address: '',
    email: '',
    phone: '',
    creditDays: '30',
  });
  const [poNumber, setPoNumber] = useState('');
  const [poDate, setPoDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [amendmentNo, setAmendmentNo] = useState('');
  const [amendmentDate, setAmendmentDate] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [incoterms, setIncoterms] = useState('');
  const [shipToAddress, setShipToAddress] = useState('');
  const [remarks, setRemarks] = useState('');
  const [buyerNameRaw, setBuyerNameRaw] = useState('');
  const [buyerGstinRaw, setBuyerGstinRaw] = useState('');
  const [saveItemMappings, setSaveItemMappings] = useState(true);
  const [lines, setLines] = useState<DraftLineState[]>([EMPTY_LINE(1)]);
  const [orderStatusCurrent, setOrderStatusCurrent] = useState('DRAFT_REVIEW');

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function loadAll() {
    setLoading(true);
    try {
      const [ordRes, partyRes, itemRes, aiRes] = await Promise.all([
        apiFetch<{ orders: CustomerOrderRecord[] }>('/api/v1/customer-orders'),
        apiFetch<{ parties: PartyLite[] }>('/api/v1/parties'),
        apiFetch<{ items: ItemLite[] }>('/api/v1/items'),
        apiFetch<AiStatusResponse>('/api/v1/customer-orders/ai-status'),
      ]);
      setOrders(ordRes.orders);
      setParties(partyRes.parties);
      setItems(itemRes.items);
      setAiStatus(aiRes);
      setThinkingBudgetInput(String(aiRes.aiThinkingBudget ?? 0));
      if (canViewRates) {
        apiFetch<AiUsageResponse>('/api/v1/customer-orders/ai-usage')
          .then((u) => setAiUsage(u))
          .catch(() => {});
      }
    } catch (e) {
      setBanner({ type: 'err', text: e instanceof Error ? e.message : 'Failed to load Customer Orders' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  const filteredOrders = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'ALL' && o.status !== statusFilter) return false;
      if (customerFilter !== 'ALL' && o.customerId !== customerFilter) return false;
      if (!q) return true;
      return (
        o.poNumber.toLowerCase().includes(q) ||
        o.customer.name.toLowerCase().includes(q) ||
        (o.buyerNameRaw || '').toLowerCase().includes(q) ||
        o.items.some(
          (it) =>
            it.itemDescription.toLowerCase().includes(q) ||
            (it.buyerItemCode || '').toLowerCase().includes(q)
        )
      );
    });
  }, [orders, statusFilter, customerFilter, searchQ]);

  const pagination = usePagination(filteredOrders, 25);

  const partyOptions = useMemo(
    () =>
      parties.map((p) => ({
        value: p.id,
        label: p.name,
        sublabel: [p.partyCode, p.gstin ? `GSTIN: ${p.gstin}` : null, p.city].filter(Boolean).join(' · '),
      })),
    [parties]
  );

  const itemOptions = useMemo(
    () =>
      items.map((it) => ({
        value: it.id,
        label: it.displayName,
        sublabel: `${it.skuCode} · ${it.baseUom}`,
      })),
    [items]
  );

  function resetModalState() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPreviewMime('');
    setPreviewFileName('');
    setPreviewPageMeta('');
    setImgZoom(1);
    setImgRotate(0);
    setEditingOrderId(null);
    setExtracting(false);
    setExtractError(null);
    setFormError(null);
    setNormalizedUpload(null);
    setAiModel('');
    setAiMode('');
    setAiConfidence(null);
    setAiWarnings([]);
    setUncertainFields([]);
    setDuplicateInfo(null);
    setAiExtractedRaw(null);
    setUsageLogId(null);
    setExtractUsage(null);
    setExtractedDocTotals({});
    setWatermarkAck(false);
    setSourceType('AI_PDF');
    setCustomerMode('EXISTING');
    setCustomerId('');
    setMatchBadge('');
    setNewCustomer({
      name: '',
      partyCode: '',
      gstin: '',
      pan: '',
      city: '',
      state: '',
      pincode: '',
      address: '',
      email: '',
      phone: '',
      creditDays: '30',
    });
    setPoNumber('');
    setPoDate(new Date().toISOString().slice(0, 10));
    setAmendmentNo('');
    setAmendmentDate('');
    setDeliveryDate('');
    setPaymentTerms('');
    setIncoterms('');
    setShipToAddress('');
    setRemarks('');
    setBuyerNameRaw('');
    setBuyerGstinRaw('');
    setSaveItemMappings(true);
    setLines([EMPTY_LINE(1)]);
    setOrderStatusCurrent('DRAFT_REVIEW');
  }

  function openNewUploadModal(manual = false) {
    resetModalState();
    if (manual) {
      setSourceType('MANUAL');
    }
    setModalOpen(true);
  }

  async function openExistingOrder(order: CustomerOrderRecord) {
    resetModalState();
    setEditingOrderId(order.id);
    setOrderStatusCurrent(order.status);
    setSourceType((order.sourceType as 'AI_PDF' | 'AI_IMAGE' | 'MANUAL') || 'MANUAL');
    setCustomerMode('EXISTING');
    setCustomerId(order.customerId);
    setMatchBadge('SAVED ORDER');
    setPoNumber(order.poNumber);
    setPoDate(order.poDate ? order.poDate.slice(0, 10) : '');
    setAmendmentNo(order.amendmentNo || '');
    setAmendmentDate(order.amendmentDate ? order.amendmentDate.slice(0, 10) : '');
    setDeliveryDate(order.deliveryDate ? order.deliveryDate.slice(0, 10) : '');
    setPaymentTerms(order.paymentTerms || '');
    setIncoterms(order.incoterms || '');
    setShipToAddress(order.shipToAddress || '');
    setRemarks(order.remarks || '');
    setBuyerNameRaw(order.buyerNameRaw || '');
    setBuyerGstinRaw(order.buyerGstin || '');
    setAiModel(order.aiModel || '');
    setAiMode(order.aiMode || '');
    setAiConfidence(order.aiConfidence != null ? Number(order.aiConfidence) : null);
    setAiWarnings(order.aiWarnings || []);
    setExtractedDocTotals({
      subtotalAmount: order.subtotalAmount != null ? Number(order.subtotalAmount) : undefined,
      gstAmount: order.gstAmount != null ? Number(order.gstAmount) : undefined,
      grandTotal: order.grandTotal != null ? Number(order.grandTotal) : undefined,
    });
    setLines(
      order.items.map((it) => ({
        sNo: it.sNo,
        itemId: it.itemId || '',
        matchedBy: it.itemId ? 'MANUAL' : 'UNMATCHED',
        buyerItemCode: it.buyerItemCode || '',
        hsnCode: it.hsnCode || '',
        itemDescription: it.itemDescription,
        orderedQty: String(it.orderedQty ?? ''),
        uom: it.uom || 'NOS',
        pcsMultiplier: String(it.pcsMultiplier || 1),
        unitRate: it.unitRate != null ? String(it.unitRate) : '',
        gstRate: String(it.gstRate ?? 18),
        deliveryDate: it.deliveryDate ? it.deliveryDate.slice(0, 10) : '',
        sizeLabel: it.techSpecs?.sizeLabel || '',
        weightGms: it.techSpecs?.weightGms || '',
        micron: it.techSpecs?.micron || '',
        denier: it.techSpecs?.denier || '',
        liner: it.techSpecs?.liner || '',
        qcNotes: it.techSpecs?.qcNotes || '',
      }))
    );
    setModalOpen(true);

    if (order.sourceFile) {
      setPreviewFileName(order.sourceFile.fileName);
      setPreviewMime(order.sourceFile.mimeType);
      setPreviewPageMeta(
        order.sourceFile.pageCount > 1 ? `${order.sourceFile.pageCount} pages stored` : 'Original File'
      );
      try {
        const { blob } = await apiFetchBlob(`/api/v1/customer-orders/${order.id}/file`);
        setPreviewUrl(URL.createObjectURL(blob));
      } catch {
        setExtractError('Could not load attached PO file preview.');
      }
    }
  }

  async function handleFileSelected(file: File | null | undefined) {
    if (!file) return;
    setExtractError(null);
    setFormError(null);
    setExtracting(true);
    try {
      const b64 = await readFileAsBase64(file);
      const mimeType =
        file.type ||
        (file.name.toLowerCase().endsWith('.pdf')
          ? 'application/pdf'
          : /\.(heic|heif)$/i.test(file.name)
            ? 'image/heic'
            : 'image/jpeg');

      const res = await apiFetch<ExtractApiResponse>('/api/v1/customer-orders/extract', {
        method: 'POST',
        body: JSON.stringify({ fileName: file.name, mimeType, fileBase64: b64 }),
      });

      const { extraction, matching } = res;
      const nf = extraction.normalizedFile;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(base64ToBlobUrl(nf.fileBase64, nf.mimeType));
      setPreviewMime(nf.mimeType);
      setPreviewFileName(nf.fileName);
      setPreviewPageMeta(
        nf.sourceType === 'AI_PDF'
          ? `${nf.pageCount} pg PDF (AI read pages ${nf.pagesSent.join(', ')})`
          : nf.convertedFromHeic
            ? 'HEIC → JPEG'
            : 'Image Preview'
      );
      setImgZoom(1);
      setImgRotate(0);
      setNormalizedUpload(nf);
      setSourceType(nf.sourceType);
      setAiModel(extraction.aiModel);
      setAiMode(extraction.aiMode);
      setAiConfidence(extraction.draft.confidence);
      setAiWarnings(extraction.warnings || []);
      setUncertainFields(extraction.draft.uncertainFields || []);
      setDuplicateInfo(matching.duplicateCheck);
      setAiExtractedRaw(extraction.aiExtractedRaw);
      setUsageLogId(res.usageLogId || null);
      setExtractUsage(extraction.usage || null);

      const d = extraction.draft;
      setPoNumber(d.poNumber || '');
      setPoDate(d.poDate || new Date().toISOString().slice(0, 10));
      setAmendmentNo(d.amendmentNo || '');
      setAmendmentDate(d.amendmentDate || '');
      setDeliveryDate(d.deliveryDate || '');
      setPaymentTerms(d.paymentTerms || '');
      setIncoterms(d.incoterms || '');
      setShipToAddress(d.shipToAddress || '');
      setRemarks(d.remarks || '');
      setBuyerNameRaw(d.buyerName || '');
      setBuyerGstinRaw(d.buyerGstin || '');
      setExtractedDocTotals({
        subtotalAmount: d.subtotalAmount,
        gstAmount: d.gstAmount,
        grandTotal: d.grandTotal,
      });

      if (matching.customerMatch.matchedCustomer) {
        setCustomerMode('EXISTING');
        setCustomerId(matching.customerMatch.matchedCustomer.id);
        setMatchBadge(
          `${matching.customerMatch.matchMethod.replace('_', ' ')} (${Math.round(matching.customerMatch.matchScore * 100)}%)`
        );
      } else if (matching.customerMatch.newCustomerSuggestion) {
        const nc = matching.customerMatch.newCustomerSuggestion;
        setCustomerMode('NEW');
        setCustomerId('');
        setMatchBadge('UNBOARDED CUSTOMER');
        setNewCustomer({
          name: nc.name,
          partyCode: nc.partyCode,
          gstin: nc.gstin,
          pan: nc.pan,
          city: nc.city,
          state: nc.state,
          pincode: nc.pincode,
          address: nc.address,
          email: nc.email,
          phone: nc.phone,
          creditDays: String(nc.creditDays ?? 30),
        });
      }

      const cleanSpec = (v?: string) => (v && v.trim() !== '0' && !/^n\/?a$/i.test(v.trim()) ? v.trim() : '');
      const itemMatchMap = new Map(matching.itemMatches.map((m) => [m.sNo, m]));
      if (d.items.length > 0) {
        setLines(
          d.items.map((it) => {
            const m = itemMatchMap.get(it.sNo);
            return {
              sNo: it.sNo,
              itemId: m?.matchedItemId || '',
              matchedBy: m?.matchedBy || 'UNMATCHED',
              buyerItemCode: it.buyerItemCode || '',
              hsnCode: it.hsnCode || '39232990',
              itemDescription: it.itemDescription || '',
              orderedQty: String(it.orderedQty ?? ''),
              uom: it.uom || 'NOS',
              pcsMultiplier: String(it.pcsMultiplier || inferUomPcsMultiplier(it.uom)),
              unitRate: it.unitRate != null ? String(it.unitRate) : '',
              gstRate: String(it.gstRate ?? 18),
              deliveryDate: it.deliveryDate || d.deliveryDate || '',
              sizeLabel: cleanSpec(it.techSpecs?.sizeLabel),
              weightGms: cleanSpec(it.techSpecs?.weightGms),
              micron: cleanSpec(it.techSpecs?.micron),
              denier: cleanSpec(it.techSpecs?.denier),
              liner: cleanSpec(it.techSpecs?.liner),
              qcNotes: cleanSpec(it.techSpecs?.qcNotes),
            };
          })
        );
      } else {
        setLines([EMPTY_LINE(1)]);
      }
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : 'Failed to extract PO document');
    } finally {
      setExtracting(false);
    }
  }

  const mathAudit = useMemo(() => {
    return computeCustomerPoMathAudit(
      lines.map((l, idx) => ({
        sNo: l.sNo || idx + 1,
        orderedQty: Number(l.orderedQty) || 0,
        uom: l.uom,
        pcsMultiplier: Number(l.pcsMultiplier) || 1,
        unitRate: Number(l.unitRate) || 0,
        gstRate: Number(l.gstRate) || 0,
      })),
      extractedDocTotals
    );
  }, [lines, extractedDocTotals]);

  const hasWatermarkAlert = useMemo(
    () => aiWarnings.some((w) => /DRAFT|UNAUTHORIZED|NOT VALID FOR SUPPLY/i.test(w)),
    [aiWarnings]
  );

  function updateLine(idx: number, patch: Partial<DraftLineState>) {
    setLines((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        if (patch.uom !== undefined) {
          next.pcsMultiplier = String(inferUomPcsMultiplier(patch.uom));
        }
        return next;
      })
    );
  }

  async function saveOrder(targetStatus: 'DRAFT_REVIEW' | 'CONFIRMED') {
    setFormError(null);
    if (!poNumber.trim()) {
      setFormError('Customer PO Number is required.');
      return;
    }
    if (!poDate) {
      setFormError('PO Date is required.');
      return;
    }
    if (customerMode === 'EXISTING' && !customerId) {
      setFormError('Select an existing Customer or switch to Auto-Onboard New Customer.');
      return;
    }
    if (customerMode === 'NEW' && !newCustomer.name.trim()) {
      setFormError('New Customer Legal Name is required.');
      return;
    }
    if (targetStatus === 'CONFIRMED' && hasWatermarkAlert && !watermarkAck) {
      setFormError('Acknowledge the DRAFT / UNAUTHORIZED watermark notice checkbox before confirming.');
      return;
    }

    const cleanedItems = lines
      .filter((l) => l.itemDescription.trim() && Number(l.orderedQty) > 0)
      .map((l, idx) => ({
        sNo: idx + 1,
        itemId: l.itemId || null,
        buyerItemCode: l.buyerItemCode.trim() || null,
        hsnCode: l.hsnCode.trim() || null,
        itemDescription: l.itemDescription.trim(),
        orderedQty: Number(l.orderedQty),
        uom: (l.uom || 'NOS').trim().toUpperCase(),
        pcsMultiplier: Math.max(1, Number(l.pcsMultiplier) || 1),
        unitRate: Number(l.unitRate) || 0,
        gstRate: Number(l.gstRate) || 0,
        deliveryDate: l.deliveryDate || null,
        techSpecs: {
          ...(l.sizeLabel ? { sizeLabel: l.sizeLabel } : {}),
          ...(l.weightGms ? { weightGms: l.weightGms } : {}),
          ...(l.micron ? { micron: l.micron } : {}),
          ...(l.denier ? { denier: l.denier } : {}),
          ...(l.liner ? { liner: l.liner } : {}),
          ...(l.qcNotes ? { qcNotes: l.qcNotes } : {}),
        },
      }));

    if (cleanedItems.length === 0) {
      setFormError('Add at least one valid PO line item with Description and Ordered Qty > 0.');
      return;
    }

    setSubmitting(true);
    try {
      const inlineNewPayload =
        customerMode === 'NEW'
          ? {
              name: newCustomer.name.trim(),
              partyCode: newCustomer.partyCode.trim() || undefined,
              gstin: newCustomer.gstin.trim().toUpperCase() || null,
              pan: (newCustomer.pan.trim() || derivePanFromGstin(newCustomer.gstin)).toUpperCase() || null,
              city: newCustomer.city.trim() || null,
              state: newCustomer.state.trim() || null,
              pincode: newCustomer.pincode.trim() || null,
              address: newCustomer.address.trim() || null,
              email: newCustomer.email.trim() || null,
              phone: newCustomer.phone.trim() || null,
              creditDays: Number(newCustomer.creditDays) || 30,
            }
          : null;

      if (editingOrderId) {
        await apiFetch(`/api/v1/customer-orders/${editingOrderId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            poNumber: poNumber.trim(),
            poDate,
            amendmentNo: amendmentNo.trim(),
            amendmentDate: amendmentDate || null,
            deliveryDate: deliveryDate || null,
            ...(customerMode === 'EXISTING' ? { customerId } : { inlineNewCustomer: inlineNewPayload }),
            paymentTerms: paymentTerms || null,
            incoterms: incoterms || null,
            shipToAddress: shipToAddress || null,
            remarks: remarks || null,
            status: targetStatus,
            saveItemMappings,
            items: cleanedItems,
          }),
        });
        setBanner({
          type: 'ok',
          text: `Customer PO ${poNumber} updated (${targetStatus === 'CONFIRMED' ? 'Verified & Confirmed' : 'Draft Saved'}).`,
        });
      } else {
        const res = await apiFetch<{
          order: CustomerOrderRecord;
          createdNewParty?: { id: string; partyCode: string; name: string } | null;
        }>('/api/v1/customer-orders', {
          method: 'POST',
          body: JSON.stringify({
            poNumber: poNumber.trim(),
            poDate,
            amendmentNo: amendmentNo.trim(),
            amendmentDate: amendmentDate || null,
            deliveryDate: deliveryDate || null,
            customerId: customerMode === 'EXISTING' ? customerId : null,
            inlineNewCustomer: inlineNewPayload,
            buyerNameRaw: buyerNameRaw || newCustomer.name || null,
            buyerGstin: buyerGstinRaw || newCustomer.gstin || null,
            shipToAddress: shipToAddress || null,
            paymentTerms: paymentTerms || null,
            incoterms: incoterms || null,
            currency: 'INR',
            remarks: remarks || null,
            sourceType,
            status: targetStatus,
            watermarkAck,
            aiConfidence,
            aiModel: aiModel || null,
            aiMode: aiMode || null,
            aiWarnings,
            aiExtractedRaw,
            usageLogId,
            normalizedFile: normalizedUpload
              ? {
                  fileName: normalizedUpload.fileName,
                  mimeType: normalizedUpload.mimeType,
                  fileBase64: normalizedUpload.fileBase64,
                  pageCount: normalizedUpload.pageCount,
                  pagesSent: normalizedUpload.pagesSent,
                }
              : null,
            saveItemMappings,
            items: cleanedItems,
          }),
        });
        setBanner({
          type: 'ok',
          text: res.createdNewParty
            ? `Customer "${res.createdNewParty.name}" onboarded (${res.createdNewParty.partyCode}) & PO ${poNumber} saved!`
            : `Customer PO ${poNumber} saved (${targetStatus === 'CONFIRMED' ? 'Verified & Confirmed' : 'Draft for Review'}).`,
        });
      }

      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save Customer PO');
    } finally {
      setSubmitting(false);
    }
  }

  async function openAiUsageModal() {
    setShowAiUsageModal(true);
    setLoadingAiUsage(true);
    try {
      const data = await apiFetch<AiUsageResponse>('/api/v1/customer-orders/ai-usage');
      setAiUsage(data);
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load AI usage metrics' });
    } finally {
      setLoadingAiUsage(false);
    }
  }

  async function saveAiKeyConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingAiKey(true);
    try {
      const updated = await apiFetch<AiStatusResponse>('/api/v1/customer-orders/ai-config', {
        method: 'PUT',
        body: JSON.stringify({
          geminiApiKey: geminiKeyInput.trim() || undefined,
          clearApiKey: clearStoredKey,
          aiThinkingBudget: Number(thinkingBudgetInput),
        }),
      });
      setAiStatus(updated);
      setGeminiKeyInput('');
      setClearStoredKey(false);
      setThinkingBudgetInput(String(updated.aiThinkingBudget ?? 0));
      setShowAiConfig(false);
      setBanner({
        type: 'ok',
        text: updated.aiConfigured
          ? `AI Config updated — Gemini 2.5 Flash (${updated.keyHint || 'Active'}), Thinking Budget: ${updated.aiThinkingBudget === 0 ? 'Economy (0 tokens)' : updated.aiThinkingBudget === -1 ? 'Dynamic Auto' : `${updated.aiThinkingBudget} tokens`}.`
          : 'Cleared stored Gemini API key & saved optimization settings.',
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update AI settings' });
    } finally {
      setSavingAiKey(false);
    }
  }

  const uncertainCls = (field: string) =>
    uncertainFields.includes(field) ? 'ring-2 ring-amber-400/70 border-amber-400 bg-amber-50/40' : '';

  const draftCount = orders.filter((o) => o.status === 'DRAFT_REVIEW').length;
  const confirmedCount = orders.filter((o) => o.status === 'CONFIRMED' || o.status === 'IN_PRODUCTION').length;
  const filteredTotalPcs = useMemo(
    () => filteredOrders.reduce((sum, o) => sum + o.items.reduce((s, it) => s + (Number(it.totalPcs) || 0), 0), 0),
    [filteredOrders]
  );
  const filteredTotalValue = useMemo(
    () => filteredOrders.reduce((sum, o) => sum + (Number(o.grandTotal) || 0), 0),
    [filteredOrders]
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5">
      <ErpBanner banner={banner} />

      {/* Top Command Bar (Row 1: Status Tabs + Primary CTAs, Row 2: Customer/Search Filters + Live Summary) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 px-3.5 py-2.5 shadow-2xs shrink-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 bg-slate-100/80 p-1 rounded-xl border border-slate-200/60">
            {(['ALL', 'DRAFT_REVIEW', 'CONFIRMED', 'COMPLETED'] as const).map((st) => {
              const count =
                st === 'ALL'
                  ? orders.length
                  : st === 'DRAFT_REVIEW'
                    ? draftCount
                    : st === 'CONFIRMED'
                      ? confirmedCount
                      : orders.filter((o) => o.status === st).length;
              const active = statusFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`h-7 px-2 rounded-lg text-[11px] font-semibold transition-all whitespace-nowrap cursor-pointer inline-flex items-center gap-1 ${
                    active
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-white hover:text-slate-900'
                  }`}
                >
                  <span>
                    {st === 'ALL' ? 'All' : st === 'DRAFT_REVIEW' ? 'Verify' : st === 'CONFIRMED' ? 'Confirmed' : 'Done'}
                  </span>
                  <span
                    className={`px-1.5 py-0.2 rounded-md text-[10px] font-bold ${
                      active ? 'bg-white/20 text-white' : 'bg-white text-slate-500 border border-slate-200/80'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <ErpExcelButton
              compact
              disabled={filteredOrders.length === 0}
              onClick={() =>
                downloadExcelWorkbook({
                  fileName: `JPS_Customer_Orders_${getExportDateStamp()}.xlsx`,
                  sheets: [
                    {
                      name: 'Customer Orders',
                      title: 'JPS Cloud ERP — Customer Orders (AI PO)',
                      subtitle: `Exported: ${getExportDateStamp()} · Total Orders: ${filteredOrders.length}${canViewRates ? '' : ' · Rates Hidden'}`,
                      headers: [
                        'S/N',
                        'PO Number',
                        'PO Date',
                        'Delivery Date',
                        'Customer',
                        'GSTIN',
                        'Status',
                        'Lines',
                        'Total PCS',
                        'Dispatched PCS',
                        'Balance PCS',
                        ...(canViewRates ? ['Subtotal (INR)', 'GST (INR)', 'Grand Total (INR)'] : []),
                        'Source',
                      ],
                      rows: filteredOrders.map((o, i) => {
                        const totPcs = o.items.reduce((s, it) => s + Number(it.totalPcs || 0), 0);
                        const dispPcs = o.items.reduce((s, it) => s + Number(it.dispatchedPcs || 0), 0);
                        return [
                          i + 1,
                          o.poNumber,
                          o.poDate.slice(0, 10),
                          o.deliveryDate ? o.deliveryDate.slice(0, 10) : '',
                          o.customer.name || o.buyerNameRaw || '',
                          o.buyerGstin || o.customer.gstin || '',
                          o.status,
                          o.items.length,
                          totPcs,
                          dispPcs,
                          Math.max(0, totPcs - dispPcs),
                          ...(canViewRates
                            ? [
                                Number(o.subtotalAmount || 0),
                                Number(o.gstAmount || 0),
                                Number(o.grandTotal || 0),
                              ]
                            : []),
                          o.sourceType,
                        ];
                      }),
                    },
                    {
                      name: 'Order Line Items',
                      title: 'JPS Cloud ERP — Customer Order Line Items',
                      headers: [
                        'PO Number',
                        'Customer',
                        'Status',
                        'S.No',
                        'Buyer Item Code',
                        'SKU',
                        'Description',
                        'Ordered Qty',
                        'UOM',
                        'Total PCS',
                        'Dispatched PCS',
                        'Balance PCS',
                        ...(canViewRates ? ['Unit Rate (INR)', 'GST %', 'Line Total (INR)'] : []),
                        'Delivery Date',
                      ],
                      rows: filteredOrders.flatMap((o) =>
                        o.items.map((it) => [
                          o.poNumber,
                          o.customer.name || o.buyerNameRaw || '',
                          o.status,
                          it.sNo,
                          it.buyerItemCode || '',
                          it.item?.skuCode || '',
                          it.itemDescription,
                          Number(it.orderedQty || 0),
                          it.uom,
                          Number(it.totalPcs || 0),
                          Number(it.dispatchedPcs || 0),
                          Math.max(0, Number(it.totalPcs || 0) - Number(it.dispatchedPcs || 0)),
                          ...(canViewRates
                            ? [
                                it.unitRate != null ? Number(it.unitRate) : null,
                                Number(it.gstRate || 0),
                                it.lineTotal != null ? Number(it.lineTotal) : null,
                              ]
                            : []),
                          it.deliveryDate ? it.deliveryDate.slice(0, 10) : '',
                        ])
                      ),
                    },
                  ],
                })
              }
            />
            {canViewRates && (
              <button
                type="button"
                onClick={() => void openAiUsageModal()}
                title={
                  aiUsage
                    ? `This month: ₹${aiUsage.summary.thisMonth.costInr.toFixed(2)} across ${aiUsage.summary.thisMonth.aiCalls} AI runs`
                    : 'View Gemini API Token Consumption & INR/USD Costing'
                }
                className="h-8 px-2.5 rounded-xl text-[11px] font-semibold border border-indigo-200 bg-indigo-50/70 text-indigo-800 hover:bg-indigo-100 inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer"
              >
                <Coins className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                {aiUsage ? `AI Cost: ₹${aiUsage.summary.thisMonth.costInr.toFixed(2)}` : 'AI Costing'}
              </button>
            )}
            {canConfigAi && (
              <button
                type="button"
                onClick={() => {
                  setThinkingBudgetInput(String(aiStatus?.aiThinkingBudget ?? 0));
                  setClearStoredKey(false);
                  setShowAiConfig(true);
                }}
                title={
                  aiStatus?.aiConfigured
                    ? `Gemini 2.5 Flash Ready (${aiStatus.keySource} ${aiStatus.keyHint || ''}) · Thinking Budget: ${aiStatus.aiThinkingBudget}`
                    : 'Configure Gemini API Key'
                }
                className={`h-8 px-2.5 rounded-xl text-[11px] font-semibold border inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  aiStatus?.aiConfigured
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                    : 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                }`}
              >
                <Settings2 className="w-3.5 h-3.5 shrink-0" />
                {aiStatus?.aiConfigured ? 'Gemini Ready' : 'Setup AI Key'}
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadAll()}
              title="Refresh"
              className="h-8 w-8 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 inline-flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            {canCreate && (
              <>
                <button
                  type="button"
                  onClick={() => openNewUploadModal(true)}
                  className="h-8 px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  Manual
                </button>
                <button
                  type="button"
                  onClick={() => openNewUploadModal(false)}
                  className="h-8 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shadow-sm shadow-indigo-500/20 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  Upload PO (AI)
                </button>
              </>
            )}
          </div>
        </div>

        {/* Row 2: Customer Dropdown + Search Input + Live Totals Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <ErpSelect
              uiSize="sm"
              value={customerFilter}
              onChange={(e) => setCustomerFilter(e.target.value)}
              wrapperClassName="w-48"
            >
              <option value="ALL">All Customers</option>
              {parties
                .filter((p) => p.roles.includes('CUSTOMER') || orders.some((o) => o.customerId === p.id))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </ErpSelect>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Search PO #, customer, bag..."
                className={`${erpControlClass('sm')} pl-8 w-56`}
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5 text-xs text-slate-500 whitespace-nowrap">
            <span>
              POs: <b className="text-slate-800">{filteredOrders.length}</b>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              Qty: <b className="text-indigo-700">{filteredTotalPcs.toLocaleString('en-IN')} PCS</b>
            </span>
            {canViewRates && (
              <>
                <span className="text-slate-300">|</span>
                <span>
                  Value: <b className="text-slate-900">{formatInr(filteredTotalValue, true)}</b>
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Customer Orders Listing Table (Single-Screen Fit: No Horizontal Scroll) */}
      <div className="flex-1 min-h-0 bg-white rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col overflow-hidden">
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
          <table className="w-full table-fixed text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className={ERP_THEAD_TR_CLS}>
                <th className="py-2.5 px-2 font-bold uppercase tracking-wider w-[4%] text-center">#</th>
                <th className="py-2.5 px-2 font-bold uppercase tracking-wider w-[15%]">Customer PO</th>
                <th className="py-2.5 px-2 font-bold uppercase tracking-wider w-[17%]">Customer</th>
                <th className="py-2.5 px-2 font-bold uppercase tracking-wider w-[21%]">Ordered Items &amp; Qty</th>
                <th className="py-2.5 px-2 font-bold uppercase tracking-wider w-[11%] text-right">Value</th>
                <th className="py-2.5 px-2 font-bold uppercase tracking-wider w-[13%]">Source</th>
                <th className="py-2.5 px-2 font-bold uppercase tracking-wider w-[10%]">Status</th>
                <th className="py-2.5 px-2 font-bold uppercase tracking-wider w-[9%] text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading && orders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    Loading Customer POs...
                  </td>
                </tr>
              ) : pagination.pagedItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-14 text-center">
                    <div className="max-w-md mx-auto space-y-2.5">
                      <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 mx-auto flex items-center justify-center">
                        <Sparkles className="w-5 h-5" />
                      </div>
                      <div className="text-sm font-bold text-slate-800">No Customer Purchase Orders Recorded Yet</div>
                      <p className="text-xs text-slate-500">
                        Upload any customer PO PDF or mobile photo (.pdf, .jpg, .png, .heic). Gemini 2.5 Flash reads the lines, detects new customers automatically, and opens a side-by-side screen for human verification.
                      </p>
                      {canCreate && (
                        <button
                          type="button"
                          onClick={() => openNewUploadModal(false)}
                          className="mt-1 h-9 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          Upload First Customer PO
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                pagination.pagedItems.map((ord, i) => {
                  const totalPcs = ord.items.reduce((s, it) => s + (Number(it.totalPcs) || 0), 0);
                  const firstDesc = ord.items[0]?.itemDescription || '—';
                  const itemsTooltip = ord.items
                    .map((it) => `${it.sNo}. ${it.itemDescription} (${Number(it.orderedQty).toLocaleString('en-IN')} ${it.uom})`)
                    .join('\n');
                  return (
                    <tr key={ord.id} className="hover:bg-indigo-50/25 transition-colors">
                      <td className="py-2.5 px-2 text-center font-semibold text-slate-400">
                        {pagination.startIndex + i + 1}
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="font-bold text-slate-900 truncate" title={ord.poNumber}>
                          {ord.poNumber}
                        </div>
                        <div className="flex items-center gap-1 text-[11px] text-slate-500 mt-0.5 truncate">
                          <span>{ord.poDate?.slice(0, 10)}</span>
                          {ord.amendmentNo && (
                            <span className="px-1 py-0.2 rounded bg-violet-50 border border-violet-200 text-[9px] font-bold text-violet-700 shrink-0">
                              Amd {ord.amendmentNo}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="font-semibold text-slate-800 truncate" title={ord.customer.name}>
                          {ord.customer.name}
                        </div>
                        <div
                          className="text-[11px] text-slate-500 truncate mt-0.5"
                          title={[ord.customer.partyCode, ord.customer.gstin].filter(Boolean).join(' · ')}
                        >
                          {ord.customer.gstin || ord.customer.partyCode}
                        </div>
                      </td>
                      <td className="py-2.5 px-2" title={itemsTooltip}>
                        <div className="font-medium text-slate-800 truncate">{firstDesc}</div>
                        <div className="flex items-center gap-1.5 mt-1 text-[11px]">
                          <span className="px-1.5 py-0.2 rounded bg-slate-100 border border-slate-200 font-semibold text-slate-700 shrink-0">
                            {ord.items.length} line{ord.items.length === 1 ? '' : 's'}
                          </span>
                          <span className="px-1.5 py-0.2 rounded bg-indigo-50 border border-indigo-200/70 font-semibold text-indigo-700 truncate">
                            {totalPcs.toLocaleString('en-IN')} PCS
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums">
                        <div className="font-bold text-slate-900 truncate">{formatInr(ord.grandTotal, canViewRates)}</div>
                        {canViewRates && <div className="text-[10px] text-slate-400">Incl. GST</div>}
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-medium text-slate-700 max-w-full">
                          {ord.sourceType === 'AI_IMAGE' ? (
                            <ImageIcon className="w-3 h-3 text-sky-600 shrink-0" />
                          ) : (
                            <FileText className="w-3 h-3 text-indigo-600 shrink-0" />
                          )}
                          <span className="truncate">
                            {ord.sourceType === 'MANUAL' ? 'Manual' : ord.aiMode === 'GEMINI_2_5_FLASH' ? 'Gemini' : 'Fallback'}
                            {ord.aiConfidence != null ? ` · ${Math.round(Number(ord.aiConfidence) * 100)}%` : ''}
                          </span>
                        </div>
                        {ord.verifiedBy && (
                          <div className="text-[10px] text-emerald-700 mt-0.5 truncate" title={`Verified by ${ord.verifiedBy.name}`}>
                            ✓ {ord.verifiedBy.name}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-2">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${
                            STATUS_BADGE[ord.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {ord.status === 'DRAFT_REVIEW' ? 'VERIFY' : ord.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 text-right">
                        <button
                          type="button"
                          onClick={() => void openExistingOrder(ord)}
                          className="h-7 px-2.5 rounded-lg border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <Eye className="w-3 h-3 shrink-0" />
                          <span>{ord.status === 'DRAFT_REVIEW' && canVerify ? 'Verify' : 'View'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <ErpPagination pagination={pagination} itemLabel="orders" />
      </div>

      {/* Tier-1 AI Setup & Cost Optimization Modal */}
      {showAiConfig && (
        <ErpFormModal
          title="AI Extraction & Cost Optimization Settings"
          subtitle="Configure Gemini API Key & Thinking Budget (saved securely in Company Profile)."
          badge={aiStatus?.aiConfigured ? `Active (${aiStatus.keyHint})` : 'Not Configured'}
          icon={<Sparkles className="w-4 h-4" />}
          maxWidth="lg"
          onClose={() => setShowAiConfig(false)}
          onSubmit={saveAiKeyConfig}
          submitLabel="Save AI Settings"
          submitting={savingAiKey}
        >
          <div className="p-5 space-y-4">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
              <div>
                <span className="font-semibold text-slate-800">Active Key Source:</span> {aiStatus?.keySource || 'NONE'}{' '}
                {aiStatus?.keyHint ? `(${aiStatus.keyHint})` : ''}
              </div>
              <div>
                Key is loaded from <code className="px-1 py-0.5 rounded bg-white border">apps/api/.env</code> or below DB setting and is never returned raw by APIs.
              </div>
            </div>

            <ErpField label="Thinking Budget (Cost & Speed Optimization)" required hint="Controls $2.50/1M reasoning tokens">
              <ErpSelect
                value={thinkingBudgetInput}
                onChange={(e) => setThinkingBudgetInput(e.target.value)}
              >
                <option value="0">0 — Economy / Fast (Disables extra reasoning tokens — Recommended)</option>
                <option value="512">512 — Balanced (Capped reasoning for dense handwritten scans)</option>
                <option value="1024">1024 — Deep Reasoning (Complex multi-table layouts)</option>
                <option value="-1">-1 — Dynamic Auto (Highest latency & token cost)</option>
              </ErpSelect>
            </ErpField>

            <ErpField label="Update Gemini API Key (Optional)" hint="Leave blank to keep existing key">
              <ErpInput
                type="password"
                value={geminiKeyInput}
                onChange={(e) => setGeminiKeyInput(e.target.value)}
                placeholder="AIzaSy... (leave blank if already configured)"
                autoComplete="off"
                disabled={clearStoredKey}
              />
            </ErpField>

            {aiStatus?.keySource === 'COMPANY_SETTINGS' && (
              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={clearStoredKey}
                  onChange={(e) => setClearStoredKey(e.target.checked)}
                  className="rounded accent-rose-600"
                />
                Clear stored DB API key (revert to apps/api/.env or local fallback)
              </label>
            )}
          </div>
        </ErpFormModal>
      )}

      {/* AI Usage & Costing Ledger Modal (VIEW_RATES Only) */}
      {showAiUsageModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
          onClick={() => setShowAiUsageModal(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-1 shrink-0 bg-gradient-to-r from-indigo-600 via-violet-500 to-emerald-500" />
            <div className="px-5 py-3.5 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center">
                  <BarChart3 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">
                    AI Token Usage &amp; API Costing Tracker
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {aiUsage
                      ? `Gemini 2.5 Flash · Input $${aiUsage.pricing.inputUsdPer1M}/1M · Output+Thinking $${aiUsage.pricing.outputUsdPer1M}/1M · Rate ₹${aiUsage.pricing.usdToInr}/$ · Thinking Budget: ${aiUsage.pricing.aiThinkingBudget}`
                      : 'Loading pricing & telemetry...'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void openAiUsageModal()}
                  className="h-8 px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingAiUsage ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => setShowAiUsageModal(false)}
                  className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
              {aiUsage ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {(
                      [
                        { title: 'Today', data: aiUsage.summary.today, accent: 'border-indigo-200 bg-indigo-50/40' },
                        { title: 'This Month', data: aiUsage.summary.thisMonth, accent: 'border-emerald-200 bg-emerald-50/40' },
                        { title: 'All Time Total', data: aiUsage.summary.allTime, accent: 'border-slate-200 bg-slate-50/70' },
                      ] as const
                    ).map((card) => (
                      <div key={card.title} className={`rounded-xl border p-3.5 space-y-1.5 ${card.accent}`}>
                        <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          <span>{card.title}</span>
                          <span>{card.data.aiCalls} AI Runs ({card.data.savedOrders} saved)</span>
                        </div>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xl font-extrabold text-slate-900">
                            ₹{card.data.costInr.toFixed(2)}
                          </span>
                          <span className="text-xs font-semibold text-slate-500">
                            (${card.data.costUsd.toFixed(4)})
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-2.5 gap-y-0.5">
                          <span>Tokens: <b>{card.data.totalTokens.toLocaleString('en-IN')}</b></span>
                          <span>Think: <b>{card.data.thoughtsTokens.toLocaleString('en-IN')}</b></span>
                          {card.data.avgLatencyMs > 0 && <span>Avg: <b>{(card.data.avgLatencyMs / 1000).toFixed(1)}s</b></span>}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700 flex items-center justify-between">
                      <span>Recent PO Extraction Telemetry (Last {aiUsage.recentLogs.length})</span>
                      {canConfigAi && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowAiUsageModal(false);
                            setThinkingBudgetInput(String(aiStatus?.aiThinkingBudget ?? 0));
                            setShowAiConfig(true);
                          }}
                          className="text-indigo-600 hover:underline font-semibold cursor-pointer"
                        >
                          Tune Thinking Budget
                        </button>
                      )}
                    </div>
                    <div className="overflow-x-auto max-h-72 overflow-y-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
                          <tr>
                            <th className="py-2 px-3 font-bold">Time</th>
                            <th className="py-2 px-3 font-bold">Document / Pages</th>
                            <th className="py-2 px-3 font-bold">PO / Buyer</th>
                            <th className="py-2 px-3 font-bold text-right">Input / Out / Think</th>
                            <th className="py-2 px-3 font-bold text-right">Speed</th>
                            <th className="py-2 px-3 font-bold text-right">Est. Cost</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {aiUsage.recentLogs.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-8 text-center text-slate-400">
                                No extraction runs logged yet. Upload any Customer PO to start tracking exact tokens &amp; cost.
                              </td>
                            </tr>
                          ) : (
                            aiUsage.recentLogs.map((log) => (
                              <tr key={log.id} className="hover:bg-slate-50/70">
                                <td className="py-2 px-3 whitespace-nowrap text-slate-500">
                                  <div>{new Date(log.createdAt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}</div>
                                  <div className="text-[10px] text-slate-400">{log.user?.name || 'System'}</div>
                                </td>
                                <td className="py-2 px-3 max-w-[200px]">
                                  <div className="font-medium text-slate-800 truncate" title={log.fileName}>
                                    {log.fileName}
                                  </div>
                                  <div className="text-[10px] text-slate-500">
                                    {log.aiMode === 'GEMINI_2_5_FLASH' ? `Gemini (TB:${log.thinkingBudget})` : log.aiMode} · {log.pagesSentCount}/{log.pageCount} pg
                                  </div>
                                </td>
                                <td className="py-2 px-3 max-w-[200px]">
                                  <div className="font-semibold text-slate-800 truncate">
                                    {log.flowType === 'VENDOR_INWARD' && (
                                      <span className="mr-1 px-1.5 py-0.2 rounded bg-teal-50 border border-teal-200 text-[9px] text-teal-700">
                                        Vendor Bill
                                      </span>
                                    )}
                                    {log.customerOrder?.poNumber || log.vendorInwardDocument?.invoiceNumber || log.extractedPoNumber || '—'}
                                    {(log.customerOrder || log.vendorInwardDocument) && (
                                      <span className="ml-1 px-1.5 py-0.2 rounded bg-emerald-50 border border-emerald-200 text-[9px] text-emerald-700">
                                        Saved
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] text-slate-500 truncate">{log.extractedBuyer || '—'}</div>
                                </td>
                                <td className="py-2 px-3 text-right whitespace-nowrap text-slate-600 font-mono text-[11px]">
                                  {log.promptTokens.toLocaleString('en-IN')} / {log.candidatesTokens.toLocaleString('en-IN')} / {log.thoughtsTokens.toLocaleString('en-IN')}
                                </td>
                                <td className="py-2 px-3 text-right whitespace-nowrap text-slate-600">
                                  {(log.latencyMs / 1000).toFixed(1)}s
                                </td>
                                <td className="py-2 px-3 text-right whitespace-nowrap font-bold text-slate-900">
                                  <div>₹{Number(log.estimatedCostInr).toFixed(2)}</div>
                                  <div className="text-[10px] font-normal text-slate-500">${Number(log.estimatedCostUsd).toFixed(4)}</div>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              ) : (
                <div className="py-10 text-center text-xs text-slate-400">Loading AI usage &amp; costing report...</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 50/50 Split-Screen AI Upload & Human Verification Workspace Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white rounded-2xl w-full max-w-[1520px] h-[94vh] border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
            {/* Top Gradient + Modal Header */}
            <div className="h-1 shrink-0 bg-gradient-to-r from-indigo-600 via-violet-500 to-sky-500" />
            <div className="px-4 sm:px-5 py-3 bg-gradient-to-r from-slate-50 via-white to-indigo-50/40 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm sm:text-base font-bold text-slate-900">
                      {editingOrderId
                        ? `Customer PO Verification — ${poNumber}`
                        : 'AI Customer PO Intake & Human Verification'}
                    </h3>
                    {aiMode && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                          aiMode === 'GEMINI_2_5_FLASH'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {aiMode === 'GEMINI_2_5_FLASH' ? 'Gemini 2.5 Flash' : 'Local Text Fallback'}
                        {aiConfidence != null ? ` · ${Math.round(aiConfidence * 100)}%` : ''}
                      </span>
                    )}
                    {canViewRates && extractUsage && extractUsage.totalTokens > 0 && (
                      <span
                        title={`Prompt: ${extractUsage.promptTokens}, Output: ${extractUsage.candidatesTokens}, Thinking: ${extractUsage.thoughtsTokens} (Budget: ${extractUsage.thinkingBudget})`}
                        className="px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-indigo-50 border-indigo-200 text-indigo-800"
                      >
                        {extractUsage.totalTokens.toLocaleString('en-IN')} tok · ₹{Number(extractUsage.estimatedCostInr ?? 0).toFixed(2)} · {(extractUsage.latencyMs / 1000).toFixed(1)}s
                      </span>
                    )}
                    {editingOrderId && (
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${STATUS_BADGE[orderStatusCurrent] || ''}`}>
                        {orderStatusCurrent}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">
                    Verify extracted buyer GSTIN, bag quantity multipliers, rates & line specs side-by-side against original Customer PO.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {!editingOrderId && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={extracting}
                    className="h-8 px-3 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {previewUrl ? 'Re-Upload PO File' : 'Choose PO File'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,application/pdf,image/*"
                className="hidden"
                onChange={(e) => void handleFileSelected(e.target.files?.[0])}
              />
            </div>

            {/* Split Body */}
            <div className="flex-1 min-h-0 flex flex-col lg:flex-row divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-hidden">
              {/* LEFT PANE: Original PO Document Viewer / Upload Dropzone */}
              <div className="w-full lg:w-[44%] h-[38vh] lg:h-full bg-slate-100/90 flex flex-col overflow-hidden shrink-0">
                <div className="px-3.5 py-2 bg-white/90 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span className="font-semibold text-slate-800 truncate">{previewFileName || 'No PO File Attached'}</span>
                    {previewPageMeta && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-medium text-slate-600 whitespace-nowrap">
                        {previewPageMeta}
                      </span>
                    )}
                  </div>
                  {previewUrl && (
                    <div className="flex items-center gap-1 shrink-0">
                      {previewMime.startsWith('image/') && (
                        <>
                          <button
                            type="button"
                            onClick={() => setImgZoom((z) => Math.max(0.5, z - 0.2))}
                            title="Zoom Out"
                            className="p-1 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
                          >
                            <ZoomOut className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setImgZoom((z) => Math.min(3, z + 0.2))}
                            title="Zoom In"
                            className="p-1 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
                          >
                            <ZoomIn className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setImgRotate((r) => (r + 90) % 360)}
                            title="Rotate 90°"
                            className="p-1 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <a
                        href={previewUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="p-1 rounded-lg hover:bg-slate-100 text-slate-600"
                        title="Open Full Document in New Tab"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      <a
                        href={previewUrl}
                        download={previewFileName || 'customer_po'}
                        className="p-1 rounded-lg hover:bg-slate-100 text-slate-600"
                        title="Download Original"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  )}
                </div>

                <div
                  className={`flex-1 min-h-0 relative overflow-auto flex items-center justify-center ${
                    previewUrl && previewMime === 'application/pdf' ? 'p-0' : 'p-2'
                  }`}
                >
                  {extracting ? (
                    <div className="bg-white rounded-2xl border border-indigo-200 px-6 py-8 text-center max-w-sm shadow-sm space-y-2.5">
                      <RefreshCw className="w-7 h-7 text-indigo-600 animate-spin mx-auto" />
                      <div className="text-sm font-bold text-slate-900">Extracting PO with Gemini AI...</div>
                      <p className="text-xs text-slate-500">
                        Normalizing file, trimming legal STCPO boilerplate pages, reading ordered quantities, and matching customer GSTIN & JPS bag SKUs.
                      </p>
                    </div>
                  ) : previewUrl ? (
                    previewMime === 'application/pdf' ? (
                      <iframe
                        key={previewUrl}
                        src={`${previewUrl}#navpanes=0&view=FitH`}
                        title={previewFileName || 'PO PDF Preview'}
                        className="w-full h-full border-0 bg-white"
                      />
                    ) : (
                      <div className="w-full h-full overflow-auto flex items-center justify-center">
                        <img
                          src={previewUrl}
                          alt={previewFileName || 'PO Image Preview'}
                          style={{
                            transform: `scale(${imgZoom}) rotate(${imgRotate}deg)`,
                            transformOrigin: 'center center',
                          }}
                          className="max-w-full max-h-full object-contain rounded-lg shadow transition-transform duration-150"
                        />
                      </div>
                    )
                  ) : (
                    <div
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const f = e.dataTransfer.files?.[0];
                        if (f) void handleFileSelected(f);
                      }}
                      onClick={() => !editingOrderId && fileInputRef.current?.click()}
                      className={`w-full max-w-md border-2 border-dashed border-indigo-300 bg-white/95 rounded-2xl p-6 text-center space-y-3 ${
                        !editingOrderId ? 'cursor-pointer hover:border-indigo-500 hover:bg-indigo-50/30 transition-colors' : ''
                      }`}
                    >
                      <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 mx-auto flex items-center justify-center">
                        <Upload className="w-6 h-6" />
                      </div>
                      <div className="text-sm font-bold text-slate-900">
                        {editingOrderId ? 'Manual PO (No Source File Attached)' : 'Drop Customer PO PDF or Photo Here'}
                      </div>
                      {!editingOrderId && (
                        <>
                          <p className="text-xs text-slate-500">
                            Supports SAP / ERP PDFs, scanned POs, WhatsApp screenshots & iPhone HEIC photos (auto-converted to JPEG).
                          </p>
                          <div className="flex flex-wrap justify-center gap-1.5 text-[10px] font-semibold text-indigo-700">
                            <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200">PDF / Image</span>
                            <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200">HEIC Supported</span>
                            <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200">Auto New Customer</span>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* RIGHT PANE: Human Verification Form */}
              <div className="flex-1 min-h-0 flex flex-col bg-white overflow-hidden">
                <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
                  {(extractError || formError) && (
                    <div className="p-4 bg-white">
                      <ErpBanner banner={{ type: 'err', text: extractError || formError || '' }} />
                    </div>
                  )}

                  {/* Warnings / Duplicate / Math Verification Alerts */}
                  {(aiWarnings.length > 0 || duplicateInfo?.exactDuplicateOrderId || mathAudit.hasMismatch) && (
                    <div className="p-4 bg-amber-50/70 space-y-2 text-xs">
                      {aiWarnings.map((w, idx) => (
                        <div key={idx} className="flex items-start gap-2 text-amber-900">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <span>{w}</span>
                        </div>
                      ))}
                      {duplicateInfo?.exactDuplicateOrderId && (
                        <div className="flex items-start gap-2 text-rose-800 font-semibold">
                          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          <span>
                            PO #{poNumber} already exists in Customer Orders! If this is an Amendment, enter an Amendment No (e.g. `1`) before saving.
                          </span>
                        </div>
                      )}
                      {mathAudit.warnings.map((mw, idx) => (
                        <div key={`m-${idx}`} className="flex items-start gap-2 text-rose-800">
                          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          <span>{mw}</span>
                        </div>
                      ))}
                      {hasWatermarkAlert && (
                        <label className="flex items-center gap-2 pt-1 font-semibold text-amber-950 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={watermarkAck}
                            onChange={(e) => setWatermarkAck(e.target.checked)}
                            className="w-4 h-4 rounded accent-amber-600"
                          />
                          I verified the DRAFT / UNAUTHORIZED watermark on the document and confirm this PO is approved for processing.
                        </label>
                      )}
                    </div>
                  )}

                  {/* SECTION 1: Customer Identification & Inline Onboarding */}
                  <ErpFormSection
                    step={1}
                    title="Customer Identity & Auto-Onboarding"
                    compact
                    rightSlot={
                      <div className="flex items-center gap-1.5">
                        {matchBadge && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              customerMode === 'NEW'
                                ? 'bg-amber-50 border-amber-300 text-amber-800'
                                : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            }`}
                          >
                            {matchBadge}
                          </span>
                        )}
                        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5">
                          <button
                            type="button"
                            onClick={() => setCustomerMode('EXISTING')}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                              customerMode === 'EXISTING' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600'
                            }`}
                          >
                            <Building2 className="w-3 h-3 inline mr-1" />
                            Existing Customer
                          </button>
                          <button
                            type="button"
                            onClick={() => setCustomerMode('NEW')}
                            disabled={!canAutoCreateParty}
                            title={
                              canAutoCreateParty
                                ? 'Auto-onboard unboarded buyer into Party Master cleanly'
                                : 'New customer onboarding requires Tier 1 or Tier 2 permission'
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                              customerMode === 'NEW' ? 'bg-amber-500 text-white shadow-2xs' : 'text-slate-600'
                            }`}
                          >
                            <UserPlus className="w-3 h-3 inline mr-1" />
                            New Customer
                          </button>
                        </div>
                      </div>
                    }
                  >
                    {customerMode === 'EXISTING' ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <ErpField label="Select Customer (Party Master)" required>
                          <ErpSearchSelect
                            options={partyOptions}
                            value={customerId}
                            onChange={(val) => setCustomerId(val)}
                            placeholder="Search buyer name, party code or GSTIN..."
                          />
                        </ErpField>
                        <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2 text-xs text-slate-600 flex flex-col justify-center">
                          {customerId ? (
                            (() => {
                              const p = parties.find((x) => x.id === customerId);
                              return p ? (
                                <>
                                  <div className="font-bold text-slate-900">{p.name}</div>
                                  <div className="text-[11px] text-slate-500">
                                    Code: {p.partyCode} · GSTIN: {p.gstin || 'N/A'} · {[p.city, p.state].filter(Boolean).join(', ')}
                                  </div>
                                </>
                              ) : null;
                            })()
                          ) : (
                            <span className="text-slate-400">
                              If customer isn&apos;t in the list, click &quot;New Customer&quot; to onboard &amp; save PO in one click.
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-amber-300/80 bg-amber-50/40 p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2 text-xs text-amber-900">
                          <span className="font-bold flex items-center gap-1.5">
                            <UserPlus className="w-3.5 h-3.5 text-amber-600" />
                            Unboarded Customer Detected — Pre-filled from PO (auto-saved into Party Master with role CUSTOMER)
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                          <ErpField label="Customer Legal Name" required className="sm:col-span-8">
                            <ErpInput
                              value={newCustomer.name}
                              onChange={(e) => {
                                const name = e.target.value;
                                setNewCustomer((prev) => ({
                                  ...prev,
                                  name,
                                  partyCode: suggestPartyCode(name || 'CUSTOMER', ['CUSTOMER']),
                                }));
                              }}
                              placeholder="e.g. ZYDUS WELLNESS PRODUCTS LTD"
                              className={uncertainCls('buyerName')}
                            />
                          </ErpField>
                          <ErpField label="Auto Party Code" className="sm:col-span-4">
                            <ErpInput
                              value={newCustomer.partyCode}
                              onChange={(e) => setNewCustomer((prev) => ({ ...prev, partyCode: e.target.value.toUpperCase() }))}
                              placeholder="CUS-..."
                            />
                          </ErpField>
                          <ErpField label="Customer GSTIN" className="sm:col-span-4">
                            <ErpInput
                              value={newCustomer.gstin}
                              onChange={(e) => {
                                const gstin = e.target.value.toUpperCase();
                                const derived = derivePanFromGstin(gstin);
                                setNewCustomer((prev) => ({ ...prev, gstin, pan: derived || prev.pan }));
                              }}
                              placeholder="15-char GSTIN"
                              className={uncertainCls('buyerGstin')}
                            />
                          </ErpField>
                          <ErpField label="PAN (Auto from GSTIN)" className="sm:col-span-4">
                            <ErpInput
                              value={newCustomer.pan}
                              onChange={(e) => setNewCustomer((prev) => ({ ...prev, pan: e.target.value.toUpperCase() }))}
                              placeholder="AAAAA0000A"
                            />
                          </ErpField>
                          <ErpField label="State" className="sm:col-span-2">
                            <ErpInput
                              value={newCustomer.state}
                              onChange={(e) => setNewCustomer((prev) => ({ ...prev, state: e.target.value }))}
                              placeholder="State"
                            />
                          </ErpField>
                          <ErpField label="City" className="sm:col-span-2">
                            <ErpInput
                              value={newCustomer.city}
                              onChange={(e) => setNewCustomer((prev) => ({ ...prev, city: e.target.value }))}
                              placeholder="City"
                            />
                          </ErpField>
                          <ErpField label="Contact Phone" className="sm:col-span-3">
                            <ErpInput
                              value={newCustomer.phone}
                              onChange={(e) => setNewCustomer((prev) => ({ ...prev, phone: e.target.value }))}
                              placeholder="Phone"
                            />
                          </ErpField>
                          <ErpField label="Contact Email" className="sm:col-span-3">
                            <ErpInput
                              type="email"
                              value={newCustomer.email}
                              onChange={(e) => setNewCustomer((prev) => ({ ...prev, email: e.target.value }))}
                              placeholder="Email"
                            />
                          </ErpField>
                          <ErpField label="Billing Address" className="sm:col-span-6">
                            <ErpInput
                              value={newCustomer.address}
                              onChange={(e) => setNewCustomer((prev) => ({ ...prev, address: e.target.value }))}
                              placeholder="Full Registered / Billing Address"
                            />
                          </ErpField>
                        </div>
                      </div>
                    )}
                  </ErpFormSection>

                  {/* SECTION 2: PO Header & Commercial Terms */}
                  <ErpFormSection step={2} title="PO Header, Dates & Commercial Terms" tinted>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      <ErpField label="Customer PO #" required>
                        <ErpInput
                          value={poNumber}
                          onChange={(e) => setPoNumber(e.target.value)}
                          placeholder="e.g. 4500076215"
                          className={uncertainCls('poNumber')}
                        />
                      </ErpField>
                      <ErpField label="PO Date" required>
                        <ErpInput
                          type="date"
                          value={poDate}
                          onChange={(e) => setPoDate(e.target.value)}
                        />
                      </ErpField>
                      <ErpField label="Delivery Due Date">
                        <ErpInput
                          type="date"
                          value={deliveryDate}
                          onChange={(e) => setDeliveryDate(e.target.value)}
                        />
                      </ErpField>
                      <ErpField label="Amendment No">
                        <ErpInput
                          value={amendmentNo}
                          onChange={(e) => setAmendmentNo(e.target.value)}
                          placeholder="Leave blank if original"
                        />
                      </ErpField>
                      <ErpField label="Payment Terms">
                        <ErpInput
                          value={paymentTerms}
                          onChange={(e) => setPaymentTerms(e.target.value)}
                          placeholder="e.g. 30 Days from GRN / Invoice"
                        />
                      </ErpField>
                      <ErpField label="Incoterms / Delivery Place">
                        <ErpInput
                          value={incoterms || shipToAddress}
                          onChange={(e) => {
                            setIncoterms(e.target.value);
                            setShipToAddress(e.target.value);
                          }}
                          placeholder="e.g. FOR Customer Plant"
                        />
                      </ErpField>
                    </div>
                  </ErpFormSection>

                  {/* SECTION 3: Verified PO Line Items + JPS FG SKU Mapping */}
                  <ErpFormSection
                    step={3}
                    title={`Verified Line Items (${lines.length})`}
                    rightSlot={
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={saveItemMappings}
                            onChange={(e) => setSaveItemMappings(e.target.checked)}
                            className="rounded accent-indigo-600"
                          />
                          Remember Customer SKU Mapping
                        </label>
                        <button
                          type="button"
                          onClick={() => setLines((prev) => [...prev, EMPTY_LINE(prev.length + 1)])}
                          className="h-8 px-3 rounded-xl bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Item Row
                        </button>
                      </div>
                    }
                  >
                    <div className="space-y-4">
                      {lines.map((row, idx) => {
                        const qty = Number(row.orderedQty) || 0;
                        const mult = Math.max(1, Number(row.pcsMultiplier) || 1);
                        const totalPcs = Math.round(qty * mult);
                        const taxable = round2(qty * (Number(row.unitRate) || 0));
                        const lineTotal = round2(taxable * (1 + (Number(row.gstRate) || 0) / 100));

                        return (
                          <div
                            key={idx}
                            className="rounded-xl border border-slate-200/90 bg-white shadow-2xs p-4 space-y-3.5"
                          >
                            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                              <div className="flex items-center gap-2">
                                <span className="px-2.5 py-0.5 rounded-lg bg-indigo-600 text-white text-[11px] font-bold">
                                  Row #{idx + 1}
                                </span>
                                {row.matchedBy && row.matchedBy !== 'UNMATCHED' && row.itemId && (
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-700">
                                    {row.matchedBy === 'CUSTOMER_MAPPING' ? 'Learned Customer SKU' : row.matchedBy === 'FUZZY_SKU' ? 'Auto-Matched SKU' : 'Linked SKU'}
                                  </span>
                                )}
                                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[11px] font-semibold text-slate-700">
                                  = {totalPcs.toLocaleString('en-IN')} Total PCS
                                </span>
                              </div>
                              <div className="flex items-center gap-3">
                                {canViewRates && (
                                  <span className="text-xs font-bold text-slate-900">
                                    Line Total: ₹{lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </span>
                                )}
                                {lines.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                    title="Remove Row"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Line Row 1: Description & JPS SKU Link (Uniform Height) */}
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                              <ErpField label="Customer Item Description" required className="sm:col-span-7">
                                <ErpInput
                                  value={row.itemDescription}
                                  onChange={(e) => updateLine(idx, { itemDescription: e.target.value })}
                                  placeholder="Bag / Pouch / Liner description on Customer PO"
                                  className={uncertainCls('items')}
                                />
                              </ErpField>
                              <ErpField label="Link to JPS Master SKU" className="sm:col-span-5">
                                <ErpSearchSelect
                                  options={itemOptions}
                                  value={row.itemId}
                                  onChange={(val) => updateLine(idx, { itemId: val, matchedBy: 'MANUAL' })}
                                  placeholder="Optional link to JPS FG SKU..."
                                />
                              </ErpField>
                            </div>

                            {/* Line Row 2: Qty, UOM, Multiplier, Rate */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                              <ErpField label="Ordered Qty" required>
                                <input
                                  type="number"
                                  step="0.001"
                                  value={row.orderedQty}
                                  onChange={(e) => updateLine(idx, { orderedQty: e.target.value })}
                                  className={`${erpControlClass('sm')} h-9 w-full`}
                                />
                              </ErpField>
                              <ErpField label="UOM">
                                <ErpSelect
                                  uiSize="sm"
                                  wrapperClassName="w-full"
                                  className="!h-9"
                                  value={row.uom}
                                  onChange={(e) => updateLine(idx, { uom: e.target.value })}
                                >
                                  <option value="NOS">NOS</option>
                                  <option value="TS">TS (×1000)</option>
                                  <option value="PCS">PCS</option>
                                  <option value="SETS">SETS</option>
                                  <option value="KG">KG</option>
                                </ErpSelect>
                              </ErpField>
                              <ErpField label="PCS Multiplier">
                                <input
                                  type="number"
                                  min={1}
                                  value={row.pcsMultiplier}
                                  onChange={(e) => updateLine(idx, { pcsMultiplier: e.target.value })}
                                  className={`${erpControlClass('sm')} h-9 w-full`}
                                />
                              </ErpField>
                              {canViewRates ? (
                                <ErpField label="Unit Rate (₹)">
                                  <input
                                    type="number"
                                    step="0.0001"
                                    value={row.unitRate}
                                    onChange={(e) => updateLine(idx, { unitRate: e.target.value })}
                                    className={`${erpControlClass('sm')} h-9 w-full`}
                                  />
                                </ErpField>
                              ) : (
                                <div className="flex items-end pb-2 text-xs text-slate-400">
                                  Rates masked
                                </div>
                              )}
                            </div>

                            {/* Line Row 3: GST %, Buyer Material Code, HSN, Line Delivery Date */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                              {canViewRates ? (
                                <ErpField label="GST %">
                                  <ErpSelect
                                    uiSize="sm"
                                    wrapperClassName="w-full"
                                    className="!h-9"
                                    value={row.gstRate}
                                    onChange={(e) => updateLine(idx, { gstRate: e.target.value })}
                                  >
                                    <option value="18">18%</option>
                                    <option value="12">12%</option>
                                    <option value="5">5%</option>
                                    <option value="0">0%</option>
                                  </ErpSelect>
                                </ErpField>
                              ) : (
                                <div />
                              )}
                              <ErpField label="Buyer Item Code">
                                <input
                                  type="text"
                                  value={row.buyerItemCode}
                                  onChange={(e) => updateLine(idx, { buyerItemCode: e.target.value })}
                                  placeholder="Mat Code"
                                  className={`${erpControlClass('sm')} h-9 w-full`}
                                />
                              </ErpField>
                              <ErpField label="HSN Code">
                                <input
                                  type="text"
                                  value={row.hsnCode}
                                  onChange={(e) => updateLine(idx, { hsnCode: e.target.value })}
                                  placeholder="39232990"
                                  className={`${erpControlClass('sm')} h-9 w-full`}
                                />
                              </ErpField>
                              <ErpField label="Line Delv Date">
                                <input
                                  type="date"
                                  value={row.deliveryDate}
                                  onChange={(e) => updateLine(idx, { deliveryDate: e.target.value })}
                                  className={`${erpControlClass('sm')} h-9 w-full`}
                                />
                              </ErpField>
                            </div>

                            {/* Line Row 4: Labeled Technical Bag Specifications */}
                            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-2.5 border-t border-slate-100">
                              <div>
                                <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">Size</label>
                                <input
                                  type="text"
                                  value={row.sizeLabel}
                                  onChange={(e) => updateLine(idx, { sizeLabel: e.target.value })}
                                  placeholder="21.5x42 in"
                                  className={`${erpControlClass('xs')} w-full`}
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">Weight (Gms)</label>
                                <input
                                  type="text"
                                  value={row.weightGms}
                                  onChange={(e) => updateLine(idx, { weightGms: e.target.value })}
                                  placeholder="240g"
                                  className={`${erpControlClass('xs')} w-full`}
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">Micron / GSM</label>
                                <input
                                  type="text"
                                  value={row.micron}
                                  onChange={(e) => updateLine(idx, { micron: e.target.value })}
                                  placeholder="Optional"
                                  className={`${erpControlClass('xs')} w-full`}
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">Liner Spec</label>
                                <input
                                  type="text"
                                  value={row.liner}
                                  onChange={(e) => updateLine(idx, { liner: e.target.value })}
                                  placeholder="Optional"
                                  className={`${erpControlClass('xs')} w-full`}
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">QC / Print Notes</label>
                                <input
                                  type="text"
                                  value={row.qcNotes}
                                  onChange={(e) => updateLine(idx, { qcNotes: e.target.value })}
                                  placeholder="Optional"
                                  className={`${erpControlClass('xs')} w-full`}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="pt-3">
                      <ErpField label="Order Verification Notes / Remarks">
                        <ErpTextarea
                          rows={2}
                          value={remarks}
                          onChange={(e) => setRemarks(e.target.value)}
                          placeholder="Internal production or QC notes verified from Customer PO..."
                        />
                      </ErpField>
                    </div>
                  </ErpFormSection>
                </div>

                {/* Sticky Bottom Verification Bar */}
                <div className="shrink-0 px-4 sm:px-5 py-3 bg-gradient-to-r from-slate-50 to-slate-100/80 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    {canViewRates && (
                      <>
                        <div>
                          <span className="text-slate-500">Taxable:</span>{' '}
                          <span className="font-bold text-slate-800">{formatInr(mathAudit.computedSubtotal, true)}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">GST:</span>{' '}
                          <span className="font-bold text-slate-800">{formatInr(mathAudit.computedGst, true)}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">Grand Total:</span>{' '}
                          <span className="font-bold text-indigo-700 text-sm">{formatInr(mathAudit.computedGrandTotal, true)}</span>
                        </div>
                      </>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                        mathAudit.hasMismatch
                          ? 'bg-rose-50 border-rose-200 text-rose-700'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      }`}
                    >
                      {mathAudit.hasMismatch ? (
                        <>
                          <AlertTriangle className="w-3 h-3" />
                          Delta ₹{mathAudit.maxDelta}
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3 h-3" />
                          Math Verified
                        </>
                      )}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setModalOpen(false)}
                      className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      Cancel
                    </button>
                    {canCreate && (
                      <button
                        type="button"
                        disabled={submitting || extracting}
                        onClick={() => void saveOrder('DRAFT_REVIEW')}
                        className="h-9 px-3.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-900 disabled:opacity-50 cursor-pointer"
                      >
                        <Layers className="w-3.5 h-3.5 inline mr-1" />
                        Save Draft
                      </button>
                    )}
                    {canVerify && (
                      <button
                        type="button"
                        disabled={submitting || extracting}
                        onClick={() => void saveOrder('CONFIRMED')}
                        className="h-9 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs sm:text-sm font-semibold shadow-sm shadow-emerald-500/20 disabled:opacity-50 cursor-pointer"
                      >
                        {submitting ? 'Saving...' : 'Verify & Confirm PO'}
                      </button>
                    )}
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
