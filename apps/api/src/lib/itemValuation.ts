import {
  computeValuationFromObservations,
  getValuationIstToday,
  type ItemValuationSummary,
  type PriceObservation,
  type ValuationType,
} from '@jps/shared';
import type { PrismaClient } from '@prisma/client';
import type { AuthUser } from '../plugins/auth.js';
import { recordAuditLog } from './audit.js';

export interface ItemValuationDetail extends ItemValuationSummary {
  recentObservations?: PriceObservation[];
}

export interface CompactItemValuation {
  selectedType: ValuationType;
  selectedRate: number | null;
  selectedSource: string | null;
  presentMarketPrice: number | null;
  marketPriceUpdatedAt: string | null;
}

export function toCompactValuation(summary?: ItemValuationSummary | null): CompactItemValuation | null {
  if (!summary) return null;
  return {
    selectedType: summary.selectedType,
    selectedRate: summary.selectedRate,
    selectedSource: summary.selectedSource,
    presentMarketPrice: summary.presentMarketPrice,
    marketPriceUpdatedAt: summary.marketPriceUpdatedAt,
  };
}

function toIstYmd(dt: Date | string): string {
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return getValuationIstToday();
  return new Date(d.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function parseAttrPresentPrice(attrs: unknown): number | null {
  if (!attrs || typeof attrs !== 'object') return null;
  const raw = (attrs as Record<string, unknown>).presentPrice;
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

export async function computeItemValuationsBatch(
  prisma: PrismaClient,
  itemIds: string[],
  opts?: {
    valuationType?: ValuationType;
    fromDate?: string | null;
    includeObservations?: boolean;
  }
): Promise<Map<string, ItemValuationDetail>> {
  const uniqIds = Array.from(new Set(itemIds.filter(Boolean)));
  const out = new Map<string, ItemValuationDetail>();
  if (uniqIds.length === 0) return out;

  const [items, stockUnits, poItems, vendorRates] = await Promise.all([
    prisma.item.findMany({
      where: { id: { in: uniqIds } },
      select: {
        id: true,
        presentMarketPrice: true,
        marketPriceUpdatedAt: true,
        attributes: true,
      },
    }),
    prisma.stockUnit.findMany({
      where: {
        itemId: { in: uniqIds },
        ratePerKg: { gt: 0 },
      },
      select: {
        itemId: true,
        ratePerKg: true,
        initialNetKg: true,
        inwardDate: true,
        isOpening: true,
        challanNo: true,
        rollNo: true,
      },
      orderBy: [{ inwardDate: 'desc' }, { createdAt: 'desc' }],
    }),
    prisma.purchaseOrderItem.findMany({
      where: {
        itemId: { in: uniqIds },
        unitPrice: { gt: 0 },
        po: { status: { not: 'CANCELLED' } },
      },
      select: {
        itemId: true,
        unitPrice: true,
        orderedQty: true,
        po: { select: { poDate: true, poNumber: true } },
      },
      orderBy: { po: { poDate: 'desc' } },
    }),
    prisma.itemVendorRate.findMany({
      where: {
        itemId: { in: uniqIds },
        ratePerUnit: { gt: 0 },
      },
      select: {
        itemId: true,
        ratePerUnit: true,
        updatedAt: true,
        party: { select: { name: true } },
      },
      orderBy: { updatedAt: 'desc' },
    }),
  ]);

  const obsByItem = new Map<string, PriceObservation[]>();
  const pushObs = (id: string, obs: PriceObservation) => {
    const arr = obsByItem.get(id);
    if (arr) arr.push(obs);
    else obsByItem.set(id, [obs]);
  };

  for (const su of stockUnits) {
    const rate = Number(su.ratePerKg);
    if (!Number.isFinite(rate) || rate <= 0) continue;
    pushObs(su.itemId, {
      rate,
      qty: Number(su.initialNetKg) || 1,
      dateYmd: toIstYmd(su.inwardDate),
      source: su.isOpening ? 'OPENING' : 'GRN',
      ref: su.challanNo || su.rollNo,
    });
  }

  for (const pi of poItems) {
    const rate = Number(pi.unitPrice);
    if (!Number.isFinite(rate) || rate <= 0) continue;
    pushObs(pi.itemId, {
      rate,
      qty: Number(pi.orderedQty) || 1,
      dateYmd: toIstYmd(pi.po.poDate),
      source: 'PO',
      ref: pi.po.poNumber,
    });
  }

  for (const vr of vendorRates) {
    const rate = Number(vr.ratePerUnit);
    if (!Number.isFinite(rate) || rate <= 0) continue;
    pushObs(vr.itemId, {
      rate,
      qty: 1,
      dateYmd: toIstYmd(vr.updatedAt),
      source: 'VENDOR_RATE',
      ref: vr.party.name,
    });
  }

  const nowIstYmd = getValuationIstToday();
  for (const item of items) {
    const obs = obsByItem.get(item.id) ?? [];
    const columnMkt = item.presentMarketPrice != null ? Number(item.presentMarketPrice) : null;
    const fallbackAttrMkt = columnMkt == null ? parseAttrPresentPrice(item.attributes) : null;
    const effectiveMarketPrice = columnMkt ?? fallbackAttrMkt;

    const summary = computeValuationFromObservations({
      itemId: item.id,
      observations: obs,
      presentMarketPrice: effectiveMarketPrice,
      marketPriceUpdatedAt: item.marketPriceUpdatedAt
        ? item.marketPriceUpdatedAt.toISOString()
        : null,
      selectedType: opts?.valuationType,
      fromDate: opts?.fromDate,
      nowIstYmd,
    });

    if (opts?.includeObservations) {
      const sortedObs = [...obs]
        .sort((a, b) => b.dateYmd.localeCompare(a.dateYmd))
        .slice(0, 25);
      out.set(item.id, { ...summary, recentObservations: sortedObs });
    } else {
      out.set(item.id, summary);
    }
  }

  return out;
}

export async function saveItemMarketPrice(params: {
  prisma: PrismaClient;
  user: AuthUser;
  itemId: string;
  presentMarketPrice: number | null;
  remarks?: string;
  fromDate?: string | null;
}) {
  const existing = await params.prisma.item.findUnique({
    where: { id: params.itemId },
    select: {
      id: true,
      skuCode: true,
      displayName: true,
      presentMarketPrice: true,
      attributes: true,
    },
  });
  if (!existing) return null;

  const baseAttrs =
    existing.attributes && typeof existing.attributes === 'object'
      ? { ...(existing.attributes as Record<string, unknown>) }
      : {};
  if (params.presentMarketPrice == null) {
    delete baseAttrs.presentPrice;
  } else {
    baseAttrs.presentPrice = params.presentMarketPrice;
  }

  await params.prisma.item.update({
    where: { id: params.itemId },
    data: {
      presentMarketPrice: params.presentMarketPrice,
      marketPriceUpdatedAt: params.presentMarketPrice == null ? null : new Date(),
      attributes: baseAttrs as object,
    },
  });

  await recordAuditLog(params.prisma, {
    userId: params.user.userId,
    action: 'MARKET_PRICE_UPDATE',
    entityType: 'ITEM',
    entityId: params.itemId,
    before: {
      presentMarketPrice:
        existing.presentMarketPrice != null ? Number(existing.presentMarketPrice) : null,
    },
    after: {
      presentMarketPrice: params.presentMarketPrice,
      remarks: params.remarks || null,
    },
  });

  const refreshed = await computeItemValuationsBatch(params.prisma, [params.itemId], {
    valuationType: 'PRESENT_MARKET_PRICE',
    fromDate: params.fromDate,
    includeObservations: true,
  });
  return refreshed.get(params.itemId) ?? null;
}
