import {
  computeGeminiCostEstimate,
  derivePanFromGstin,
  GEMINI_2_5_FLASH_PRICING,
  parseVendorPackagingSpec,
  round2,
} from '@jps/shared';
import {
  callGeminiStructuredContent,
  JPS_KNOWN_GSTINS,
  JPS_NAME_RE,
  normalizeDateToIso,
  normalizeUploadedPoFile,
  preparePdfForExtraction,
  type ExtractionUsageTelemetry,
} from './customerPoExtractor.js';

export interface ExtractedVendorInwardLine {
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

export interface ExtractedVendorInwardDraft {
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
  items: ExtractedVendorInwardLine[];
}

const VALID_RM_CATEGORIES = new Set([
  'PLASTIC_FILM',
  'INK',
  'SOLVENT',
  'PLASTIC_GRANULES',
  'THREAD',
  'NIVAD',
  'LINER',
  'PAPER',
  'TAPES_STRIPS',
  'PARTY_KP_LAM',
  'KP_LAMINATION',
  'WASTAGE',
  'UNLAM_FABRIC',
  'UNLAM_FABRIC_PUR',
  'LAM_FABRIC',
  'FILM_LAM_FABRIC',
  'PAPER_LAM_FABRIC',
]);

export function inferRmCategoryFromText(desc: string, hsn?: string | null, rawHint?: string | null): string {
  const hint = (rawHint || '').trim().toUpperCase();
  if (VALID_RM_CATEGORIES.has(hint)) return hint;

  const text = `${desc} ${hsn || ''}`.toUpperCase();
  if (/\b(BOPP|PET|MET\s*BOPP|MATT\s*BOPP|GLOSSY|PLASTIC\s*FILM)\b/.test(text) || /^3920/.test(hsn || '')) {
    return 'PLASTIC_FILM';
  }
  if (/\b(INK|XGL|LAMITOP|ARSR|EXTRULAM|MEDIUM|GERANIUM|TOLUIDINE|PR-\d+)\b/.test(text) || /^3215/.test(hsn || '')) {
    return 'INK';
  }
  if (
    /\b(SOLVENT|ETHYL\s*ACETATE|TOLUENE|BUTANOL|IPA|MIBK|NC\s*THINNER|MEK)\b/.test(text) ||
    /^(2902|2915|2905|2914)/.test(hsn || '')
  ) {
    return 'SOLVENT';
  }
  if (/\b(KRAFT\s*PAPER|PAPER)\b/.test(text) || /^4804/.test(hsn || '')) {
    return 'PAPER';
  }
  if (/\b(UNLAM|UNLAMINATED|PP\s*\d+|HD\s*\d+|WOVEN\s*FABRIC)\b/.test(text) || /^392690/.test(hsn || '')) {
    return 'UNLAM_FABRIC_PUR';
  }
  if (/\b(NIVAD|NARROW\s*WOVEN|WEBBING)\b/.test(text) || /^5806/.test(hsn || '')) {
    return 'NIVAD';
  }
  if (/\b(THREAD|YARN|MULTIFILAMENT|STITCHING)\b/.test(text) || /^5402/.test(hsn || '')) {
    return 'THREAD';
  }
  if (/\b(GRANULE|RAFFIA|PP\s*CHIP|LDPE|HMHD)\b/.test(text) || /^390[12]/.test(hsn || '')) {
    return 'PLASTIC_GRANULES';
  }
  if (/\b(LINER|LD\s*TUBE|HM\s*LINER)\b/.test(text)) {
    return 'LINER';
  }
  return 'PLASTIC_FILM';
}

function sanitizeVendorDraft(raw: Partial<ExtractedVendorInwardDraft>): ExtractedVendorInwardDraft {
  const cleanGstinRaw = (raw.vendorGstin || '').trim().toUpperCase();
  const rawName = (raw.vendorName || '').trim();
  const isJpsGstin = JPS_KNOWN_GSTINS.has(cleanGstinRaw);
  const isJpsName = JPS_NAME_RE.test(rawName);

  const uncertain = new Set<string>(Array.isArray(raw.uncertainFields) ? raw.uncertainFields : []);
  let safeGstin = isJpsGstin ? '' : cleanGstinRaw;
  let safeName = isJpsName || /^UNKNOWN$/i.test(rawName) ? '' : rawName;
  if (isJpsGstin || isJpsName || !safeName) uncertain.add('vendorName');

  const gstMatch = safeGstin.match(/[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]/);
  safeGstin = gstMatch ? gstMatch[0] : safeGstin;
  const vendorPan = derivePanFromGstin(safeGstin) || (raw.vendorPan || '').trim().toUpperCase();

  const invoiceNoRaw = (raw.invoiceNumber || '').trim().replace(/^[:\-.\s]+/, '');
  const invoiceNo = /^UNKNOWN$/i.test(invoiceNoRaw) ? '' : invoiceNoRaw;
  const invoiceDate = raw.invoiceDate ? normalizeDateToIso(raw.invoiceDate) : '';
  const gateReceivedDate = raw.gateReceivedDate ? normalizeDateToIso(raw.gateReceivedDate) : invoiceDate || new Date().toISOString().slice(0, 10);

  const items: ExtractedVendorInwardLine[] = (Array.isArray(raw.items) ? raw.items : []).map((it, idx) => {
    const rawDesc = (it.rawDescription || '').trim() || `Item ${idx + 1}`;
    const hsn = (it.hsnCode || '').trim();
    const billedQtyKg = Number(it.billedQtyKg) || 0;
    const pkg = parseVendorPackagingSpec(it.rawPackaging, billedQtyKg);
    const pkgMatchesTotal =
      pkg.unitCount !== null &&
      (pkg.totalKg == null || billedQtyKg <= 0 || Math.abs(pkg.totalKg - billedQtyKg) <= 5);
    const unitCount = pkgMatchesTotal
      ? pkg.unitCount!
      : Number(it.unitCount) > 0
        ? Math.round(Number(it.unitCount))
        : pkg.unitCount ?? 1;
    const packSizeKg = pkgMatchesTotal
      ? pkg.packSizeKg
      : it.packSizeKg && Number(it.packSizeKg) > 0
        ? Number(it.packSizeKg)
        : pkg.packSizeKg;
    const unitRate = Number(it.unitRate) || 0;
    const gstRate = it.gstRate != null && Number.isFinite(Number(it.gstRate)) ? Number(it.gstRate) : 18;
    const taxableAmount =
      it.taxableAmount && Number(it.taxableAmount) > 0 ? round2(Number(it.taxableAmount)) : round2(billedQtyKg * unitRate);
    const rollWeightsKg = Array.isArray(it.rollWeightsKg)
      ? it.rollWeightsKg.map((w) => Number(w)).filter((w) => Number.isFinite(w) && w > 0)
      : [];

    return {
      sNo: Number(it.sNo) > 0 ? Number(it.sNo) : idx + 1,
      rawDescription: rawDesc,
      hsnCode: hsn,
      inferredCategoryCode: inferRmCategoryFromText(rawDesc, hsn, it.inferredCategoryCode),
      rawPackaging: (it.rawPackaging || '').trim(),
      unitCount,
      packSizeKg,
      billedQtyKg,
      uom: (it.uom || 'KG').trim().toUpperCase(),
      unitRate,
      gstRate,
      taxableAmount,
      rollWeightsKg,
    };
  });

  return {
    vendorName: safeName,
    vendorGstin: safeGstin,
    vendorPan,
    vendorAddress: (raw.vendorAddress || '').trim(),
    vendorCity: (raw.vendorCity || '').trim(),
    vendorState: (raw.vendorState || '').trim(),
    vendorPincode: (raw.vendorPincode || '').trim(),
    vendorPhone: (raw.vendorPhone || '').trim(),
    vendorEmail: (raw.vendorEmail || '').trim(),
    manufacturerBrand: (raw.manufacturerBrand || '').trim().toUpperCase(),
    invoiceNumber: invoiceNo,
    invoiceDate,
    gateReceivedDate,
    poNumber: /^UNKNOWN$/i.test((raw.poNumber || '').trim()) ? '' : (raw.poNumber || '').trim(),
    vehicleNo: (raw.vehicleNo || '').trim().toUpperCase(),
    ewayBillNo: (raw.ewayBillNo || '').trim(),
    freightAmount: round2(Number(raw.freightAmount) || 0),
    grandTotal: round2(Number(raw.grandTotal) || 0),
    confidence: Math.min(1, Math.max(0, Number(raw.confidence ?? 0.85))),
    uncertainFields: Array.from(uncertain),
    remarks: (raw.remarks || '').trim(),
    items,
  };
}

const VENDOR_INWARD_GEMINI_SCHEMA = {
  type: 'OBJECT',
  properties: {
    vendorName: { type: 'STRING', description: 'Seller / Supplier company name, NEVER JPS Plastics' },
    vendorGstin: { type: 'STRING', description: 'Supplier 15-char GSTIN, NEVER 09AAACJ3433B1Z2' },
    vendorAddress: { type: 'STRING' },
    vendorCity: { type: 'STRING' },
    vendorState: { type: 'STRING' },
    vendorPincode: { type: 'STRING' },
    vendorPhone: { type: 'STRING' },
    vendorEmail: { type: 'STRING' },
    manufacturerBrand: {
      type: 'STRING',
      description: 'Handwritten or printed manufacturer brand name e.g. IOCL, SAKATA, UFLEX, RELIANCE, or supplier short name',
    },
    invoiceNumber: { type: 'STRING', description: 'Vendor Tax Invoice No or Challan No' },
    invoiceDate: { type: 'STRING', description: 'ISO YYYY-MM-DD' },
    gateReceivedDate: {
      type: 'STRING',
      description: 'Date from MATERIAL RECEIVED stamp on document (ISO YYYY-MM-DD), else empty',
    },
    poNumber: { type: 'STRING', description: 'Buyer PO / Order No printed on bill if any' },
    vehicleNo: { type: 'STRING' },
    ewayBillNo: { type: 'STRING' },
    freightAmount: { type: 'NUMBER' },
    grandTotal: { type: 'NUMBER' },
    confidence: { type: 'NUMBER' },
    uncertainFields: { type: 'ARRAY', items: { type: 'STRING' } },
    remarks: { type: 'STRING' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          sNo: { type: 'INTEGER' },
          rawDescription: { type: 'STRING' },
          hsnCode: { type: 'STRING' },
          inferredCategoryCode: {
            type: 'STRING',
            description:
              'One of: PLASTIC_FILM, INK, SOLVENT, PLASTIC_GRANULES, THREAD, NIVAD, LINER, PAPER, TAPES_STRIPS, UNLAM_FABRIC_PUR, LAM_FABRIC',
          },
          rawPackaging: { type: 'STRING', description: 'Exact PKG / R-B-P / Packing string e.g. 10 X 210.0, 20 X 8, 9' },
          unitCount: { type: 'INTEGER', description: 'Number of drums, rolls, buckets, bales or packages' },
          packSizeKg: { type: 'NUMBER', description: 'Weight per drum/bucket in kg if specified' },
          billedQtyKg: { type: 'NUMBER', description: 'Total billed net weight in KG for this row' },
          uom: { type: 'STRING' },
          unitRate: { type: 'NUMBER', description: 'Basic rate per KG/unit before GST' },
          gstRate: { type: 'NUMBER' },
          taxableAmount: { type: 'NUMBER' },
          rollWeightsKg: {
            type: 'ARRAY',
            items: { type: 'NUMBER' },
            description: 'Individual roll weights if a roll-wise packing slip is included',
          },
        },
        required: ['sNo', 'rawDescription', 'billedQtyKg', 'unitRate'],
      },
    },
  },
  required: ['vendorName', 'items'],
};

const VENDOR_INWARD_PROMPT = `You are a Raw Material Inward & Tax Invoice Extraction Engine for JPS Plastics Pvt. Ltd. (Woven Sack & Flexible Packaging Manufacturer, Baraut, UP, GSTIN 09AAACJ3433B1Z2).

CRITICAL EXTRACTION RULES:
1. SUPPLIER VS RECEIVER IDENTITY:
   - JPS Plastics Pvt. Ltd. (09AAACJ3433B1Z2) is ALWAYS the BUYER / RECEIVER / CONSIGNEE.
   - NEVER output JPS Plastics in vendorName, vendorGstin, or vendorAddress.
   - Output the SELLER / TAX INVOICE ISSUER (e.g. Jagriti Plastics, Revex Plasticisers, Luxmi Kant Traders, Vaishnav Colour Creations, Sneha Polyfab, Surya Synpacks) into vendor*.
2. HANDWRITTEN NOTES & GATE RECEIPT STAMP:
   - Invoices may be rotated 90 degrees or photographed at an angle — read them accurately.
   - Check carefully for JPS store rubber stamp "MATERIAL RECEIVED On DD/MM/YY" and put that date into gateReceivedDate (convert 21/11/26 -> 2026-11-21).
   - Check handwritten brand/manufacturer notes (e.g. "IOCL COMPANY" -> IOCL, "SAKATA COMPANY" -> SAKATA) and output into manufacturerBrand.
   - Ignore store helper notes like "O/P", "INWARD OUTWARD", "ALIAS CODED NAME", "invoice rate require".
3. LINE ITEMS, PACKAGING & RATES:
   - Extract EVERY goods line row cleanly (do NOT merge duplicate SKUs on separate rows, e.g. keep 20x10 and 20x1 as separate rows).
   - Separate freight/insurance/round-off charges out of items[] into freightAmount.
   - Preserve exact packing strings ("10 X 210.0", "20 X 8", "9 R/B/P") in rawPackaging, set unitCount = drum/roll count, packSizeKg = weight per drum/pack, billedQtyKg = total net KG, and unitRate = basic INR rate per KG before GST.
   - Classify inferredCategoryCode carefully using item + HSN:
     - 3920 -> PLASTIC_FILM | 3215 / XGL / ARSR / LAMITOP -> INK | 2902 / 2915 / Ethyl Acetate / Toluene -> SOLVENT
     - 4804 / Kraft Paper -> PAPER | 392690 / PP 19 T G / PP 21 T G -> UNLAM_FABRIC_PUR | 5806 / Nivad -> NIVAD | 5402 / Yarn / Thread -> THREAD.
4. UNCERTAINTY:
   - If the document is not an invoice/PO/packing slip or is unreadable, return empty strings/items and confidence < 0.3.`;

export function extractVendorBillHeuristic(fullText: string): ExtractedVendorInwardDraft {
  const gstins = Array.from(
    new Set(
      (fullText.match(/\b[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]\b/gi) || [])
        .map((g) => g.toUpperCase())
        .filter((g) => !JPS_KNOWN_GSTINS.has(g))
    )
  );
  const invMatch = fullText.match(/(?:Invoice\s*(?:No|Number|#)|Bill\s*No)\s*[:.-]?\s*([A-Z0-9/-]{2,30})/i);
  const vehMatch = fullText.match(/\b([A-Z]{2}\d{2}[A-Z]{1,3}\d{4})\b/);
  const poMatch = fullText.match(/(?:Order\s*No|PO\s*No)\s*[:.-]?\s*([A-Z0-9/-]{2,24})/i);
  const totalMatch = fullText.match(/(?:Grand\s*Total|Net\s*Amount|Total\s*Value)\s*[:.-]?\s*(?:INR|Rs\.?|₹)?\s*([\d,]+\.\d{2})/i);

  return sanitizeVendorDraft({
    vendorGstin: gstins[0] || '',
    invoiceNumber: invMatch?.[1] || '',
    vehicleNo: vehMatch?.[1] || '',
    poNumber: poMatch?.[1] || '',
    grandTotal: totalMatch ? Number(totalMatch[1].replace(/,/g, '')) : 0,
    confidence: 0.35,
    uncertainFields: ['vendorName', 'items'],
    items: [],
  });
}

export type VendorInwardStageId = 'NORMALIZE' | 'AI_VISION' | 'MATCHING' | 'AUDIT';

export interface RunVendorInwardExtractionResult {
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
  draft: ExtractedVendorInwardDraft;
  aiExtractedRaw: unknown;
  usage: ExtractionUsageTelemetry;
}

export async function runVendorInwardExtraction(
  input: { fileName: string; mimeType: string; fileBase64: string },
  geminiApiKey?: string | null,
  options?: {
    thinkingBudget?: number;
    usdToInr?: number;
    onProgress?: (ev: { stage: VendorInwardStageId; status?: 'running' | 'done'; detail: string }) => void;
  }
): Promise<RunVendorInwardExtractionResult> {
  const startedAt = Date.now();
  const thinkingBudget = options?.thinkingBudget ?? 0;
  const usdToInr = options?.usdToInr ?? GEMINI_2_5_FLASH_PRICING.defaultUsdToInr;
  const onProgress = options?.onProgress;

  onProgress?.({
    stage: 'NORMALIZE',
    detail: `Normalizing & optimizing ${input.fileName}...`,
  });
  const normalized = await normalizeUploadedPoFile(input);
  const warnings: string[] = [];

  let pageCount = 1;
  let pagesSent = [1];
  let geminiBuffer = normalized.buffer;
  let mergedText = '';

  if (normalized.sourceType === 'AI_PDF') {
    onProgress?.({
      stage: 'NORMALIZE',
      detail: 'Inspecting PDF text layer & trimming boilerplate pages...',
    });
    const triaged = await preparePdfForExtraction(normalized.buffer);
    pageCount = triaged.pageCount;
    pagesSent = triaged.pagesSent;
    geminiBuffer = triaged.geminiPdfBuffer;
    mergedText = triaged.mergedText;
  }

  onProgress?.({
    stage: 'NORMALIZE',
    status: 'done',
    detail:
      normalized.sourceType === 'AI_PDF'
        ? `Ready: ${pageCount}-page PDF (${pagesSent.length} core page${pagesSent.length > 1 ? 's' : ''})`
        : normalized.convertedFromHeic
          ? `Converted HEIC -> JPEG (${Math.max(1, Math.round(normalized.sizeBytes / 1024))} KB)`
          : `Ready: ${normalized.mimeType.replace('image/', '').toUpperCase()} (${Math.max(1, Math.round(normalized.sizeBytes / 1024))} KB)`,
  });

  if (normalized.convertedFromHeic) {
    warnings.push('Apple HEIC invoice photo automatically converted to JPEG for preview & Gemini Vision reading.');
  }

  const key = (geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
  let geminiErrorMsg: string | null = null;

  if (key) {
    try {
      onProgress?.({
        stage: 'AI_VISION',
        detail: 'Gemini 2.5 Flash reading invoice table, handwritten Mfd Brand & Gate Stamp...',
      });
      const { parsed, modelUsed, tokens } = await callGeminiStructuredContent<Partial<ExtractedVendorInwardDraft>>({
        apiKey: key,
        payloadBuffer: geminiBuffer,
        mimeType: normalized.mimeType,
        promptText: `${VENDOR_INWARD_PROMPT}\n\nDocument file MIME: ${normalized.mimeType}. Extract complete RM Vendor Bill / Challan JSON.`,
        responseSchema: VENDOR_INWARD_GEMINI_SCHEMA,
        thinkingBudget,
        onAttempt: (_attempt, _maxAttempts, detail) => {
          onProgress?.({
            stage: 'AI_VISION',
            detail,
          });
        },
      });

      const draft = sanitizeVendorDraft(parsed);
      const cost = computeGeminiCostEstimate({ ...tokens, usdToInr });
      if (modelUsed !== 'gemini-2.5-flash') {
        warnings.push(`Primary Gemini 2.5 Flash was busy — extracted via fallback model ${modelUsed}. Verify figures carefully.`);
      }

      if (draft.items.length === 0 || draft.confidence < 0.5) {
        warnings.push(
          `Low AI confidence (${Math.round(draft.confidence * 100)}%) — verify document clearly shows Vendor Invoice / RM details.`
        );
      }

      return {
        normalizedFile: {
          fileName: normalized.fileName,
          mimeType: normalized.mimeType,
          sizeBytes: normalized.sizeBytes,
          fileBase64: normalized.buffer.toString('base64'),
          sourceType: normalized.sourceType,
          convertedFromHeic: normalized.convertedFromHeic,
          pageCount,
          pagesSent,
        },
        aiModel: modelUsed,
        aiMode: 'GEMINI_2_5_FLASH',
        warnings,
        draft,
        aiExtractedRaw: parsed,
        usage: {
          promptTokens: cost.promptTokens,
          candidatesTokens: cost.candidatesTokens,
          thoughtsTokens: cost.thoughtsTokens,
          cachedTokens: cost.cachedTokens,
          totalTokens: cost.totalTokens,
          usdToInr: cost.usdToInr,
          inputCostUsd: cost.inputCostUsd,
          outputCostUsd: cost.outputCostUsd,
          estimatedCostUsd: cost.totalCostUsd,
          estimatedCostInr: cost.totalCostInr,
          latencyMs: Date.now() - startedAt,
          thinkingBudget,
          status: 'SUCCESS',
          errorMessage: null,
        },
      };
    } catch (err) {
      geminiErrorMsg = err instanceof Error ? err.message : 'Unknown error';
      warnings.push(`Gemini Vision failed (${geminiErrorMsg}). Switched to heuristic fallback.`);
    }
  } else {
    warnings.push('GEMINI_API_KEY not configured — configure key in Settings or Customer Orders for photo/scan OCR.');
  }

  const fallback = extractVendorBillHeuristic(mergedText);
  return {
    normalizedFile: {
      fileName: normalized.fileName,
      mimeType: normalized.mimeType,
      sizeBytes: normalized.sizeBytes,
      fileBase64: normalized.buffer.toString('base64'),
      sourceType: normalized.sourceType,
      convertedFromHeic: normalized.convertedFromHeic,
      pageCount,
      pagesSent,
    },
    aiModel: key ? 'gemini-2.5-flash (fallback)' : 'local-text-heuristic',
    aiMode: key ? 'TEXT_HEURISTIC_FALLBACK' : 'TEXT_HEURISTIC_NO_API_KEY',
    warnings,
    draft: fallback,
    aiExtractedRaw: fallback,
    usage: {
      promptTokens: 0,
      candidatesTokens: 0,
      thoughtsTokens: 0,
      cachedTokens: 0,
      totalTokens: 0,
      usdToInr,
      inputCostUsd: 0,
      outputCostUsd: 0,
      estimatedCostUsd: 0,
      estimatedCostInr: 0,
      latencyMs: Date.now() - startedAt,
      thinkingBudget,
      status: key ? 'FALLBACK' : 'NO_API_KEY',
      errorMessage: geminiErrorMsg,
    },
  };
}
