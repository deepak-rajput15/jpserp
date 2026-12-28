import type { FastifyInstance } from 'fastify';
import {
  VALUATION_TYPE_META,
  updateMarketPriceSchema,
  valuationTypeSchema,
} from '@jps/shared';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { computeItemValuationsBatch, saveItemMarketPrice } from '../lib/itemValuation.js';
import { requireAnyPermission, requirePermission } from '../plugins/auth.js';

const batchValuationSchema = z.object({
  itemIds: z.array(z.string().uuid()).min(1).max(2000),
  valuationType: valuationTypeSchema.optional().default('LATEST_PURCHASE_PRICE'),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
});

export async function valuationRoutes(app: FastifyInstance) {
  app.get('/api/v1/valuations/types', { preHandler: [app.authenticate] }, async (_req, reply) => {
    return reply.send({ types: VALUATION_TYPE_META });
  });

  app.get(
    '/api/v1/items/:id/valuations',
    {
      preHandler: [
        app.authenticate,
        requirePermission('VIEW_RATES'),
        requireAnyPermission('MASTER_READ', 'INVENTORY_READ'),
      ],
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        return reply.status(400).send({ error: 'Invalid item ID' });
      }
      const q = request.query as { valuationType?: string; fromDate?: string };
      const parsedType = q.valuationType ? valuationTypeSchema.safeParse(q.valuationType) : null;
      if (q.valuationType && !parsedType?.success) {
        return reply.status(400).send({ error: 'Invalid valuationType' });
      }
      const item = await prisma.item.findUnique({
        where: { id },
        select: { id: true, skuCode: true, displayName: true, baseUom: true },
      });
      if (!item) return reply.status(404).send({ error: 'Item not found' });

      const map = await computeItemValuationsBatch(prisma, [id], {
        valuationType: parsedType?.success ? parsedType.data : 'LATEST_PURCHASE_PRICE',
        fromDate: q.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(q.fromDate) ? q.fromDate : undefined,
        includeObservations: true,
      });

      return reply.send({ item, valuation: map.get(id) });
    }
  );

  app.post(
    '/api/v1/items/valuations/batch',
    {
      preHandler: [
        app.authenticate,
        requirePermission('VIEW_RATES'),
        requireAnyPermission('MASTER_READ', 'INVENTORY_READ'),
      ],
    },
    async (request, reply) => {
      const parsed = batchValuationSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const map = await computeItemValuationsBatch(prisma, parsed.data.itemIds, {
        valuationType: parsed.data.valuationType,
        fromDate: parsed.data.fromDate ?? undefined,
      });
      return reply.send({ valuations: Object.fromEntries(map.entries()) });
    }
  );

  app.put(
    '/api/v1/items/:id/market-price',
    {
      preHandler: [
        app.authenticate,
        requirePermission('VIEW_RATES'),
        requirePermission('MASTER_EDIT'),
      ],
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        return reply.status(400).send({ error: 'Invalid item ID' });
      }
      const parsed = updateMarketPriceSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const saved = await saveItemMarketPrice({
        prisma,
        user: request.user,
        itemId: id,
        presentMarketPrice: parsed.data.presentMarketPrice,
        remarks: parsed.data.remarks,
      });
      if (!saved) return reply.status(404).send({ error: 'Item not found' });
      return reply.send({ ok: true, valuation: saved });
    }
  );
}
