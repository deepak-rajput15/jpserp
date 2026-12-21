import {
  computeCustomerPoMathAudit,
  derivePanFromGstin,
  round2,
  suggestPartyCode,
} from '@jps/shared';
import { prisma } from './prisma.js';
import type { ExtractedCustomerPoDraft } from './customerPoExtractor.js';

function normalizeOrgName(name: string): string {
  return name
    .toUpperCase()
    .replace(/\b(PRIVATE|PVT|LIMITED|LTD|COMPANY|CO|LLP|INDIA|ENTERPRISES|INDUSTRIES)\b/g, ' ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

function tokenJaccard(a: string, b: string): number {
  const ta = new Set(a.split(/\s+/).filter((t) => t.length >= 2));
  const tb = new Set(b.split(/\s+/).filter((t) => t.length >= 2));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) {
    if (tb.has(t)) inter++;
  }
  const union = ta.size + tb.size - inter;
  return union > 0 ? inter / union : 0;
}

export interface CustomerMatchOutcome {
  matchedCustomer: {
    id: string;
    partyCode: string;
    name: string;
    gstin: string | null;
    pan: string | null;
    city: string | null;
    state: string | null;
    address: string | null;
    roles: string[];
  } | null;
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
}

export interface LineItemMatchSuggestion {
  sNo: number;
  matchedItemId: string | null;
  matchedSkuCode: string | null;
  matchedDisplayName: string | null;
  matchedBy: 'CUSTOMER_MAPPING' | 'FUZZY_SKU' | 'UNMATCHED';
  matchScore: number;
}

export interface PoMatchingBundle {
  customerMatch: CustomerMatchOutcome;
  itemMatches: LineItemMatchSuggestion[];
  duplicateCheck: {
    exactDuplicateOrderId: string | null;
    existingAmendments: Array<{
      id: string;
      poNumber: string;
      amendmentNo: string;
      status: string;
      poDate: string;
    }>;
  };
}

/**
 * Resolves customer Party (or suggests inline onboarding profile) + historical SKU mappings + duplicate POs.
 */
export async function matchCustomerPoDraft(draft: ExtractedCustomerPoDraft): Promise<PoMatchingBundle> {
  const parties = await prisma.party.findMany({
    where: { isActive: true },
    select: {
      id: true,
      partyCode: true,
      name: true,
      gstin: true,
      pan: true,
      city: true,
      state: true,
      address: true,
      roles: true,
    },
    orderBy: { name: 'asc' },
  });

  const cleanGstin = (draft.buyerGstin || '').trim().toUpperCase();
  const buyerNorm = normalizeOrgName(draft.buyerName || '');

  let matchedParty: (typeof parties)[number] | null = null;
  let matchMethod: CustomerMatchOutcome['matchMethod'] = 'UNMATCHED';
  let matchScore = 0;

  if (cleanGstin) {
    const byGstin = parties.find((p) => (p.gstin || '').trim().toUpperCase() === cleanGstin);
    if (byGstin) {
      matchedParty = byGstin;
      matchMethod = 'GSTIN_EXACT';
      matchScore = 1;
    }
  }

  if (!matchedParty && buyerNorm) {
    const exactName = parties.find((p) => normalizeOrgName(p.name) === buyerNorm);
    if (exactName) {
      matchedParty = exactName;
      matchMethod = 'NAME_EXACT';
      matchScore = 0.96;
    } else {
      let bestScore = 0;
      let bestParty: (typeof parties)[number] | null = null;
      for (const p of parties) {
        const pNorm = normalizeOrgName(p.name);
        if (!pNorm) continue;
        let score = tokenJaccard(buyerNorm, pNorm);
        if (buyerNorm.length >= 5 && (pNorm.includes(buyerNorm) || buyerNorm.includes(pNorm))) {
          score = Math.max(score, 0.85);
        }
        if (score > bestScore) {
          bestScore = score;
          bestParty = p;
        }
      }
      if (bestParty && bestScore >= 0.7) {
        matchedParty = bestParty;
        matchMethod = 'NAME_FUZZY';
        matchScore = round2(bestScore);
      }
    }
  }

  let newCustomerSuggestion: CustomerMatchOutcome['newCustomerSuggestion'] = null;
  if (!matchedParty) {
    const suggestedName = (draft.buyerName || '').trim().toUpperCase();
    const baseCode = suggestPartyCode(suggestedName || draft.poNumber || 'CUSTOMER', ['CUSTOMER']);
    const existingCodes = new Set(parties.map((p) => p.partyCode.toUpperCase()));
    let partyCode = baseCode;
    let idx = 1;
    while (existingCodes.has(partyCode)) {
      idx++;
      partyCode = `${baseCode.slice(0, 18)}-${idx}`;
    }

    newCustomerSuggestion = {
      name: suggestedName,
      partyCode,
      gstin: cleanGstin,
      pan: draft.buyerPan || derivePanFromGstin(cleanGstin),
      city: draft.buyerCity || '',
      state: draft.buyerState || '',
      pincode: draft.buyerPincode || '',
      address: draft.buyerAddress || draft.shipToAddress || '',
      email: draft.buyerEmail || '',
      phone: draft.buyerPhone || '',
      creditDays: 30,
    };
  }

  // Load learned buyerItemCode -> JPS Item mappings if customer exists
  const mappings = matchedParty
    ? await prisma.customerItemMapping.findMany({
        where: { customerId: matchedParty.id },
        include: {
          item: { select: { id: true, skuCode: true, displayName: true } },
        },
      })
    : [];
  const mappingByCode = new Map(mappings.map((m) => [m.buyerItemCode.trim().toUpperCase(), m]));

  // Candidate finished goods / packaging items for fuzzy SKU matching
  const items = await prisma.item.findMany({
    where: { isActive: true },
    select: {
      id: true,
      skuCode: true,
      displayName: true,
      aliases: true,
      category: { select: { group: true, code: true } },
    },
    take: 600,
  });

  // Prefer FG_BAGS / semi-finished bag-related SKUs first when scoring ties occur
  const itemMatches: LineItemMatchSuggestion[] = draft.items.map((line) => {
    const codeKey = (line.buyerItemCode || '').trim().toUpperCase();
    if (codeKey && mappingByCode.has(codeKey)) {
      const m = mappingByCode.get(codeKey)!;
      return {
        sNo: line.sNo,
        matchedItemId: m.item.id,
        matchedSkuCode: m.item.skuCode,
        matchedDisplayName: m.item.displayName,
        matchedBy: 'CUSTOMER_MAPPING',
        matchScore: 1,
      };
    }

    const searchText = normalizeOrgName(
      `${line.itemDescription} ${line.techSpecs?.sizeLabel || ''} ${line.techSpecs?.bagType || ''}`
    );
    let bestScore = 0;
    let bestItem: (typeof items)[number] | null = null;
    if (searchText) {
      for (const it of items) {
        const candidateText = normalizeOrgName(`${it.displayName} ${it.skuCode} ${(it.aliases || []).join(' ')}`);
        let score = tokenJaccard(searchText, candidateText);
        if (it.category.group === 'FG' && score > 0) {
          score += 0.08;
        }
        if (score > bestScore) {
          bestScore = score;
          bestItem = it;
        }
      }
    }

    if (bestItem && bestScore >= 0.45) {
      return {
        sNo: line.sNo,
        matchedItemId: bestItem.id,
        matchedSkuCode: bestItem.skuCode,
        matchedDisplayName: bestItem.displayName,
        matchedBy: 'FUZZY_SKU',
        matchScore: Math.min(0.95, round2(bestScore)),
      };
    }

    return {
      sNo: line.sNo,
      matchedItemId: null,
      matchedSkuCode: null,
      matchedDisplayName: null,
      matchedBy: 'UNMATCHED',
      matchScore: 0,
    };
  });

  // Duplicate / amendment lookup
  const poNumClean = (draft.poNumber || '').trim();
  const existingPos = poNumClean
    ? await prisma.customerOrder.findMany({
        where: { poNumber: { equals: poNumClean, mode: 'insensitive' } },
        select: { id: true, poNumber: true, amendmentNo: true, status: true, poDate: true, customerId: true },
        orderBy: { createdAt: 'desc' },
      })
    : [];

  const amendClean = (draft.amendmentNo || '').trim();
  const exactDup = matchedParty
    ? existingPos.find((e) => e.customerId === matchedParty!.id && e.amendmentNo === amendClean)
    : undefined;

  return {
    customerMatch: {
      matchedCustomer: matchedParty,
      matchMethod,
      matchScore,
      newCustomerSuggestion,
    },
    itemMatches,
    duplicateCheck: {
      exactDuplicateOrderId: exactDup?.id || null,
      existingAmendments: existingPos.map((e) => ({
        id: e.id,
        poNumber: e.poNumber,
        amendmentNo: e.amendmentNo,
        status: e.status,
        poDate: e.poDate.toISOString().slice(0, 10),
      })),
    },
  };
}

/**
 * Recomputes server-authoritative totals for CustomerOrder line items.
 */
export function normalizeCustomerOrderLines(
  rawItems: ReadonlyArray<{
    sNo: number;
    itemId?: string | null;
    buyerItemCode?: string | null;
    hsnCode?: string | null;
    itemDescription: string;
    orderedQty: number;
    uom: string;
    pcsMultiplier?: number;
    unitRate: number;
    taxableAmount?: number | null;
    gstRate?: number;
    gstAmount?: number | null;
    lineTotal?: number | null;
    deliveryDate?: string | null;
    techSpecs?: Record<string, unknown>;
  }>
) {
  const lines = rawItems.map((it, idx) => {
    const qty = Number(it.orderedQty) || 0;
    const multiplier = Math.max(1, Number(it.pcsMultiplier) || 1);
    const totalPcs = Math.round(qty * multiplier);
    const unitRate = Number(it.unitRate) || 0;
    const taxable =
      it.taxableAmount != null && Number(it.taxableAmount) > 0
        ? round2(Number(it.taxableAmount))
        : round2(qty * unitRate);
    const gstRate = it.gstRate != null ? Number(it.gstRate) : 18;
    const gstAmt =
      it.gstAmount != null && Number(it.gstAmount) > 0 ? round2(Number(it.gstAmount)) : round2((taxable * gstRate) / 100);
    const lineTotal =
      it.lineTotal != null && Number(it.lineTotal) > 0 ? round2(Number(it.lineTotal)) : round2(taxable + gstAmt);

    return {
      sNo: it.sNo || idx + 1,
      itemId: it.itemId || null,
      buyerItemCode: it.buyerItemCode?.trim() || null,
      hsnCode: it.hsnCode?.trim() || null,
      itemDescription: it.itemDescription.trim(),
      orderedQty: qty,
      uom: it.uom.trim().toUpperCase(),
      pcsMultiplier: multiplier,
      totalPcs,
      unitRate,
      taxableAmount: taxable,
      gstRate,
      gstAmount: gstAmt,
      lineTotal,
      deliveryDate: it.deliveryDate ? new Date(it.deliveryDate) : null,
      techSpecs: it.techSpecs || {},
    };
  });

  const audit = computeCustomerPoMathAudit(
    lines.map((l) => ({
      sNo: l.sNo,
      orderedQty: l.orderedQty,
      uom: l.uom,
      pcsMultiplier: l.pcsMultiplier,
      unitRate: l.unitRate,
      taxableAmount: l.taxableAmount,
      gstRate: l.gstRate,
      gstAmount: l.gstAmount,
      lineTotal: l.lineTotal,
    }))
  );

  return {
    lines,
    subtotalAmount: audit.computedSubtotal,
    gstAmount: audit.computedGst,
    grandTotal: audit.computedGrandTotal,
  };
}
