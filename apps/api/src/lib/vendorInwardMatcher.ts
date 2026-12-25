import {
  derivePanFromGstin,
  normalizeVendorItemKey,
  parseInkSpec,
  parseUnlamFabricSpec,
  round2,
  suggestPartyCode,
} from '@jps/shared';
import { prisma } from './prisma.js';
import type { ExtractedVendorInwardDraft } from './vendorInwardExtractor.js';

function normText(s: string): string {
  return s
    .toUpperCase()
    .replace(/\b(PRIVATE|PVT|LIMITED|LTD|COMPANY|CO|LLP|INDIA|ENTERPRISES|INDUSTRIES|TRADERS|PLASTICISERS)\b/g, ' ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

function tokenJaccard(a: string, b: string): number {
  const ta = new Set(a.split(/\s+/).filter((t) => t.length >= 2));
  const tb = new Set(b.split(/\s+/).filter((t) => t.length >= 2));
  if (ta.size === 0 || tb.size === 0) return 0;
  let hit = 0;
  for (const t of ta) {
    if (tb.has(t)) hit++;
  }
  const u = ta.size + tb.size - hit;
  return u > 0 ? hit / u : 0;
}

export interface VendorInwardLineMatch {
  sNo: number;
  matchedItemId: string | null;
  matchedSkuCode: string | null;
  matchedDisplayName: string | null;
  matchedCategoryCode: string | null;
  matchedBy: 'VENDOR_MAPPING' | 'OPEN_PO' | 'ALIAS_PARSER' | 'FUZZY_SKU' | 'UNMATCHED';
  matchScore: number;
  poItemId: string | null;
}

export async function matchVendorInwardDraft(draft: ExtractedVendorInwardDraft) {
  const parties = await prisma.party.findMany({
    where: { isActive: true },
    select: {
      id: true,
      partyCode: true,
      name: true,
      roles: true,
      suppliedCategories: true,
      gstin: true,
      pan: true,
      city: true,
      state: true,
      address: true,
    },
    orderBy: { name: 'asc' },
  });

  const cleanGstin = (draft.vendorGstin || '').trim().toUpperCase();
  const normVendor = normText(draft.vendorName || '');

  let matchedVendor: (typeof parties)[number] | null = null;
  let matchMethod: 'GSTIN_EXACT' | 'NAME_EXACT' | 'NAME_FUZZY' | 'UNMATCHED' = 'UNMATCHED';
  let matchScore = 0;

  if (cleanGstin) {
    const byGstin = parties.find((p) => (p.gstin || '').trim().toUpperCase() === cleanGstin);
    if (byGstin) {
      matchedVendor = byGstin;
      matchMethod = 'GSTIN_EXACT';
      matchScore = 1;
    }
  }

  if (!matchedVendor && normVendor) {
    const exact = parties.find((p) => normText(p.name) === normVendor);
    if (exact) {
      matchedVendor = exact;
      matchMethod = 'NAME_EXACT';
      matchScore = 0.96;
    } else {
      let bestScore = 0;
      let bestParty: (typeof parties)[number] | null = null;
      for (const p of parties) {
        const pNorm = normText(p.name);
        if (!pNorm) continue;
        let sc = tokenJaccard(normVendor, pNorm);
        if (normVendor.length >= 5 && (pNorm.includes(normVendor) || normVendor.includes(pNorm))) {
          sc = Math.max(sc, 0.84);
        }
        if (sc > bestScore) {
          bestScore = sc;
          bestParty = p;
        }
      }
      if (bestParty && bestScore >= 0.68) {
        matchedVendor = bestParty;
        matchMethod = 'NAME_FUZZY';
        matchScore = round2(bestScore);
      }
    }
  }

  // Match Manufacturer Brand hint against MANUFACTURER / active parties
  let matchedManufacturer: { id: string; name: string } | null = null;
  const brandHint = (draft.manufacturerBrand || '').trim().toUpperCase();
  if (brandHint) {
    const mfg = parties.find(
      (p) =>
        (p.roles.includes('MANUFACTURER') || p.id === matchedVendor?.id) &&
        (p.name.toUpperCase().includes(brandHint) || brandHint.includes(normText(p.name)))
    );
    if (mfg) matchedManufacturer = { id: mfg.id, name: mfg.name };
  } else if (matchedVendor?.roles.includes('MANUFACTURER')) {
    matchedManufacturer = { id: matchedVendor.id, name: matchedVendor.name };
  }

  const inferredCats = Array.from(new Set(draft.items.map((i) => i.inferredCategoryCode).filter(Boolean)));
  const existingCodes = new Set(parties.map((p) => p.partyCode.toUpperCase()));
  let newVendorSuggestion: Record<string, unknown> | null = null;
  if (!matchedVendor) {
    const suggestedName = (draft.vendorName || '').trim().toUpperCase();
    const baseCode = suggestPartyCode(suggestedName || draft.invoiceNumber || 'VENDOR', ['VENDOR']);
    let code = baseCode;
    let k = 1;
    while (existingCodes.has(code)) {
      k++;
      code = `${baseCode.slice(0, 18)}-${k}`;
    }
    newVendorSuggestion = {
      name: suggestedName,
      partyCode: code,
      roles: ['VENDOR'],
      suppliedCategories: inferredCats,
      gstin: cleanGstin,
      pan: draft.vendorPan || derivePanFromGstin(cleanGstin),
      city: draft.vendorCity || '',
      state: draft.vendorState || '',
      pincode: draft.vendorPincode || '',
      address: draft.vendorAddress || '',
      email: draft.vendorEmail || '',
      phone: draft.vendorPhone || '',
      creditDays: 30,
    };
  }

  // Open Purchase Orders match for this vendor or extracted PO number
  const poQueryClean = (draft.poNumber || '').trim();
  const openPos = await prisma.purchaseOrder.findMany({
    where: {
      status: { in: ['RELEASED', 'PARTIAL_RECEIVED', 'APPROVED_TO_SEND'] },
      ...(matchedVendor && !poQueryClean
        ? { supplierId: matchedVendor.id }
        : poQueryClean && matchedVendor
          ? {
              OR: [
                { supplierId: matchedVendor.id },
                { poNumber: { contains: poQueryClean, mode: 'insensitive' } },
              ],
            }
          : poQueryClean
            ? { poNumber: { contains: poQueryClean, mode: 'insensitive' } }
            : { id: '__none__' }),
    },
    include: {
      supplier: { select: { id: true, name: true } },
      items: {
        where: { pendingQty: { gt: 0 } },
        include: { item: { select: { id: true, skuCode: true, displayName: true, category: { select: { code: true } } } } },
        orderBy: { sNo: 'asc' },
      },
    },
    orderBy: { poDate: 'desc' },
    take: 8,
  });

  const exactPo = poQueryClean
    ? openPos.find((p) => p.poNumber.toUpperCase().includes(poQueryClean.toUpperCase())) || openPos[0] || null
    : null;

  // Duplicate Bill Check across existing VendorInwardDocument & StockUnit
  const invClean = (draft.invoiceNumber || '').trim();
  let duplicateInfo: { isDuplicate: boolean; existingCount: number; message: string | null } = {
    isDuplicate: false,
    existingCount: 0,
    message: null,
  };
  if (invClean) {
    const existingUnitCount = await prisma.stockUnit.count({
      where: {
        challanNo: { equals: invClean, mode: 'insensitive' },
        ...(matchedVendor ? { vendorId: matchedVendor.id } : {}),
      },
    });
    const existingDocCount = await prisma.vendorInwardDocument.count({
      where: {
        invoiceNumber: { equals: invClean, mode: 'insensitive' },
        ...(matchedVendor ? { vendorId: matchedVendor.id } : {}),
      },
    });
    const totalDup = existingDocCount + existingUnitCount;
    if (totalDup > 0) {
      duplicateInfo = {
        isDuplicate: true,
        existingCount: totalDup,
        message: `Bill / Challan "${invClean}" already has inward stock records (${existingUnitCount} StockUnit(s), ${existingDocCount} AI Doc(s)). Verify before saving duplicate entry!`,
      };
    }
  }

  // Load learned VendorItemMapping rows
  const mappings = matchedVendor
    ? await prisma.vendorItemMapping.findMany({
        where: { vendorId: matchedVendor.id },
        include: { item: { select: { id: true, skuCode: true, displayName: true, category: { select: { code: true } } } } },
      })
    : [];
  const mappingByKey = new Map(mappings.map((m) => [m.vendorItemKey, m]));

  // Load active Master Items (RM & WIP prioritized)
  const allItems = await prisma.item.findMany({
    where: { isActive: true },
    select: {
      id: true,
      skuCode: true,
      displayName: true,
      aliases: true,
      attributes: true,
      category: { select: { code: true, group: true } },
    },
    take: 900,
  });

  const itemMatches: VendorInwardLineMatch[] = draft.items.map((line) => {
    const key = normalizeVendorItemKey(line.rawDescription);
    if (key && mappingByKey.has(key)) {
      const m = mappingByKey.get(key)!;
      return {
        sNo: line.sNo,
        matchedItemId: m.item.id,
        matchedSkuCode: m.item.skuCode,
        matchedDisplayName: m.item.displayName,
        matchedCategoryCode: m.item.category.code,
        matchedBy: 'VENDOR_MAPPING',
        matchScore: 1,
        poItemId: exactPo?.items.find((pi) => pi.itemId === m.item.id)?.id || null,
      };
    }

    // Check Open PO line match
    if (exactPo) {
      const lineNorm = normText(line.rawDescription);
      const poMatch = exactPo.items.find((pi) => {
        const poText = normText(`${pi.item.displayName} ${pi.descriptionOverride || ''}`);
        return tokenJaccard(lineNorm, poText) >= 0.55;
      });
      if (poMatch) {
        return {
          sNo: line.sNo,
          matchedItemId: poMatch.item.id,
          matchedSkuCode: poMatch.item.skuCode,
          matchedDisplayName: poMatch.item.displayName,
          matchedCategoryCode: poMatch.item.category.code,
          matchedBy: 'OPEN_PO',
          matchScore: 0.94,
          poItemId: poMatch.id,
        };
      }
    }

    // Alias / Spec parser matching (Ink XGL series + Unlam PP 19 T G + Item aliases)
    const inkParsed = line.inferredCategoryCode === 'INK' ? parseInkSpec(line.rawDescription) : null;
    const fabParsed =
      line.inferredCategoryCode === 'UNLAM_FABRIC_PUR' || line.inferredCategoryCode === 'UNLAM_FABRIC'
        ? parseUnlamFabricSpec(line.rawDescription)
        : null;

    const rawUpper = line.rawDescription.trim().toUpperCase();
    for (const it of allItems) {
      const aliasHit = (it.aliases || []).some((a) => {
        const au = a.trim().toUpperCase();
        return au && (au === rawUpper || rawUpper.includes(au) || au.includes(rawUpper));
      });
      if (aliasHit) {
        return {
          sNo: line.sNo,
          matchedItemId: it.id,
          matchedSkuCode: it.skuCode,
          matchedDisplayName: it.displayName,
          matchedCategoryCode: it.category.code,
          matchedBy: 'ALIAS_PARSER',
          matchScore: 0.95,
          poItemId: null,
        };
      }
      if (inkParsed && it.category.code === 'INK') {
        const attrs = (it.attributes || {}) as Record<string, unknown>;
        const attrCode = String(attrs.code || '').toUpperCase();
        const attrSeries = String(attrs.inkSeries || '').toUpperCase();
        const attrColour = String(attrs.colour || '').toUpperCase();
        if (
          inkParsed.code &&
          attrCode === inkParsed.code.toUpperCase() &&
          (!inkParsed.colour || attrColour.includes(inkParsed.colour.toUpperCase()) || it.displayName.toUpperCase().includes(inkParsed.colour.toUpperCase())) &&
          (!inkParsed.inkSeries || !attrSeries || attrSeries === inkParsed.inkSeries.toUpperCase())
        ) {
          return {
            sNo: line.sNo,
            matchedItemId: it.id,
            matchedSkuCode: it.skuCode,
            matchedDisplayName: it.displayName,
            matchedCategoryCode: it.category.code,
            matchedBy: 'ALIAS_PARSER',
            matchScore: 0.9,
            poItemId: null,
          };
        }
      }
      if (fabParsed && (it.category.code === 'UNLAM_FABRIC' || it.category.code === 'UNLAM_FABRIC_PUR')) {
        const attrs = (it.attributes || {}) as Record<string, unknown>;
        if (
          Number(attrs.widthInch) === fabParsed.widthInch &&
          String(attrs.polymer || '').toUpperCase() === fabParsed.polymer
        ) {
          return {
            sNo: line.sNo,
            matchedItemId: it.id,
            matchedSkuCode: it.skuCode,
            matchedDisplayName: it.displayName,
            matchedCategoryCode: it.category.code,
            matchedBy: 'ALIAS_PARSER',
            matchScore: 0.88,
            poItemId: null,
          };
        }
      }
    }

    // Fuzzy token fallback (prioritizing inferredCategoryCode)
    const searchNorm = normText(line.rawDescription);
    let bestSc = 0;
    let bestIt: (typeof allItems)[number] | null = null;
    if (searchNorm) {
      for (const it of allItems) {
        const cand = normText(`${it.displayName} ${it.skuCode} ${(it.aliases || []).join(' ')}`);
        let sc = tokenJaccard(searchNorm, cand);
        if (it.category.code === line.inferredCategoryCode && sc > 0) sc += 0.1;
        if (sc > bestSc) {
          bestSc = sc;
          bestIt = it;
        }
      }
    }

    if (bestIt && bestSc >= 0.48) {
      return {
        sNo: line.sNo,
        matchedItemId: bestIt.id,
        matchedSkuCode: bestIt.skuCode,
        matchedDisplayName: bestIt.displayName,
        matchedCategoryCode: bestIt.category.code,
        matchedBy: 'FUZZY_SKU',
        matchScore: Math.min(0.92, round2(bestSc)),
        poItemId: null,
      };
    }

    return {
      sNo: line.sNo,
      matchedItemId: null,
      matchedSkuCode: null,
      matchedDisplayName: null,
      matchedCategoryCode: line.inferredCategoryCode,
      matchedBy: 'UNMATCHED',
      matchScore: 0,
      poItemId: null,
    };
  });

  return {
    vendorMatch: {
      matchedVendor,
      matchMethod,
      matchScore,
      newVendorSuggestion,
    },
    manufacturerSuggestion: matchedManufacturer?.name || draft.manufacturerBrand || matchedVendor?.name || '',
    openPos: openPos.map((p) => ({
      id: p.id,
      poNumber: p.poNumber,
      poDate: p.poDate.toISOString().slice(0, 10),
      status: p.status,
      supplierName: p.supplier.name,
      items: p.items.map((pi) => ({
        id: pi.id,
        itemId: pi.itemId,
        displayName: pi.item.displayName,
        orderedQty: Number(pi.orderedQty),
        pendingQty: Number(pi.pendingQty),
        uom: pi.uom,
      })),
    })),
    recommendedPoId: exactPo?.id || null,
    duplicateInfo,
    itemMatches,
  };
}
