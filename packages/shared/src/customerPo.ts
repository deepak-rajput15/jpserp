export interface CustomerPoLineAuditInput {
  sNo: number;
  orderedQty: number;
  uom?: string | null;
  pcsMultiplier?: number | null;
  unitRate: number;
  taxableAmount?: number | null;
  gstRate?: number | null;
  gstAmount?: number | null;
  lineTotal?: number | null;
}

export interface CustomerPoMathAuditResult {
  computedSubtotal: number;
  computedGst: number;
  computedGrandTotal: number;
  maxDelta: number;
  hasMismatch: boolean;
  warnings: string[];
}

export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/i;

/**
 * Extracts the 10-character PAN embedded in positions 3..12 of an Indian GSTIN.
 */
export function derivePanFromGstin(gstin?: string | null): string {
  const clean = (gstin || '').trim().toUpperCase();
  if (clean.length === 15 && GSTIN_PATTERN.test(clean)) {
    return clean.slice(2, 12);
  }
  return '';
}

/**
 * Generates a normalized Party Code prefix aligned with backend Party onboarding rules.
 */
export function suggestPartyCode(
  name: string,
  roles: ReadonlyArray<'CUSTOMER' | 'VENDOR' | 'MANUFACTURER'> = ['CUSTOMER']
): string {
  const prefix =
    roles.length === 1 && roles[0] === 'CUSTOMER'
      ? 'CUS'
      : roles.length === 1 && roles[0] === 'MANUFACTURER'
        ? 'MFG'
        : roles.length === 1 && roles[0] === 'VENDOR'
          ? 'VND'
          : 'PTY';
  const slug = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 16);
  return `${prefix}-${slug || 'PARTY'}`;
}

/**
 * Infers pieces-per-order-unit multiplier (e.g. Zydus SAP uses UOM "TS" = 1,000 PCS).
 */
export function inferUomPcsMultiplier(uom?: string | null): number {
  const clean = (uom || '').trim().toUpperCase();
  if (clean === 'TS' || clean === 'THOU' || clean === 'THOUSAND' || clean === 'K') {
    return 1000;
  }
  return 1;
}

export function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export const GEMINI_2_5_FLASH_PRICING = {
  model: 'gemini-2.5-flash',
  inputUsdPer1M: 0.3,
  outputUsdPer1M: 2.5, // Applies to candidates output + thinking tokens
  cachedUsdPer1M: 0.03,
  defaultUsdToInr: 86,
} as const;

export interface GeminiCostEstimateInput {
  promptTokens: number;
  candidatesTokens: number;
  thoughtsTokens?: number;
  cachedTokens?: number;
  usdToInr?: number;
}

export interface GeminiCostEstimateResult {
  promptTokens: number;
  candidatesTokens: number;
  thoughtsTokens: number;
  cachedTokens: number;
  totalTokens: number;
  usdToInr: number;
  inputCostUsd: number;
  outputCostUsd: number;
  totalCostUsd: number;
  totalCostInr: number;
}

function round6(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 1_000_000) / 1_000_000;
}

function round4(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 10_000) / 10_000;
}

/**
 * Computes Gemini 2.5 Flash USD & INR cost from API usageMetadata counts.
 */
export function computeGeminiCostEstimate(input: GeminiCostEstimateInput): GeminiCostEstimateResult {
  const promptTokens = Math.max(0, Math.round(Number(input.promptTokens) || 0));
  const candidatesTokens = Math.max(0, Math.round(Number(input.candidatesTokens) || 0));
  const thoughtsTokens = Math.max(0, Math.round(Number(input.thoughtsTokens) || 0));
  const cachedTokens = Math.max(0, Math.round(Number(input.cachedTokens) || 0));
  const usdToInr =
    input.usdToInr && Number(input.usdToInr) > 0
      ? Number(input.usdToInr)
      : GEMINI_2_5_FLASH_PRICING.defaultUsdToInr;

  const billablePromptTokens = Math.max(0, promptTokens - cachedTokens);
  const inputCostUsd =
    (billablePromptTokens / 1_000_000) * GEMINI_2_5_FLASH_PRICING.inputUsdPer1M +
    (cachedTokens / 1_000_000) * GEMINI_2_5_FLASH_PRICING.cachedUsdPer1M;
  const outputCostUsd = ((candidatesTokens + thoughtsTokens) / 1_000_000) * GEMINI_2_5_FLASH_PRICING.outputUsdPer1M;
  const totalCostUsd = round6(inputCostUsd + outputCostUsd);
  const totalCostInr = round4(totalCostUsd * usdToInr);
  const totalTokens = promptTokens + candidatesTokens + thoughtsTokens;

  return {
    promptTokens,
    candidatesTokens,
    thoughtsTokens,
    cachedTokens,
    totalTokens,
    usdToInr,
    inputCostUsd: round6(inputCostUsd),
    outputCostUsd: round6(outputCostUsd),
    totalCostUsd,
    totalCostInr,
  };
}

/**
 * Independently verifies line arithmetic (qty * rate + GST) vs extracted subtotal/grandTotal.
 */
export function computeCustomerPoMathAudit(
  items: ReadonlyArray<CustomerPoLineAuditInput>,
  extractedTotals?: {
    subtotalAmount?: number | null;
    gstAmount?: number | null;
    grandTotal?: number | null;
  }
): CustomerPoMathAuditResult {
  let computedSubtotal = 0;
  let computedGst = 0;
  let computedGrandTotal = 0;
  let maxDelta = 0;
  const warnings: string[] = [];

  for (const item of items) {
    const qty = Number(item.orderedQty) || 0;
    const rate = Number(item.unitRate) || 0;
    const gstRate = Number(item.gstRate ?? 18) || 0;
    const expectedTaxable = round2(qty * rate);
    const taxable =
      item.taxableAmount != null && Number(item.taxableAmount) > 0
        ? round2(Number(item.taxableAmount))
        : expectedTaxable;

    if (expectedTaxable > 0 && item.taxableAmount != null && Number(item.taxableAmount) > 0) {
      const lineDiff = Math.abs(expectedTaxable - Number(item.taxableAmount));
      if (lineDiff > Math.max(2, expectedTaxable * 0.015)) {
        maxDelta = Math.max(maxDelta, lineDiff);
        warnings.push(
          `Row ${item.sNo}: Qty (${qty}) × Rate (₹${rate.toFixed(2)}) = ₹${expectedTaxable.toFixed(2)}, but PDF shows ₹${Number(item.taxableAmount).toFixed(2)}`
        );
      }
    }

    const expectedGst = round2((taxable * gstRate) / 100);
    const gst =
      item.gstAmount != null && Number(item.gstAmount) > 0 ? round2(Number(item.gstAmount)) : expectedGst;
    const expectedTotal = round2(taxable + gst);
    const lineTotal =
      item.lineTotal != null && Number(item.lineTotal) > 0 ? round2(Number(item.lineTotal)) : expectedTotal;

    computedSubtotal = round2(computedSubtotal + taxable);
    computedGst = round2(computedGst + gst);
    computedGrandTotal = round2(computedGrandTotal + lineTotal);
  }

  const extSub = extractedTotals?.subtotalAmount;
  if (extSub != null && extSub > 0) {
    const subDiff = round2(Math.abs(computedSubtotal - extSub));
    if (subDiff > Math.max(5, extSub * 0.01)) {
      maxDelta = Math.max(maxDelta, subDiff);
      warnings.push(
        `Subtotal mismatch: computed ₹${computedSubtotal.toLocaleString('en-IN')} vs document ₹${extSub.toLocaleString('en-IN')}`
      );
    }
  }

  const extGrand = extractedTotals?.grandTotal;
  if (extGrand != null && extGrand > 0) {
    const grandDiff = round2(Math.abs(computedGrandTotal - extGrand));
    if (grandDiff > Math.max(10, extGrand * 0.01)) {
      maxDelta = Math.max(maxDelta, grandDiff);
      warnings.push(
        `Grand Total mismatch: computed ₹${computedGrandTotal.toLocaleString('en-IN')} vs document ₹${extGrand.toLocaleString('en-IN')}`
      );
    }
  }

  return {
    computedSubtotal,
    computedGst,
    computedGrandTotal,
    maxDelta: round2(maxDelta),
    hasMismatch: warnings.length > 0,
    warnings,
  };
}
