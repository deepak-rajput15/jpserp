import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import {
  aiConfigSchema,
  computeCustomerPoMathAudit,
  createCustomerOrderSchema,
  derivePanFromGstin,
  extractCustomerPoSchema,
  GEMINI_2_5_FLASH_PRICING,
  hasPermission,
  round2,
  suggestPartyCode,
  updateCustomerOrderSchema,
} from '@jps/shared';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';
import { replyWithRateMask, requireModule, requirePermission } from '../plugins/auth.js';
import { createRateLimiter } from '../lib/rateLimit.js';
import { applySafeFileHeaders } from '../lib/safeFileHeaders.js';
import { decryptSecret, encryptSecret } from '../lib/secretCrypto.js';
import { runCustomerPoExtraction } from '../lib/customerPoExtractor.js';
import { matchCustomerPoDraft, normalizeCustomerOrderLines } from '../lib/customerPoMatcher.js';
import { getOrSeedCompanyProfile } from './company.js';

const CUSTOMER_PO_MODULES: Array<'DISPATCH' | 'PROCUREMENT' | 'OVERVIEW' | 'MASTERS'> = [
  'DISPATCH',
  'PROCUREMENT',
  'OVERVIEW',
  'MASTERS',
];

const customerPoExtractLimiter = createRateLimiter({
  name: 'customer-po-extract',
  max: 10,
  windowMs: 60_000,
  errorMessage: 'Too many PO extractions in one minute. Please wait briefly.',
});

function resolveGeminiConfig(profileKey?: string | null) {
  const envKey = (process.env.GEMINI_API_KEY || '').trim();
  const dbKey = decryptSecret(profileKey);
  const activeKey = envKey || dbKey;
  const envUsdInr = Number(process.env.AI_USD_INR_RATE);
  return {
    activeKey,
    aiConfigured: Boolean(activeKey),
    keySource: envKey ? ('ENV' as const) : dbKey ? ('COMPANY_SETTINGS' as const) : ('NONE' as const),
    keyHint: activeKey ? `...${activeKey.slice(-4)}` : null,
    usdToInr: Number.isFinite(envUsdInr) && envUsdInr > 0 ? envUsdInr : GEMINI_2_5_FLASH_PRICING.defaultUsdToInr,
  };
}

function summarizeUsageRows(
  rows: ReadonlyArray<{
    aiMode: string;
    promptTokens: number;
    candidatesTokens: number;
    thoughtsTokens: number;
    totalTokens: number;
    estimatedCostUsd: unknown;
    estimatedCostInr: unknown;
    latencyMs: number;
    customerOrderId: string | null;
  }>
) {
  let calls = 0;
  let aiCalls = 0;
  let savedOrders = 0;
  let promptTokens = 0;
  let candidatesTokens = 0;
  let thoughtsTokens = 0;
  let totalTokens = 0;
  let costUsd = 0;
  let costInr = 0;
  let latencySum = 0;

  for (const r of rows) {
    calls++;
    if (r.aiMode === 'GEMINI_2_5_FLASH') {
      aiCalls++;
      latencySum += r.latencyMs || 0;
    }
    if (r.customerOrderId) savedOrders++;
    promptTokens += r.promptTokens || 0;
    candidatesTokens += r.candidatesTokens || 0;
    thoughtsTokens += r.thoughtsTokens || 0;
    totalTokens += r.totalTokens || 0;
    costUsd += Number(r.estimatedCostUsd) || 0;
    costInr += Number(r.estimatedCostInr) || 0;
  }

  return {
    calls,
    aiCalls,
    savedOrders,
    avgLatencyMs: aiCalls > 0 ? Math.round(latencySum / aiCalls) : 0,
    promptTokens,
    candidatesTokens,
    thoughtsTokens,
    totalTokens,
    costUsd: Math.round(costUsd * 1_000_000) / 1_000_000,
    costInr: round2(costInr),
  };
}

async function generateUniqueCustomerCode(
  tx: Prisma.TransactionClient,
  requestedCode: string | undefined,
  name: string
): Promise<string> {
  const cleanRequested = (requestedCode || '').trim().toUpperCase();
  if (cleanRequested) {
    const existing = await tx.party.findUnique({ where: { partyCode: cleanRequested } });
    if (existing) {
      throw new Error(`DUPLICATE_PARTY_CODE:${cleanRequested}`);
    }
    return cleanRequested;
  }
  const baseCode = suggestPartyCode(name, ['CUSTOMER']);
  let candidate = baseCode;
  let suffix = 1;
  while (await tx.party.findUnique({ where: { partyCode: candidate } })) {
    suffix++;
    candidate = `${baseCode.slice(0, 18)}-${suffix}`;
  }
  return candidate;
}

export async function customerOrderRoutes(app: FastifyInstance) {
  // Check whether Gemini API Key & Optimization settings are configured (never exposes raw secret)
  app.get(
    '/api/v1/customer-orders/ai-status',
    { preHandler: [app.authenticate, requireModule(CUSTOMER_PO_MODULES), requirePermission('CUSTOMER_PO_READ')] },
    async (_request, reply) => {
      const profile = await getOrSeedCompanyProfile();
      const cfg = resolveGeminiConfig(profile.geminiApiKey);
      return reply.send({
        aiConfigured: cfg.aiConfigured,
        aiModel: 'gemini-2.5-flash',
        aiThinkingBudget: profile.aiThinkingBudget ?? 0,
        usdToInr: cfg.usdToInr,
        keySource: cfg.keySource,
        keyHint: cfg.keyHint,
      });
    }
  );

  // Admin Tier-1 configures Gemini API key and/or thinkingBudget optimization
  app.put(
    '/api/v1/customer-orders/ai-config',
    { preHandler: [app.authenticate, requirePermission('COMPANY_SETTINGS_EDIT')] },
    async (request, reply) => {
      const parsed = aiConfigSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Invalid AI configuration payload', details: parsed.error.flatten() });
      }
      const d = parsed.data;
      const profile = await getOrSeedCompanyProfile();
      const nextKey = d.clearApiKey
        ? null
        : d.geminiApiKey !== undefined && d.geminiApiKey.trim().length > 0
          ? encryptSecret(d.geminiApiKey.trim())
          : profile.geminiApiKey
            ? encryptSecret(decryptSecret(profile.geminiApiKey))
            : null;
      const nextBudget = d.aiThinkingBudget !== undefined ? d.aiThinkingBudget : profile.aiThinkingBudget;

      const updated = await prisma.companyProfile.update({
        where: { id: profile.id },
        data: {
          geminiApiKey: nextKey,
          aiThinkingBudget: nextBudget,
          updatedById: request.user.userId,
        },
      });

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: d.clearApiKey ? 'AI_GEMINI_KEY_CLEAR' : 'AI_CONFIG_UPDATE',
        entityType: 'COMPANY_PROFILE',
        entityId: updated.id,
        after: {
          aiConfigured: Boolean(nextKey || process.env.GEMINI_API_KEY),
          aiThinkingBudget: updated.aiThinkingBudget,
        },
      });

      const cfg = resolveGeminiConfig(updated.geminiApiKey);
      return reply.send({
        aiConfigured: cfg.aiConfigured,
        aiModel: 'gemini-2.5-flash',
        aiThinkingBudget: updated.aiThinkingBudget,
        usdToInr: cfg.usdToInr,
        keySource: cfg.keySource,
        keyHint: cfg.keyHint,
      });
    }
  );

  // AI Token Usage & Costing Summary + Audit Log (Protected by VIEW_RATES)
  app.get(
    '/api/v1/customer-orders/ai-usage',
    { preHandler: [app.authenticate, requireModule(CUSTOMER_PO_MODULES), requirePermission('CUSTOMER_PO_READ'), requirePermission('VIEW_RATES')] },
    async (_request, reply) => {
      const profile = await getOrSeedCompanyProfile();
      const cfg = resolveGeminiConfig(profile.geminiApiKey);

      const now = new Date();
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

      const allLogs = await prisma.aiExtractionLog.findMany({
        select: {
          id: true,
          createdAt: true,
          aiMode: true,
          promptTokens: true,
          candidatesTokens: true,
          thoughtsTokens: true,
          totalTokens: true,
          estimatedCostUsd: true,
          estimatedCostInr: true,
          latencyMs: true,
          customerOrderId: true,
        },
      });

      const recentLogs = await prisma.aiExtractionLog.findMany({
        include: {
          user: { select: { id: true, name: true, empCode: true } },
          customerOrder: { select: { id: true, poNumber: true, status: true } },
          vendorInwardDocument: { select: { id: true, invoiceNumber: true, fileName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 40,
      });

      const todayRows = allLogs.filter((l) => l.createdAt >= startOfToday);
      const monthRows = allLogs.filter((l) => l.createdAt >= startOfMonth);

      return reply.send({
        pricing: {
          model: GEMINI_2_5_FLASH_PRICING.model,
          inputUsdPer1M: GEMINI_2_5_FLASH_PRICING.inputUsdPer1M,
          outputUsdPer1M: GEMINI_2_5_FLASH_PRICING.outputUsdPer1M,
          usdToInr: cfg.usdToInr,
          aiThinkingBudget: profile.aiThinkingBudget ?? 0,
        },
        summary: {
          today: summarizeUsageRows(todayRows),
          thisMonth: summarizeUsageRows(monthRows),
          allTime: summarizeUsageRows(allLogs),
        },
        recentLogs,
      });
    }
  );

  // Upload PDF/Image -> AI Extraction + Deterministic Customer/SKU Matching + Usage Log
  app.post(
    '/api/v1/customer-orders/extract',
    {
      bodyLimit: 25 * 1024 * 1024,
      preHandler: [app.authenticate, requireModule(CUSTOMER_PO_MODULES), requirePermission('CUSTOMER_PO_CREATE'), customerPoExtractLimiter],
    },
    async (request, reply) => {
      const parsed = extractCustomerPoSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }

      try {
        const profile = await getOrSeedCompanyProfile();
        const cfg = resolveGeminiConfig(profile.geminiApiKey);
        const thinkingBudget = profile.aiThinkingBudget ?? 0;

        const extraction = await runCustomerPoExtraction(parsed.data, cfg.activeKey, {
          thinkingBudget,
          usdToInr: cfg.usdToInr,
        });
        const matching = await matchCustomerPoDraft(extraction.draft);
        const mathAudit = computeCustomerPoMathAudit(extraction.draft.items, {
          subtotalAmount: extraction.draft.subtotalAmount,
          gstAmount: extraction.draft.gstAmount,
          grandTotal: extraction.draft.grandTotal,
        });

        const logged = await prisma.aiExtractionLog.create({
          data: {
            userId: request.user.userId,
            fileName: extraction.normalizedFile.fileName,
            mimeType: extraction.normalizedFile.mimeType,
            fileSizeBytes: extraction.normalizedFile.sizeBytes,
            pageCount: extraction.normalizedFile.pageCount,
            pagesSentCount: extraction.normalizedFile.pagesSent.length,
            aiModel: extraction.aiModel,
            aiMode: extraction.aiMode,
            thinkingBudget: extraction.usage.thinkingBudget,
            status: extraction.usage.status,
            errorMessage: extraction.usage.errorMessage,
            latencyMs: extraction.usage.latencyMs,
            promptTokens: extraction.usage.promptTokens,
            candidatesTokens: extraction.usage.candidatesTokens,
            thoughtsTokens: extraction.usage.thoughtsTokens,
            cachedTokens: extraction.usage.cachedTokens,
            totalTokens: extraction.usage.totalTokens,
            usdToInr: extraction.usage.usdToInr,
            estimatedCostUsd: extraction.usage.estimatedCostUsd,
            estimatedCostInr: extraction.usage.estimatedCostInr,
            extractedPoNumber: extraction.draft.poNumber || null,
            extractedBuyer: extraction.draft.buyerName || null,
          },
        });

        const payload = {
          extraction,
          usageLogId: logged.id,
          matching,
          mathAudit,
          capabilities: {
            canAutoCreateCustomer: hasPermission(request.user, 'PARTY_CREATE'),
            canVerifyDirectly: hasPermission(request.user, 'CUSTOMER_PO_VERIFY'),
            canViewRates: hasPermission(request.user, 'VIEW_RATES'),
          },
        };

        return replyWithRateMask(reply, request.user, payload);
      } catch (err) {
        return reply.status(400).send({
          error: err instanceof Error ? err.message : 'Failed to parse uploaded PO document',
        });
      }
    }
  );

  // List verified & draft Customer Orders
  app.get(
    '/api/v1/customer-orders',
    { preHandler: [app.authenticate, requireModule(CUSTOMER_PO_MODULES), requirePermission('CUSTOMER_PO_READ')] },
    async (request, reply) => {
      const { status, customerId, q } = request.query as {
        status?: string;
        customerId?: string;
        q?: string;
      };

      const orders = await prisma.customerOrder.findMany({
        where: {
          ...(status && status !== 'ALL' ? { status: status as Prisma.EnumCustomerOrderStatusFilter } : {}),
          ...(customerId && customerId !== 'ALL' ? { customerId } : {}),
          ...(q?.trim()
            ? {
                OR: [
                  { poNumber: { contains: q.trim(), mode: 'insensitive' } },
                  { buyerNameRaw: { contains: q.trim(), mode: 'insensitive' } },
                  { customer: { name: { contains: q.trim(), mode: 'insensitive' } } },
                  {
                    items: {
                      some: {
                        OR: [
                          { itemDescription: { contains: q.trim(), mode: 'insensitive' } },
                          { buyerItemCode: { contains: q.trim(), mode: 'insensitive' } },
                        ],
                      },
                    },
                  },
                ],
              }
            : {}),
        },
        include: {
          customer: {
            select: { id: true, partyCode: true, name: true, gstin: true, city: true, state: true },
          },
          uploadedBy: { select: { id: true, name: true, empCode: true } },
          verifiedBy: { select: { id: true, name: true, empCode: true } },
          sourceFile: {
            select: { id: true, fileName: true, mimeType: true, sizeBytes: true, pageCount: true },
          },
          items: {
            include: {
              item: { select: { id: true, skuCode: true, displayName: true } },
            },
            orderBy: { sNo: 'asc' },
          },
          _count: { select: { dispatches: true } },
        },
        orderBy: [{ poDate: 'desc' }, { createdAt: 'desc' }],
        take: 150,
      });

      return replyWithRateMask(reply, request.user, { orders });
    }
  );

  // Get single Customer Order details
  app.get(
    '/api/v1/customer-orders/:id',
    { preHandler: [app.authenticate, requireModule(CUSTOMER_PO_MODULES), requirePermission('CUSTOMER_PO_READ')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const order = await prisma.customerOrder.findUnique({
        where: { id },
        include: {
          customer: true,
          uploadedBy: { select: { id: true, name: true, empCode: true } },
          verifiedBy: { select: { id: true, name: true, empCode: true } },
          sourceFile: {
            select: { id: true, fileName: true, mimeType: true, sizeBytes: true, pageCount: true, pagesSent: true },
          },
          items: {
            include: {
              item: { select: { id: true, skuCode: true, displayName: true, attributes: true } },
            },
            orderBy: { sNo: 'asc' },
          },
          dispatches: {
            select: { id: true, challanNumber: true, dispatchDate: true, totalPcs: true, totalBales: true },
            orderBy: { dispatchDate: 'desc' },
          },
        },
      });
      if (!order) {
        return reply.status(404).send({ error: 'Customer order not found' });
      }
      return replyWithRateMask(reply, request.user, { order });
    }
  );

  // Serve original uploaded PDF/Image bytes securely from PostgreSQL
  app.get(
    '/api/v1/customer-orders/:id/file',
    { preHandler: [app.authenticate, requireModule(CUSTOMER_PO_MODULES), requirePermission('CUSTOMER_PO_READ')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const order = await prisma.customerOrder.findUnique({
        where: { id },
        select: {
          id: true,
          sourceFile: {
            select: { fileName: true, mimeType: true, fileData: true },
          },
        },
      });
      if (!order?.sourceFile) {
        return reply.status(404).send({ error: 'Source PO file not attached to this order' });
      }
      const { fileName, mimeType, fileData } = order.sourceFile;
      applySafeFileHeaders(reply, fileName, mimeType, true);
      return reply.send(Buffer.from(fileData));
    }
  );

  // Save reviewed & verified Customer Order (with optional inline new Customer onboarding!)
  app.post(
    '/api/v1/customer-orders',
    {
      bodyLimit: 25 * 1024 * 1024,
      preHandler: [app.authenticate, requireModule(CUSTOMER_PO_MODULES), requirePermission('CUSTOMER_PO_CREATE')],
    },
    async (request, reply) => {
      const parsed = createCustomerOrderSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;

      if (!d.customerId && !d.inlineNewCustomer) {
        return reply.status(400).send({
          error: 'Either select an existing Customer or provide New Customer details to onboard atomically.',
        });
      }

      const canVerify = hasPermission(request.user, 'CUSTOMER_PO_VERIFY');
      const finalStatus = canVerify && d.status === 'CONFIRMED' ? 'CONFIRMED' : 'DRAFT_REVIEW';

      const hasWatermarkWarning = d.aiWarnings.some((w) => /DRAFT|UNAUTHORIZED|NOT VALID FOR SUPPLY/i.test(w));
      if (finalStatus === 'CONFIRMED' && hasWatermarkWarning && !d.watermarkAck) {
        return reply.status(400).send({
          error: 'Document contains DRAFT / UNAUTHORIZED watermark notice — tick the verification acknowledgement box before confirming.',
        });
      }

      if (!d.customerId && d.inlineNewCustomer && !hasPermission(request.user, 'PARTY_CREATE')) {
        return reply.status(403).send({
          error: 'Creating a brand-new Customer requires Tier 1 or Tier 2 permission. Ask your Manager to verify or select an existing Customer.',
        });
      }

      const cleanAmend = (d.amendmentNo || '').trim();
      const computed = normalizeCustomerOrderLines(d.items);

      try {
        const result = await prisma.$transaction(async (tx) => {
          let resolvedCustomerId = d.customerId || '';
          let createdNewParty: { id: string; partyCode: string; name: string } | null = null;

          if (resolvedCustomerId) {
            const existingParty = await tx.party.findUnique({ where: { id: resolvedCustomerId } });
            if (!existingParty) {
              throw new Error('CUSTOMER_NOT_FOUND');
            }
            if (!existingParty.roles.includes('CUSTOMER')) {
              await tx.party.update({
                where: { id: existingParty.id },
                data: { roles: { push: 'CUSTOMER' } },
              });
            }
          } else if (d.inlineNewCustomer) {
            const nc = d.inlineNewCustomer;
            const cleanGstin = nc.gstin?.trim().toUpperCase() || null;
            // Safety guard against duplicate GSTIN onboarding
            if (cleanGstin) {
              const dupByGstin = await tx.party.findFirst({
                where: { gstin: { equals: cleanGstin, mode: 'insensitive' }, isActive: true },
              });
              if (dupByGstin) {
                resolvedCustomerId = dupByGstin.id;
                if (!dupByGstin.roles.includes('CUSTOMER')) {
                  await tx.party.update({
                    where: { id: dupByGstin.id },
                    data: { roles: { push: 'CUSTOMER' } },
                  });
                }
              }
            }

            if (!resolvedCustomerId) {
              const partyCode = await generateUniqueCustomerCode(tx, nc.partyCode, nc.name);
              const pan = nc.pan?.trim().toUpperCase() || derivePanFromGstin(cleanGstin) || null;
              const newParty = await tx.party.create({
                data: {
                  partyCode,
                  name: nc.name.toUpperCase(),
                  roles: ['CUSTOMER'],
                  email: nc.email || null,
                  gstin: cleanGstin,
                  pan,
                  city: nc.city || null,
                  state: nc.state || null,
                  pincode: nc.pincode || null,
                  address: nc.address || null,
                  creditDays: nc.creditDays ?? 30,
                  contacts:
                    nc.phone || nc.email
                      ? {
                          create: [
                            {
                              name: `${nc.name} (PO Contact)`.slice(0, 80),
                              phone: nc.phone || 'N/A',
                              email: nc.email || null,
                              designation: 'Procurement',
                              isPrimary: true,
                            },
                          ],
                        }
                      : undefined,
                },
                select: { id: true, partyCode: true, name: true },
              });
              resolvedCustomerId = newParty.id;
              createdNewParty = newParty;
            }
          }

          // Duplicate PO + Amendment check per customer
          const dupOrder = await tx.customerOrder.findUnique({
            where: {
              customerId_poNumber_amendmentNo: {
                customerId: resolvedCustomerId,
                poNumber: d.poNumber.trim(),
                amendmentNo: cleanAmend,
              },
            },
          });
          if (dupOrder) {
            throw new Error(`DUPLICATE_CUSTOMER_PO:${d.poNumber.trim()}${cleanAmend ? ` (Amd ${cleanAmend})` : ''}`);
          }

          let sourceFileId: string | null = null;
          if (d.normalizedFile) {
            const rawB64 = d.normalizedFile.fileBase64.replace(/^data:[^;]+;base64,/i, '');
            const fileBuf = Buffer.from(rawB64, 'base64');
            const savedFile = await tx.customerOrderFile.create({
              data: {
                fileName: d.normalizedFile.fileName,
                mimeType: d.normalizedFile.mimeType,
                sizeBytes: fileBuf.length,
                fileData: fileBuf,
                pageCount: d.normalizedFile.pageCount || 1,
                pagesSent: d.normalizedFile.pagesSent || [],
              },
            });
            sourceFileId = savedFile.id;
          }

          const createdOrder = await tx.customerOrder.create({
            data: {
              poNumber: d.poNumber.trim(),
              poDate: new Date(d.poDate),
              amendmentNo: cleanAmend,
              amendmentDate: d.amendmentDate ? new Date(d.amendmentDate) : null,
              deliveryDate: d.deliveryDate ? new Date(d.deliveryDate) : null,
              customerId: resolvedCustomerId,
              buyerNameRaw: d.buyerNameRaw || null,
              buyerGstin: d.buyerGstin || null,
              buyerAddress: d.buyerAddress || null,
              buyerState: d.buyerState || null,
              shipToAddress: d.shipToAddress || null,
              paymentTerms: d.paymentTerms || null,
              incoterms: d.incoterms || null,
              status: finalStatus,
              subtotalAmount: computed.subtotalAmount,
              gstAmount: computed.gstAmount,
              grandTotal: computed.grandTotal,
              currency: d.currency,
              remarks: d.remarks || null,
              sourceType: d.sourceType,
              aiConfidence: d.aiConfidence ?? null,
              aiModel: d.aiModel || null,
              aiMode: d.aiMode || null,
              aiWarnings: d.aiWarnings || [],
              aiExtractedRaw: (d.aiExtractedRaw as Prisma.InputJsonValue) ?? undefined,
              sourceFileId,
              uploadedById: request.user.userId,
              verifiedById: finalStatus === 'CONFIRMED' ? request.user.userId : null,
              verifiedAt: finalStatus === 'CONFIRMED' ? new Date() : null,
              items: {
                create: computed.lines.map((line) => ({
                  sNo: line.sNo,
                  itemId: line.itemId,
                  buyerItemCode: line.buyerItemCode,
                  hsnCode: line.hsnCode,
                  itemDescription: line.itemDescription,
                  orderedQty: line.orderedQty,
                  uom: line.uom,
                  pcsMultiplier: line.pcsMultiplier,
                  totalPcs: line.totalPcs,
                  unitRate: line.unitRate,
                  taxableAmount: line.taxableAmount,
                  gstRate: line.gstRate,
                  gstAmount: line.gstAmount,
                  lineTotal: line.lineTotal,
                  deliveryDate: line.deliveryDate,
                  techSpecs: line.techSpecs as Prisma.InputJsonValue,
                })),
              },
            },
            include: {
              customer: { select: { id: true, partyCode: true, name: true, gstin: true } },
              items: { orderBy: { sNo: 'asc' } },
              sourceFile: { select: { id: true, fileName: true, mimeType: true, sizeBytes: true, pageCount: true } },
            },
          });

          // Link extraction telemetry row to saved CustomerOrder if available
          if (d.usageLogId) {
            await tx.aiExtractionLog.updateMany({
              where: { id: d.usageLogId },
              data: { customerOrderId: createdOrder.id },
            });
          }

          // Upsert learned CustomerItemMapping memory for future PO uploads from same customer
          if (d.saveItemMappings) {
            for (const line of computed.lines) {
              if (line.buyerItemCode && line.itemId) {
                await tx.customerItemMapping.upsert({
                  where: {
                    customerId_buyerItemCode: {
                      customerId: resolvedCustomerId,
                      buyerItemCode: line.buyerItemCode,
                    },
                  },
                  update: {
                    itemId: line.itemId,
                    buyerDescSample: line.itemDescription.slice(0, 200),
                    defaultUom: line.uom,
                    pcsMultiplier: line.pcsMultiplier,
                    lastRate: line.unitRate,
                  },
                  create: {
                    customerId: resolvedCustomerId,
                    buyerItemCode: line.buyerItemCode,
                    buyerDescSample: line.itemDescription.slice(0, 200),
                    itemId: line.itemId,
                    defaultUom: line.uom,
                    pcsMultiplier: line.pcsMultiplier,
                    lastRate: line.unitRate,
                  },
                });
              }
            }
          }

          if (finalStatus === 'DRAFT_REVIEW') {
            const approvers = await tx.user.findMany({
              where: { isActive: true, tier: { in: ['TIER_1', 'TIER_2'] } },
              select: { id: true },
            });
            if (approvers.length > 0) {
              await tx.notification.createMany({
                data: approvers.map((u) => ({
                  userId: u.id,
                  type: 'CUSTOMER_PO_NEEDS_VERIFY',
                  title: `Verify Customer PO ${createdOrder.poNumber}`,
                  message: `${createdOrder.customer.name} PO (${computed.lines.length} items) uploaded by ${request.user.name} awaits Manager verification.`,
                  targetTab: 'customerOrders',
                  entityType: 'CUSTOMER_ORDER',
                  entityId: createdOrder.id,
                  refCode: createdOrder.poNumber,
                  createdById: request.user.userId,
                })),
              });
            }
          }

          return { createdOrder, createdNewParty };
        });

        await recordAuditLog(prisma, {
          userId: request.user.userId,
          action: 'CUSTOMER_ORDER_CREATE',
          entityType: 'CUSTOMER_ORDER',
          entityId: result.createdOrder.id,
          after: {
            poNumber: result.createdOrder.poNumber,
            customerId: result.createdOrder.customerId,
            status: result.createdOrder.status,
            createdNewCustomer: result.createdNewParty?.partyCode || null,
          },
        });

        return replyWithRateMask(reply, request.user, {
          order: result.createdOrder,
          createdNewParty: result.createdNewParty,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to create customer order';
        if (msg.startsWith('DUPLICATE_CUSTOMER_PO:')) {
          return reply.status(409).send({
            error: `Customer PO ${msg.replace('DUPLICATE_CUSTOMER_PO:', '')} already exists for this Customer. Increment Amendment No if this is a PO amendment.`,
          });
        }
        if (msg.startsWith('DUPLICATE_PARTY_CODE:')) {
          return reply.status(409).send({
            error: `Party Code ${msg.replace('DUPLICATE_PARTY_CODE:', '')} already exists. Please use a unique code.`,
          });
        }
        if (msg === 'CUSTOMER_NOT_FOUND') {
          return reply.status(404).send({ error: 'Selected Customer Party not found' });
        }
        return reply.status(400).send({ error: msg });
      }
    }
  );

  // Verify / confirm / edit Customer Order (e.g., DRAFT_REVIEW -> CONFIRMED or update linked items)
  app.patch(
    '/api/v1/customer-orders/:id',
    { preHandler: [app.authenticate, requireModule(CUSTOMER_PO_MODULES), requirePermission('CUSTOMER_PO_CREATE')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = updateCustomerOrderSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;

      const existing = await prisma.customerOrder.findUnique({
        where: { id },
        include: { items: true },
      });
      if (!existing) {
        return reply.status(404).send({ error: 'Customer order not found' });
      }

      if (d.status === 'CONFIRMED' && !hasPermission(request.user, 'CUSTOMER_PO_VERIFY')) {
        return reply.status(403).send({ error: 'Only Tier 1 / Tier 2 users can verify & confirm Customer POs.' });
      }

      const computed = d.items ? normalizeCustomerOrderLines(d.items) : null;

      try {
        const updated = await prisma.$transaction(async (tx) => {
          let resolvedCustomerId = d.customerId || existing.customerId;
          if (!d.customerId && d.inlineNewCustomer) {
            if (!hasPermission(request.user, 'PARTY_CREATE')) {
              throw new Error('PARTY_CREATE_FORBIDDEN');
            }
            const nc = d.inlineNewCustomer;
            const partyCode = await generateUniqueCustomerCode(tx, nc.partyCode, nc.name);
            const cleanGstin = nc.gstin?.trim().toUpperCase() || null;
            const newParty = await tx.party.create({
              data: {
                partyCode,
                name: nc.name.toUpperCase(),
                roles: ['CUSTOMER'],
                email: nc.email || null,
                gstin: cleanGstin,
                pan: nc.pan?.trim().toUpperCase() || derivePanFromGstin(cleanGstin) || null,
                city: nc.city || null,
                state: nc.state || null,
                pincode: nc.pincode || null,
                address: nc.address || null,
                creditDays: nc.creditDays ?? 30,
              },
            });
            resolvedCustomerId = newParty.id;
          }

          if (computed) {
            await tx.customerOrderItem.deleteMany({ where: { orderId: id } });
          }

          const becomingConfirmed = d.status === 'CONFIRMED' && existing.status !== 'CONFIRMED';

          const order = await tx.customerOrder.update({
            where: { id },
            data: {
              ...(d.poNumber !== undefined ? { poNumber: d.poNumber.trim() } : {}),
              ...(d.poDate ? { poDate: new Date(d.poDate) } : {}),
              ...(d.amendmentNo !== undefined ? { amendmentNo: d.amendmentNo.trim() } : {}),
              ...(d.amendmentDate !== undefined ? { amendmentDate: d.amendmentDate ? new Date(d.amendmentDate) : null } : {}),
              ...(d.deliveryDate !== undefined ? { deliveryDate: d.deliveryDate ? new Date(d.deliveryDate) : null } : {}),
              customerId: resolvedCustomerId,
              ...(d.shipToAddress !== undefined ? { shipToAddress: d.shipToAddress || null } : {}),
              ...(d.paymentTerms !== undefined ? { paymentTerms: d.paymentTerms || null } : {}),
              ...(d.incoterms !== undefined ? { incoterms: d.incoterms || null } : {}),
              ...(d.remarks !== undefined ? { remarks: d.remarks || null } : {}),
              ...(d.status ? { status: d.status } : {}),
              ...(becomingConfirmed ? { verifiedById: request.user.userId, verifiedAt: new Date() } : {}),
              ...(computed
                ? {
                    subtotalAmount: computed.subtotalAmount,
                    gstAmount: computed.gstAmount,
                    grandTotal: computed.grandTotal,
                    items: {
                      create: computed.lines.map((line) => ({
                        sNo: line.sNo,
                        itemId: line.itemId,
                        buyerItemCode: line.buyerItemCode,
                        hsnCode: line.hsnCode,
                        itemDescription: line.itemDescription,
                        orderedQty: line.orderedQty,
                        uom: line.uom,
                        pcsMultiplier: line.pcsMultiplier,
                        totalPcs: line.totalPcs,
                        unitRate: line.unitRate,
                        taxableAmount: line.taxableAmount,
                        gstRate: line.gstRate,
                        gstAmount: line.gstAmount,
                        lineTotal: line.lineTotal,
                        deliveryDate: line.deliveryDate,
                        techSpecs: line.techSpecs as Prisma.InputJsonValue,
                      })),
                    },
                  }
                : {}),
            },
            include: {
              customer: { select: { id: true, partyCode: true, name: true, gstin: true } },
              uploadedBy: { select: { id: true, name: true, empCode: true } },
              verifiedBy: { select: { id: true, name: true, empCode: true } },
              sourceFile: { select: { id: true, fileName: true, mimeType: true, sizeBytes: true, pageCount: true } },
              items: {
                include: { item: { select: { id: true, skuCode: true, displayName: true } } },
                orderBy: { sNo: 'asc' },
              },
            },
          });

          if (d.saveItemMappings && computed) {
            for (const line of computed.lines) {
              if (line.buyerItemCode && line.itemId) {
                await tx.customerItemMapping.upsert({
                  where: {
                    customerId_buyerItemCode: {
                      customerId: resolvedCustomerId,
                      buyerItemCode: line.buyerItemCode,
                    },
                  },
                  update: {
                    itemId: line.itemId,
                    buyerDescSample: line.itemDescription.slice(0, 200),
                    defaultUom: line.uom,
                    pcsMultiplier: line.pcsMultiplier,
                    lastRate: line.unitRate,
                  },
                  create: {
                    customerId: resolvedCustomerId,
                    buyerItemCode: line.buyerItemCode,
                    buyerDescSample: line.itemDescription.slice(0, 200),
                    itemId: line.itemId,
                    defaultUom: line.uom,
                    pcsMultiplier: line.pcsMultiplier,
                    lastRate: line.unitRate,
                  },
                });
              }
            }
          }

          return order;
        });

        await recordAuditLog(prisma, {
          userId: request.user.userId,
          action: 'CUSTOMER_ORDER_UPDATE',
          entityType: 'CUSTOMER_ORDER',
          entityId: updated.id,
          before: { status: existing.status, customerId: existing.customerId },
          after: { status: updated.status, customerId: updated.customerId },
        });

        return replyWithRateMask(reply, request.user, { order: updated });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to update customer order';
        if (msg === 'PARTY_CREATE_FORBIDDEN') {
          return reply.status(403).send({ error: 'Tier 1 or Tier 2 role required to onboard a new Customer.' });
        }
        return reply.status(400).send({ error: msg });
      }
    }
  );
}
