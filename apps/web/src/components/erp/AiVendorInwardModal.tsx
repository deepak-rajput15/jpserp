import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CATEGORY_BY_CODE,
  KEY_CATEGORIES,
  computeVendorInvoiceMathAudit,
  derivePanFromGstin,
  distributeWeightAcrossUnits,
  hasPermission,
  round2,
  suggestPartyCode,
} from '@jps/shared';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Layers,
  Plus,
  RotateCw,
  Sparkles,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiFetch, apiFetchBlob, apiFetchNdjsonStream, type SessionUser } from '../../lib/api';
import {
  AI_VENDOR_PIPELINE_STAGES,
  AiExtractionProgressStepper,
  type AiPipelineStageKey,
  type AiPipelineStepState,
} from './AiExtractionProgressStepper';
import { ErpField, ErpFormSection, ErpInput, ErpSearchSelect, ErpSelect } from './ErpFormKit';
import {
  calcFilmRollMtr,
  getCategoryUnitMeta,
  PlasticFilmRollsEditor,
  resolveDraftRowNetKg,
  type FilmRollDraft,
} from './PlasticFilmRollsEditor';

export interface AiVendorItemOption {
  id: string;
  skuCode: string;
  displayName: string;
  aliases?: string[];
  attributes: Record<string, unknown>;
  category: { code: string; name: string };
}

export interface AiVendorPartyOption {
  id: string;
  name: string;
  partyCode: string;
  suppliedCategories?: string[];
}

export interface AiVendorCommitSuccess {
  inwardDocumentId: string | null;
  createdVendor: { id: string; partyCode: string; name: string } | null;
  unitsCount: number;
  totalNetKg: number;
}

interface ExtractLinePayload {
  sNo: number;
  rawDescription: string;
  hsnCode: string;
  inferredCategoryCode: string;
  rawPackaging: string;
  unitCount: number;
  packSizeKg: number | null;
  billedQtyKg: number;
  uom: string;
  unitRate: number;
  gstRate: number;
  taxableAmount: number;
  rollWeightsKg: number[];
}

interface ExtractResponsePayload {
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
    aiMode: 'GEMINI_2_5_FLASH' | 'TEXT_HEURISTIC_NO_API_KEY' | 'TEXT_HEURISTIC_FALLBACK';
    warnings: string[];
    draft: {
      vendorName: string;
      vendorGstin: string;
      vendorPan: string;
      vendorAddress: string;
      vendorCity: string;
      vendorState: string;
      vendorPincode: string;
      vendorPhone: string;
      vendorEmail: string;
      manufacturerBrand: string;
      invoiceNumber: string;
      invoiceDate: string;
      gateReceivedDate: string;
      poNumber: string;
      vehicleNo: string;
      ewayBillNo: string;
      freightAmount: number;
      grandTotal: number;
      confidence: number;
      uncertainFields: string[];
      remarks: string;
      items: ExtractLinePayload[];
    };
    aiExtractedRaw: unknown;
    usage: {
      thinkingBudget: number;
      latencyMs: number;
      promptTokens: number;
      candidatesTokens: number;
      thoughtsTokens: number;
      totalTokens: number;
      estimatedCostInr: number | null;
    };
  };
  usageLogId: string;
  matching: {
    vendorMatch: {
      matchedVendor: {
        id: string;
        partyCode: string;
        name: string;
        gstin?: string | null;
      } | null;
      matchMethod: 'GSTIN_EXACT' | 'NAME_EXACT' | 'NAME_FUZZY' | 'UNMATCHED';
      matchScore: number;
      newVendorSuggestion: {
        name: string;
        partyCode: string;
        roles: Array<'VENDOR' | 'MANUFACTURER'>;
        suppliedCategories: string[];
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
    manufacturerSuggestion: string;
    openPos: Array<{
      id: string;
      poNumber: string;
      poDate: string;
      status: string;
      supplierName: string;
      items: Array<{
        id: string;
        itemId: string;
        displayName: string;
        orderedQty: number;
        pendingQty: number;
        uom: string;
      }>;
    }>;
    recommendedPoId: string | null;
    duplicateInfo: {
      isDuplicate: boolean;
      existingCount: number;
      message: string | null;
    };
    itemMatches: Array<{
      sNo: number;
      matchedItemId: string | null;
      matchedSkuCode: string | null;
      matchedDisplayName: string | null;
      matchedCategoryCode: string | null;
      matchedBy: 'VENDOR_MAPPING' | 'OPEN_PO' | 'ALIAS_PARSER' | 'FUZZY_SKU' | 'UNMATCHED';
      matchScore: number;
      poItemId: string | null;
    }>;
  };
  capabilities: {
    canAutoCreateVendor: boolean;
    canEditMasterAlias: boolean;
    canViewRates: boolean;
  };
}

interface DraftInwardLine {
  sNo: number;
  include: boolean;
  rawDescription: string;
  hsnCode: string;
  rawPackaging: string;
  categoryCode: string;
  itemId: string;
  matchedBy: 'VENDOR_MAPPING' | 'OPEN_PO' | 'ALIAS_PARSER' | 'FUZZY_SKU' | 'UNMATCHED' | 'MANUAL';
  poItemId: string;
  rollNo: string;
  grossKg: string;
  coreKg: string;
  netKg: string;
  nosCount: string;
  packSizeKg: string;
  mtrMode: 'AUTO' | 'MANUAL';
  mtr: string;
  ratePerKg: string;
  gstRate: string;
  rememberAlias: boolean;
  splitMode: boolean;
  rolls: FilmRollDraft[];
}

export interface StoredVendorBillMeta {
  id: string;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  inwardDate: string;
  vendorNameRaw: string | null;
  vendorGstin: string | null;
  manufacturerName: string | null;
  vehicleNo: string | null;
  grandTotal: string | number | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number;
  aiMode: string | null;
  aiConfidence: string | number | null;
  createdAt: string;
  vendor: { id: string; partyCode: string; name: string } | null;
  uploadedBy: { id: string; name: string } | null;
  _count: { stockUnits: number };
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
  const blob = new Blob([bytes], { type: mimeType || 'application/octet-stream' });
  return URL.createObjectURL(blob);
}

const MATCH_BADGE: Record<DraftInwardLine['matchedBy'], { label: string; cls: string }> = {
  VENDOR_MAPPING: { label: 'Learned Alias', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  OPEN_PO: { label: 'Open PO Match', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  ALIAS_PARSER: { label: 'Spec Parser', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  FUZZY_SKU: { label: 'Fuzzy Match', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  UNMATCHED: { label: 'Pick Master SKU', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  MANUAL: { label: 'Manual Row', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
};

const EMPTY_LINE = (sNo: number): DraftInwardLine => ({
  sNo,
  include: true,
  rawDescription: '',
  hsnCode: '',
  rawPackaging: '',
  categoryCode: 'ALL',
  itemId: '',
  matchedBy: 'MANUAL',
  poItemId: '',
  rollNo: '',
  grossKg: '',
  coreKg: '',
  netKg: '',
  nosCount: '1',
  packSizeKg: '',
  mtrMode: 'MANUAL',
  mtr: '',
  ratePerKg: '',
  gstRate: '18',
  rememberAlias: false,
  splitMode: false,
  rolls: [{ rollNo: '', netKg: '', mtr: '' }],
});

function createInitialPipelineSteps(): Record<AiPipelineStageKey, AiPipelineStepState> {
  return {
    UPLOAD: { status: 'pending', detail: AI_VENDOR_PIPELINE_STAGES[0].defaultDetail },
    NORMALIZE: { status: 'pending', detail: AI_VENDOR_PIPELINE_STAGES[1].defaultDetail },
    AI_VISION: { status: 'pending', detail: AI_VENDOR_PIPELINE_STAGES[2].defaultDetail },
    MATCHING: { status: 'pending', detail: AI_VENDOR_PIPELINE_STAGES[3].defaultDetail },
    AUDIT: { status: 'pending', detail: AI_VENDOR_PIPELINE_STAGES[4].defaultDetail },
  };
}

export function AiVendorInwardModal({
  open,
  user,
  allItems,
  vendors,
  manufacturers,
  onClose,
  onSaved,
}: {
  open: boolean;
  user: SessionUser;
  allItems: AiVendorItemOption[];
  vendors: AiVendorPartyOption[];
  manufacturers: AiVendorPartyOption[];
  onClose: () => void;
  onSaved: (res: AiVendorCommitSuccess) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canAutoCreateVendor = hasPermission(user, 'PARTY_CREATE');
  const canViewRates = user.effectiveCanViewRates;

  // Document viewer state
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pipelineStartedAt, setPipelineStartedAt] = useState<number>(() => Date.now());
  const [processingFileMeta, setProcessingFileMeta] = useState<{ name: string; size: number }>({
    name: '',
    size: 0,
  });
  const [activeStage, setActiveStage] = useState<AiPipelineStageKey>('UPLOAD');
  const [pipelineSteps, setPipelineSteps] = useState<Record<AiPipelineStageKey, AiPipelineStepState>>(
    createInitialPipelineSteps
  );
  const [formErr, setFormErr] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewMime, setPreviewMime] = useState('');
  const [previewFileName, setPreviewFileName] = useState('');
  const [previewMeta, setPreviewMeta] = useState('');
  const [imgZoom, setImgZoom] = useState(1);
  const [imgRotate, setImgRotate] = useState(0);
  const [normalizedFile, setNormalizedFile] = useState<ExtractResponsePayload['extraction']['normalizedFile'] | null>(null);

  // Extraction metadata
  const [usageLogId, setUsageLogId] = useState<string | null>(null);
  const [aiMode, setAiMode] = useState<string | null>(null);
  const [aiModel, setAiModel] = useState<string>('gemini-2.5-flash');
  const [aiConfidence, setAiConfidence] = useState<number | null>(null);
  const [aiWarnings, setAiWarnings] = useState<string[]>([]);
  const [aiExtractedRaw, setAiExtractedRaw] = useState<unknown>(null);
  const [extractUsage, setExtractUsage] = useState<ExtractResponsePayload['extraction']['usage'] | null>(null);

  // Duplicate guard
  const [dupMessage, setDupMessage] = useState<string | null>(null);
  const [duplicateAck, setDuplicateAck] = useState(false);

  // Vendor & Header fields
  const [vendorMode, setVendorMode] = useState<'EXISTING' | 'NEW'>('EXISTING');
  const [vendorId, setVendorId] = useState('');
  const [vendorNameRaw, setVendorNameRaw] = useState('');
  const [vendorGstinRaw, setVendorGstinRaw] = useState('');
  const [newVendorName, setNewVendorName] = useState('');
  const [newVendorCode, setNewVendorCode] = useState('');
  const [newVendorGstin, setNewVendorGstin] = useState('');
  const [newVendorPan, setNewVendorPan] = useState('');
  const [newVendorCity, setNewVendorCity] = useState('');
  const [newVendorState, setNewVendorState] = useState('');
  const [newVendorAddress, setNewVendorAddress] = useState('');
  const [newVendorEmail, setNewVendorEmail] = useState('');
  const [newVendorCategories, setNewVendorCategories] = useState<string[]>([]);

  const [companyName, setCompanyName] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [gateStampNote, setGateStampNote] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [ewayBillNo, setEwayBillNo] = useState('');
  const [freightAmount, setFreightAmount] = useState('0');
  const [extractedGrandTotal, setExtractedGrandTotal] = useState('0');
  const [remarks, setRemarks] = useState('');

  // Open PO matching
  const [openPos, setOpenPos] = useState<ExtractResponsePayload['matching']['openPos']>([]);
  const [linkedPoId, setLinkedPoId] = useState('');

  // Items
  const [lines, setLines] = useState<DraftInwardLine[]>([EMPTY_LINE(1)]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function resetAll() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setPreviewMime('');
    setPreviewFileName('');
    setPreviewMeta('');
    setImgZoom(1);
    setImgRotate(0);
    setNormalizedFile(null);
    setUsageLogId(null);
    setAiMode(null);
    setAiConfidence(null);
    setAiWarnings([]);
    setAiExtractedRaw(null);
    setExtractUsage(null);
    setDupMessage(null);
    setDuplicateAck(false);
    setVendorMode('EXISTING');
    setVendorId('');
    setVendorNameRaw('');
    setVendorGstinRaw('');
    setNewVendorName('');
    setNewVendorCode('');
    setNewVendorGstin('');
    setNewVendorPan('');
    setNewVendorCity('');
    setNewVendorState('');
    setNewVendorAddress('');
    setNewVendorEmail('');
    setNewVendorCategories([]);
    setCompanyName('');
    setInvoiceNumber('');
    setInvoiceDate('');
    setEntryDate(new Date().toISOString().slice(0, 10));
    setGateStampNote('');
    setVehicleNo('');
    setEwayBillNo('');
    setFreightAmount('0');
    setExtractedGrandTotal('0');
    setRemarks('');
    setOpenPos([]);
    setLinkedPoId('');
    setLines([EMPTY_LINE(1)]);
    setFormErr('');
  }

  function updatePreview(b64: string, mime: string, name: string, meta: string) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(base64ToBlobUrl(b64, mime));
    setPreviewMime(mime);
    setPreviewFileName(name);
    setPreviewMeta(meta);
    setImgZoom(1);
    setImgRotate(0);
  }

  async function handleFileSelected(file?: File | null) {
    if (!file) return;
    setFormErr('');
    const t0 = Date.now();
    const stageTimes: Partial<Record<AiPipelineStageKey, number>> = { UPLOAD: t0 };
    const stageOrder: AiPipelineStageKey[] = ['UPLOAD', 'NORMALIZE', 'AI_VISION', 'MATCHING', 'AUDIT'];

    setPipelineStartedAt(t0);
    setProcessingFileMeta({ name: file.name, size: file.size });
    setActiveStage('UPLOAD');
    const initSteps = createInitialPipelineSteps();
    initSteps.UPLOAD = {
      status: 'active',
      detail: `Encoding ${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)...`,
    };
    setPipelineSteps(initSteps);
    setExtracting(true);

    try {
      const b64 = await readFileAsBase64(file);
      const uploadDoneAt = Date.now();
      stageTimes.NORMALIZE = uploadDoneAt;
      setActiveStage('NORMALIZE');
      setPipelineSteps((prev) => ({
        ...prev,
        UPLOAD: {
          status: 'done',
          detail: `Sent ${Math.max(1, Math.round(file.size / 1024))} KB payload to ERP server`,
          durationMs: uploadDoneAt - t0,
        },
        NORMALIZE: {
          status: 'active',
          detail: 'Receiving & optimizing invoice file for Gemini AI...',
        },
      }));

      const res = await apiFetchNdjsonStream<ExtractResponsePayload>(
        '/api/v1/inventory/ai-inward/extract?stream=1',
        {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
            fileBase64: b64,
          }),
        },
        (ev) => {
          if (ev.type !== 'stage' || !ev.stage) return;
          const stKey = ev.stage as AiPipelineStageKey;
          const idx = stageOrder.indexOf(stKey);
          if (idx < 0) return;

          const now = Date.now();
          if (!stageTimes[stKey]) stageTimes[stKey] = now;
          const isDone = ev.status === 'done';

          if (!isDone) {
            setActiveStage(stKey);
          } else if (idx + 1 < stageOrder.length) {
            const nextKey = stageOrder[idx + 1];
            if (!stageTimes[nextKey]) stageTimes[nextKey] = now;
            setActiveStage(nextKey);
          }

          setPipelineSteps((prev) => {
            const next = { ...prev };
            for (let k = 0; k < idx; k++) {
              const prevKey = stageOrder[k];
              if (next[prevKey].status !== 'done') {
                next[prevKey] = {
                  ...next[prevKey],
                  status: 'done',
                  durationMs: next[prevKey].durationMs ?? Math.max(50, now - (stageTimes[prevKey] ?? t0)),
                };
              }
            }
            next[stKey] = {
              status: isDone ? 'done' : 'active',
              detail: ev.detail || next[stKey].detail,
              durationMs: isDone ? Math.max(50, now - (stageTimes[stKey] ?? now)) : undefined,
            };
            return next;
          });
        }
      );

      const { extraction, matching } = res;
      const nf = extraction.normalizedFile;
      const pageMeta =
        nf.sourceType === 'AI_PDF'
          ? `${nf.pageCount} pg PDF`
          : nf.convertedFromHeic
            ? 'HEIC → JPEG'
            : 'Image';

      setNormalizedFile(nf);
      updatePreview(nf.fileBase64, nf.mimeType, nf.fileName, pageMeta);
      setUsageLogId(res.usageLogId);
      setAiMode(extraction.aiMode);
      setAiModel(extraction.aiModel);
      setAiConfidence(extraction.draft.confidence);
      setAiWarnings(extraction.warnings || []);
      setAiExtractedRaw(extraction.aiExtractedRaw);
      setExtractUsage(extraction.usage);
      setDupMessage(matching.duplicateInfo?.isDuplicate ? matching.duplicateInfo.message : null);
      setDuplicateAck(false);

      const d = extraction.draft;
      setVendorNameRaw(d.vendorName || '');
      setVendorGstinRaw(d.vendorGstin || '');
      setCompanyName(matching.manufacturerSuggestion || d.manufacturerBrand || '');
      setInvoiceNumber(d.invoiceNumber || '');
      setInvoiceDate(d.invoiceDate || '');
      if (d.gateReceivedDate) {
        setEntryDate(d.gateReceivedDate);
        setGateStampNote(`Gate stamp: ${d.gateReceivedDate}`);
      } else if (d.invoiceDate) {
        setEntryDate(d.invoiceDate);
        setGateStampNote(`From invoice date (${d.invoiceDate})`);
      } else {
        setEntryDate(new Date().toISOString().slice(0, 10));
        setGateStampNote('');
      }
      setVehicleNo(d.vehicleNo || '');
      setEwayBillNo(d.ewayBillNo || '');
      setFreightAmount(d.freightAmount ? String(d.freightAmount) : '0');
      setExtractedGrandTotal(d.grandTotal ? String(d.grandTotal) : '0');
      setRemarks(d.remarks || '');

      if (matching.vendorMatch.matchedVendor) {
        setVendorMode('EXISTING');
        setVendorId(matching.vendorMatch.matchedVendor.id);
      } else {
        setVendorMode(canAutoCreateVendor ? 'NEW' : 'EXISTING');
        setVendorId('');
        const sug = matching.vendorMatch.newVendorSuggestion;
        if (sug) {
          setNewVendorName(sug.name || '');
          setNewVendorCode(sug.partyCode || '');
          setNewVendorGstin(sug.gstin || '');
          setNewVendorPan(sug.pan || derivePanFromGstin(sug.gstin) || '');
          setNewVendorCity(sug.city || '');
          setNewVendorState(sug.state || '');
          setNewVendorAddress(sug.address || '');
          setNewVendorEmail(sug.email || '');
          setNewVendorCategories(sug.suppliedCategories || []);
        }
      }

      setOpenPos(matching.openPos || []);
      setLinkedPoId(matching.recommendedPoId || '');

      const matchBySNo = new Map(matching.itemMatches.map((m) => [m.sNo, m]));
      const itemMap = new Map(allItems.map((it) => [it.id, it]));

      if (d.items.length > 0) {
        const mappedLines: DraftInwardLine[] = d.items.map((it) => {
          const m = matchBySNo.get(it.sNo);
          const matchedItem = m?.matchedItemId ? itemMap.get(m.matchedItemId) : undefined;
          const catCode = m?.matchedCategoryCode || matchedItem?.category.code || it.inferredCategoryCode || 'ALL';
          const gmsPerMtr = Number(matchedItem?.attributes?.gmsPerMtr || 0);
          const hasRollSlip = Array.isArray(it.rollWeightsKg) && it.rollWeightsKg.length > 1;
          const unitCount = Math.max(1, it.unitCount || (hasRollSlip ? it.rollWeightsKg.length : 1));
          const autoSplitUnits = hasRollSlip || unitCount > 1;
          const rollDrafts: FilmRollDraft[] = hasRollSlip
            ? it.rollWeightsKg.map((w) => ({
                rollNo: '',
                grossKg: '',
                coreKg: '',
                netKg: String(w),
                mtr: gmsPerMtr > 0 ? calcFilmRollMtr(w, gmsPerMtr) : '',
              }))
            : unitCount > 1
              ? distributeWeightAcrossUnits(it.billedQtyKg, unitCount, it.packSizeKg).map((w) => ({
                  rollNo: '',
                  grossKg: '',
                  coreKg: '',
                  netKg: w > 0 ? String(w) : '',
                  mtr: gmsPerMtr > 0 && w > 0 ? calcFilmRollMtr(w, gmsPerMtr) : '',
                }))
              : [
                  {
                    rollNo: '',
                    grossKg: '',
                    coreKg: '',
                    netKg: it.billedQtyKg ? String(it.billedQtyKg) : '',
                    mtr:
                      catCode === 'PLASTIC_FILM' && gmsPerMtr > 0 && it.billedQtyKg > 0
                        ? calcFilmRollMtr(it.billedQtyKg, gmsPerMtr)
                        : '',
                  },
                ];

          return {
            sNo: it.sNo,
            include: true,
            rawDescription: it.rawDescription || '',
            hsnCode: it.hsnCode || '',
            rawPackaging: it.rawPackaging || '',
            categoryCode: catCode,
            itemId: m?.matchedItemId || '',
            matchedBy: m?.matchedBy || 'UNMATCHED',
            poItemId: m?.poItemId || '',
            rollNo: '',
            grossKg: '',
            coreKg: '',
            netKg: it.billedQtyKg ? String(it.billedQtyKg) : '',
            nosCount: String(unitCount),
            packSizeKg: it.packSizeKg != null ? String(it.packSizeKg) : '',
            mtrMode: catCode === 'PLASTIC_FILM' && gmsPerMtr > 0 ? 'AUTO' : 'MANUAL',
            mtr:
              catCode === 'PLASTIC_FILM' && gmsPerMtr > 0 && it.billedQtyKg > 0
                ? calcFilmRollMtr(it.billedQtyKg, gmsPerMtr)
                : '',
            ratePerKg: canViewRates && it.unitRate > 0 ? String(it.unitRate) : '',
            gstRate: it.gstRate ? String(it.gstRate) : '18',
            rememberAlias: Boolean(it.rawDescription),
            splitMode: autoSplitUnits,
            rolls: rollDrafts,
          };
        });
        setLines(mappedLines);
      } else {
        setLines([EMPTY_LINE(1)]);
      }
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Failed to parse vendor bill document');
    } finally {
      setExtracting(false);
    }
  }

  const itemById = useMemo(() => new Map(allItems.map((it) => [it.id, it])), [allItems]);

  const vendorOptions = useMemo(
    () =>
      vendors.map((v) => ({
        value: v.id,
        label: v.name,
        sublabel: `${v.partyCode}${v.suppliedCategories?.length ? ` · ${v.suppliedCategories.join(', ')}` : ''}`,
      })),
    [vendors]
  );

  const selectedOpenPo = useMemo(
    () => openPos.find((p) => p.id === linkedPoId) || null,
    [openPos, linkedPoId]
  );

  const mathAudit = useMemo(() => {
    return computeVendorInvoiceMathAudit(
      lines.map((l) => {
        const netKg = l.splitMode
          ? l.rolls.reduce((s, r) => s + resolveDraftRowNetKg(r), 0)
          : (Number(l.netKg) || Math.max(0, (Number(l.grossKg) || 0) - (Number(l.coreKg) || 0)));
        return {
          sNo: l.sNo,
          include: l.include,
          netKg,
          ratePerKg: Number(l.ratePerKg) || 0,
          gstRate: Number(l.gstRate) || 18,
        };
      }),
      {
        freightAmount: Number(freightAmount) || 0,
        extractedGrandTotal: Number(extractedGrandTotal) || 0,
      }
    );
  }, [lines, freightAmount, extractedGrandTotal]);

  const includedCount = lines.filter((l) => l.include).length;
  const totalCheckedNetKg = useMemo(() => {
    return round2(
      lines
        .filter((l) => l.include)
        .reduce((sum, l) => {
          const lineKg = l.splitMode
            ? l.rolls.reduce((rs, r) => rs + resolveDraftRowNetKg(r), 0)
            : Number(l.netKg) || Math.max(0, (Number(l.grossKg) || 0) - (Number(l.coreKg) || 0));
          return sum + lineKg;
        }, 0)
    );
  }, [lines]);

  function updateLine(index: number, patch: Partial<DraftInwardLine>) {
    setLines((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  }

  function handleSelectItem(index: number, nextItemId: string) {
    const picked = itemById.get(nextItemId);
    const gmsPerMtr = Number(picked?.attributes?.gmsPerMtr || 0);
    setLines((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        const nextCat = picked?.category.code || row.categoryCode;
        const nextMtrMode = nextCat === 'PLASTIC_FILM' && gmsPerMtr > 0 ? 'AUTO' : 'MANUAL';
        const netNum = Number(row.netKg) || 0;
        const nextMtr =
          nextMtrMode === 'AUTO' && gmsPerMtr > 0 && netNum > 0
            ? calcFilmRollMtr(netNum, gmsPerMtr)
            : row.mtr;
        const nextRolls = row.rolls.map((r) => ({
          ...r,
          mtr:
            nextMtrMode === 'AUTO' && gmsPerMtr > 0 && Number(r.netKg) > 0
              ? calcFilmRollMtr(Number(r.netKg), gmsPerMtr)
              : r.mtr,
        }));
        const matchedPoLine =
          selectedOpenPo?.items.find((pi) => pi.itemId === nextItemId)?.id || row.poItemId;
        return {
          ...row,
          itemId: nextItemId,
          categoryCode: nextCat,
          mtrMode: nextMtrMode,
          mtr: nextMtr,
          rolls: nextRolls,
          poItemId: matchedPoLine,
        };
      })
    );
  }

  function expandLineToUnits(index: number, rawCountStr: string) {
    const cnt = Math.max(1, Math.min(200, Math.floor(Number(rawCountStr) || 1)));
    setLines((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        if (cnt <= 1) {
          const sumKg = row.splitMode
            ? round2(row.rolls.reduce((s, r) => s + resolveDraftRowNetKg(r), 0))
            : Number(row.netKg) || 0;
          return {
            ...row,
            nosCount: rawCountStr,
            splitMode: false,
            netKg: sumKg > 0 ? String(sumKg) : row.netKg,
          };
        }
        const picked = itemById.get(row.itemId);
        const gmsPerMtr = Number(picked?.attributes?.gmsPerMtr || 0);
        const itemPackWt = Number(picked?.attributes?.drumWtKg || picked?.attributes?.bagWtKg || 0);
        const packWt = Number(row.packSizeKg) || itemPackWt || 0;
        const baseTotal = row.splitMode
          ? row.rolls.reduce((s, r) => s + resolveDraftRowNetKg(r), 0)
          : Number(row.netKg) || Math.max(0, (Number(row.grossKg) || 0) - (Number(row.coreKg) || 0));

        const weights = distributeWeightAcrossUnits(baseTotal, cnt, packWt > 0 ? packWt : null);
        const nextRolls: FilmRollDraft[] = weights.map((w, rIdx) => {
          const prevRow = row.splitMode ? row.rolls[rIdx] : undefined;
          const useWt = prevRow && resolveDraftRowNetKg(prevRow) > 0 ? resolveDraftRowNetKg(prevRow) : w;
          return {
            rollNo: prevRow?.rollNo || '',
            grossKg: prevRow?.grossKg || '',
            coreKg: prevRow?.coreKg || '',
            netKg: useWt > 0 ? String(useWt) : '',
            mtr:
              prevRow?.mtr ||
              (row.mtrMode === 'AUTO' && gmsPerMtr > 0 && useWt > 0 ? calcFilmRollMtr(useWt, gmsPerMtr) : ''),
          };
        });
        return {
          ...row,
          nosCount: String(cnt),
          splitMode: true,
          rolls: nextRolls,
        };
      })
    );
  }

  function toggleSplitMode(index: number) {
    setLines((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        if (!row.splitMode) {
          const picked = itemById.get(row.itemId);
          const gmsPerMtr = Number(picked?.attributes?.gmsPerMtr || 0);
          const itemPackWt = Number(picked?.attributes?.drumWtKg || picked?.attributes?.bagWtKg || 0);
          const packWt = Number(row.packSizeKg) || itemPackWt || 0;
          const existingNet = Number(row.netKg) || Math.max(0, (Number(row.grossKg) || 0) - (Number(row.coreKg) || 0));
          const cnt = Math.max(1, Math.min(200, Math.floor(Number(row.nosCount) || 1)));
          const weights = distributeWeightAcrossUnits(existingNet, cnt, packWt > 0 ? packWt : null);
          const seedRolls: FilmRollDraft[] = weights.map((w, rIdx) => ({
            rollNo: cnt === 1 && rIdx === 0 ? row.rollNo : '',
            grossKg: cnt === 1 && rIdx === 0 ? row.grossKg : '',
            coreKg: cnt === 1 && rIdx === 0 ? row.coreKg : '',
            netKg: w > 0 ? String(w) : '',
            mtr: row.mtrMode === 'AUTO' && gmsPerMtr > 0 && w > 0 ? calcFilmRollMtr(w, gmsPerMtr) : cnt === 1 ? row.mtr : '',
          }));
          return { ...row, splitMode: true, rolls: seedRolls };
        }
        const sumKg = round2(row.rolls.reduce((s, r) => s + resolveDraftRowNetKg(r), 0));
        const sumMtr = round2(row.rolls.reduce((s, r) => s + (Number(r.mtr) || 0), 0));
        return {
          ...row,
          splitMode: false,
          netKg: sumKg > 0 ? String(sumKg) : row.netKg,
          mtr: sumMtr > 0 ? String(sumMtr) : row.mtr,
          nosCount: String(Math.max(1, row.rolls.filter((r) => resolveDraftRowNetKg(r) > 0).length || row.rolls.length || 1)),
        };
      })
    );
  }

  async function handleCommit(e: React.FormEvent) {
    e.preventDefault();
    setFormErr('');

    const activeLines = lines.filter((l) => l.include);
    if (activeLines.length === 0) {
      setFormErr('Check at least one material line row to commit to Store Stock.');
      return;
    }
    if (dupMessage && !duplicateAck) {
      setFormErr('Duplicate Bill Warning detected — verify and tick the duplicate acknowledgement checkbox first.');
      return;
    }
    if (vendorMode === 'EXISTING' && !vendorId) {
      setFormErr('Select an Existing Vendor (or switch to New Vendor Auto-Onboard).');
      return;
    }
    if (vendorMode === 'NEW' && (!canAutoCreateVendor || !newVendorName.trim())) {
      setFormErr('Enter Vendor Legal Name (Tier 1/2 permission required to create new vendor).');
      return;
    }
    for (const row of activeLines) {
      if (!row.itemId) {
        setFormErr(`Row #${row.sNo} ("${row.rawDescription || 'Manual Row'}"): Please select a JPS Master Material SKU.`);
        return;
      }
      if (row.splitMode) {
        const validRolls = row.rolls.filter((r) => resolveDraftRowNetKg(r) > 0);
        if (validRolls.length === 0) {
          setFormErr(`Row #${row.sNo}: Enter Net Weight > 0 for at least one split unit.`);
          return;
        }
      } else {
        const net = Number(row.netKg) || Math.max(0, (Number(row.grossKg) || 0) - (Number(row.coreKg) || 0));
        if (net <= 0) {
          setFormErr(`Row #${row.sNo}: Enter Net Weight > 0 kg.`);
          return;
        }
      }
    }

    setSaving(true);
    try {
      const payload = {
        entryDate,
        invoiceNumber: invoiceNumber.trim(),
        invoiceDate: invoiceDate.trim() || null,
        vendorId: vendorMode === 'EXISTING' ? vendorId : null,
        inlineNewVendor:
          vendorMode === 'NEW'
            ? {
                name: newVendorName.trim(),
                partyCode: newVendorCode.trim(),
                roles: ['VENDOR'],
                suppliedCategories: newVendorCategories,
                gstin: newVendorGstin.trim() || null,
                pan: newVendorPan.trim() || derivePanFromGstin(newVendorGstin) || null,
                city: newVendorCity.trim() || null,
                state: newVendorState.trim() || null,
                address: newVendorAddress.trim() || null,
                email: newVendorEmail.trim() || null,
                creditDays: 30,
              }
            : null,
        vendorNameRaw: vendorNameRaw.trim() || (vendorMode === 'NEW' ? newVendorName.trim() : null),
        vendorGstin: vendorGstinRaw.trim() || newVendorGstin.trim() || null,
        companyName: companyName.trim(),
        vehicleNo: vehicleNo.trim(),
        ewayBillNo: ewayBillNo.trim(),
        linkedPoId: linkedPoId || null,
        freightAmount: Number(freightAmount) || 0,
        grandTotal: Number(extractedGrandTotal) || 0,
        duplicateAck,
        remarks: remarks.trim(),
        aiConfidence,
        aiModel,
        aiMode,
        aiWarnings,
        aiExtractedRaw,
        usageLogId,
        normalizedFile,
        items: lines.map((l) => {
          const picked = itemById.get(l.itemId);
          const gmsPerMtr = Number(picked?.attributes?.gmsPerMtr || 0);
          const rollEntries = l.splitMode
            ? l.rolls
                .filter((r) => resolveDraftRowNetKg(r) > 0)
                .map((r) => {
                  const netVal = resolveDraftRowNetKg(r);
                  return {
                    rollNo: r.rollNo.trim().toUpperCase(),
                    grossKg: (r.grossKg ?? '').trim() !== '' ? Number(r.grossKg) : undefined,
                    coreKg: (r.coreKg ?? '').trim() !== '' ? Number(r.coreKg) : undefined,
                    netKg: netVal,
                    mtr:
                      l.mtrMode === 'AUTO' && gmsPerMtr > 0
                        ? Number(calcFilmRollMtr(netVal, gmsPerMtr)) || 0
                        : Number(r.mtr) || 0,
                  };
                })
            : undefined;
          return {
            sNo: l.sNo,
            include: l.include,
            itemId: l.itemId || '00000000-0000-4000-8000-000000000000',
            rawDescription: l.rawDescription.trim(),
            poItemId: l.poItemId || null,
            rollNo: l.rollNo.trim().toUpperCase(),
            grossKg: Number(l.grossKg) || 0,
            coreKg: Number(l.coreKg) || 0,
            netKg: Number(l.netKg) || 0,
            nosCount: Math.max(1, Number(l.nosCount) || 1),
            packSizeKg: l.packSizeKg ? Number(l.packSizeKg) : null,
            mtrMode: l.mtrMode,
            mtr: Number(l.mtr) || 0,
            ratePerKg: canViewRates && l.ratePerKg !== '' ? Number(l.ratePerKg) : null,
            rememberAlias: l.rememberAlias,
            rolls: rollEntries && rollEntries.length > 0 ? rollEntries : undefined,
          };
        }),
      };

      const res = await apiFetch<AiVendorCommitSuccess>('/api/v1/inventory/ai-inward', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      resetAll();
      onSaved(res);
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Failed to commit AI vendor inward');
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-2xl w-full max-w-[1520px] h-[94vh] border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        <div className="h-1 shrink-0 bg-gradient-to-r from-emerald-500 via-teal-500 to-indigo-600" />
        {/* Top Modal Header */}
        <div className="px-4 sm:px-5 py-2.5 bg-gradient-to-r from-slate-50 via-white to-emerald-50/40 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  AI Vendor Bill / PO Inward Verification
                </h3>
                {extracting && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold border bg-indigo-50 text-indigo-700 border-indigo-200 animate-pulse">
                    Stage {AI_VENDOR_PIPELINE_STAGES.findIndex((s) => s.id === activeStage) + 1}/{AI_VENDOR_PIPELINE_STAGES.length}:{' '}
                    {AI_VENDOR_PIPELINE_STAGES.find((s) => s.id === activeStage)?.title.replace(/^\d+\.\s*/, '')}
                  </span>
                )}
                {!extracting && aiMode && (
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
                    title={`Prompt: ${extractUsage.promptTokens}, Output: ${extractUsage.candidatesTokens}, Thinking: ${extractUsage.thoughtsTokens}`}
                    className="px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-indigo-50 border-indigo-200 text-indigo-800"
                  >
                    {extractUsage.totalTokens.toLocaleString('en-IN')} tok · ₹{Number(extractUsage.estimatedCostInr ?? 0).toFixed(2)} · {(extractUsage.latencyMs / 1000).toFixed(1)}s
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 truncate">
                Upload supplier Tax Invoice / Challan / PO PDF or phone photo — verify vendor, brand, RM SKUs, packaging weights &amp; batch GRN side-by-side.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={extracting}
              className="h-8 px-3 rounded-xl border border-emerald-200 bg-emerald-50/80 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              {previewUrl ? 'Re-Upload Bill' : 'Choose Vendor Bill'}
            </button>
            <button
              type="button"
              onClick={() => {
                resetAll();
                onClose();
              }}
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

        {/* 50/50 Split Screen Body */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-hidden">
          {/* LEFT PANE: Document Preview + Rotate / Zoom */}
          <div className="w-full lg:w-[44%] h-[36vh] lg:h-full bg-slate-100/90 flex flex-col overflow-hidden shrink-0">
            <div className="px-3.5 py-2 bg-white/95 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="font-semibold text-slate-800 truncate">{previewFileName || 'No Vendor Bill Attached'}</span>
                {previewMeta && (
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-medium text-slate-600 whitespace-nowrap">
                    {previewMeta}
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
                        className="p-1 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer inline-flex items-center gap-1 text-[11px] font-medium"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                        <span>Rotate</span>
                      </button>
                    </>
                  )}
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1 rounded-lg hover:bg-slate-100 text-slate-600"
                    title="Open Document in New Tab"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <a
                    href={previewUrl}
                    download={previewFileName || 'vendor_bill'}
                    className="p-1 rounded-lg hover:bg-slate-100 text-slate-600"
                    title="Download Bill"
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
                <AiExtractionProgressStepper
                  fileName={processingFileMeta.name}
                  fileSizeBytes={processingFileMeta.size}
                  startedAtMs={pipelineStartedAt}
                  activeStage={activeStage}
                  steps={pipelineSteps}
                />
              ) : previewUrl ? (
                previewMime === 'application/pdf' ? (
                  <iframe
                    key={previewUrl}
                    src={`${previewUrl}#navpanes=0&view=FitH`}
                    title={previewFileName || 'Vendor Bill PDF Preview'}
                    className="w-full h-full border-0 bg-white"
                  />
                ) : (
                  <div className="w-full h-full overflow-auto flex items-center justify-center">
                    <img
                      src={previewUrl}
                      alt={previewFileName || 'Vendor Bill Preview'}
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
                    void handleFileSelected(e.dataTransfer.files?.[0]);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-emerald-300 bg-white/85 hover:bg-white rounded-2xl p-8 text-center max-w-sm cursor-pointer transition-all space-y-2.5 shadow-2xs"
                >
                  <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                    <Upload className="w-6 h-6" />
                  </div>
                  <div className="text-sm font-bold text-slate-900">Drop Vendor Bill / PO PDF or Photo</div>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Supports Tax Invoices, E-Way bills &amp; mobile photos (<b>PDF, JPG, PNG, WEBP, HEIC</b>). Handles 90° rotated bills, Ink bucket tables, Solvent drums &amp; handwritten brands.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT PANE: Human Verification & Batch GRN Form */}
          <form onSubmit={handleCommit} className="flex-1 min-w-0 flex flex-col overflow-hidden bg-slate-50/40">
            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-4 space-y-3.5">
              {formErr && (
                <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-800 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{formErr}</span>
                </div>
              )}

              {(aiWarnings.length > 0 || dupMessage) && (
                <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1.5">
                  {dupMessage && (
                    <div className="font-semibold flex items-start gap-1.5 text-rose-800">
                      <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      <span>{dupMessage}</span>
                    </div>
                  )}
                  {aiWarnings.map((w, idx) => (
                    <div key={idx} className="flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600" />
                      <span>{w}</span>
                    </div>
                  ))}
                  {dupMessage && (
                    <label className="flex items-center gap-2 pt-1 font-semibold text-rose-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={duplicateAck}
                        onChange={(e) => setDuplicateAck(e.target.checked)}
                        className="accent-rose-600 w-4 h-4"
                      />
                      I verified this bill is not a duplicate entry and want to log another stock batch.
                    </label>
                  )}
                </div>
              )}

              {/* 1. VENDOR, BRAND & HEADER IDENTITY */}
              <ErpFormSection
                step={1}
                compact
                title="Vendor, Manufacturer Brand & Challan Identity"
                rightSlot={
                  <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setVendorMode('EXISTING')}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                        vendorMode === 'EXISTING' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                      }`}
                    >
                      Existing Vendor
                    </button>
                    <button
                      type="button"
                      disabled={!canAutoCreateVendor}
                      onClick={() => {
                        setVendorMode('NEW');
                        if (!newVendorName && vendorNameRaw) {
                          setNewVendorName(vendorNameRaw.toUpperCase());
                          setNewVendorCode(suggestPartyCode(vendorNameRaw, ['VENDOR']));
                        }
                      }}
                      title={canAutoCreateVendor ? 'Auto-onboard unboarded vendor with this inward' : 'Requires Tier 1 or Tier 2 PARTY_CREATE'}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer disabled:opacity-45 ${
                        vendorMode === 'NEW' ? 'bg-amber-600 text-white shadow-2xs' : 'text-slate-600'
                      }`}
                    >
                      + New Vendor
                    </button>
                  </div>
                }
              >
                {vendorMode === 'EXISTING' ? (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                    <ErpField
                      label="Supplier / Vendor"
                      required
                      hint={vendorNameRaw ? `Bill: ${vendorNameRaw}` : undefined}
                      className="md:col-span-6"
                    >
                      <ErpSearchSelect
                        options={vendorOptions}
                        value={vendorId}
                        onChange={setVendorId}
                        placeholder="Search onboarded vendors..."
                        className="!h-9 !text-xs"
                      />
                    </ErpField>
                    <ErpField label="Company / Mfd Brand" hint="e.g. IOCL, SAKATA" className="md:col-span-6">
                      <ErpInput
                        type="text"
                        list="jps-ai-mfg-list"
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        placeholder="e.g. IOCL, SAKATA, UFLEX"
                        className="!h-9 !text-xs uppercase"
                      />
                      <datalist id="jps-ai-mfg-list">
                        {manufacturers.map((m) => (
                          <option key={m.id} value={m.name} />
                        ))}
                      </datalist>
                    </ErpField>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200/80 space-y-2">
                    <div className="text-[11px] font-semibold text-amber-900 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-amber-600" />
                      Unboarded Supplier — Auto-saved into Vendor Master with role VENDOR
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                      <ErpField label="Vendor Legal Name" required className="md:col-span-5">
                        <ErpInput
                          type="text"
                          value={newVendorName}
                          onChange={(e) => {
                            setNewVendorName(e.target.value);
                            if (!newVendorCode) setNewVendorCode(suggestPartyCode(e.target.value, ['VENDOR']));
                          }}
                          className="!h-8 !text-xs uppercase"
                        />
                      </ErpField>
                      <ErpField label="Party Code" className="md:col-span-3">
                        <ErpInput
                          type="text"
                          value={newVendorCode}
                          onChange={(e) => setNewVendorCode(e.target.value.toUpperCase())}
                          className="!h-8 !text-xs font-mono uppercase"
                        />
                      </ErpField>
                      <ErpField label="GSTIN" className="md:col-span-4">
                        <ErpInput
                          type="text"
                          value={newVendorGstin}
                          onChange={(e) => {
                            const g = e.target.value.toUpperCase();
                            setNewVendorGstin(g);
                            const pan = derivePanFromGstin(g);
                            if (pan) setNewVendorPan(pan);
                          }}
                          className="!h-8 !text-xs font-mono uppercase"
                        />
                      </ErpField>
                      <ErpField label="City" className="md:col-span-3">
                        <ErpInput type="text" value={newVendorCity} onChange={(e) => setNewVendorCity(e.target.value)} className="!h-8 !text-xs" />
                      </ErpField>
                      <ErpField label="State" className="md:col-span-3">
                        <ErpInput type="text" value={newVendorState} onChange={(e) => setNewVendorState(e.target.value)} className="!h-8 !text-xs" />
                      </ErpField>
                      <ErpField label="Company / Mfd Brand" className="md:col-span-3">
                        <ErpInput type="text" value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="IOCL / SAKATA" className="!h-8 !text-xs uppercase" />
                      </ErpField>
                      <ErpField label="Email" className="md:col-span-3">
                        <ErpInput type="email" value={newVendorEmail} onChange={(e) => setNewVendorEmail(e.target.value)} className="!h-8 !text-xs" />
                      </ErpField>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 md:grid-cols-12 gap-2.5 pt-2">
                  <ErpField label="Invoice / Challan #" className="col-span-2 md:col-span-3">
                    <ErpInput
                      type="text"
                      value={invoiceNumber}
                      onChange={(e) => setInvoiceNumber(e.target.value)}
                      placeholder="INV-26-27/..."
                      className="!h-9 !text-xs font-mono"
                    />
                  </ErpField>
                  <ErpField label="Inward Date" required hint={gateStampNote || undefined} className="md:col-span-3">
                    <ErpInput type="date" required value={entryDate} onChange={(e) => setEntryDate(e.target.value)} className="!h-9 !text-xs" />
                  </ErpField>
                  <ErpField label="Invoice Date" className="md:col-span-2">
                    <ErpInput type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className="!h-9 !text-xs" />
                  </ErpField>
                  <ErpField label="Vehicle No" className="md:col-span-2">
                    <ErpInput type="text" value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value.toUpperCase())} placeholder="UP17..." className="!h-9 !text-xs uppercase font-mono" />
                  </ErpField>
                  <ErpField label="Link Open PO" className="col-span-2 md:col-span-2">
                    <ErpSelect value={linkedPoId} onChange={(e) => setLinkedPoId(e.target.value)} className="!h-9 !text-xs">
                      <option value="">No PO Link</option>
                      {openPos.map((po) => (
                        <option key={po.id} value={po.id}>
                          {po.poNumber} ({po.items.length} pending)
                        </option>
                      ))}
                    </ErpSelect>
                  </ErpField>
                </div>
              </ErpFormSection>

              {/* 2. BATCH VERIFIED LINE ITEMS */}
              <ErpFormSection
                step={2}
                compact
                title={`Verified Inward Line Items (${includedCount} of ${lines.length} selected)`}
                rightSlot={
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const anyOff = lines.some((l) => !l.include);
                        setLines((prev) => prev.map((l) => ({ ...l, include: anyOff })));
                      }}
                      className="h-7 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                    >
                      {lines.some((l) => !l.include) ? 'Check All' : 'Uncheck All'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setLines((prev) => [
                          ...prev,
                          EMPTY_LINE(prev.reduce((mx, r) => Math.max(mx, r.sNo), 0) + 1),
                        ])
                      }
                      className="h-7 px-2.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[11px] font-semibold text-indigo-700 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Add Row
                    </button>
                  </div>
                }
              >
                <div className="space-y-2.5">
                  {lines.map((row, idx) => {
                    const badge = MATCH_BADGE[row.matchedBy] || MATCH_BADGE.UNMATCHED;
                    const pickedItem = itemById.get(row.itemId);
                    const effCatCode = pickedItem?.category.code || row.categoryCode;
                    const unitMeta = getCategoryUnitMeta(effCatCode);
                    const gmsPerMtr = Number(pickedItem?.attributes?.gmsPerMtr || 0);
                    const itemDefaultUnitWt = Number(
                      row.packSizeKg || pickedItem?.attributes?.drumWtKg || pickedItem?.attributes?.bagWtKg || 0
                    );
                    const isFilm = effCatCode === 'PLASTIC_FILM';
                    const filteredItems =
                      row.categoryCode && row.categoryCode !== 'ALL'
                        ? allItems.filter((it) => it.category.code === row.categoryCode)
                        : allItems;
                    const itemOptions = filteredItems.map((it) => ({
                      value: it.id,
                      label: it.displayName,
                      sublabel: `${it.skuCode} · ${it.category.name}${it.aliases?.length ? ` · ${it.aliases[0]}` : ''}`,
                    }));
                    const rowNetKg = row.splitMode
                      ? round2(row.rolls.reduce((s, r) => s + resolveDraftRowNetKg(r), 0))
                      : round2(Number(row.netKg) || Math.max(0, (Number(row.grossKg) || 0) - (Number(row.coreKg) || 0)));

                    return (
                      <div
                        key={row.sNo}
                        className={`rounded-xl border transition-all p-2.5 space-y-2 ${
                          row.include
                            ? row.itemId
                              ? 'bg-white border-slate-200 shadow-2xs'
                              : 'bg-rose-50/40 border-rose-200 shadow-2xs'
                            : 'bg-slate-100/70 border-slate-200/70 opacity-60'
                        }`}
                      >
                        {/* Card Top Strip */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={row.include}
                              onChange={(e) => updateLine(idx, { include: e.target.checked })}
                              className="w-4 h-4 accent-emerald-600 cursor-pointer shrink-0"
                            />
                            <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px] font-bold">
                              #{row.sNo}
                            </span>
                            <span className="text-xs font-bold text-slate-900 truncate max-w-[300px]" title={row.rawDescription}>
                              {row.rawDescription || 'Manual Inward Line'}
                            </span>
                            {row.rawPackaging && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-mono text-slate-700">
                                Pkg: {row.rawPackaging}
                              </span>
                            )}
                            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold border ${badge.cls}`}>
                              {badge.label}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => toggleSplitMode(idx)}
                              title={`Toggle consolidated 1-lot vs individual ${unitMeta.plural.toLowerCase()} entry`}
                              className={`h-6 px-2 rounded-lg text-[10.5px] font-semibold border inline-flex items-center gap-1 cursor-pointer ${
                                row.splitMode
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              <Layers className="w-3 h-3" />
                              {row.splitMode
                                ? `${row.rolls.length} ${row.rolls.length === 1 ? unitMeta.singular : unitMeta.plural} (Collapse)`
                                : `Split ${unitMeta.plural}`}
                            </button>
                            {lines.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                                className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Remove Row"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* SKU & PO Mapping Row */}
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
                          <ErpField label="RM Category" className="md:col-span-3">
                            <ErpSelect
                              value={row.categoryCode}
                              onChange={(e) => updateLine(idx, { categoryCode: e.target.value, itemId: '' })}
                              className="!h-8 !text-xs"
                            >
                              <option value="ALL">All Categories ({allItems.length})</option>
                              {KEY_CATEGORIES.slice(0, 17).map((c) => (
                                <option key={c.code} value={c.code}>{c.name}</option>
                              ))}
                            </ErpSelect>
                          </ErpField>

                          <ErpField
                            label="JPS Master Material *"
                            hint={gmsPerMtr > 0 ? `${gmsPerMtr} g/m` : undefined}
                            className={selectedOpenPo ? 'md:col-span-6' : 'md:col-span-9'}
                          >
                            <ErpSearchSelect
                              options={itemOptions}
                              value={row.itemId}
                              onChange={(val) => handleSelectItem(idx, val)}
                              placeholder={`Search ${filteredItems.length} materials...`}
                              className="!h-8 !text-xs"
                            />
                          </ErpField>

                          {selectedOpenPo && (
                            <ErpField label="Link PO Line" className="md:col-span-3">
                              <ErpSelect
                                value={row.poItemId}
                                onChange={(e) => updateLine(idx, { poItemId: e.target.value })}
                                className="!h-8 !text-xs"
                              >
                                <option value="">None</option>
                                {selectedOpenPo.items.map((pi) => (
                                  <option key={pi.id} value={pi.id}>
                                    {pi.displayName} (Pend: {pi.pendingQty} {pi.uom})
                                  </option>
                                ))}
                              </ErpSelect>
                            </ErpField>
                          )}
                        </div>

                        {/* Weight / Packing / Rate Inputs */}
                        {!row.splitMode ? (
                          <div className="grid grid-cols-2 md:grid-cols-12 gap-2 items-end">
                            {!isFilm && (
                              <>
                                <ErpField label="Gross (Kg)" className="md:col-span-2">
                                  <ErpInput
                                    type="number"
                                    step="0.001"
                                    value={row.grossKg}
                                    onChange={(e) => {
                                      const g = e.target.value;
                                      const c = Number(row.coreKg) || 0;
                                      const nextNet = Number(g) > 0 && Number(g) >= c ? String(round2(Number(g) - c)) : row.netKg;
                                      updateLine(idx, { grossKg: g, netKg: nextNet });
                                    }}
                                    placeholder="Optional"
                                    className="!h-8 !text-xs"
                                  />
                                </ErpField>
                                <ErpField label="Core (Kg)" className="md:col-span-2">
                                  <ErpInput
                                    type="number"
                                    step="0.001"
                                    value={row.coreKg}
                                    onChange={(e) => {
                                      const c = e.target.value;
                                      const g = Number(row.grossKg) || 0;
                                      const nextNet = g > 0 && g >= Number(c) ? String(round2(g - Number(c))) : row.netKg;
                                      updateLine(idx, { coreKg: c, netKg: nextNet });
                                    }}
                                    placeholder="0"
                                    className="!h-8 !text-xs"
                                  />
                                </ErpField>
                              </>
                            )}

                            <ErpField label="Net Weight *" className={isFilm ? 'md:col-span-3' : 'md:col-span-2'}>
                              <ErpInput
                                type="number"
                                step="0.001"
                                value={row.netKg}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  const n = Number(v) || 0;
                                  updateLine(idx, {
                                    netKg: v,
                                    mtr:
                                      row.mtrMode === 'AUTO' && gmsPerMtr > 0 && n > 0
                                        ? calcFilmRollMtr(n, gmsPerMtr)
                                        : row.mtr,
                                  });
                                }}
                                unit="Kg"
                                className="!h-8 !text-xs font-bold"
                              />
                            </ErpField>

                            <ErpField
                              label={unitMeta.plural}
                              hint=">1 opens rows"
                              className="md:col-span-2"
                            >
                              <ErpInput
                                type="number"
                                min="1"
                                max="200"
                                value={row.nosCount}
                                onChange={(e) => expandLineToUnits(idx, e.target.value)}
                                className="!h-8 !text-xs font-mono font-bold"
                              />
                            </ErpField>

                            {isFilm && (
                              <ErpField label={gmsPerMtr > 0 ? 'Length (Auto/Man)' : 'Length (Mtr)'} className="md:col-span-3">
                                <ErpInput
                                  type="number"
                                  step="0.01"
                                  value={row.mtr}
                                  onChange={(e) => updateLine(idx, { mtr: e.target.value, mtrMode: 'MANUAL' })}
                                  unit="m"
                                  className="!h-8 !text-xs"
                                />
                              </ErpField>
                            )}

                            {canViewRates && (
                              <ErpField label="Rate (₹/Kg)" className="md:col-span-2">
                                <ErpInput
                                  type="number"
                                  step="0.01"
                                  value={row.ratePerKg}
                                  onChange={(e) => updateLine(idx, { ratePerKg: e.target.value })}
                                  unit="₹"
                                  className="!h-8 !text-xs"
                                />
                              </ErpField>
                            )}

                            <ErpField label="Roll / Lot #" className={isFilm ? 'md:col-span-2' : 'md:col-span-2'}>
                              <ErpInput
                                type="text"
                                value={row.rollNo}
                                onChange={(e) => updateLine(idx, { rollNo: e.target.value.toUpperCase() })}
                                placeholder="Auto"
                                className="!h-8 !text-xs font-mono uppercase"
                              />
                            </ErpField>
                          </div>
                        ) : (
                          /* Individual Unit / Drum / Roll Rows (shared across all RM categories) */
                          <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/35 p-2.5 space-y-2">
                            {canViewRates && (
                              <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-indigo-100">
                                <span className="text-[11px] font-bold text-indigo-900">
                                  Enter each {unitMeta.singular.toLowerCase()} weight below (tracked individually in Outward)
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[11px] font-semibold text-slate-600">Rate ₹/Kg:</span>
                                  <div className="w-28">
                                    <ErpInput
                                      type="number"
                                      step="0.01"
                                      unit="₹"
                                      value={row.ratePerKg}
                                      onChange={(e) => updateLine(idx, { ratePerKg: e.target.value })}
                                      className="!h-7 !text-xs !bg-white font-mono !pr-7"
                                    />
                                  </div>
                                </div>
                              </div>
                            )}
                            <PlasticFilmRollsEditor
                              categoryCode={effCatCode}
                              rolls={row.rolls}
                              onChange={(nextRolls) =>
                                updateLine(idx, {
                                  rolls: nextRolls,
                                  nosCount: String(nextRolls.length),
                                })
                              }
                              minRolls={1}
                              gmsPerMtr={gmsPerMtr}
                              autoCalcMtr={row.mtrMode === 'AUTO' && gmsPerMtr > 0}
                              lockMtr={row.mtrMode === 'AUTO' && gmsPerMtr > 0}
                              defaultUnitWeightKg={itemDefaultUnitWt}
                              rollNoPrefix={`L${row.sNo}`}
                            />
                          </div>
                        )}

                        {/* Card Footer */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                          <div className="flex items-center gap-3">
                            {row.rawDescription && (
                              <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-600">
                                <input
                                  type="checkbox"
                                  checked={row.rememberAlias}
                                  onChange={(e) => updateLine(idx, { rememberAlias: e.target.checked })}
                                  className="accent-indigo-600"
                                />
                                Remember vendor alias mapping
                              </label>
                            )}
                            {CATEGORY_BY_CODE.get(effCatCode)?.name && (
                              <span className="text-[10.5px] text-slate-400">
                                Group: {CATEGORY_BY_CODE.get(effCatCode)?.name}
                              </span>
                            )}
                          </div>
                          {canViewRates && rowNetKg > 0 && Number(row.ratePerKg) > 0 && (
                            <span className="font-mono font-semibold text-slate-700">
                              Taxable: ₹{round2(rowNetKg * Number(row.ratePerKg)).toLocaleString('en-IN', { minimumFractionDigits: 2 })} ({row.gstRate}% GST)
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </ErpFormSection>

              {/* 3. FREIGHT, TOTALS & STORE REMARKS */}
              <ErpFormSection step={3} compact title="Commercial Charges & Store Remarks">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                  {canViewRates && (
                    <>
                      <ErpField label="Freight / Packing (₹)" className="md:col-span-3">
                        <ErpInput
                          type="number"
                          step="0.01"
                          value={freightAmount}
                          onChange={(e) => setFreightAmount(e.target.value)}
                          className="!h-8 !text-xs"
                        />
                      </ErpField>
                      <ErpField label="Bill Grand Total (₹)" className="md:col-span-3">
                        <ErpInput
                          type="number"
                          step="0.01"
                          value={extractedGrandTotal}
                          onChange={(e) => setExtractedGrandTotal(e.target.value)}
                          className="!h-8 !text-xs"
                        />
                      </ErpField>
                    </>
                  )}
                  <ErpField
                    label="Store Inward Remarks"
                    className={canViewRates ? 'md:col-span-6' : 'md:col-span-12'}
                  >
                    <ErpInput
                      type="text"
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      placeholder="Gate receive notes, condition, drum damage check..."
                      className="!h-8 !text-xs"
                    />
                  </ErpField>
                </div>
              </ErpFormSection>
            </div>

            {/* Sticky Commit Bar */}
            <div className="shrink-0 px-4 py-2.5 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 font-bold text-slate-800">
                  {includedCount} Item{includedCount === 1 ? '' : 's'} · {totalCheckedNetKg.toLocaleString('en-IN')} Kg
                </span>
                {canViewRates && mathAudit.computedGrandTotal > 0 && (
                  <span
                    className={`px-2.5 py-1 rounded-lg font-semibold inline-flex items-center gap-1 border ${
                      mathAudit.hasMismatch
                        ? 'bg-amber-50 border-amber-200 text-amber-800'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Calc: ₹{mathAudit.computedGrandTotal.toLocaleString('en-IN')}
                    {Number(extractedGrandTotal) > 0 && mathAudit.hasMismatch
                      ? ` (vs Bill ₹${Number(extractedGrandTotal).toLocaleString('en-IN')})`
                      : ' Verified'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    resetAll();
                    onClose();
                  }}
                  className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || extracting}
                  className="h-9 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-bold shadow-sm inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <FileCheck2 className="w-4 h-4" />
                  {saving ? 'Saving Store GRN...' : `Save Batch Inward GRN (${includedCount})`}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

/**
 * Displays stored AI Vendor Inward bills & opens archived PDF/JPEG files securely via Bearer token fetch.
 */
export function AiVendorDocsModal({
  open,
  canViewRates,
  onClose,
}: {
  open: boolean;
  canViewRates: boolean;
  onClose: () => void;
}) {
  const [docs, setDocs] = useState<StoredVendorBillMeta[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setErr('');
    apiFetch<{ docs: StoredVendorBillMeta[] }>('/api/v1/inventory/ai-inward/docs')
      .then((res) => setDocs(res.docs || []))
      .catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load stored vendor bills'))
      .finally(() => setLoading(false));
  }, [open]);

  async function openStoredDoc(docId: string) {
    try {
      const { blob } = await apiFetchBlob(`/api/v1/inventory/ai-inward/docs/${docId}/file`);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to open archived bill');
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[85vh] border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">Stored AI Vendor Invoices &amp; Challans</h3>
            <p className="text-xs text-slate-500">Archived vendor PDFs &amp; photos linked to Inward StockUnits</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {err && (
            <div className="mb-3 px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">{err}</div>
          )}
          {loading ? (
            <div className="py-10 text-center text-xs text-slate-400">Loading stored vendor bills...</div>
          ) : docs.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">No AI vendor inward bills archived yet.</div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <th className="py-2 px-3 font-semibold">Inward / Bill #</th>
                  <th className="py-2 px-3 font-semibold">Vendor &amp; Brand</th>
                  <th className="py-2 px-3 font-semibold text-right">Stock Lots</th>
                  {canViewRates && <th className="py-2 px-3 font-semibold text-right">Grand Total</th>}
                  <th className="py-2 px-3 font-semibold">File</th>
                  <th className="py-2 px-3 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {docs.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3">
                      <div className="font-mono font-bold text-slate-900">{d.invoiceNumber || '—'}</div>
                      <div className="text-[11px] text-slate-500">In: {d.inwardDate.slice(0, 10)}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{d.vendor?.name || d.vendorNameRaw || '—'}</div>
                      <div className="text-[11px] text-slate-500">
                        {d.manufacturerName ? `Mfd: ${d.manufacturerName} · ` : ''}
                        {d.vehicleNo || d.vendorGstin || ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-indigo-700">
                      {d._count.stockUnits} lot{d._count.stockUnits === 1 ? '' : 's'}
                    </td>
                    {canViewRates && (
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-800">
                        {d.grandTotal ? `₹${Number(d.grandTotal).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '—'}
                      </td>
                    )}
                    <td className="py-2.5 px-3 max-w-[180px] truncate text-slate-600" title={d.fileName}>
                      {d.fileName}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => void openStoredDoc(d.id)}
                        className="h-7 px-2.5 rounded-lg border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3" /> View Bill
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
