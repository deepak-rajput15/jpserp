import type { FastifyInstance } from 'fastify';
import { companyProfileSchema } from '@jps/shared';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';
import { requirePermission } from '../plugins/auth.js';

export const DEFAULT_COMPANY_SEED = {
  code: 'DEFAULT',
  legalName: 'JPS Packaging Pvt. Ltd.',
  tradeName: 'Woven Sack & Flexible Packaging Division',
  addressLine: 'Plot / Industrial Area (Configure in Company Settings)',
  city: 'Bhiwadi',
  state: 'Rajasthan',
  pincode: '301707',
  gstin: '08AABCJ0000A1Z5',
  pan: 'AABCJ0000A',
  phone: '9871541751',
  email: 'purchase@jpspackaging.com',
  website: '',
  shipToName: 'JPS Packaging Pvt. Ltd. — Main Factory Store',
  shipToAddress: 'Factory Gate / Raw Material Store (Configure in Company Settings)',
  defaultPaymentTerms: '30 Days from GRN & Invoice Date',
  defaultFreightTerms: 'FOR Factory Gate',
  defaultPoTerms: [
    '1. Mention PO Number & Date clearly on Tax Invoice, Challan, and E-Way Bill.',
    '2. Material quality, GSM/micron & dimensions must conform to approved tolerances.',
    '3. Rejected or damaged material will be returned at Supplier cost and risk.',
    '4. Payment released after Store GRN verification and Accounts invoice reconciliation.',
  ].join('\n'),
};

export function sanitizeCompanyProfile<T extends Record<string, unknown>>(profile: T) {
  const { geminiApiKey, ...rest } = profile as T & { geminiApiKey?: string | null };
  return {
    ...rest,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim() || geminiApiKey?.trim()),
  };
}

export async function getOrSeedCompanyProfile() {
  return prisma.companyProfile.upsert({
    where: { code: 'DEFAULT' },
    update: {},
    create: DEFAULT_COMPANY_SEED,
  });
}

export async function companyRoutes(app: FastifyInstance) {
  app.get(
    '/api/v1/company-profile',
    { preHandler: [app.authenticate] },
    async (_request, reply) => {
      const profile = await getOrSeedCompanyProfile();
      return reply.send({ companyProfile: sanitizeCompanyProfile(profile) });
    }
  );

  app.put(
    '/api/v1/company-profile',
    { preHandler: [app.authenticate, requirePermission('COMPANY_SETTINGS_EDIT')] },
    async (request, reply) => {
      const parsed = companyProfileSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;
      const before = await prisma.companyProfile.findUnique({ where: { code: 'DEFAULT' } });

      const updated = await prisma.companyProfile.upsert({
        where: { code: 'DEFAULT' },
        update: {
          legalName: d.legalName,
          tradeName: d.tradeName || null,
          addressLine: d.addressLine,
          city: d.city || null,
          state: d.state || null,
          pincode: d.pincode || null,
          gstin: d.gstin ? d.gstin.toUpperCase() : null,
          pan: d.pan ? d.pan.toUpperCase() : null,
          phone: d.phone || null,
          email: d.email || null,
          website: d.website || null,
          shipToName: d.shipToName || null,
          shipToAddress: d.shipToAddress || null,
          defaultPaymentTerms: d.defaultPaymentTerms || null,
          defaultFreightTerms: d.defaultFreightTerms || null,
          defaultPoTerms: d.defaultPoTerms || null,
          updatedById: request.user.userId,
        },
        create: {
          code: 'DEFAULT',
          legalName: d.legalName,
          tradeName: d.tradeName || null,
          addressLine: d.addressLine,
          city: d.city || null,
          state: d.state || null,
          pincode: d.pincode || null,
          gstin: d.gstin ? d.gstin.toUpperCase() : null,
          pan: d.pan ? d.pan.toUpperCase() : null,
          phone: d.phone || null,
          email: d.email || null,
          website: d.website || null,
          shipToName: d.shipToName || null,
          shipToAddress: d.shipToAddress || null,
          defaultPaymentTerms: d.defaultPaymentTerms || null,
          defaultFreightTerms: d.defaultFreightTerms || null,
          defaultPoTerms: d.defaultPoTerms || null,
          updatedById: request.user.userId,
        },
      });

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'COMPANY_PROFILE_UPDATE',
        entityType: 'COMPANY_PROFILE',
        entityId: updated.id,
        before: before ? sanitizeCompanyProfile(before) : null,
        after: sanitizeCompanyProfile(updated),
      });

      return reply.send({ companyProfile: sanitizeCompanyProfile(updated) });
    }
  );
}
