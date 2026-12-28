import type { FastifyInstance } from 'fastify';
import {
  canUserViewRates,
  createLinerSpecSchema,
  createPartySchema,
  partyRoleSchema,
  updatePartySchema,
  upsertVendorRateSchema,
  valuationTypeSchema,
  vendorCategoryCodeSchema,
} from '@jps/shared';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';
import { computeItemValuationsBatch, toCompactValuation } from '../lib/itemValuation.js';
import { replyWithRateMask, requirePermission } from '../plugins/auth.js';

function normalizeSuppliedCategories(roles: readonly string[], codes?: readonly string[]): string[] {
  const canSupply = roles.includes('VENDOR') || roles.includes('MANUFACTURER');
  if (!canSupply) return [];
  return Array.from(new Set(codes ?? []));
}

export async function partyRoutes(app: FastifyInstance) {
  app.get(
    '/api/v1/parties',
    { preHandler: [app.authenticate, requirePermission('PARTY_READ')] },
    async (request, reply) => {
      const { role, categoryCode, q, valuationType, valuationFromDate } = request.query as {
        role?: 'VENDOR' | 'MANUFACTURER' | 'CUSTOMER' | 'JOBWORKER' | 'TRANSPORTER';
        categoryCode?: string;
        q?: string;
        valuationType?: string;
        valuationFromDate?: string;
      };
      const validRole = role ? partyRoleSchema.safeParse(role) : null;
      if (role && !validRole?.success) {
        return reply.status(400).send({ error: 'Invalid role filter' });
      }
      const validCat =
        categoryCode && categoryCode !== 'ALL' ? vendorCategoryCodeSchema.safeParse(categoryCode) : null;
      if (categoryCode && categoryCode !== 'ALL' && !validCat?.success) {
        return reply.status(400).send({ error: 'Invalid raw material category filter' });
      }

      const parties = await prisma.party.findMany({
        where: {
          isActive: true,
          ...(validRole?.success ? { roles: { has: validRole.data } } : {}),
          ...(validCat?.success ? { suppliedCategories: { has: validCat.data } } : {}),
          ...(q
            ? {
                OR: [
                  { name: { contains: q, mode: 'insensitive' } },
                  { partyCode: { contains: q, mode: 'insensitive' } },
                  { gstin: { contains: q, mode: 'insensitive' } },
                  { city: { contains: q, mode: 'insensitive' } },
                  { pincode: { contains: q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: {
          contacts: true,
          linerSpecs: { orderBy: { sizeLabel: 'asc' } },
          vendorRates: {
            include: { item: { select: { id: true, skuCode: true, displayName: true } } },
          },
        },
        orderBy: { name: 'asc' },
      });

      const allowRates = canUserViewRates(request.user);
      if (allowRates) {
        const rateItemIds = parties.flatMap((p) => p.vendorRates.map((vr) => vr.itemId));
        if (rateItemIds.length > 0) {
          const parsedValType = valuationType ? valuationTypeSchema.safeParse(valuationType) : null;
          const valMap = await computeItemValuationsBatch(prisma, rateItemIds, {
            valuationType: parsedValType?.success ? parsedValType.data : 'LATEST_PURCHASE_PRICE',
            fromDate:
              valuationFromDate && /^\d{4}-\d{2}-\d{2}$/.test(valuationFromDate)
                ? valuationFromDate
                : undefined,
          });
          const enrichedParties = parties.map((p) => ({
            ...p,
            vendorRates: p.vendorRates.map((vr) => {
              const v = valMap.get(vr.itemId);
              return {
                ...vr,
                valuation: toCompactValuation(v),
                valuationRate: v?.selectedRate ?? null,
              };
            }),
          }));
          return replyWithRateMask(reply, request.user, { parties: enrichedParties });
        }
      }

      return replyWithRateMask(reply, request.user, { parties });
    }
  );

  app.post(
    '/api/v1/parties',
    { preHandler: [app.authenticate, requirePermission('PARTY_CREATE')] },
    async (request, reply) => {
      const parsed = createPartySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;
      const suppliedCategories = normalizeSuppliedCategories(d.roles, d.suppliedCategories);
      const autoPrefix =
        d.roles.length === 1 && d.roles[0] === 'MANUFACTURER'
          ? 'MFG'
          : d.roles.length === 1 && d.roles[0] === 'VENDOR'
            ? 'VND'
            : 'PTY';
      const baseCode =
        d.partyCode ||
        `${autoPrefix}-${d.name
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, '_')
          .replace(/^_|_$/g, '')
          .slice(0, 16)}`;

      let partyCode = baseCode;
      if (d.partyCode) {
        const existing = await prisma.party.findUnique({ where: { partyCode } });
        if (existing) {
          return reply.status(409).send({ error: 'Party code already exists' });
        }
      } else {
        let suffix = 1;
        while (await prisma.party.findUnique({ where: { partyCode } })) {
          suffix++;
          partyCode = `${baseCode}-${suffix}`;
        }
      }

      const created = await prisma.party.create({
        data: {
          partyCode,
          name: d.name.toUpperCase(),
          roles: d.roles,
          suppliedCategories,
          email: d.email || null,
          gstin: d.gstin || null,
          pan: d.pan || null,
          city: d.city || null,
          state: d.state || null,
          pincode: d.pincode || null,
          address: d.address || null,
          creditDays: d.creditDays,
          contacts: {
            create: d.contacts.map((c) => ({
              name: c.name,
              phone: c.phone,
              email: c.email || null,
              designation: c.designation ?? null,
              isPrimary: c.isPrimary,
            })),
          },
        },
        include: { contacts: true, linerSpecs: true },
      });

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'PARTY_CREATE',
        entityType: 'PARTY',
        entityId: created.id,
        after: {
          partyCode: created.partyCode,
          name: created.name,
          roles: created.roles,
          suppliedCategories: created.suppliedCategories,
        },
      });

      return reply.status(201).send({ party: created });
    }
  );

  app.patch(
    '/api/v1/parties/:id',
    { preHandler: [app.authenticate, requirePermission('PARTY_EDIT')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = updatePartySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }

      const existing = await prisma.party.findUnique({
        where: { id },
        include: { contacts: true },
      });
      if (!existing) {
        return reply.status(404).send({ error: 'Party not found' });
      }

      const d = parsed.data;
      const effectiveRoles = d.roles ?? existing.roles;
      const canSupply = effectiveRoles.includes('VENDOR') || effectiveRoles.includes('MANUFACTURER');
      const nextSuppliedCategories =
        !canSupply
          ? []
          : d.suppliedCategories !== undefined
            ? normalizeSuppliedCategories(effectiveRoles, d.suppliedCategories)
            : undefined;

      const updated = await prisma.$transaction(async (tx) => {
        if (d.primaryContact) {
          const primary = existing.contacts.find((c) => c.isPrimary) || existing.contacts[0];
          if (primary) {
            await tx.partyContact.update({
              where: { id: primary.id },
              data: {
                name: d.primaryContact.name,
                phone: d.primaryContact.phone,
                email: d.primaryContact.email || null,
                designation: d.primaryContact.designation ?? primary.designation,
                isPrimary: true,
              },
            });
          } else {
            await tx.partyContact.create({
              data: {
                partyId: id,
                name: d.primaryContact.name,
                phone: d.primaryContact.phone,
                email: d.primaryContact.email || null,
                designation: d.primaryContact.designation ?? null,
                isPrimary: true,
              },
            });
          }
        }

        return tx.party.update({
          where: { id },
          data: {
            ...(d.name !== undefined ? { name: d.name.toUpperCase() } : {}),
            ...(d.roles !== undefined ? { roles: d.roles } : {}),
            ...(nextSuppliedCategories !== undefined ? { suppliedCategories: nextSuppliedCategories } : {}),
            ...(d.email !== undefined ? { email: d.email || null } : {}),
            ...(d.gstin !== undefined ? { gstin: d.gstin || null } : {}),
            ...(d.pan !== undefined ? { pan: d.pan || null } : {}),
            ...(d.city !== undefined ? { city: d.city || null } : {}),
            ...(d.state !== undefined ? { state: d.state || null } : {}),
            ...(d.pincode !== undefined ? { pincode: d.pincode || null } : {}),
            ...(d.address !== undefined ? { address: d.address || null } : {}),
            ...(d.creditDays !== undefined ? { creditDays: d.creditDays } : {}),
          },
          include: {
            contacts: true,
            linerSpecs: { orderBy: { sizeLabel: 'asc' } },
            vendorRates: {
              include: { item: { select: { id: true, skuCode: true, displayName: true } } },
            },
          },
        });
      });

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'PARTY_UPDATE',
        entityType: 'PARTY',
        entityId: id,
        before: {
          name: existing.name,
          roles: existing.roles,
          suppliedCategories: existing.suppliedCategories,
          gstin: existing.gstin,
        },
        after: {
          name: updated.name,
          roles: updated.roles,
          suppliedCategories: updated.suppliedCategories,
          gstin: updated.gstin,
        },
      });

      return replyWithRateMask(reply, request.user, { party: updated });
    }
  );

  app.post(
    '/api/v1/parties/:id/liners',
    { preHandler: [app.authenticate, requirePermission('PARTY_EDIT')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = createLinerSpecSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }

      const party = await prisma.party.findUnique({ where: { id } });
      if (!party) return reply.status(404).send({ error: 'Party not found' });

      const d = parsed.data;
      const spec = await prisma.linerSpec.upsert({
        where: { partyId_sizeLabel: { partyId: id, sizeLabel: d.sizeLabel } },
        update: {
          material: d.material,
          weightGms: d.weightGms,
          orderBufferKg: d.orderBufferKg,
          notes: d.notes ?? null,
        },
        create: {
          partyId: id,
          sizeLabel: d.sizeLabel,
          material: d.material,
          weightGms: d.weightGms,
          orderBufferKg: d.orderBufferKg,
          notes: d.notes ?? null,
        },
      });

      return reply.status(201).send({ linerSpec: spec });
    }
  );

  app.post(
    '/api/v1/parties/:id/rates',
    { preHandler: [app.authenticate, requirePermission('PARTY_EDIT'), requirePermission('VIEW_RATES')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = upsertVendorRateSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }

      const d = parsed.data;
      const rate = await prisma.itemVendorRate.upsert({
        where: { partyId_itemId: { partyId: id, itemId: d.itemId } },
        update: {
          ratePerUnit: d.ratePerUnit,
          uom: d.uom,
          remarks: d.remarks ?? null,
        },
        create: {
          partyId: id,
          itemId: d.itemId,
          ratePerUnit: d.ratePerUnit,
          uom: d.uom,
          remarks: d.remarks ?? null,
        },
      });

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'VENDOR_RATE_UPSERT',
        entityType: 'ITEM_VENDOR_RATE',
        entityId: rate.id,
        after: { partyId: id, itemId: d.itemId, ratePerUnit: d.ratePerUnit },
      });

      return reply.status(201).send({ rate });
    }
  );
}
