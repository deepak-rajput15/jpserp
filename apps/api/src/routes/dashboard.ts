import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma.js';
import { requirePermission } from '../plugins/auth.js';

export async function dashboardRoutes(app: FastifyInstance) {
  app.get(
    '/api/v1/dashboard/summary',
    { preHandler: [app.authenticate, requirePermission('OVERVIEW_VIEW')] },
    async (_request, reply) => {
    const [
      totalItems,
      totalParties,
      linerSpecsCount,
      staffByTier,
      liveStockAgg,
      activeUnitsCount,
      categoryBreakdown,
      topFabrics,
      fabricMix,
      inkByMfd,
    ] = await Promise.all([
      prisma.item.count({ where: { isActive: true } }),
      prisma.party.count({ where: { isActive: true } }),
      prisma.linerSpec.count(),
      prisma.user.groupBy({
        by: ['tier'],
        where: { isActive: true },
        _count: { _all: true },
      }),
      prisma.stockUnit.aggregate({
        where: { status: { in: ['IN_STOCK', 'PARTIAL'] } },
        _sum: { grossKg: true, remainingNetKg: true, remainingMtr: true },
        _count: { _all: true },
      }),
      prisma.stockUnit.count({ where: { status: { in: ['IN_STOCK', 'PARTIAL'] } } }),
      prisma.$queryRaw<
        Array<{
          key_number: number;
          code: string;
          name: string;
          group: string;
          item_count: bigint;
          net_kg: string;
        }>
      >`
        SELECT
          c.key_number,
          c.code,
          c.name,
          c.group::text,
          COUNT(DISTINCT i.id) AS item_count,
          COALESCE(SUM(CASE WHEN su.status IN ('IN_STOCK', 'PARTIAL') THEN su.remaining_net_kg ELSE 0 END), 0)::text AS net_kg
        FROM categories c
        LEFT JOIN items i ON i.category_id = c.id AND i.is_active = true
        LEFT JOIN stock_units su ON su.item_id = i.id
        GROUP BY c.id, c.key_number, c.code, c.name, c.group
        ORDER BY c.key_number ASC
      `,
      prisma.$queryRaw<
        Array<{
          sku_code: string;
          display_name: string;
          net_kg: string;
          mtr: string;
        }>
      >`
        SELECT
          i.sku_code,
          i.display_name,
          SUM(su.remaining_net_kg)::text AS net_kg,
          SUM(su.remaining_mtr)::text AS mtr
        FROM stock_units su
        JOIN items i ON i.id = su.item_id
        JOIN categories c ON c.id = i.category_id
        WHERE c.code = 'UNLAM_FABRIC' AND su.status IN ('IN_STOCK', 'PARTIAL') AND su.remaining_net_kg > 0
        GROUP BY i.id, i.sku_code, i.display_name
        ORDER BY SUM(su.remaining_net_kg) DESC
        LIMIT 8
      `,
      prisma.$queryRaw<
        Array<{
          polymer: string;
          form: string;
          item_count: bigint;
          net_kg: string;
        }>
      >`
        SELECT
          COALESCE(i.attributes->>'polymer', 'OTHER') AS polymer,
          COALESCE(i.attributes->>'form', 'OTHER') AS form,
          COUNT(DISTINCT i.id) AS item_count,
          COALESCE(SUM(CASE WHEN su.status IN ('IN_STOCK', 'PARTIAL') THEN su.remaining_net_kg ELSE 0 END), 0)::text AS net_kg
        FROM items i
        JOIN categories c ON c.id = i.category_id
        LEFT JOIN stock_units su ON su.item_id = i.id
        WHERE c.code = 'UNLAM_FABRIC' AND i.is_active = true
        GROUP BY polymer, form
        ORDER BY net_kg DESC
      `,
      prisma.$queryRaw<
        Array<{
          manufacturer: string;
          item_count: bigint;
          net_kg: string;
          drums: bigint;
        }>
      >`
        SELECT
          COALESCE(i.attributes->>'manufacturer', 'OTHER') AS manufacturer,
          COUNT(DISTINCT i.id) AS item_count,
          COALESCE(SUM(CASE WHEN su.status IN ('IN_STOCK', 'PARTIAL') THEN su.remaining_net_kg ELSE 0 END), 0)::text AS net_kg,
          COALESCE(SUM(CASE WHEN su.status IN ('IN_STOCK', 'PARTIAL') THEN su.remaining_nos ELSE 0 END), 0) AS drums
        FROM items i
        JOIN categories c ON c.id = i.category_id
        LEFT JOIN stock_units su ON su.item_id = i.id
        WHERE c.code = 'INK' AND i.is_active = true
        GROUP BY manufacturer
        ORDER BY net_kg DESC, item_count DESC
      `,
    ]);

    return reply.send({
      totals: {
        items: totalItems,
        parties: totalParties,
        linerSpecs: linerSpecsCount,
        openingStockItems: activeUnitsCount,
        openingGrossKg: Number(liveStockAgg._sum.grossKg ?? 0),
        openingNetKg: Number(liveStockAgg._sum.remainingNetKg ?? 0),
        openingMtr: Number(liveStockAgg._sum.remainingMtr ?? 0),
      },
      staffByTier: staffByTier.map((s) => ({ tier: s.tier, count: s._count._all })),
      categories: categoryBreakdown.map((c) => ({
        keyNumber: c.key_number,
        code: c.code,
        name: c.name,
        group: c.group,
        itemCount: Number(c.item_count),
        netKg: Number(c.net_kg),
      })),
      charts: {
        topFabrics: topFabrics.map((f) => ({
          skuCode: f.sku_code,
          displayName: f.display_name,
          netKg: Number(f.net_kg),
          mtr: Number(f.mtr),
        })),
        fabricMix: fabricMix.map((m) => ({
          polymer: m.polymer,
          form: m.form,
          itemCount: Number(m.item_count),
          netKg: Number(m.net_kg),
        })),
        inkByMfd: inkByMfd.map((k) => ({
          manufacturer: k.manufacturer,
          itemCount: Number(k.item_count),
          netKg: Number(k.net_kg),
          drums: Number(k.drums),
        })),
      },
    });
  });
}
