import { PassThrough } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import {
  canUserViewRates,
  computeVendorInvoiceMathAudit,
  createAiVendorInwardSchema,
  derivePanFromGstin,
  extractCustomerPoSchema,
  GEMINI_2_5_FLASH_PRICING,
  hasPermission,
  normalizeVendorItemKey,
  resolveSplitUnitWeights,
  sanitizeRates,
  suggestPartyCode,
} from '@jps/shared';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';
import { replyWithRateMask, requireModule, requirePermission, type AuthUser } from '../plugins/auth.js';
import { createRateLimiter } from '../lib/rateLimit.js';
import { applySafeFileHeaders } from '../lib/safeFileHeaders.js';
import { decryptSecret } from '../lib/secretCrypto.js';
import { runVendorInwardExtraction, type VendorInwardStageId } from '../lib/vendorInwardExtractor.js';
import { matchVendorInwardDraft } from '../lib/vendorInwardMatcher.js';
import { getOrSeedCompanyProfile } from './company.js';

const vendorInwardExtractLimiter = createRateLimiter({
  name: 'vendor-inward-extract',
  max: 10,
  windowMs: 60_000,
  errorMessage: 'Too many vendor bill extractions in one minute. Please wait briefly.',
});

function resolveGeminiRuntimeConfig(profileKey?: string | null) {
  const envKey = (process.env.GEMINI_API_KEY || '').trim();
  const dbKey = decryptSecret(profileKey);
  const envUsd = Number(process.env.AI_USD_INR_RATE);
  return {
    activeKey: envKey || dbKey,
    usdToInr: Number.isFinite(envUsd) && envUsd > 0 ? envUsd : GEMINI_2_5_FLASH_PRICING.defaultUsdToInr,
  };
}

async function generateUniqueVendorCode(
  tx: Prisma.TransactionClient,
  requestedCode: string | undefined,
  name: string,
  roles: ReadonlyArray<'VENDOR' | 'MANUFACTURER' | 'CUSTOMER' | 'JOBWORKER' | 'TRANSPORTER'>
): Promise<string> {
  const cleanReq = (requestedCode || '').trim().toUpperCase();
  if (cleanReq) {
    const exists = await tx.party.findUnique({ where: { partyCode: cleanReq } });
    if (exists) throw new Error(`DUPLICATE_PARTY_CODE:${cleanReq}`);
    return cleanReq;
  }
  const roleSub = roles.filter((r): r is 'VENDOR' | 'MANUFACTURER' | 'CUSTOMER' =>
    r === 'VENDOR' || r === 'MANUFACTURER' || r === 'CUSTOMER'
  );
  const baseCode = suggestPartyCode(name, roleSub.length > 0 ? roleSub : ['VENDOR']);
  let candidate = baseCode;
  let k = 1;
  while (await tx.party.findUnique({ where: { partyCode: candidate } })) {
    k++;
    candidate = `${baseCode.slice(0, 18)}-${k}`;
  }
  return candidate;
}

async function executeVendorInwardExtraction(
  input: { fileName: string; mimeType: string; fileBase64: string },
  user: AuthUser,
  onProgress?: (ev: { stage: VendorInwardStageId; detail: string; status?: 'running' | 'done' }) => void
) {
  const profile = await getOrSeedCompanyProfile();
  const cfg = resolveGeminiRuntimeConfig(profile.geminiApiKey);
  const thinkingBudget = profile.aiThinkingBudget ?? 0;

  const extraction = await runVendorInwardExtraction(input, cfg.activeKey, {
    thinkingBudget,
    usdToInr: cfg.usdToInr,
    onProgress: (ev) => onProgress?.({ stage: ev.stage, detail: ev.detail, status: ev.status ?? 'running' }),
  });

  onProgress?.({
    stage: 'AI_VISION',
    status: 'done',
    detail: `Extracted ${extraction.draft.items.length} item row${extraction.draft.items.length === 1 ? '' : 's'} (${extraction.aiMode === 'GEMINI_2_5_FLASH' ? 'Gemini 2.5 Flash' : 'Heuristic'})`,
  });

  onProgress?.({
    stage: 'MATCHING',
    status: 'running',
    detail: `Matching vendor "${extraction.draft.vendorName || 'Unknown'}", Open POs, learned aliases & duplicate bills...`,
  });
  const matching = await matchVendorInwardDraft(extraction.draft);
  const matchedSkuCount = matching.itemMatches.filter((m) => Boolean(m.matchedItemId)).length;
  onProgress?.({
    stage: 'MATCHING',
    status: 'done',
    detail: `${matching.vendorMatch.matchedVendor ? `Vendor: ${matching.vendorMatch.matchedVendor.partyCode}` : 'New vendor draft'} · ${matchedSkuCount}/${extraction.draft.items.length} SKUs matched`,
  });

  onProgress?.({
    stage: 'AUDIT',
    status: 'running',
    detail: 'Auditing GST / Freight totals & saving AI extraction telemetry...',
  });
  const mathAudit = computeVendorInvoiceMathAudit(
    extraction.draft.items.map((it) => ({
      sNo: it.sNo,
      netKg: it.billedQtyKg,
      ratePerKg: it.unitRate,
      gstRate: it.gstRate,
    })),
    {
      freightAmount: extraction.draft.freightAmount,
      extractedGrandTotal: extraction.draft.grandTotal,
    }
  );

  const logged = await prisma.aiExtractionLog.create({
    data: {
      flowType: 'VENDOR_INWARD',
      userId: user.userId,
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
      extractedPoNumber: extraction.draft.invoiceNumber || extraction.draft.poNumber || null,
      extractedBuyer: extraction.draft.vendorName || null,
    },
  });

  const payload = {
    extraction,
    usageLogId: logged.id,
    matching,
    mathAudit,
    capabilities: {
      canAutoCreateVendor: hasPermission(user, 'PARTY_CREATE'),
      canEditMasterAlias: hasPermission(user, 'MASTER_EDIT'),
      canViewRates: canUserViewRates(user),
    },
  };

  onProgress?.({
    stage: 'AUDIT',
    status: 'done',
    detail:
      extraction.draft.items.length === 0
        ? 'AI Vision temporarily busy — click Re-Upload Bill or enter lines manually'
        : mathAudit.hasMismatch
          ? 'Completed math audit (total variance flagged for review)'
          : 'GST & totals verified — ready for human check',
  });

  return payload;
}

export async function vendorInwardRoutes(app: FastifyInstance) {
  // 1. Extract Vendor Invoice / PO PDF or Photo -> Match Vendor, Brand, Alias SKUs & Open POs (Supports ?stream=1 live stages)
  app.post(
    '/api/v1/inventory/ai-inward/extract',
    {
      bodyLimit: 25 * 1024 * 1024,
      preHandler: [app.authenticate, requirePermission('INWARD_CREATE'), requireModule('STORE'), vendorInwardExtractLimiter],
    },
    async (request, reply) => {
      const parsed = extractCustomerPoSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }

      const wantStream = (request.query as { stream?: string })?.stream === '1';
      if (!wantStream) {
        try {
          const payload = await executeVendorInwardExtraction(parsed.data, request.user);
          return replyWithRateMask(reply, request.user, payload);
        } catch (err) {
          return reply.status(400).send({
            error: err instanceof Error ? err.message : 'Failed to parse vendor bill document',
          });
        }
      }

      const startedAt = Date.now();
      const stream = new PassThrough();
      const emit = (ev: Record<string, unknown>) => {
        if (!stream.destroyed && !stream.writableEnded) {
          stream.write(`${JSON.stringify({ ...ev, elapsedMs: Date.now() - startedAt })}\n`);
        }
      };

      const heartbeat = setInterval(() => {
        emit({ type: 'tick' });
      }, 1000);

      void (async () => {
        try {
          const payload = await executeVendorInwardExtraction(parsed.data, request.user, (st) => {
            emit({ type: 'stage', ...st });
          });
          const masked = sanitizeRates(payload, canUserViewRates(request.user));
          emit({ type: 'done', data: masked });
        } catch (err) {
          emit({
            type: 'error',
            error: err instanceof Error ? err.message : 'Failed to parse vendor bill document',
          });
        } finally {
          clearInterval(heartbeat);
          if (!stream.writableEnded) stream.end();
        }
      })();

      return reply
        .header('Content-Type', 'application/x-ndjson; charset=utf-8')
        .header('Cache-Control', 'no-cache, no-transform')
        .header('X-Accel-Buffering', 'no')
        .send(stream);
    }
  );

  // 2. Commit Verified Multi-Item Vendor Bill -> Atomic StockUnits + StockLedgers + Optional PO GRN + Vendor Onboard + File Storage
  app.post(
    '/api/v1/inventory/ai-inward',
    {
      bodyLimit: 25 * 1024 * 1024,
      preHandler: [app.authenticate, requirePermission('INWARD_CREATE'), requireModule('STORE')],
    },
    async (request, reply) => {
      const parsed = createAiVendorInwardSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;
      const includedLines = d.items.filter((i) => i.include !== false);
      if (includedLines.length === 0) {
        return reply.status(400).send({ error: 'Check at least one material row to save into Store stock.' });
      }

      if (!d.vendorId && d.inlineNewVendor && !hasPermission(request.user, 'PARTY_CREATE')) {
        return reply.status(403).send({
          error: 'Creating a brand-new Vendor requires Tier 1 or Tier 2 PARTY_CREATE permission.',
        });
      }

      const allowRate = canUserViewRates(request.user);
      const entryDate = new Date(d.entryDate);
      const dateTag = entryDate.toISOString().slice(0, 10).replace(/-/g, '');
      const baseRand = Math.floor(1000 + Math.random() * 9000);
      const invClean = (d.invoiceNumber || '').trim();

      try {
        const result = await prisma.$transaction(async (tx) => {
          let resolvedVendorId: string | null = d.vendorId || null;
          let createdVendor: { id: string; partyCode: string; name: string } | null = null;

          if (resolvedVendorId) {
            const p = await tx.party.findUnique({ where: { id: resolvedVendorId } });
            if (!p) throw new Error('VENDOR_NOT_FOUND');
          } else if (d.inlineNewVendor) {
            const nv = d.inlineNewVendor;
            const cleanGstin = nv.gstin?.trim().toUpperCase() || null;
            if (cleanGstin) {
              const byGstin = await tx.party.findFirst({
                where: { gstin: { equals: cleanGstin, mode: 'insensitive' }, isActive: true },
              });
              if (byGstin) resolvedVendorId = byGstin.id;
            }
            if (!resolvedVendorId) {
              const partyCode = await generateUniqueVendorCode(tx, nv.partyCode, nv.name, nv.roles);
              const pan = nv.pan?.trim().toUpperCase() || derivePanFromGstin(cleanGstin) || null;
              const created = await tx.party.create({
                data: {
                  partyCode,
                  name: nv.name.toUpperCase(),
                  roles: nv.roles,
                  suppliedCategories: Array.from(new Set(nv.suppliedCategories || [])),
                  email: nv.email || null,
                  gstin: cleanGstin,
                  pan,
                  city: nv.city || null,
                  state: nv.state || null,
                  pincode: nv.pincode || null,
                  address: nv.address || null,
                  creditDays: nv.creditDays ?? 30,
                },
                select: { id: true, partyCode: true, name: true },
              });
              resolvedVendorId = created.id;
              createdVendor = created;
            }
          }

          // Duplicate Bill Guard
          if (invClean && !d.duplicateAck && resolvedVendorId) {
            const existingDup = await tx.vendorInwardDocument.findFirst({
              where: {
                vendorId: resolvedVendorId,
                invoiceNumber: { equals: invClean, mode: 'insensitive' },
              },
              select: { id: true, invoiceNumber: true },
            });
            if (existingDup) {
              throw new Error(`DUPLICATE_BILL:${invClean}`);
            }
          }

          // Store Source Invoice Document in Postgres
          let inwardDocId: string | null = null;
          if (d.normalizedFile) {
            const rawB64 = d.normalizedFile.fileBase64.replace(/^data:[^;]+;base64,/i, '');
            const buf = Buffer.from(rawB64, 'base64');
            const savedDoc = await tx.vendorInwardDocument.create({
              data: {
                invoiceNumber: invClean || null,
                invoiceDate: d.invoiceDate ? new Date(d.invoiceDate) : null,
                inwardDate: entryDate,
                vendorId: resolvedVendorId,
                vendorNameRaw: d.vendorNameRaw || null,
                vendorGstin: d.vendorGstin || null,
                manufacturerName: d.companyName || null,
                vehicleNo: d.vehicleNo || null,
                ewayBillNo: d.ewayBillNo || null,
                linkedPoId: d.linkedPoId || null,
                freightAmount: d.freightAmount || 0,
                grandTotal: d.grandTotal || 0,
                fileName: d.normalizedFile.fileName,
                mimeType: d.normalizedFile.mimeType,
                sizeBytes: buf.length,
                fileData: buf,
                pageCount: d.normalizedFile.pageCount || 1,
                pagesSent: d.normalizedFile.pagesSent || [],
                aiModel: d.aiModel || null,
                aiMode: d.aiMode || null,
                aiConfidence: d.aiConfidence ?? null,
                aiWarnings: d.aiWarnings || [],
                aiExtractedRaw: (d.aiExtractedRaw as Prisma.InputJsonValue) ?? undefined,
                uploadedById: request.user.userId,
              },
            });
            inwardDocId = savedDoc.id;
          }

          const createdUnits: Array<{ id: string; rollNo: string; itemId: string; initialNetKg: unknown }> = [];
          const touchedPoLines = new Set<string>();
          const allRollNosUsed = new Set<string>();

          // Load all referenced items once
          const uniqueItemIds = Array.from(new Set(includedLines.map((l) => l.itemId)));
          const dbItems = await tx.item.findMany({
            where: { id: { in: uniqueItemIds }, isActive: true },
            include: { category: true },
          });
          const itemMap = new Map(dbItems.map((i) => [i.id, i]));

          // Track cumulative closing balance per item across multiple rows in same bill
          const runningByItem = new Map<string, { net: number; mtr: number; nos: number }>();
          for (const id of uniqueItemIds) {
            const agg = await tx.stockUnit.aggregate({
              where: { itemId: id, status: { in: ['IN_STOCK', 'PARTIAL'] } },
              _sum: { remainingNetKg: true, remainingMtr: true, remainingNos: true },
            });
            runningByItem.set(id, {
              net: Number(agg._sum.remainingNetKg ?? 0),
              mtr: Number(agg._sum.remainingMtr ?? 0),
              nos: Number(agg._sum.remainingNos ?? 0),
            });
          }

          for (let lineIdx = 0; lineIdx < includedLines.length; lineIdx++) {
            const line = includedLines[lineIdx];
            const item = itemMap.get(line.itemId);
            if (!item) throw new Error(`ITEM_NOT_FOUND:${line.itemId}`);

            const attrs = (item.attributes ?? {}) as Record<string, unknown>;
            const gmsPerMtr = Number(attrs.gmsPerMtr || 0);
            const hasRolls = Array.isArray(line.rolls) && line.rolls.length > 0;
            const safeRate = allowRate && line.ratePerKg != null ? Number(line.ratePerKg) : null;

            const subEntries = hasRolls
              ? line.rolls!.map((r, rIdx) => {
                  const w = resolveSplitUnitWeights(r);
                  const compMtr =
                    r.mtr > 0
                      ? Number(r.mtr.toFixed(2))
                      : line.mtrMode === 'AUTO' && gmsPerMtr > 0
                        ? Number(((w.netKg * 1000) / gmsPerMtr).toFixed(2))
                        : 0;
                  let rollNo =
                    r.rollNo?.trim().toUpperCase() ||
                    `RL-${dateTag}-${baseRand}-L${lineIdx + 1}-${rIdx + 1}`;
                  while (allRollNosUsed.has(rollNo)) {
                    rollNo = `${rollNo}-${rIdx + 1}`;
                  }
                  allRollNosUsed.add(rollNo);
                  return {
                    rollNo: rollNo.slice(0, 75),
                    grossKg: w.grossKg,
                    coreKg: w.coreKg,
                    netKg: w.netKg,
                    mtr: compMtr,
                    nosCount: 1,
                  };
                })
              : (() => {
                  const nKg =
                    line.netKg > 0
                      ? Number(line.netKg.toFixed(3))
                      : Number(Math.max(0, line.grossKg - line.coreKg).toFixed(3));
                  const gKg = line.grossKg > 0 ? line.grossKg : nKg;
                  const cKg = line.grossKg > 0 ? line.coreKg : 0;
                  const compMtr =
                    line.mtrMode === 'AUTO' && gmsPerMtr > 0
                      ? Number(((nKg * 1000) / gmsPerMtr).toFixed(2))
                      : line.mtr;
                  let rollNo = line.rollNo?.trim().toUpperCase() || `RL-${dateTag}-${baseRand}-L${lineIdx + 1}`;
                  while (allRollNosUsed.has(rollNo)) {
                    rollNo = `${rollNo}-A`;
                  }
                  allRollNosUsed.add(rollNo);
                  return [
                    {
                      rollNo: rollNo.slice(0, 75),
                      grossKg: gKg,
                      coreKg: cKg,
                      netKg: nKg,
                      mtr: compMtr,
                      nosCount: Math.max(1, line.nosCount || 1),
                    },
                  ];
                })();

            // Check DB collision on rollNos
            const rollDup = await tx.stockUnit.findFirst({
              where: { rollNo: { in: subEntries.map((s) => s.rollNo) } },
              select: { rollNo: true },
            });
            if (rollDup) {
              throw new Error(`Duplicate Roll / Lot No already exists in inventory: ${rollDup.rollNo}`);
            }

            const run = runningByItem.get(item.id)!;
            let totalLineKg = 0;
            let lastUnitId = '';

            for (const sub of subEntries) {
              run.net = Number((run.net + sub.netKg).toFixed(3));
              run.mtr = Number((run.mtr + sub.mtr).toFixed(2));
              run.nos += sub.nosCount;
              totalLineKg = Number((totalLineKg + sub.netKg).toFixed(3));

              const unit = await tx.stockUnit.create({
                data: {
                  rollNo: sub.rollNo,
                  itemId: item.id,
                  vendorId: resolvedVendorId,
                  companyName: d.companyName || null,
                  challanNo: invClean || null,
                  inwardDate: entryDate,
                  grossKg: sub.grossKg,
                  coreKg: sub.coreKg,
                  initialNetKg: sub.netKg,
                  remainingNetKg: sub.netKg,
                  initialMtr: sub.mtr,
                  remainingMtr: sub.mtr,
                  initialNos: sub.nosCount,
                  remainingNos: sub.nosCount,
                  mtrMode: line.mtrMode,
                  balanceRoll: true,
                  ratePerKg: safeRate,
                  inwardDocumentId: inwardDocId,
                  status: 'IN_STOCK',
                  isOpening: false,
                },
              });
              lastUnitId = unit.id;
              createdUnits.push({
                id: unit.id,
                rollNo: unit.rollNo,
                itemId: unit.itemId,
                initialNetKg: unit.initialNetKg,
              });

              await tx.stockLedger.create({
                data: {
                  movementType: 'INWARD',
                  entryDate,
                  itemId: item.id,
                  stockUnitId: unit.id,
                  vendorId: resolvedVendorId,
                  challanNo: invClean || null,
                  grossKg: sub.grossKg,
                  coreKg: sub.coreKg,
                  deltaNetKg: sub.netKg,
                  closingNetKg: run.net,
                  deltaMtr: sub.mtr,
                  closingMtr: run.mtr,
                  deltaNos: sub.nosCount,
                  closingNos: run.nos,
                  balanceRoll: true,
                  ratePerKg: safeRate,
                  remarks: [
                    d.remarks?.trim(),
                    d.vehicleNo ? `Veh: ${d.vehicleNo}` : '',
                    line.rawDescription ? `Bill: ${line.rawDescription.slice(0, 60)}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ') || null,
                  createdById: request.user.userId,
                },
              });
            }

            // Upsert VendorItemMapping + optionally append coded alias on Item
            const rawKey = normalizeVendorItemKey(line.rawDescription);
            if (line.rememberAlias && resolvedVendorId && rawKey) {
              await tx.vendorItemMapping.upsert({
                where: {
                  vendorId_vendorItemKey: {
                    vendorId: resolvedVendorId,
                    vendorItemKey: rawKey,
                  },
                },
                update: {
                  itemId: item.id,
                  vendorItemSample: line.rawDescription.slice(0, 180),
                  defaultPackSizeKg: line.packSizeKg ?? null,
                  defaultMfdBrand: d.companyName || null,
                  lastRate: safeRate,
                },
                create: {
                  vendorId: resolvedVendorId,
                  vendorItemKey: rawKey,
                  vendorItemSample: line.rawDescription.slice(0, 180),
                  itemId: item.id,
                  defaultPackSizeKg: line.packSizeKg ?? null,
                  defaultMfdBrand: d.companyName || null,
                  lastRate: safeRate,
                },
              });
            }

            // Sync PurchaseOrderReceipt if linked to open PO line item
            if (d.linkedPoId && line.poItemId && totalLineKg > 0) {
              const poLine = await tx.purchaseOrderItem.findUnique({ where: { id: line.poItemId } });
              if (poLine && poLine.poId === d.linkedPoId) {
                const newRec = Number((Number(poLine.receivedQty) + totalLineKg).toFixed(3));
                const newPend = Math.max(0, Number((Number(poLine.orderedQty) - newRec).toFixed(3)));
                await tx.purchaseOrderItem.update({
                  where: { id: poLine.id },
                  data: { receivedQty: newRec, pendingQty: newPend },
                });
                await tx.purchaseOrderReceipt.create({
                  data: {
                    poId: d.linkedPoId,
                    poItemId: poLine.id,
                    stockUnitId: lastUnitId || null,
                    invoiceDetail: invClean || `AI-INWARD-${dateTag}`,
                    qtyReceived: totalLineKg,
                    qtyPendingAfter: newPend,
                    receivedDate: entryDate,
                    remark: d.remarks || null,
                    receivedById: request.user.userId,
                  },
                });
                touchedPoLines.add(poLine.id);
              }
            }
          }

          if (d.linkedPoId && touchedPoLines.size > 0) {
            const remainingLines = await tx.purchaseOrderItem.findMany({ where: { poId: d.linkedPoId } });
            const allDone = remainingLines.every((li) => Number(li.pendingQty) <= 0.001);
            await tx.purchaseOrder.update({
              where: { id: d.linkedPoId },
              data: { status: allDone ? 'COMPLETED' : 'PARTIAL_RECEIVED' },
            });
          }

          if (d.usageLogId && inwardDocId) {
            await tx.aiExtractionLog.updateMany({
              where: { id: d.usageLogId },
              data: { vendorInwardDocumentId: inwardDocId },
            });
          }

          return {
            inwardDocumentId: inwardDocId,
            createdVendor,
            unitsCount: createdUnits.length,
            totalNetKg: Number(
              createdUnits.reduce((s, u) => s + Number(u.initialNetKg), 0).toFixed(3)
            ),
            units: createdUnits,
          };
        });

        await recordAuditLog(prisma, {
          userId: request.user.userId,
          action: 'AI_VENDOR_INWARD_CREATE',
          entityType: 'VENDOR_INWARD_DOCUMENT',
          entityId: result.inwardDocumentId || result.units[0]?.id || 'BATCH',
          after: {
            invoiceNumber: invClean || null,
            unitsCount: result.unitsCount,
            totalNetKg: result.totalNetKg,
            createdVendor: result.createdVendor?.partyCode || null,
            linkedPoId: d.linkedPoId || null,
          },
        });

        return reply.status(201).send(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to save AI vendor inward';
        if (msg.startsWith('DUPLICATE_BILL:')) {
          return reply.status(409).send({
            error: `Invoice "${msg.replace('DUPLICATE_BILL:', '')}" already recorded for this Vendor. Tick the duplicate acknowledgement box if you intend to log an additional batch.`,
          });
        }
        return reply.status(400).send({ error: msg });
      }
    }
  );

  // 3. List Stored AI Vendor Inward Bills
  app.get(
    '/api/v1/inventory/ai-inward/docs',
    { preHandler: [app.authenticate, requirePermission('INVENTORY_READ'), requireModule('STORE')] },
    async (_request, reply) => {
      const docs = await prisma.vendorInwardDocument.findMany({
        select: {
          id: true,
          invoiceNumber: true,
          invoiceDate: true,
          inwardDate: true,
          vendorNameRaw: true,
          vendorGstin: true,
          manufacturerName: true,
          vehicleNo: true,
          grandTotal: true,
          fileName: true,
          mimeType: true,
          sizeBytes: true,
          pageCount: true,
          aiMode: true,
          aiConfidence: true,
          createdAt: true,
          vendor: { select: { id: true, partyCode: true, name: true } },
          uploadedBy: { select: { id: true, name: true } },
          _count: { select: { stockUnits: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      return replyWithRateMask(reply, _request.user, { docs });
    }
  );

  // 4. Serve stored Vendor Invoice PDF / JPEG securely from PostgreSQL
  app.get(
    '/api/v1/inventory/ai-inward/docs/:id/file',
    { preHandler: [app.authenticate, requirePermission('INVENTORY_READ'), requireModule('STORE')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const doc = await prisma.vendorInwardDocument.findUnique({
        where: { id },
        select: { fileName: true, mimeType: true, fileData: true },
      });
      if (!doc) return reply.status(404).send({ error: 'Vendor bill file not found' });
      applySafeFileHeaders(reply, doc.fileName, doc.mimeType, true);
      return reply.send(Buffer.from(doc.fileData));
    }
  );
}
