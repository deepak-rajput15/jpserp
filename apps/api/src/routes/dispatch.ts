import type { FastifyInstance } from 'fastify';
import { Prisma } from '@prisma/client';
import {
  canUserViewRates,
  createBagConversionSchema,
  createDispatchChallanSchema,
  updateLinerBufferSchema,
} from '@jps/shared';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';
import { notifyManagersStockUpdate } from '../lib/notifications.js';
import { replyWithRateMask, requirePermission } from '../plugins/auth.js';

const FG_BAG_CODES = ['UNLAM_BAGS', 'LAM_BAGS', 'FILM_BAGS', 'KP_LAM_BAGS'];

export async function dispatchRoutes(app: FastifyInstance) {
  // 1. Finishing & Dispatch Dashboard Summary + Active FG Bag Lots
  app.get(
    '/api/v1/dispatch/summary',
    { preHandler: [app.authenticate, requirePermission('BAG_READ')] },
    async (_request, reply) => {
      const [fgBagUnits, runCount, challanAgg] = await Promise.all([
        prisma.stockUnit.findMany({
          where: {
            status: { in: ['IN_STOCK', 'PARTIAL'] },
            item: { category: { code: { in: FG_BAG_CODES } } },
          },
          include: {
            item: {
              select: {
                id: true,
                skuCode: true,
                displayName: true,
                attributes: true,
                category: { select: { code: true, name: true } },
              },
            },
            vendor: { select: { id: true, name: true, partyCode: true } },
          },
          orderBy: [{ inwardDate: 'desc' }, { createdAt: 'desc' }],
          take: 1000,
        }),
        prisma.bagConversionRun.count(),
        prisma.dispatchChallan.aggregate({
          _sum: { totalPcs: true, totalBales: true, totalNetKg: true },
          _count: { _all: true },
        }),
      ]);

      const totalAvailablePcs = fgBagUnits.reduce((s, u) => s + Number(u.remainingNos), 0);
      const totalAvailableKg = Number(
        fgBagUnits.reduce((s, u) => s + Number(u.remainingNetKg), 0).toFixed(3)
      );

      return reply.send({
        summary: {
          availableLots: fgBagUnits.length,
          availableBagPcs: totalAvailablePcs,
          availableNetKg: totalAvailableKg,
          conversionRuns: runCount,
          dispatchCount: challanAgg._count._all,
          dispatchedPcs: challanAgg._sum.totalPcs ?? 0,
          dispatchedBales: challanAgg._sum.totalBales ?? 0,
          dispatchedNetKg: Number(Number(challanAgg._sum.totalNetKg ?? 0).toFixed(3)),
        },
        fgBagUnits,
      });
    }
  );

  // 2. List Bag Cutting, Stitching & Bale Packing Runs
  app.get(
    '/api/v1/dispatch/runs',
    { preHandler: [app.authenticate, requirePermission('BAG_READ')] },
    async (request, reply) => {
      const { stage, limit } = request.query as { stage?: string; limit?: string };
      const take = Math.min(Number(limit ?? 200) || 200, 1000);

      const runs = await prisma.bagConversionRun.findMany({
        where: {
          ...(stage && stage !== 'ALL' ? { stage: stage as never } : {}),
        },
        include: {
          party: { select: { id: true, name: true, partyCode: true } },
          fgItem: {
            select: {
              id: true,
              skuCode: true,
              displayName: true,
              category: { select: { code: true, name: true } },
            },
          },
          fgStockUnit: { select: { id: true, rollNo: true, remainingNos: true, remainingNetKg: true, status: true } },
          createdBy: { select: { empCode: true, name: true } },
          inputs: {
            include: {
              stockUnit: {
                select: {
                  rollNo: true,
                  item: { select: { displayName: true, category: { select: { name: true } } } },
                },
              },
            },
          },
        },
        orderBy: [{ runDate: 'desc' }, { createdAt: 'desc' }],
        take,
      });

      return reply.send({ runs });
    }
  );

  // 3. Log Cutting / Stitching / Pouch / Bale Packing Conversion Run
  app.post(
    '/api/v1/dispatch/runs',
    { preHandler: [app.authenticate, requirePermission('BAG_CONVERT')] },
    async (request, reply) => {
      const parsed = createBagConversionSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;
      if (d.outputGrossKg <= d.outputTareKg) {
        return reply.status(400).send({ error: 'Output Gross Kg must be greater than Tare Kg' });
      }

      const fgItem = await prisma.item.findUnique({
        where: { id: d.fgItemId },
        include: { category: true },
      });
      if (!fgItem || !fgItem.isActive) {
        return reply.status(404).send({ error: 'Finished Bag item not found or inactive' });
      }

      const runDate = d.runDate ? new Date(d.runDate) : new Date();
      const tag = runDate.toISOString().slice(2, 7).replace('-', '');
      const runCode = `BG-${tag}-${Math.floor(1000 + Math.random() * 9000)}`;
      const baleNo = d.baleNo?.trim().toUpperCase() || `BL-${tag}-${Math.floor(1000 + Math.random() * 9000)}`;

      const existingUnit = await prisma.stockUnit.findUnique({ where: { rollNo: baleNo } });
      if (existingUnit) {
        return reply.status(409).send({ error: `Lot / Bale No already exists: ${baleNo}` });
      }

      const outputNetKg = Number((d.outputGrossKg - d.outputTareKg).toFixed(3));
      const avgBagWeightGms = Number(((outputNetKg * 1000) / d.outputBagPcs).toFixed(2));
      const totalConsumeKg = Number(
        d.inputs.reduce((s, r) => s + r.consumeKg, 0).toFixed(3)
      );

      const inputIds = d.inputs.map((i) => i.stockUnitId);
      if (new Set(inputIds).size !== inputIds.length) {
        return reply.status(400).send({ error: 'Duplicate roll selected in conversion inputs.' });
      }

      const txResult = await prisma.$transaction(async (tx) => {
        const sortedInputIds = [...inputIds].sort();
        const lockedInputs = await tx.$queryRaw<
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
          WHERE id IN (${Prisma.join(sortedInputIds)})
          ORDER BY id ASC
          FOR UPDATE
        `;
        const inputMap = new Map(lockedInputs.map((r) => [r.id, r]));

        for (const inp of d.inputs) {
          const unit = inputMap.get(inp.stockUnitId);
          if (!unit) return { errorStatus: 404, errorMsg: 'Input roll/lot not found' };
          if (unit.status === 'CONSUMED' || unit.status === 'REJECTED') {
            return { errorStatus: 409, errorMsg: `Input roll ${unit.roll_no} is already ${unit.status}` };
          }
          const avail = Number(unit.remaining_net_kg);
          if (avail < inp.consumeKg) {
            return {
              errorStatus: 409,
              errorMsg: `Insufficient stock in ${unit.roll_no}: available ${avail} kg`,
            };
          }
          const remKg = Number((avail - inp.consumeKg).toFixed(3));
          const remMtr = Math.max(0, Number((Number(unit.remaining_mtr) - inp.consumeMtr).toFixed(2)));
          const remNos = Math.max(0, Number(unit.remaining_nos) - inp.consumeNos);

          await tx.stockUnit.update({
            where: { id: unit.id },
            data: {
              remainingNetKg: remKg,
              remainingMtr: remMtr,
              remainingNos: remNos,
              status: remKg <= 0.05 ? 'CONSUMED' : 'PARTIAL',
            },
          });

          await tx.stockLedger.create({
            data: {
              movementType: 'PRODUCTION_CONSUME',
              entryDate: runDate,
              itemId: unit.item_id,
              stockUnitId: unit.id,
              departmentCode: d.stage === 'CUTTING' || d.stage === 'STITCHING_LINER' ? 'CUTTING_STITCHING' : 'DISPATCH',
              jobName: d.jobName,
              usedIn: runCode,
              deltaNetKg: -inp.consumeKg,
              closingNetKg: remKg,
              deltaMtr: -inp.consumeMtr,
              closingMtr: remMtr,
              deltaNos: -inp.consumeNos,
              closingNos: remNos,
              remarks: `Consumed in ${d.stage} (${runCode})`,
              createdById: request.user.userId,
            },
          });
        }

        const fgUnit = await tx.stockUnit.create({
          data: {
            rollNo: baleNo,
            itemId: fgItem.id,
            vendorId: d.partyId || null,
            companyName: `BALES:${d.outputBales}`,
            challanNo: runCode,
            inwardDate: runDate,
            grossKg: d.outputGrossKg,
            coreKg: d.outputTareKg,
            initialNetKg: outputNetKg,
            remainingNetKg: outputNetKg,
            initialMtr: 0,
            remainingMtr: 0,
            initialNos: d.outputBagPcs,
            remainingNos: d.outputBagPcs,
            mtrMode: 'MANUAL',
            balanceRoll: true,
            status: 'IN_STOCK',
            isOpening: false,
          },
        });

        const fgTotalsAgg = await tx.stockUnit.aggregate({
          where: { itemId: fgItem.id, status: { in: ['IN_STOCK', 'PARTIAL'] } },
          _sum: { remainingNetKg: true, remainingNos: true },
        });
        const fgClosingKg = Number(fgTotalsAgg._sum.remainingNetKg ?? outputNetKg);
        const fgClosingNos = Number(fgTotalsAgg._sum.remainingNos ?? d.outputBagPcs);

        await tx.stockLedger.create({
          data: {
            movementType: 'PRODUCTION_OUTPUT',
            entryDate: runDate,
            itemId: fgItem.id,
            stockUnitId: fgUnit.id,
            vendorId: d.partyId || null,
            departmentCode: 'CUTTING_STITCHING',
            jobName: d.jobName,
            usedIn: `${d.outputBales} Bales / ${d.outputBagPcs} PCS`,
            grossKg: d.outputGrossKg,
            coreKg: d.outputTareKg,
            deltaNetKg: outputNetKg,
            closingNetKg: fgClosingKg,
            deltaNos: d.outputBagPcs,
            closingNos: fgClosingNos,
            remarks: `Bag conversion output (${d.stage})`,
            createdById: request.user.userId,
          },
        });

        if (d.wastageKg > 0) {
          await tx.stockLedger.create({
            data: {
              movementType: 'WASTAGE',
              entryDate: runDate,
              itemId: fgItem.id,
              departmentCode: 'CUTTING_STITCHING',
              jobName: d.jobName,
              usedIn: runCode,
              deltaNetKg: -d.wastageKg,
              closingNetKg: fgClosingKg,
              remarks: d.wastageType || 'Cutting / Trim Scrap',
              createdById: request.user.userId,
            },
          });
        }

        const createdRun = await tx.bagConversionRun.create({
          data: {
            runCode,
            runDate,
            stage: d.stage,
            shift: d.shift,
            machineNo: d.machineNo || null,
            jobName: d.jobName,
            partyId: d.partyId || null,
            fgItemId: fgItem.id,
            fgStockUnitId: fgUnit.id,
            totalConsumeKg,
            outputBagPcs: d.outputBagPcs,
            outputBales: d.outputBales,
            outputGrossKg: d.outputGrossKg,
            outputTareKg: d.outputTareKg,
            outputNetKg,
            avgBagWeightGms,
            wastageKg: d.wastageKg,
            wastageType: d.wastageType || null,
            remarks: d.remarks || null,
            createdById: request.user.userId,
            inputs: {
              create: d.inputs.map((inp) => ({
                stockUnitId: inp.stockUnitId,
                consumeKg: inp.consumeKg,
                consumeMtr: inp.consumeMtr,
                consumeNos: inp.consumeNos,
              })),
            },
          },
          include: {
            fgItem: true,
            fgStockUnit: true,
            party: true,
          },
        });

        return { run: createdRun };
      });

      if ('errorStatus' in txResult) {
        return reply.status(txResult.errorStatus as number).send({ error: txResult.errorMsg });
      }

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'BAG_CONVERSION_RUN',
        entityType: 'BAG_CONVERSION_RUN',
        entityId: txResult.run.id,
        after: { runCode, pcs: d.outputBagPcs, netKg: outputNetKg, baleNo },
      });

      await notifyManagersStockUpdate({
        kind: 'BAG',
        entityId: txResult.run.id,
        refCode: runCode,
        title: `Finished Bag Stock Updated (${runCode})`,
        message: `${d.jobName} (${d.stage.replace(/_/g, ' ')}) packed ${d.outputBagPcs.toLocaleString()} bags (${
          d.outputBales
        } bales, ${outputNetKg} kg net) into ${baleNo}.`,
        actorUserId: request.user.userId,
      });

      return reply.status(201).send(txResult);
    }
  );

  // 4. List Dispatch Challans
  app.get(
    '/api/v1/dispatch/challans',
    { preHandler: [app.authenticate, requirePermission('BAG_READ')] },
    async (request, reply) => {
      const { q, limit } = request.query as { q?: string; limit?: string };
      const take = Math.min(Number(limit ?? 200) || 200, 1000);
      const search = q?.trim();

      const challans = await prisma.dispatchChallan.findMany({
        where: search
          ? {
              OR: [
                { challanNumber: { contains: search, mode: 'insensitive' } },
                { customerName: { contains: search, mode: 'insensitive' } },
                { vehicleNo: { contains: search, mode: 'insensitive' } },
                { transporterName: { contains: search, mode: 'insensitive' } },
              ],
            }
          : undefined,
        include: {
          customer: {
            select: {
              id: true,
              partyCode: true,
              name: true,
              email: true,
              gstin: true,
              address: true,
              city: true,
              state: true,
              pincode: true,
              contacts: { select: { name: true, phone: true } },
            },
          },
          dispatchedBy: { select: { empCode: true, name: true } },
          items: {
            orderBy: { sNo: 'asc' },
            include: {
              item: {
                select: {
                  id: true,
                  skuCode: true,
                  displayName: true,
                  category: { select: { name: true } },
                },
              },
              stockUnit: { select: { rollNo: true } },
            },
          },
        },
        orderBy: [{ dispatchDate: 'desc' }, { createdAt: 'desc' }],
        take,
      });

      return replyWithRateMask(reply, request.user, { challans });
    }
  );

  // 5. Create Dispatch Challan (Deducts FG Bag StockUnits & Generates Challan)
  app.post(
    '/api/v1/dispatch/challans',
    { preHandler: [app.authenticate, requirePermission('DISPATCH_CREATE')] },
    async (request, reply) => {
      const parsed = createDispatchChallanSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;

      const customer = await prisma.party.findUnique({ where: { id: d.customerId } });
      if (!customer) {
        return reply.status(404).send({ error: 'Customer party not found' });
      }

      if (d.customerOrderId) {
        const linkedOrder = await prisma.customerOrder.findUnique({
          where: { id: d.customerOrderId },
          select: { id: true, customerId: true, status: true },
        });
        if (!linkedOrder) {
          return reply.status(404).send({ error: 'Linked Customer Order not found' });
        }
        if (linkedOrder.customerId !== customer.id) {
          return reply.status(400).send({ error: 'Linked Customer Order belongs to a different customer' });
        }
        if (linkedOrder.status === 'CANCELLED') {
          return reply.status(400).send({ error: 'Cannot dispatch against a cancelled Customer Order' });
        }
      }

      const dispatchDate = d.dispatchDate ? new Date(d.dispatchDate) : new Date();
      const tag = dispatchDate.toISOString().slice(2, 7).replace('-', '');
      const challanNumber =
        d.challanNumber?.trim().toUpperCase() || `DC-${tag}-${Math.floor(1000 + Math.random() * 9000)}`;

      const existing = await prisma.dispatchChallan.findUnique({ where: { challanNumber } });
      if (existing) {
        return reply.status(409).send({ error: `Challan Number already exists: ${challanNumber}` });
      }

      const allowRates = canUserViewRates(request.user);
      const customerAddress = [
        customer.address,
        customer.city,
        customer.state,
        customer.pincode ? `PIN ${customer.pincode}` : null,
      ]
        .filter(Boolean)
        .join(', ');

      const requestedUnitIds = d.items.map((l) => l.stockUnitId);
      if (new Set(requestedUnitIds).size !== requestedUnitIds.length) {
        return reply.status(400).send({ error: 'Duplicate Bag Lot / Bale selected in dispatch challan.' });
      }

      const txResult = await prisma.$transaction(async (tx) => {
        const sortedUnitIds = [...requestedUnitIds].sort();
        const lockedUnits = await tx.$queryRaw<
          Array<{
            id: string;
            roll_no: string;
            item_id: string;
            remaining_net_kg: string;
            remaining_nos: number;
            status: string;
          }>
        >`
          SELECT id, roll_no, item_id, remaining_net_kg::text, remaining_nos, status::text
          FROM stock_units
          WHERE id IN (${Prisma.join(sortedUnitIds)})
          ORDER BY id ASC
          FOR UPDATE
        `;
        const unitMap = new Map(lockedUnits.map((r) => [r.id, r]));

        const lineCreates: Array<{
          sNo: number;
          stockUnitId: string;
          itemId: string;
          qtyPcs: number;
          qtyBales: number;
          netKg: number;
          ratePerPc: number | null;
        }> = [];

        let totalPcs = 0;
        let totalBales = 0;
        let totalNetKg = 0;

        for (let idx = 0; idx < d.items.length; idx++) {
          const line = d.items[idx];
          const unit = unitMap.get(line.stockUnitId);
          if (!unit) {
            return { errorStatus: 404, errorMsg: `Bag Lot / Bale not found on line ${idx + 1}` };
          }
          if (unit.status === 'CONSUMED' || unit.status === 'REJECTED') {
            return {
              errorStatus: 409,
              errorMsg: `Bag Lot / Bale ${unit.roll_no} is already ${unit.status}`,
            };
          }
          if (Number(unit.remaining_nos) < line.qtyPcs) {
            return {
              errorStatus: 409,
              errorMsg: `Insufficient PCS in ${unit.roll_no}: available ${unit.remaining_nos} PCS`,
            };
          }
          if (Number(unit.remaining_net_kg) < line.netKg) {
            return {
              errorStatus: 409,
              errorMsg: `Insufficient Kg in ${unit.roll_no}: available ${Number(unit.remaining_net_kg)} kg`,
            };
          }

          const remNos = Number(unit.remaining_nos) - line.qtyPcs;
          const remKg = Number((Number(unit.remaining_net_kg) - line.netKg).toFixed(3));
          const isConsumed = remNos <= 0 || remKg <= 0.05;

          await tx.stockUnit.update({
            where: { id: unit.id },
            data: {
              remainingNos: remNos,
              remainingNetKg: Math.max(0, remKg),
              status: isConsumed ? 'CONSUMED' : 'PARTIAL',
            },
          });

          const itemAgg = await tx.stockUnit.aggregate({
            where: { itemId: unit.item_id, status: { in: ['IN_STOCK', 'PARTIAL'] } },
            _sum: { remainingNetKg: true, remainingNos: true },
          });
          await tx.stockLedger.create({
            data: {
              movementType: 'OUTWARD_ISSUE',
              entryDate: dispatchDate,
              itemId: unit.item_id,
              stockUnitId: unit.id,
              vendorId: customer.id,
              departmentCode: 'DISPATCH',
              jobName: customer.name,
              challanNo: challanNumber,
              deltaNetKg: -line.netKg,
              closingNetKg: Number(itemAgg._sum.remainingNetKg ?? Math.max(0, remKg)),
              deltaNos: -line.qtyPcs,
              closingNos: Number(itemAgg._sum.remainingNos ?? remNos),
              remarks: `Dispatched to ${customer.name} (Vehicle: ${d.vehicleNo || 'N/A'})`,
              createdById: request.user.userId,
            },
          });

          totalPcs += line.qtyPcs;
          totalBales += line.qtyBales;
          totalNetKg += line.netKg;

          lineCreates.push({
            sNo: idx + 1,
            stockUnitId: unit.id,
            itemId: unit.item_id,
            qtyPcs: line.qtyPcs,
            qtyBales: line.qtyBales,
            netKg: line.netKg,
            ratePerPc: allowRates && line.ratePerPc != null ? line.ratePerPc : null,
          });
        }

        const challan = await tx.dispatchChallan.create({
          data: {
            challanNumber,
            dispatchDate,
            customerId: customer.id,
            customerOrderId: d.customerOrderId || null,
            customerName: customer.name,
            customerGstin: customer.gstin,
            customerAddress: customerAddress || null,
            transporterName: d.transporterName || null,
            vehicleNo: d.vehicleNo || null,
            lrNo: d.lrNo || null,
            ewayBillNo: d.ewayBillNo || null,
            freightTerms: d.freightTerms || null,
            totalPcs,
            totalBales,
            totalNetKg: Number(totalNetKg.toFixed(3)),
            remarks: d.remarks || null,
            dispatchedById: request.user.userId,
            items: { create: lineCreates },
          },
          include: {
            customer: true,
            customerOrder: { select: { id: true, poNumber: true, status: true } },
            dispatchedBy: { select: { empCode: true, name: true } },
            items: {
              include: { item: true, stockUnit: true },
            },
          },
        });

        // Sync CustomerOrderItem dispatchedPcs & CustomerOrder status atomically when linked
        if (d.customerOrderId) {
          const lockedOrderItems = await tx.$queryRaw<
            Array<{ id: string; item_id: string | null; s_no: number; total_pcs: number; dispatched_pcs: number }>
          >`
            SELECT id, item_id, s_no, total_pcs, dispatched_pcs
            FROM customer_order_items
            WHERE order_id = ${d.customerOrderId}
            ORDER BY s_no ASC
            FOR UPDATE
          `;
          const order = await tx.customerOrder.findUnique({
            where: { id: d.customerOrderId },
            select: { id: true, poNumber: true, status: true },
          });
          if (order) {
            const nextDispatched = new Map<string, number>();
            for (const oi of lockedOrderItems) {
              nextDispatched.set(oi.id, Number(oi.dispatched_pcs));
            }

            for (const line of lineCreates) {
              const matching = lockedOrderItems.filter((oi) => oi.item_id === line.itemId);
              if (matching.length === 0) continue;
              let remainingToAllocate = line.qtyPcs;
              for (const oi of matching) {
                if (remainingToAllocate <= 0) break;
                const current = nextDispatched.get(oi.id) ?? 0;
                const openNeed = Math.max(0, Number(oi.total_pcs) - current);
                if (openNeed > 0) {
                  const take = Math.min(openNeed, remainingToAllocate);
                  nextDispatched.set(oi.id, current + take);
                  remainingToAllocate -= take;
                }
              }
              if (remainingToAllocate > 0) {
                throw new Error(
                  `OVER_DISPATCH:${order.poNumber}:${line.qtyPcs}:${remainingToAllocate}`
                );
              }
            }

            for (const oi of lockedOrderItems) {
              const updatedVal = nextDispatched.get(oi.id) ?? Number(oi.dispatched_pcs);
              if (updatedVal !== Number(oi.dispatched_pcs)) {
                await tx.customerOrderItem.update({
                  where: { id: oi.id },
                  data: { dispatchedPcs: updatedVal },
                });
              }
            }

            const hasItems = lockedOrderItems.length > 0;
            const anyDispatched = lockedOrderItems.some((oi) => (nextDispatched.get(oi.id) ?? 0) > 0);
            const allCompleted =
              hasItems && lockedOrderItems.every((oi) => (nextDispatched.get(oi.id) ?? 0) >= Number(oi.total_pcs));

            const nextStatus = allCompleted
              ? 'COMPLETED'
              : anyDispatched && order.status !== 'COMPLETED'
                ? 'PARTIAL_DISPATCHED'
                : order.status;

            if (nextStatus !== order.status) {
              await tx.customerOrder.update({
                where: { id: order.id },
                data: { status: nextStatus },
              });
            }
          }
        }

        return { challan };
      }).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : '';
        if (msg.startsWith('OVER_DISPATCH:')) {
          const [, poNo, reqPcs, excess] = msg.split(':');
          return {
            errorStatus: 409,
            errorMsg: `Over-dispatch blocked on PO ${poNo}: ${reqPcs} PCS exceeds open order balance by ${excess} PCS.`,
          };
        }
        throw err;
      });

      if ('errorStatus' in txResult) {
        return reply.status(txResult.errorStatus as number).send({ error: txResult.errorMsg });
      }

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'DISPATCH_CHALLAN_CREATE',
        entityType: 'DISPATCH_CHALLAN',
        entityId: txResult.challan.id,
        after: { challanNumber, customer: customer.name, totalPcs: txResult.challan.totalPcs },
      });

      reply.status(201);
      return replyWithRateMask(reply, request.user, txResult);
    }
  );

  // 6. Customer Liner Order vs Buffer Tracker (LINER sheet workflow)
  app.get(
    '/api/v1/dispatch/liners',
    { preHandler: [app.authenticate, requirePermission('BAG_READ')] },
    async (_request, reply) => {
      const liners = await prisma.linerSpec.findMany({
        include: {
          party: { select: { id: true, partyCode: true, name: true, city: true, pincode: true } },
        },
        orderBy: [{ party: { name: 'asc' } }, { weightGms: 'asc' }],
      });
      return reply.send({ liners });
    }
  );

  app.patch(
    '/api/v1/dispatch/liners/:id',
    { preHandler: [app.authenticate, requirePermission('BAG_CONVERT')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = updateLinerBufferSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }

      const existing = await prisma.linerSpec.findUnique({ where: { id } });
      if (!existing) return reply.status(404).send({ error: 'Liner spec not found' });

      const updated = await prisma.linerSpec.update({
        where: { id },
        data: {
          orderBufferKg: parsed.data.orderBufferKg,
          ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes || null } : {}),
        },
        include: {
          party: { select: { id: true, partyCode: true, name: true, city: true, pincode: true } },
        },
      });

      return reply.send({ liner: updated });
    }
  );
}
