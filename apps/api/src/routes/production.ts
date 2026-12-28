import type { FastifyInstance } from 'fastify';
import { createProductionJobSchema, type DepartmentCode } from '@jps/shared';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';
import { notifyManagersStockUpdate } from '../lib/notifications.js';
import { requirePermission } from '../plugins/auth.js';

const JOB_DEPT_MAP: Record<string, DepartmentCode> = {
  EXTRUSION_TAPES: 'EXTRUSION_LOOMS',
  LOOM_FABRIC: 'EXTRUSION_LOOMS',
  LAMINATION: 'LAMINATION_PRINTING',
  FILM_LAMINATION: 'LAMINATION_PRINTING',
  PAPER_LAMINATION: 'LAMINATION_PRINTING',
  PARTY_KP_LAMINATION: 'LAMINATION_PRINTING',
  LAMINATION_ON_KP: 'LAMINATION_PRINTING',
  ROTO_PRINTING: 'LAMINATION_PRINTING',
  METAL_LAMINATION: 'LAMINATION_PRINTING',
};

export async function productionRoutes(app: FastifyInstance) {
  // 1. Production & Wastage Analytics
  app.get(
    '/api/v1/production/analytics',
    { preHandler: [app.authenticate, requirePermission('PRODUCTION_READ')] },
    async (_request, reply) => {
      const [totals, byType, wastageByType] = await Promise.all([
        prisma.productionJob.aggregate({
          _sum: { totalInputKg: true, totalOutputKg: true, totalWastageKg: true },
          _avg: { yieldPercent: true, wastagePercent: true },
          _count: { _all: true },
        }),
        prisma.$queryRaw<
          Array<{
            job_type: string;
            job_count: bigint;
            output_kg: string;
            wastage_kg: string;
            avg_yield: string;
          }>
        >`
          SELECT
            job_type::text,
            COUNT(*) AS job_count,
            COALESCE(SUM(total_output_kg), 0)::text AS output_kg,
            COALESCE(SUM(total_wastage_kg), 0)::text AS wastage_kg,
            COALESCE(AVG(yield_percent), 0)::text AS avg_yield
          FROM production_jobs
          GROUP BY job_type
          ORDER BY output_kg DESC
        `,
        prisma.$queryRaw<
          Array<{
            wastage_type: string;
            total_kg: string;
            reprocessable_kg: string;
          }>
        >`
          SELECT
            wastage_type,
            COALESCE(SUM(kg), 0)::text AS total_kg,
            COALESCE(SUM(CASE WHEN reprocessable THEN kg ELSE 0 END), 0)::text AS reprocessable_kg
          FROM production_wastages
          GROUP BY wastage_type
          ORDER BY total_kg DESC
        `,
      ]);

      return reply.send({
        summary: {
          jobCount: totals._count._all,
          totalInputKg: Number(totals._sum.totalInputKg ?? 0),
          totalOutputKg: Number(totals._sum.totalOutputKg ?? 0),
          totalWastageKg: Number(totals._sum.totalWastageKg ?? 0),
          avgYieldPercent: Number(Number(totals._avg.yieldPercent ?? 0).toFixed(2)),
          avgWastagePercent: Number(Number(totals._avg.wastagePercent ?? 0).toFixed(2)),
        },
        byJobType: byType.map((b) => ({
          jobType: b.job_type,
          jobCount: Number(b.job_count),
          outputKg: Number(b.output_kg),
          wastageKg: Number(b.wastage_kg),
          avgYield: Number(Number(b.avg_yield).toFixed(2)),
        })),
        wastageByType: wastageByType.map((w) => ({
          wastageType: w.wastage_type,
          totalKg: Number(w.total_kg),
          reprocessableKg: Number(w.reprocessable_kg),
        })),
      });
    }
  );

  // 2. List Production Jobs (including Party KP Jobwork)
  app.get(
    '/api/v1/production/jobs',
    { preHandler: [app.authenticate, requirePermission('PRODUCTION_READ')] },
    async (request, reply) => {
      const { jobType, status, partyKpOnly, q, limit } = request.query as {
        jobType?: string;
        status?: 'COMPLETED' | 'VERIFIED';
        partyKpOnly?: string;
        q?: string;
        limit?: string;
      };
      const take = Math.min(Number(limit ?? 100) || 100, 1000);
      const search = q?.trim();

      const jobs = await prisma.productionJob.findMany({
        where: {
          ...(partyKpOnly === 'true'
            ? { jobType: { in: ['PARTY_KP_LAMINATION', 'LAMINATION_ON_KP'] } }
            : jobType && jobType !== 'ALL'
              ? { jobType: jobType as never }
              : {}),
          ...(status ? { status } : {}),
          ...(search
            ? {
                OR: [
                  { jobCode: { contains: search, mode: 'insensitive' } },
                  { jobName: { contains: search, mode: 'insensitive' } },
                  { machineNo: { contains: search, mode: 'insensitive' } },
                  { party: { name: { contains: search, mode: 'insensitive' } } },
                ],
              }
            : {}),
        },
        include: {
          party: { select: { id: true, name: true, partyCode: true } },
          createdBy: { select: { empCode: true, name: true, avatarUrl: true } },
          verifiedBy: { select: { empCode: true, name: true, avatarUrl: true } },
          inputs: {
            include: {
              item: { select: { skuCode: true, displayName: true } },
              stockUnit: { select: { rollNo: true } },
            },
          },
          outputs: {
            include: {
              item: { select: { skuCode: true, displayName: true } },
              stockUnit: { select: { rollNo: true, status: true } },
            },
          },
          wastages: true,
        },
        orderBy: [{ jobDate: 'desc' }, { createdAt: 'desc' }],
        take,
      });

      return reply.send({ jobs });
    }
  );

  // 3. Wastage & Reprocess Register
  app.get(
    '/api/v1/production/wastages',
    { preHandler: [app.authenticate, requirePermission('PRODUCTION_READ')] },
    async (_request, reply) => {
      const wastages = await prisma.productionWastage.findMany({
        include: {
          job: {
            select: {
              jobCode: true,
              jobType: true,
              jobDate: true,
              jobName: true,
              machineNo: true,
              party: { select: { name: true } },
            },
          },
          item: { select: { skuCode: true, displayName: true } },
          stockUnit: { select: { rollNo: true, remainingNetKg: true } },
        },
        orderBy: { job: { jobDate: 'desc' } },
        take: 150,
      });
      return reply.send({ wastages });
    }
  );

  // 4. Create Production / Lamination / Party KP Job (Atomic Consume + Produce + Wastage)
  app.post(
    '/api/v1/production/jobs',
    { preHandler: [app.authenticate, requirePermission('PRODUCTION_CREATE')] },
    async (request, reply) => {
      const parsed = createProductionJobSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;

      for (const out of d.outputs) {
        if (out.grossKg <= out.coreKg) {
          return reply.status(400).send({ error: 'Output Gross Kg must be greater than Core Kg' });
        }
      }

      const jobDate = d.jobDate ? new Date(d.jobDate) : new Date();
      const dateTag = jobDate.toISOString().slice(0, 10).replace(/-/g, '');
      const jobCode =
        d.jobCode?.trim().toUpperCase() ||
        `JOB-${dateTag}-${Math.floor(1000 + Math.random() * 9000)}`;

      const existingJob = await prisma.productionJob.findUnique({ where: { jobCode } });
      if (existingJob) {
        return reply.status(409).send({ error: `Job Code already exists: ${jobCode}` });
      }

      const deptCode = JOB_DEPT_MAP[d.jobType] ?? 'LAMINATION_PRINTING';

      const txResult = await prisma.$transaction(async (tx) => {
        let totalInputKg = 0;
        const consumedRecords: Array<{
          stockUnitId: string;
          itemId: string;
          consumeKg: number;
          consumeMtr: number;
          consumeNos: number;
        }> = [];

        // Step A: Lock all input StockUnits in deterministic sorted ID order (prevents 40P01 deadlocks)
        const sortedInputs = [...d.inputs].sort((a, b) => a.stockUnitId.localeCompare(b.stockUnitId));
        for (const inp of sortedInputs) {
          const locked = await tx.$queryRaw<
            Array<{
              id: string;
              roll_no: string;
              item_id: string;
              remaining_net_kg: string;
              remaining_mtr: string;
              remaining_nos: number;
              status: string;
            }>
          >`
            SELECT id, roll_no, item_id, remaining_net_kg::text, remaining_mtr::text, remaining_nos, status::text
            FROM stock_units
            WHERE id = ${inp.stockUnitId}
            FOR UPDATE
          `;

          if (locked.length === 0) {
            return { errorStatus: 404, errorMsg: `Input roll not found (${inp.stockUnitId})` };
          }
          const u = locked[0];
          if (u.status === 'CONSUMED' || u.status === 'REJECTED') {
            return { errorStatus: 409, errorMsg: `Input roll ${u.roll_no} is already ${u.status}` };
          }

          const remKg = Number(u.remaining_net_kg);
          if (inp.consumeKg > remKg + 0.0001) {
            return {
              errorStatus: 409,
              errorMsg: `Insufficient stock on ${u.roll_no}: available ${remKg} kg, requested ${inp.consumeKg} kg`,
            };
          }

          const newRemKg = Math.max(0, Number((remKg - inp.consumeKg).toFixed(3)));
          const newRemMtr = Math.max(0, Number((Number(u.remaining_mtr) - inp.consumeMtr).toFixed(2)));
          const newRemNos = Math.max(0, Number(u.remaining_nos) - inp.consumeNos);
          const newStatus = newRemKg <= 0.0001 ? 'CONSUMED' : 'PARTIAL';

          await tx.stockUnit.update({
            where: { id: u.id },
            data: {
              remainingNetKg: newRemKg,
              remainingMtr: newRemMtr,
              remainingNos: newRemNos,
              balanceRoll: newStatus !== 'CONSUMED',
              status: newStatus,
            },
          });

          const itemAgg = await tx.stockUnit.aggregate({
            where: { itemId: u.item_id, status: { in: ['IN_STOCK', 'PARTIAL'] } },
            _sum: { remainingNetKg: true, remainingMtr: true, remainingNos: true },
          });

          await tx.stockLedger.create({
            data: {
              movementType: 'PRODUCTION_CONSUME',
              entryDate: jobDate,
              itemId: u.item_id,
              stockUnitId: u.id,
              departmentCode: deptCode,
              jobName: d.jobName,
              usedIn: jobCode,
              deltaNetKg: -inp.consumeKg,
              closingNetKg: Number(itemAgg._sum.remainingNetKg ?? 0),
              deltaMtr: -inp.consumeMtr,
              closingMtr: Number(itemAgg._sum.remainingMtr ?? 0),
              deltaNos: -inp.consumeNos,
              closingNos: Number(itemAgg._sum.remainingNos ?? 0),
              balanceRoll: newStatus !== 'CONSUMED',
              remarks: `Consumed in ${d.jobType} (${jobCode})`,
              createdById: request.user.userId,
            },
          });

          totalInputKg += inp.consumeKg;
          consumedRecords.push({
            stockUnitId: u.id,
            itemId: u.item_id,
            consumeKg: inp.consumeKg,
            consumeMtr: inp.consumeMtr,
            consumeNos: inp.consumeNos,
          });
        }

        // Step B: Create Output WIP/FG StockUnits
        let totalOutputKg = 0;
        const outputRecords: Array<{
          stockUnitId: string;
          itemId: string;
          grossKg: number;
          coreKg: number;
          netKg: number;
          mtr: number;
          nosCount: number;
        }> = [];

        for (let idx = 0; idx < d.outputs.length; idx++) {
          const out = d.outputs[idx];
          const item = await tx.item.findUnique({ where: { id: out.itemId } });
          if (!item) {
            return { errorStatus: 404, errorMsg: `Output item not found (${out.itemId})` };
          }

          const netKg = Number((out.grossKg - out.coreKg).toFixed(3));
          const rollNo =
            out.rollNo?.trim().toUpperCase() ||
            `PR-${dateTag}-${Math.floor(1000 + Math.random() * 9000)}-${idx + 1}`;

          const outUnit = await tx.stockUnit.create({
            data: {
              rollNo,
              itemId: out.itemId,
              vendorId: d.partyId ?? null,
              companyName: `PROD: ${d.machineNo || d.jobType}`,
              challanNo: jobCode,
              inwardDate: jobDate,
              grossKg: out.grossKg,
              coreKg: out.coreKg,
              initialNetKg: netKg,
              remainingNetKg: netKg,
              initialMtr: out.mtr,
              remainingMtr: out.mtr,
              initialNos: out.nosCount,
              remainingNos: out.nosCount,
              status: 'IN_STOCK',
              isOpening: false,
            },
          });

          const itemAgg = await tx.stockUnit.aggregate({
            where: { itemId: out.itemId, status: { in: ['IN_STOCK', 'PARTIAL'] } },
            _sum: { remainingNetKg: true, remainingMtr: true, remainingNos: true },
          });

          await tx.stockLedger.create({
            data: {
              movementType: 'PRODUCTION_OUTPUT',
              entryDate: jobDate,
              itemId: out.itemId,
              stockUnitId: outUnit.id,
              vendorId: d.partyId ?? null,
              departmentCode: deptCode,
              jobName: d.jobName,
              usedIn: jobCode,
              grossKg: out.grossKg,
              coreKg: out.coreKg,
              deltaNetKg: netKg,
              closingNetKg: Number(itemAgg._sum.remainingNetKg ?? netKg),
              deltaMtr: out.mtr,
              closingMtr: Number(itemAgg._sum.remainingMtr ?? out.mtr),
              deltaNos: out.nosCount,
              closingNos: Number(itemAgg._sum.remainingNos ?? out.nosCount),
              remarks: `Produced in ${d.jobType} (${jobCode})`,
              createdById: request.user.userId,
            },
          });

          totalOutputKg += netKg;
          outputRecords.push({
            stockUnitId: outUnit.id,
            itemId: out.itemId,
            grossKg: out.grossKg,
            coreKg: out.coreKg,
            netKg,
            mtr: out.mtr,
            nosCount: out.nosCount,
          });
        }

        // Step C: Log Wastage & optionally create Wastage StockUnit
        let totalWastageKg = 0;
        const wastageRecords: Array<{
          wastageType: string;
          itemId: string | null;
          stockUnitId: string | null;
          kg: number;
          reprocessable: boolean;
          remarks: string | null;
        }> = [];

        const defaultWasteItems = await tx.item.findMany({
          where: { category: { code: 'WASTAGE' }, isActive: true },
        });

        for (let idx = 0; idx < d.wastages.length; idx++) {
          const w = d.wastages[idx];
          let targetItemId = w.wastageItemId ?? null;
          if (!targetItemId) {
            const matched = defaultWasteItems.find((wi) => {
              const wt = ((wi.attributes ?? {}) as Record<string, unknown>).wastageType;
              return wt === w.wastageType;
            });
            targetItemId = matched?.id ?? defaultWasteItems[0]?.id ?? null;
          }

          let wasteUnitId: string | null = null;
          if (targetItemId) {
            const wasteUnit = await tx.stockUnit.create({
              data: {
                rollNo: `WST-${dateTag}-${Math.floor(1000 + Math.random() * 9000)}-${idx + 1}`,
                itemId: targetItemId,
                companyName: w.reprocessable ? 'REPROCESSABLE SCRAP' : 'SCRAP',
                challanNo: jobCode,
                inwardDate: jobDate,
                grossKg: w.kg,
                coreKg: 0,
                initialNetKg: w.kg,
                remainingNetKg: w.kg,
                initialNos: 1,
                remainingNos: 1,
                status: 'IN_STOCK',
              },
            });
            wasteUnitId = wasteUnit.id;

            const itemAgg = await tx.stockUnit.aggregate({
              where: { itemId: targetItemId, status: { in: ['IN_STOCK', 'PARTIAL'] } },
              _sum: { remainingNetKg: true, remainingMtr: true, remainingNos: true },
            });

            await tx.stockLedger.create({
              data: {
                movementType: 'WASTAGE',
                entryDate: jobDate,
                itemId: targetItemId,
                stockUnitId: wasteUnit.id,
                departmentCode: deptCode,
                jobName: d.jobName,
                usedIn: jobCode,
                grossKg: w.kg,
                deltaNetKg: w.kg,
                closingNetKg: Number(itemAgg._sum.remainingNetKg ?? w.kg),
                remarks: `${w.wastageType}${w.reprocessable ? ' (Reprocessable)' : ''}`,
                createdById: request.user.userId,
              },
            });
          }

          totalWastageKg += w.kg;
          wastageRecords.push({
            wastageType: w.wastageType,
            itemId: targetItemId,
            stockUnitId: wasteUnitId,
            kg: w.kg,
            reprocessable: w.reprocessable,
            remarks: w.remarks ?? null,
          });
        }

        const safeIn = Number(totalInputKg.toFixed(3));
        const safeOut = Number(totalOutputKg.toFixed(3));
        const safeWaste = Number(totalWastageKg.toFixed(3));
        const yieldPercent = safeIn > 0 ? Number(((safeOut / safeIn) * 100).toFixed(2)) : 0;
        const wastagePercent = safeIn > 0 ? Number(((safeWaste / safeIn) * 100).toFixed(2)) : 0;

        const job = await tx.productionJob.create({
          data: {
            jobCode,
            jobType: d.jobType,
            jobDate,
            shift: d.shift,
            machineNo: d.machineNo || null,
            jobName: d.jobName,
            partyId: d.partyId ?? null,
            status: 'COMPLETED',
            totalInputKg: safeIn,
            totalOutputKg: safeOut,
            totalWastageKg: safeWaste,
            yieldPercent,
            wastagePercent,
            remarks: d.remarks ?? null,
            createdById: request.user.userId,
            inputs: { create: consumedRecords },
            outputs: { create: outputRecords },
            wastages: { create: wastageRecords },
          },
          include: {
            party: { select: { name: true } },
            inputs: { include: { stockUnit: { select: { rollNo: true } }, item: { select: { displayName: true } } } },
            outputs: { include: { stockUnit: { select: { rollNo: true } }, item: { select: { displayName: true } } } },
            wastages: true,
          },
        });

        return { job };
      });

      if ('errorStatus' in txResult) {
        return reply.status(txResult.errorStatus as number).send({ error: txResult.errorMsg });
      }

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'PRODUCTION_JOB_CREATE',
        entityType: 'PRODUCTION_JOB',
        entityId: txResult.job.id,
        after: {
          jobCode: txResult.job.jobCode,
          jobType: txResult.job.jobType,
          inputKg: Number(txResult.job.totalInputKg),
          outputKg: Number(txResult.job.totalOutputKg),
          wastageKg: Number(txResult.job.totalWastageKg),
          yieldPercent: Number(txResult.job.yieldPercent),
        },
      });

      await notifyManagersStockUpdate({
        kind: 'PRODUCTION',
        entityId: txResult.job.id,
        refCode: txResult.job.jobCode,
        title: `Production Completed & Stock Updated (${txResult.job.jobCode})`,
        message: `${txResult.job.jobName} (${txResult.job.jobType.replace(/_/g, ' ')}) consumed ${Number(
          txResult.job.totalInputKg
        )} kg and added ${Number(txResult.job.totalOutputKg)} kg (${txResult.job.outputs.length} roll/lot, Yield ${Number(
          txResult.job.yieldPercent
        )}%) to inventory.`,
        actorUserId: request.user.userId,
      });

      return reply.status(201).send({ job: txResult.job });
    }
  );

  // 5. Verify Production Job (Tier 1 / Tier 2 only)
  app.post(
    '/api/v1/production/jobs/:id/verify',
    { preHandler: [app.authenticate, requirePermission('PRODUCTION_VERIFY')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const existing = await prisma.productionJob.findUnique({ where: { id } });
      if (!existing) return reply.status(404).send({ error: 'Production job not found' });

      const updated = await prisma.productionJob.update({
        where: { id },
        data: {
          status: 'VERIFIED',
          verifiedById: request.user.userId,
          verifiedAt: new Date(),
        },
      });

      return reply.send({ job: updated });
    }
  );
}
