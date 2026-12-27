import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import heicConvert from 'heic-convert';
import { PDFDocument } from 'pdf-lib';
import { extractText } from 'unpdf';

const execFileAsync = promisify(execFile);

async function optimizeImageWithSips(rawBuffer: Buffer, extHint: string): Promise<Buffer | null> {
  if (process.platform !== 'darwin') return null;
  const tag = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const inPath = path.join(os.tmpdir(), `jps_in_${tag}.${extHint}`);
  const outPath = path.join(os.tmpdir(), `jps_out_${tag}.jpg`);
  try {
    await fs.writeFile(inPath, rawBuffer);
    await execFileAsync('/usr/bin/sips', [
      '-Z',
      '2200',
      '-s',
      'format',
      'jpeg',
      '-s',
      'formatOptions',
      '82',
      inPath,
      '--out',
      outPath,
    ]);
    return await fs.readFile(outPath);
  } catch {
    return null;
  } finally {
    await Promise.allSettled([fs.unlink(inPath), fs.unlink(outPath)]);
  }
}
import {
  computeGeminiCostEstimate,
  derivePanFromGstin,
  GEMINI_2_5_FLASH_PRICING,
  inferUomPcsMultiplier,
  round2,
} from '@jps/shared';

export interface ExtractedPoLineItem {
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
  techSpecs: {
    bagType?: string;
    sizeLabel?: string;
    weightGms?: string;
    micron?: string;
    denier?: string;
    gsm?: string;
    liner?: string;
    printingColors?: string;
    qcNotes?: string;
  };
}

export interface ExtractedCustomerPoDraft {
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
  items: ExtractedPoLineItem[];
}

export interface NormalizedPoUpload {
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  sizeBytes: number;
  sourceType: 'AI_PDF' | 'AI_IMAGE';
  convertedFromHeic: boolean;
}

export const JPS_KNOWN_GSTINS = new Set(['09AAACJ3433B1Z2']);
export const JPS_NAME_RE = /JPS\s*PLASTICS?/i;

const BOILERPLATE_RE =
  /\b(STCPO|STANDARD\s+TERMS\s+(?:AND|&)\s+CONDITIONS|GENERAL\s+TERMS\s+(?:AND|&)\s+CONDITIONS|FORCE\s+MAJEURE|ARBITRATION|INDEMNITY|ANTI[\s-]*BRIBERY|CORRUPTION|CODE\s+OF\s+CONDUCT|SAFETY\s+INSTRUCTIONS|DETAILED\s+GUIDELINES|CONFIDENTIALITY|JURISDICTION\s+AND\s+DISPUTE)\b/i;

const VALUE_PAGE_RE =
  /\b(HSN\s*(?:CODE)?|SAC\s*(?:CODE)?|CGST|SGST|IGST|BASIC\s*(?:PRICE|RATE)|UNIT\s*RATE|TAXABLE\s*(?:VALUE|AMT)|ORDER\s*QTY|SPECIFICATION|MICRON|DENIER|WEIGHT\s*(?:GMS|GRAM|GM)|DIMENSIONS|PALLET|QC\s*PARAMETERS)\b/i;

const WATERMARK_RE =
  /\b(DRAFT\s*(?:PO|PURCHASE\s*ORDER|COPY)?|UNAUTHORI[SZ]ED\s*(?:PO|PURCHASE\s*ORDER|COPY)?|NOT\s+VALID\s+FOR\s+SUPPLY|PROFORMA\s+ONLY|INTERNAL\s+TEST\s+COPY)\b/i;

/**
 * Picks essential pages (header, item table, tax summary, QC specs) out of large SAP PDFs
 * and omits pure multi-page legal boilerplate to keep latency & cost minimal.
 */
export function selectRelevantPdfPages(pageTexts: ReadonlyArray<string>, maxPages = 8): number[] {
  const total = pageTexts.length;
  if (total === 0) return [1];
  if (total <= 4) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }

  const keep = new Set<number>([1, 2, 3]);
  for (let i = 3; i < total; i++) {
    const txt = pageTexts[i] || '';
    const hasValueSignals = VALUE_PAGE_RE.test(txt);
    const isBoilerplate = BOILERPLATE_RE.test(txt);
    if (hasValueSignals || !isBoilerplate) {
      keep.add(i + 1);
    }
    if (keep.size >= maxPages) break;
  }

  // Always check last page for grand totals if we still have room or swap it in if boilerplate leaked
  if (!keep.has(total) && VALUE_PAGE_RE.test(pageTexts[total - 1] || '')) {
    if (keep.size < maxPages) {
      keep.add(total);
    }
  }

  return Array.from(keep).sort((a, b) => a - b);
}

/**
 * Detects DRAFT / UNAUTHORIZED watermarks and legal notices in extracted text.
 */
export function detectWatermarkFlags(text: string): string[] {
  const found = new Set<string>();
  const upper = text.toUpperCase();
  if (/\bDRAFT\b/.test(upper) && /\bDRAFT\s*(PO|PURCHASE\s*ORDER|ONLY|COPY|WATERMARK|\n)/.test(upper)) {
    found.add('DRAFT_PO');
  }
  if (/UNAUTHORI[SZ]ED/.test(upper)) {
    found.add('UNAUTHORIZED_PO');
  }
  if (/NOT\s+VALID\s+FOR\s+SUPPLY/.test(upper)) {
    found.add('NOT_VALID_FOR_SUPPLY');
  }
  if (/CANCEL(?:LED)?\s*PO/.test(upper)) {
    found.add('CANCELLED_PO_WATERMARK');
  }
  const m = text.match(WATERMARK_RE);
  if (m && found.size === 0) {
    found.add(m[0].trim().toUpperCase().replace(/\s+/g, '_'));
  }
  return Array.from(found);
}

/**
 * Decodes base64 upload and normalizes Apple HEIC/HEIF photos into browser-safe JPEG.
 */
export async function normalizeUploadedPoFile(input: {
  fileName: string;
  mimeType: string;
  fileBase64: string;
}): Promise<NormalizedPoUpload> {
  const cleanedB64 = input.fileBase64.replace(/^data:[^;]+;base64,/i, '').trim();
  const rawBuffer = Buffer.from(cleanedB64, 'base64');
  if (rawBuffer.length === 0) {
    throw new Error('Uploaded file decoded to empty buffer');
  }
  if (rawBuffer.length > 18 * 1024 * 1024) {
    throw new Error('Uploaded file exceeds 18 MB limit');
  }

  const lowerName = input.fileName.toLowerCase();
  const lowerMime = input.mimeType.toLowerCase();

  if (lowerMime.includes('heic') || lowerMime.includes('heif') || /\.(heic|heif)$/.test(lowerName)) {
    const sipsBuf = await optimizeImageWithSips(rawBuffer, 'heic');
    let normalizedBuf: Buffer;
    if (sipsBuf && sipsBuf.length > 0) {
      normalizedBuf = sipsBuf;
    } else {
      const jpegBuffer = await heicConvert({
        buffer: rawBuffer,
        format: 'JPEG',
        quality: 0.85,
      });
      normalizedBuf = Buffer.isBuffer(jpegBuffer) ? jpegBuffer : Buffer.from(jpegBuffer);
    }
    return {
      fileName: input.fileName.replace(/\.(heic|heif)$/i, '.jpg'),
      mimeType: 'image/jpeg',
      buffer: normalizedBuf,
      sizeBytes: normalizedBuf.length,
      sourceType: 'AI_IMAGE',
      convertedFromHeic: true,
    };
  }

  if (lowerMime === 'application/pdf' || lowerName.endsWith('.pdf')) {
    return {
      fileName: input.fileName,
      mimeType: 'application/pdf',
      buffer: rawBuffer,
      sizeBytes: rawBuffer.length,
      sourceType: 'AI_PDF',
      convertedFromHeic: false,
    };
  }

  const allowedImageMimes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
  if (allowedImageMimes.has(lowerMime)) {
    let outBuf: Buffer = rawBuffer;
    let outMime = lowerMime === 'image/jpg' ? 'image/jpeg' : lowerMime;
    if (rawBuffer.length > 1.4 * 1024 * 1024) {
      const ext = outMime.split('/')[1] || 'jpg';
      const resized = await optimizeImageWithSips(rawBuffer, ext);
      if (resized && resized.length > 0 && resized.length < rawBuffer.length) {
        outBuf = resized;
        outMime = 'image/jpeg';
      }
    }
    return {
      fileName: input.fileName,
      mimeType: outMime,
      buffer: outBuf,
      sizeBytes: outBuf.length,
      sourceType: 'AI_IMAGE',
      convertedFromHeic: false,
    };
  }

  throw new Error('Unsupported file type. Allowed: PDF, JPG, PNG, WEBP, HEIC.');
}

export async function preparePdfForExtraction(pdfBuffer: Buffer): Promise<{
  pageCount: number;
  pagesSent: number[];
  geminiPdfBuffer: Buffer;
  pageTexts: string[];
  mergedText: string;
}> {
  let pageTexts: string[] = [];
  let pageCount = 1;
  try {
    const extracted = await extractText(new Uint8Array(pdfBuffer), { mergePages: false });
    pageCount = Math.max(1, extracted.totalPages || extracted.text.length || 1);
    pageTexts = extracted.text || [];
  } catch {
    pageTexts = [];
  }

  const pagesSent = selectRelevantPdfPages(pageTexts, 8);
  let geminiPdfBuffer = pdfBuffer;

  if (pageCount > pagesSent.length) {
    try {
      const srcDoc = await PDFDocument.load(pdfBuffer, { ignoreEncryption: true });
      const actualCount = srcDoc.getPageCount();
      pageCount = actualCount;
      const validZeroIndices = pagesSent.map((p) => p - 1).filter((idx) => idx >= 0 && idx < actualCount);
      if (validZeroIndices.length > 0 && validZeroIndices.length < actualCount) {
        const trimmed = await PDFDocument.create();
        const copied = await trimmed.copyPages(srcDoc, validZeroIndices);
        copied.forEach((p) => trimmed.addPage(p));
        const trimmedBytes = await trimmed.save();
        geminiPdfBuffer = Buffer.from(trimmedBytes);
      }
    } catch {
      geminiPdfBuffer = pdfBuffer;
    }
  }

  const mergedText = pageTexts.join('\n--- PAGE BREAK ---\n');
  return { pageCount, pagesSent, geminiPdfBuffer, pageTexts, mergedText };
}

export function normalizeDateToIso(raw?: string | null): string {
  const s = (raw || '').trim();
  if (!s) return new Date().toISOString().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    const yyyy = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${yyyy}-${mm}-${dd}`;
  }

  const monthMap: Record<string, string> = {
    jan: '01',
    feb: '02',
    mar: '03',
    apr: '04',
    may: '05',
    jun: '06',
    jul: '07',
    aug: '08',
    sep: '09',
    oct: '10',
    nov: '11',
    dec: '12',
  };
  const dmony = s.match(/^(\d{1,2})[\s.-]([A-Za-z]{3,9})[\s.,-]*(20\d{2}|\d{2})$/);
  if (dmony) {
    const dd = dmony[1].padStart(2, '0');
    const mon = monthMap[dmony[2].slice(0, 3).toLowerCase()];
    const yyyy = dmony[3].length === 2 ? `20${dmony[3]}` : dmony[3];
    if (mon) return `${yyyy}-${mon}-${dd}`;
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return '';
}

function sanitizeDraftPostExtract(raw: Partial<ExtractedCustomerPoDraft>, detectedWatermarks: string[]): ExtractedCustomerPoDraft {
  const buyerGstinClean = (raw.buyerGstin || '').trim().toUpperCase();
  const isJpsGstin = JPS_KNOWN_GSTINS.has(buyerGstinClean);
  const rawBuyerName = (raw.buyerName || '').trim();
  const buyerNameRaw = /^UNKNOWN$/i.test(rawBuyerName) ? '' : rawBuyerName;
  const rawPoNum = (raw.poNumber || '').trim();
  const cleanPoNumber = /^UNKNOWN$/i.test(rawPoNum) ? '' : rawPoNum;
  const isJpsName = JPS_NAME_RE.test(buyerNameRaw);

  const uncertain = new Set<string>(Array.isArray(raw.uncertainFields) ? raw.uncertainFields : []);
  let safeBuyerGstin = isJpsGstin ? '' : buyerGstinClean;
  let safeBuyerName = isJpsName ? '' : buyerNameRaw;

  if (isJpsGstin || isJpsName) {
    uncertain.add('buyerName');
    uncertain.add('buyerGstin');
  }
  if (!safeBuyerName) uncertain.add('buyerName');
  if (!cleanPoNumber) uncertain.add('poNumber');

  const safeGstinMatch = safeBuyerGstin.match(/[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]/);
  safeBuyerGstin = safeGstinMatch ? safeGstinMatch[0] : safeBuyerGstin;
  const derivedPan = derivePanFromGstin(safeBuyerGstin) || (raw.buyerPan || '').trim().toUpperCase();

  const items: ExtractedPoLineItem[] = (Array.isArray(raw.items) ? raw.items : []).map((it, idx) => {
    const uom = (it.uom || 'NOS').trim().toUpperCase();
    const pcsMultiplier = Number(it.pcsMultiplier) > 0 ? Number(it.pcsMultiplier) : inferUomPcsMultiplier(uom);
    const orderedQty = Number(it.orderedQty) || 0;
    const unitRate = Number(it.unitRate) || 0;
    const gstRate = it.gstRate != null && Number.isFinite(Number(it.gstRate)) ? Number(it.gstRate) : 18;
    const taxableAmount =
      it.taxableAmount && Number(it.taxableAmount) > 0 ? round2(Number(it.taxableAmount)) : round2(orderedQty * unitRate);
    const gstAmount =
      it.gstAmount && Number(it.gstAmount) > 0 ? round2(Number(it.gstAmount)) : round2((taxableAmount * gstRate) / 100);
    const rawLineTotal = it.lineTotal && Number(it.lineTotal) > 0 ? round2(Number(it.lineTotal)) : 0;
    const lineTotal =
      rawLineTotal > 0 && !(Math.abs(rawLineTotal - taxableAmount) < 1 && gstAmount > 0)
        ? rawLineTotal
        : round2(taxableAmount + gstAmount);

    return {
      sNo: Number(it.sNo) > 0 ? Number(it.sNo) : idx + 1,
      buyerItemCode: (it.buyerItemCode || '').trim(),
      hsnCode: (it.hsnCode || '').trim(),
      itemDescription: (it.itemDescription || '').trim() || `Item ${idx + 1}`,
      orderedQty,
      uom,
      pcsMultiplier,
      unitRate,
      taxableAmount,
      gstRate,
      gstAmount,
      lineTotal,
      deliveryDate: it.deliveryDate ? normalizeDateToIso(it.deliveryDate) : '',
      techSpecs: it.techSpecs && typeof it.techSpecs === 'object' ? it.techSpecs : {},
    };
  });

  const mergedWatermarks = Array.from(
    new Set([...(Array.isArray(raw.watermarkFlags) ? raw.watermarkFlags : []), ...detectedWatermarks])
  );

  const computedSub = round2(items.reduce((s, r) => s + r.taxableAmount, 0));
  const computedGst = round2(items.reduce((s, r) => s + r.gstAmount, 0));
  const computedGrand = round2(items.reduce((s, r) => s + r.lineTotal, 0));

  const subtotalAmount =
    raw.subtotalAmount && Number(raw.subtotalAmount) > 0 ? round2(Number(raw.subtotalAmount)) : computedSub;
  const gstAmount =
    raw.gstAmount && Number(raw.gstAmount) > 0 ? round2(Number(raw.gstAmount)) : computedGst;
  const rawGrand = raw.grandTotal && Number(raw.grandTotal) > 0 ? round2(Number(raw.grandTotal)) : 0;
  const grandTotal =
    rawGrand > 0 && !(Math.abs(rawGrand - subtotalAmount) < 1 && gstAmount > 0)
      ? rawGrand
      : round2(subtotalAmount + gstAmount) || computedGrand;

  return {
    poNumber: cleanPoNumber,
    poDate: normalizeDateToIso(raw.poDate),
    amendmentNo: (raw.amendmentNo || '').trim(),
    amendmentDate: raw.amendmentDate ? normalizeDateToIso(raw.amendmentDate) : '',
    deliveryDate: raw.deliveryDate ? normalizeDateToIso(raw.deliveryDate) : '',
    buyerName: safeBuyerName,
    buyerGstin: safeBuyerGstin,
    buyerPan: derivedPan,
    buyerAddress: (raw.buyerAddress || '').trim(),
    buyerCity: (raw.buyerCity || '').trim(),
    buyerState: (raw.buyerState || '').trim(),
    buyerPincode: (raw.buyerPincode || '').trim(),
    buyerEmail: (raw.buyerEmail || '').trim(),
    buyerPhone: (raw.buyerPhone || '').trim(),
    shipToAddress: (raw.shipToAddress || '').trim(),
    paymentTerms: (raw.paymentTerms || '').trim(),
    incoterms: (raw.incoterms || '').trim(),
    currency: (raw.currency || 'INR').trim().toUpperCase(),
    subtotalAmount,
    gstAmount,
    grandTotal,
    watermarkFlags: mergedWatermarks,
    uncertainFields: Array.from(uncertain),
    confidence: Math.min(1, Math.max(0, Number(raw.confidence ?? 0.85))),
    remarks: (raw.remarks || '').trim(),
    items,
  };
}

const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    poNumber: { type: 'STRING' },
    poDate: { type: 'STRING', description: 'ISO YYYY-MM-DD' },
    amendmentNo: { type: 'STRING' },
    amendmentDate: { type: 'STRING' },
    deliveryDate: { type: 'STRING', description: 'ISO YYYY-MM-DD' },
    buyerName: { type: 'STRING', description: 'Purchasing customer legal company name, NEVER JPS Plastics' },
    buyerGstin: { type: 'STRING', description: 'Customer 15-char GSTIN, NEVER 09AAACJ3433B1Z2' },
    buyerAddress: { type: 'STRING' },
    buyerCity: { type: 'STRING' },
    buyerState: { type: 'STRING' },
    buyerPincode: { type: 'STRING' },
    buyerEmail: { type: 'STRING' },
    buyerPhone: { type: 'STRING' },
    shipToAddress: { type: 'STRING' },
    paymentTerms: { type: 'STRING' },
    incoterms: { type: 'STRING' },
    currency: { type: 'STRING' },
    subtotalAmount: { type: 'NUMBER' },
    gstAmount: { type: 'NUMBER' },
    grandTotal: { type: 'NUMBER' },
    watermarkFlags: { type: 'ARRAY', items: { type: 'STRING' } },
    uncertainFields: { type: 'ARRAY', items: { type: 'STRING' } },
    confidence: { type: 'NUMBER' },
    remarks: { type: 'STRING' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          sNo: { type: 'INTEGER' },
          buyerItemCode: { type: 'STRING' },
          hsnCode: { type: 'STRING' },
          itemDescription: { type: 'STRING' },
          orderedQty: { type: 'NUMBER' },
          uom: { type: 'STRING' },
          pcsMultiplier: { type: 'INTEGER', description: '1000 if UOM is TS/Thousands, else 1' },
          unitRate: { type: 'NUMBER' },
          taxableAmount: { type: 'NUMBER' },
          gstRate: { type: 'NUMBER' },
          gstAmount: { type: 'NUMBER' },
          lineTotal: { type: 'NUMBER' },
          deliveryDate: { type: 'STRING' },
          techSpecs: {
            type: 'OBJECT',
            properties: {
              bagType: { type: 'STRING' },
              sizeLabel: { type: 'STRING' },
              weightGms: { type: 'STRING' },
              micron: { type: 'STRING' },
              denier: { type: 'STRING' },
              gsm: { type: 'STRING' },
              liner: { type: 'STRING' },
              printingColors: { type: 'STRING' },
              qcNotes: { type: 'STRING' },
            },
          },
        },
        required: ['sNo', 'itemDescription', 'orderedQty', 'uom', 'unitRate'],
      },
    },
  },
  required: ['poNumber', 'buyerName', 'items'],
};

const JPS_GEMINI_SYSTEM_PROMPT = `You are an expert B2B Industrial Packaging Purchase Order (PO) Extraction Engine for JPS Plastics Pvt. Ltd. (Woven Sack, BOPP Laminated PP Bags, HMHD/LDPE Liners & Flexible Packaging manufacturer).

CRITICAL EXTRACTION RULES:
1. SUPPLIER VS BUYER IDENTITY:
   - JPS Plastics Pvt. Ltd. (GSTIN 09AAACJ3433B1Z2, Dadri / Kasna / Gautam Buddha Nagar) is the VENDOR / SUPPLIER receiving this PO.
   - NEVER extract JPS Plastics Pvt. Ltd. as buyerName, buyerGstin, or buyerAddress.
   - Extract the ISSUING CUSTOMER COMPANY (e.g. Zydus Wellness, Adani / AWL Agri, LT Foods, Dayal Fertilizers, Nestle, Goodrich, KRBL, Akross, etc.) into buyerName, buyerGstin, buyerAddress.
2. WATERMARKS & AMENDMENTS:
   - If the document displays watermark text like "DRAFT", "UNAUTHORIZED", "NOT VALID FOR SUPPLY", add it to watermarkFlags (e.g. "DRAFT_PO", "UNAUTHORIZED_PO").
   - If an Amendment Number / Amendment Date exists, extract amendmentNo and amendmentDate.
3. LINE ITEMS & PRICING:
   - Extract ONLY actually ordered line items (with PO quantities & amounts). DO NOT extract static rate schedule tables inside footnotes/Note-to-Supplier sections.
   - If an item shows both Quantity in NOS and an informational MT/KG column side by side (e.g. Qty 10,000 NOS & 1.07 MT), extract orderedQty = 10000 and uom = "NOS".
   - If UOM is "TS" (Thousands / SAP standard), set uom = "TS", pcsMultiplier = 1000, and unitRate = rate per TS (so orderedQty * unitRate = taxableAmount).
   - Map technical bag specs (dimensions/size, weight in gms, micron, denier, GSM, liner detail, QC tolerances on spec pages) into techSpecs for the matching line item.
4. UNCERTAINTY:
   - If text is blurry, cut off, handwritten, or ambiguous, still give your best reading AND list those field names in uncertainFields with lower confidence (<0.8).`;

export const GEMINI_STRUCTURED_MODELS = [
  { model: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', timeoutMs: 32000, supportsThinkingBudget: true },
  { model: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', timeoutMs: 28000, supportsThinkingBudget: false },
  { model: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', timeoutMs: 28000, supportsThinkingBudget: false },
  { model: 'gemini-3-flash-preview', label: 'Gemini 3 Flash Preview', timeoutMs: 32000, supportsThinkingBudget: true },
] as const;

export async function callGeminiStructuredContent<T>(params: {
  apiKey: string;
  payloadBuffer: Buffer;
  mimeType: string;
  promptText: string;
  responseSchema: Record<string, unknown>;
  thinkingBudget?: number;
  onAttempt?: (attempt: number, maxAttempts: number, detail: string) => void;
}): Promise<{
  parsed: T;
  modelUsed: string;
  tokens: { promptTokens: number; candidatesTokens: number; thoughtsTokens: number; cachedTokens: number };
}> {
  const parts: Array<Record<string, unknown>> = [
    {
      inline_data: {
        mime_type: params.mimeType,
        data: params.payloadBuffer.toString('base64'),
      },
    },
    { text: params.promptText },
  ];

  const attemptModels = GEMINI_STRUCTURED_MODELS;
  const attemptErrors: string[] = [];
  let response: Response | null = null;
  let modelUsed: string = attemptModels[0].model;
  const maxAttempts = attemptModels.length;

  for (let idx = 0; idx < maxAttempts; idx++) {
    const attempt = idx + 1;
    const { model: modelName, label, timeoutMs, supportsThinkingBudget } = attemptModels[idx];
    modelUsed = modelName;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(
      params.apiKey
    )}`;

    const genConfig: Record<string, unknown> = {
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: params.responseSchema,
    };
    if (supportsThinkingBudget) {
      genConfig.thinkingConfig = {
        thinkingBudget: params.thinkingBudget ?? 0,
      };
    }

    const bodyStr = JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: genConfig,
    });

    params.onAttempt?.(
      attempt,
      maxAttempts,
      attempt === 1
        ? `${label} reading document table, GSTIN & line specs...`
        : `Primary model busy — switching to backup model ${label} (attempt ${attempt}/${maxAttempts})...`
    );

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyStr,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        response = res;
        break;
      }
      const errText = await res.text();
      const shortErr = `${modelName} HTTP ${res.status}: ${errText.replace(/\s+/g, ' ').slice(0, 140)}`;
      attemptErrors.push(shortErr);
      if (res.status === 401 || res.status === 403) {
        throw new Error(shortErr);
      }
      if (![400, 404, 408, 429, 500, 502, 503, 504].includes(res.status) || attempt === maxAttempts) {
        throw new Error(attemptErrors.join(' | '));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!attemptErrors.some((e) => msg.includes(e))) {
        attemptErrors.push(`${modelName}: ${msg}`);
      }
      const lower = msg.toLowerCase();
      const nonRetryableAuth = lower.includes('http 401') || lower.includes('http 403');
      if (nonRetryableAuth || attempt === maxAttempts) {
        throw new Error(attemptErrors.join(' | ').slice(0, 320));
      }
    }
    await new Promise((r) => setTimeout(r, 750 * attempt));
  }

  if (!response) {
    throw new Error(attemptErrors.join(' | ') || 'Gemini API request failed');
  }

  const json = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      thoughtsTokenCount?: number;
      cachedContentTokenCount?: number;
    };
  };
  const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
  if (!rawText) {
    throw new Error('Gemini API returned empty extraction candidate');
  }
  const parsed = JSON.parse(rawText) as T;
  const um = json.usageMetadata || {};
  return {
    parsed,
    modelUsed,
    tokens: {
      promptTokens: Number(um.promptTokenCount) || 0,
      candidatesTokens: Number(um.candidatesTokenCount) || 0,
      thoughtsTokens: Number(um.thoughtsTokenCount) || 0,
      cachedTokens: Number(um.cachedContentTokenCount) || 0,
    },
  };
}

async function callGeminiFlashExtract(
  apiKey: string,
  payloadBuffer: Buffer,
  mimeType: string,
  pageHintText: string,
  thinkingBudget = 0
): Promise<{
  draft: ExtractedCustomerPoDraft;
  raw: unknown;
  modelUsed: string;
  tokens: { promptTokens: number; candidatesTokens: number; thoughtsTokens: number; cachedTokens: number };
}> {
  const { parsed, modelUsed, tokens } = await callGeminiStructuredContent<Partial<ExtractedCustomerPoDraft>>({
    apiKey,
    payloadBuffer,
    mimeType,
    promptText: `${JPS_GEMINI_SYSTEM_PROMPT}\n\nDocument file MIME: ${mimeType}. Extract complete PO JSON adhering strictly to the schema.${
      pageHintText ? '' : '\nNote: Scan/photo input — read tables row by row carefully.'
    }`,
    responseSchema: GEMINI_RESPONSE_SCHEMA,
    thinkingBudget,
  });
  const watermarks = detectWatermarkFlags(pageHintText);
  return {
    draft: sanitizeDraftPostExtract(parsed, watermarks),
    raw: parsed,
    modelUsed,
    tokens,
  };
}

/**
 * Deterministic fallback parser for born-digital PDFs when Gemini API Key is not yet configured.
 */
export function extractPoFromTextHeuristic(
  fullText: string,
  fileName: string,
  extraWatermarks: string[] = []
): ExtractedCustomerPoDraft {
  const lines = fullText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const poNumMatch =
    fullText.match(/(?:Purchase\s*Order\s*(?:No|Number|#)|P\.?O\.?\s*(?:No|Number|#)|Order\s*No)\s*[:.-]?\s*([A-Z0-9/-]{4,30})/i) ||
    fileName.match(/([0-9]{7,12}|PO[A-Z0-9-]{4,16})/i);
  const poNumber = poNumMatch ? poNumMatch[1].trim() : '';

  const poDateMatch = fullText.match(
    /(?:P\.?O\.?\s*Date|Order\s*Date|Date)\s*[:.-]?\s*(\d{1,2}[/.-](?:\d{1,2}|[A-Za-z]{3})[/.-]\d{2,4}|\d{4}-\d{2}-\d{2})/i
  );
  const poDate = normalizeDateToIso(poDateMatch?.[1] || '');

  const deliveryMatch = fullText.match(
    /(?:Delivery\s*Date|Delv\.?\s*Date|Due\s*Date)\s*[:.-]?\s*(\d{1,2}[/.-](?:\d{1,2}|[A-Za-z]{3})[/.-]\d{2,4}|\d{4}-\d{2}-\d{2})/i
  );
  const deliveryDate = deliveryMatch ? normalizeDateToIso(deliveryMatch[1]) : '';

  // All 15-char GSTINs excluding JPS Plastics' own GSTIN
  const gstins = Array.from(
    new Set(
      (fullText.match(/\b[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]\b/gi) || [])
        .map((g) => g.toUpperCase())
        .filter((g) => !JPS_KNOWN_GSTINS.has(g))
    )
  );
  const buyerGstin = gstins[0] || '';

  // Try extracting customer name from top header lines skipping generic words & JPS
  const buyerCandidate =
    lines.find((l) =>
      /\b(LIMITED|PVT\.?\s*LTD\.?|PRIVATE\s+LIMITED|INDUSTRIES|WELLNESS|FOODS|FERTILIZER|CEREAL|AGRI|ENTERPRISES)\b/i.test(
        l
      ) && !JPS_NAME_RE.test(l)
    ) || '';

  const grandTotalMatch = fullText.match(
    /(?:Grand\s*Total|Total\s*(?:PO\s*)?Value|Net\s*(?:Payable|Amount))\s*[:.-]?\s*(?:INR|Rs\.?|₹)?\s*([\d,]+\.\d{2})/i
  );
  const grandTotal = grandTotalMatch ? Number(grandTotalMatch[1].replace(/,/g, '')) : 0;

  const hsnMatch = fullText.match(/\b(3923\d{2,4}|6305\d{2,4}|3920\d{2,4})\b/);
  const hsnCode = hsnMatch ? hsnMatch[1] : '39232990';

  const qtyRateMatch = fullText.match(
    /(\d[\d,]*\.?\d*)\s+(NOS|PCS|EA|TS|KG|SETS?)\s+(?:INR|Rs\.?|₹)?\s*(\d[\d,]*\.?\d*)/i
  );

  const items: ExtractedPoLineItem[] = qtyRateMatch
    ? [
        {
          sNo: 1,
          buyerItemCode: '',
          hsnCode,
          itemDescription:
            lines.find((l) => /\b(BAG|POUCH|SACK|LINER|BOPP|PP|HDPE)\b/i.test(l) && !JPS_NAME_RE.test(l)) ||
            'Woven / Laminated Bag (Verify Description)',
          orderedQty: Number(qtyRateMatch[1].replace(/,/g, '')) || 1,
          uom: qtyRateMatch[2].toUpperCase(),
          pcsMultiplier: inferUomPcsMultiplier(qtyRateMatch[2]),
          unitRate: Number(qtyRateMatch[3].replace(/,/g, '')) || 0,
          taxableAmount: 0,
          gstRate: 18,
          gstAmount: 0,
          lineTotal: grandTotal || 0,
          deliveryDate,
          techSpecs: {},
        },
      ]
    : [
        {
          sNo: 1,
          buyerItemCode: '',
          hsnCode,
          itemDescription: 'Verify Line Item From PO Document ->',
          orderedQty: 1,
          uom: 'NOS',
          pcsMultiplier: 1,
          unitRate: 0,
          taxableAmount: 0,
          gstRate: 18,
          gstAmount: 0,
          lineTotal: grandTotal || 0,
          deliveryDate,
          techSpecs: {},
        },
      ];

  const watermarks = Array.from(new Set([...detectWatermarkFlags(fullText), ...extraWatermarks]));
  return sanitizeDraftPostExtract(
    {
      poNumber,
      poDate,
      deliveryDate,
      buyerName: buyerCandidate.replace(/[^A-Za-z0-9\s.&()-]/g, '').trim(),
      buyerGstin,
      paymentTerms:
        fullText.match(/(?:Payment\s*Terms?)\s*[:.-]?\s*([^\n]{4,90})/i)?.[1]?.trim() || '',
      grandTotal,
      watermarkFlags: watermarks,
      uncertainFields: ['items', ...(buyerCandidate ? [] : ['buyerName']), ...(poNumber ? [] : ['poNumber'])],
      confidence: 0.45,
      items,
    },
    watermarks
  );
}

export interface ExtractionUsageTelemetry {
  promptTokens: number;
  candidatesTokens: number;
  thoughtsTokens: number;
  cachedTokens: number;
  totalTokens: number;
  usdToInr: number;
  inputCostUsd: number;
  outputCostUsd: number;
  estimatedCostUsd: number;
  estimatedCostInr: number;
  latencyMs: number;
  thinkingBudget: number;
  status: 'SUCCESS' | 'FALLBACK' | 'NO_API_KEY';
  errorMessage: string | null;
}

export interface RunCustomerPoExtractionResult {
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
  draft: ExtractedCustomerPoDraft;
  aiExtractedRaw: unknown;
  usage: ExtractionUsageTelemetry;
}

export async function runCustomerPoExtraction(
  input: { fileName: string; mimeType: string; fileBase64: string },
  geminiApiKey?: string | null,
  options?: { thinkingBudget?: number; usdToInr?: number }
): Promise<RunCustomerPoExtractionResult> {
  const startedAt = Date.now();
  const thinkingBudget = options?.thinkingBudget ?? 0;
  const usdToInr = options?.usdToInr ?? GEMINI_2_5_FLASH_PRICING.defaultUsdToInr;
  const normalized = await normalizeUploadedPoFile(input);
  const warnings: string[] = [];

  let pageCount = 1;
  let pagesSent = [1];
  let geminiBuffer = normalized.buffer;
  let mergedText = '';

  if (normalized.sourceType === 'AI_PDF') {
    const triaged = await preparePdfForExtraction(normalized.buffer);
    pageCount = triaged.pageCount;
    pagesSent = triaged.pagesSent;
    geminiBuffer = triaged.geminiPdfBuffer;
    mergedText = triaged.mergedText;
    if (pageCount > pagesSent.length) {
      warnings.push(
        `Large ${pageCount}-page PDF trimmed to ${pagesSent.length} core pages (${pagesSent.join(', ')}) for fast AI extraction; full ${pageCount}-page PDF preserved for verification.`
      );
    }
  }

  if (normalized.convertedFromHeic) {
    warnings.push('Apple HEIC photo automatically converted to JPEG for preview and verification.');
  }

  const key = (geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
  let geminiErrorMsg: string | null = null;

  if (key) {
    try {
      const { draft, raw, modelUsed, tokens } = await callGeminiFlashExtract(
        key,
        geminiBuffer,
        normalized.mimeType,
        mergedText,
        thinkingBudget
      );
      const latencyMs = Date.now() - startedAt;
      const cost = computeGeminiCostEstimate({ ...tokens, usdToInr });

      if (modelUsed !== 'gemini-2.5-flash') {
        warnings.push(`Primary Gemini 2.5 Flash was busy — extracted via backup model ${modelUsed}. Verify figures carefully.`);
      }
      if (draft.watermarkFlags.length > 0) {
        warnings.push(`Document watermark / notice detected: ${draft.watermarkFlags.join(', ')}. Please verify before confirming.`);
      }
      if (draft.items.length === 0 || draft.confidence < 0.5 || !draft.poNumber) {
        warnings.push(
          `Low AI confidence (${Math.round(draft.confidence * 100)}%) — verify that the uploaded file is a readable Customer PO and fill missing fields manually.`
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
        aiExtractedRaw: raw,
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
          latencyMs,
          thinkingBudget,
          status: 'SUCCESS',
          errorMessage: null,
        },
      };
    } catch (err) {
      geminiErrorMsg = err instanceof Error ? err.message : 'Unknown error';
      warnings.push(
        `Gemini 2.5 Flash request failed (${geminiErrorMsg}). Fell back to local text extraction — please verify carefully.`
      );
    }
  } else {
    warnings.push(
      'GEMINI_API_KEY is not configured yet — ran local digital-text fallback. Add your Gemini API key in "AI Setup" or apps/api/.env for full Vision + Image PO extraction.'
    );
  }

  const heuristicDraft = extractPoFromTextHeuristic(mergedText, normalized.fileName);
  if (normalized.sourceType === 'AI_IMAGE' && !key) {
    warnings.push('Image upload requires GEMINI_API_KEY for OCR vision extraction; enter fields manually beside the preview.');
  }
  if (heuristicDraft.watermarkFlags.length > 0) {
    warnings.push(`Document notice detected: ${heuristicDraft.watermarkFlags.join(', ')}`);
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
    aiModel: key ? 'gemini-2.5-flash (fallback)' : 'local-text-heuristic',
    aiMode: key ? 'TEXT_HEURISTIC_FALLBACK' : 'TEXT_HEURISTIC_NO_API_KEY',
    warnings,
    draft: heuristicDraft,
    aiExtractedRaw: heuristicDraft,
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
