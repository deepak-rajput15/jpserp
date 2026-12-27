import { Prisma, type PrismaClient } from '@prisma/client';
import { recordAuditLog } from './audit.js';

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const round2 = (n: number) => Math.round(n * 100) / 100;

export const DELETABLE_LEDGER_TYPES = new Set([
  'OPENING',
  'INWARD',
  'OUTWARD_ISSUE',
  'RETURN',
  'ADJUSTMENT',
]);

export interface OpeningStockSnapshot {
  grossKg: number;
  coreKg: number;
  netKg: number;
  mtr: number;
  nosRolls: number;
}

export function computeReversedOpeningStock(
  current: OpeningStockSnapshot,
  deleted: { grossKg: number; coreKg: number; deltaNetKg: number; deltaMtr: number; deltaNos: number }
): OpeningStockSnapshot {
  return {
    grossKg: Math.max(0, round3(current.grossKg - deleted.grossKg)),
    coreKg: Math.max(0, round3(current.coreKg - deleted.coreKg)),
    netKg: Math.max(0, round3(current.netKg - deleted.deltaNetKg)),
    mtr: Math.max(0, round2(current.mtr - deleted.deltaMtr)),
    nosRolls: Math.max(0, current.nosRolls - Math.max(0, Math.round(deleted.deltaNos))),
  };
}

export interface UnitBalanceSnapshot {
  rollNo: string;
  initialNetKg: number;
  remainingNetKg: number;
  initialMtr: number;
  remainingMtr: number;
  initialNos: number;
  remainingNos: number;
}

export interface ReversedUnitBalance {
  remainingNetKg: number;
  remainingMtr: number;
  remainingNos: number;
  status: 'IN_STOCK' | 'PARTIAL' | 'CONSUMED';
  balanceRoll: boolean;
}

export function computeRestoredUnitAfterOutward(
  unit: UnitBalanceSnapshot,
  deleted: { deltaNetKg: number; deltaMtr: number; deltaNos: number }
): { ok: true; next: ReversedUnitBalance } | { ok: false; error: string } {
  const restoreKg = Math.abs(deleted.deltaNetKg);
  const restoreMtr = Math.abs(deleted.deltaMtr);
  const restoreNos = Math.abs(Math.round(deleted.deltaNos));

  const rawNextKg = round3(unit.remainingNetKg + restoreKg);
  if (rawNextKg > unit.initialNetKg + 0.001) {
    return {
      ok: false,
      error: `Restoring ${restoreKg} kg on ${unit.rollNo} would exceed its initial weight (${unit.initialNetKg} kg). Delete any Balance Return on this roll first.`,
    };
  }

  const remainingNetKg = Math.min(unit.initialNetKg, rawNextKg);
  const rawNextMtr = round2(unit.remainingMtr + restoreMtr);
  const remainingMtr = unit.initialMtr > 0 ? Math.min(unit.initialMtr, rawNextMtr) : rawNextMtr;
  const rawNextNos = unit.remainingNos + restoreNos;
  const remainingNos = unit.initialNos > 0 ? Math.min(unit.initialNos, rawNextNos) : rawNextNos;
  const status: ReversedUnitBalance['status'] =
    remainingNetKg >= unit.initialNetKg - 0.001
      ? 'IN_STOCK'
      : remainingNetKg > 0.0001
        ? 'PARTIAL'
        : 'CONSUMED';

  return {
    ok: true,
    next: {
      remainingNetKg,
      remainingMtr,
      remainingNos,
      status,
      balanceRoll: status !== 'CONSUMED',
    },
  };
}

export function computeRevertedUnitAfterReturn(
  unit: UnitBalanceSnapshot,
  deleted: { deltaNetKg: number; deltaMtr: number; deltaNos: number }
): { ok: true; next: ReversedUnitBalance } | { ok: false; error: string } {
  const returnKg = deleted.deltaNetKg;
  const returnMtr = deleted.deltaMtr;
  const returnNos = Math.max(0, Math.round(deleted.deltaNos));

  if (unit.remainingNetKg < returnKg - 0.001) {
    return {
      ok: false,
      error: `Remaining stock on ${unit.rollNo} (${unit.remainingNetKg} kg) is less than this Return (${returnKg} kg). Delete later Outward Issue first.`,
    };
  }

  const remainingNetKg = Math.max(0, round3(unit.remainingNetKg - returnKg));
  const remainingMtr = Math.max(0, round2(unit.remainingMtr - returnMtr));
  const remainingNos = Math.max(0, unit.remainingNos - returnNos);
  const status: ReversedUnitBalance['status'] =
    remainingNetKg <= 0.0001
      ? 'CONSUMED'
      : remainingNetKg < unit.initialNetKg - 0.001
        ? 'PARTIAL'
        : 'IN_STOCK';

  return {
    ok: true,
    next: {
      remainingNetKg,
      remainingMtr,
      remainingNos,
      status,
      balanceRoll: status !== 'CONSUMED',
    },
  };
}

export interface RunningLedgerInput {
  id: string;
  movementType: string;
  stockUnitId: string | null;
  deltaNetKg: number;
  deltaMtr: number;
  deltaNos: number;
  closingNetKg: number;
  closingMtr: number;
  closingNos: number;
}

export function computeRunningLedgerUpdates(rows: RunningLedgerInput[]) {
  let runKg = 0;
  let runMtr = 0;
  let runNos = 0;
  const updates: Array<{
    id: string;
    closingNetKg: number;
    closingMtr: number;
    closingNos: number;
  }> = [];

  for (const row of rows) {
    if (row.movementType === 'WASTAGE' && !row.stockUnitId) continue;
    runKg = round3(runKg + row.deltaNetKg);
    runMtr = round2(runMtr + row.deltaMtr);
    runNos = runNos + Math.round(row.deltaNos);
    if (
      Math.abs(row.closingNetKg - runKg) > 0.0005 ||
      Math.abs(row.closingMtr - runMtr) > 0.005 ||
      Math.round(row.closingNos) !== runNos
    ) {
      updates.push({
        id: row.id,
        closingNetKg: runKg,
        closingMtr: runMtr,
        closingNos: runNos,
      });
    }
  }
  return updates;
}

export type DeleteLedgerResult =
  | {
      ok: true;
      deletedId: string;
      movementType: string;
      itemId: string;
      skuCode: string;
      displayName: string;
      rollNo: string | null;
      deltaNetKg: number;
      unitDeleted: boolean;
      adjustedOpeningKg: number;
      adjustedClosingKg: number;
    }
  | { errorStatus: number; errorMsg: string };

export async function deleteStockLedgerEntry(params: {
  prismaClient: PrismaClient;
  ledgerId: string;
  userTier: string;
  userId: string;
}): Promise<DeleteLedgerResult> {
  const { prismaClient, ledgerId, userTier, userId } = params;

  const txResult:
    | (Extract<DeleteLedgerResult, { ok: true }> & { auditBefore: Record<string, unknown> })
    | Extract<DeleteLedgerResult, { errorStatus: number }> =
    await prismaClient.$transaction(async (tx) => {
      const lockedLedger = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM stock_ledgers WHERE id = ${ledgerId} FOR UPDATE
      `;
      if (lockedLedger.length === 0) {
        return { errorStatus: 404, errorMsg: 'Ledger entry not found' };
      }

      const entry = await tx.stockLedger.findUnique({
        where: { id: ledgerId },
        include: {
          item: {
            select: {
              id: true,
              skuCode: true,
              displayName: true,
              openingStock: true,
            },
          },
        },
      });
      if (!entry) {
        return { errorStatus: 404, errorMsg: 'Ledger entry not found' };
      }

      if (!DELETABLE_LEDGER_TYPES.has(entry.movementType)) {
        return {
          errorStatus: 409,
          errorMsg: `${entry.movementType} entries are managed by Production / Wastage jobs and cannot be deleted directly from Store Ledger.`,
        };
      }

      if (entry.movementType === 'OPENING' && entry.item.openingStock?.lockedAt && userTier !== 'TIER_1') {
        return {
          errorStatus: 403,
          errorMsg: 'Opening stock is locked for this item. Only Tier 1 Admin can delete OPENING entries.',
        };
      }

      let lockedUnit: Awaited<ReturnType<typeof tx.stockUnit.findUnique>> = null;
      let fkCounts = {
        productionInputs: 0,
        productionOutputs: 0,
        productionWaste: 0,
        bagInputs: 0,
        bagRunOutputs: 0,
        dispatchItems: 0,
      };
      let poReceipts: Array<{ id: string; poId: string; poItemId: string; qtyReceived: Prisma.Decimal }> = [];
      let otherUnitLedgers: Array<{ id: string; movementType: string }> = [];
      let laterUnitLedgers: Array<{ id: string; movementType: string }> = [];

      if (entry.stockUnitId) {
        await tx.$queryRaw`
          SELECT id FROM stock_units WHERE id = ${entry.stockUnitId} FOR UPDATE
        `;
        const fullUnit = await tx.stockUnit.findUnique({
          where: { id: entry.stockUnitId },
          include: {
            _count: {
              select: {
                productionInputs: true,
                productionOutputs: true,
                productionWaste: true,
                bagInputs: true,
                bagRunOutputs: true,
                dispatchItems: true,
              },
            },
            poReceipts: {
              select: { id: true, poId: true, poItemId: true, qtyReceived: true },
            },
          },
        });
        if (fullUnit) {
          lockedUnit = fullUnit;
          fkCounts = fullUnit._count;
          poReceipts = fullUnit.poReceipts;

          const blockingCount =
            fkCounts.productionInputs +
            fkCounts.productionOutputs +
            fkCounts.productionWaste +
            fkCounts.bagInputs +
            fkCounts.bagRunOutputs +
            fkCounts.dispatchItems;
          if (blockingCount > 0) {
            return {
              errorStatus: 409,
              errorMsg: `Roll ${fullUnit.rollNo} is referenced by Production, Bag Conversion, or Dispatch Challan records and cannot be deleted here.`,
            };
          }

          const unitLedgers = await tx.stockLedger.findMany({
            where: { stockUnitId: fullUnit.id },
            orderBy: [{ entryDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
            select: { id: true, movementType: true },
          });
          const idx = unitLedgers.findIndex((l) => l.id === entry.id);
          otherUnitLedgers = unitLedgers.filter((l) => l.id !== entry.id);
          laterUnitLedgers = idx >= 0 ? unitLedgers.slice(idx + 1) : [];
        }
      }

      const unitSnapshot: UnitBalanceSnapshot | null = lockedUnit
        ? {
            rollNo: lockedUnit.rollNo,
            initialNetKg: Number(lockedUnit.initialNetKg),
            remainingNetKg: Number(lockedUnit.remainingNetKg),
            initialMtr: Number(lockedUnit.initialMtr),
            remainingMtr: Number(lockedUnit.remainingMtr),
            initialNos: Number(lockedUnit.initialNos),
            remainingNos: Number(lockedUnit.remainingNos),
          }
        : null;

      let unitDeleted = false;

      if (entry.movementType === 'OPENING' || entry.movementType === 'INWARD') {
        if (lockedUnit) {
          if (otherUnitLedgers.length > 0) {
            return {
              errorStatus: 409,
              errorMsg: `Roll ${lockedUnit.rollNo} has ${otherUnitLedgers.length} subsequent transaction(s) (Outward / Return). Delete those newer entries first before deleting this ${entry.movementType} entry.`,
            };
          }

          // Reverse linked Purchase Order receipts if this Inward came from PO Receive
          if (poReceipts.length > 0) {
            const touchedPoIds = new Set<string>();
            for (const rec of poReceipts) {
              const poItem = await tx.purchaseOrderItem.findUnique({ where: { id: rec.poItemId } });
              if (poItem) {
                const nextReceived = Math.max(0, round3(Number(poItem.receivedQty) - Number(rec.qtyReceived)));
                const nextPending = Math.max(0, round3(Number(poItem.orderedQty) - nextReceived));
                await tx.purchaseOrderItem.update({
                  where: { id: poItem.id },
                  data: { receivedQty: nextReceived, pendingQty: nextPending },
                });
              }
              await tx.purchaseOrderReceipt.delete({ where: { id: rec.id } });
              touchedPoIds.add(rec.poId);
            }
            for (const poId of touchedPoIds) {
              const po = await tx.purchaseOrder.findUnique({
                where: { id: poId },
                include: { items: true },
              });
              if (po && po.status !== 'CANCELLED') {
                const allComplete = po.items.every((li) => Number(li.pendingQty) <= 0.0001);
                const anyReceived = po.items.some((li) => Number(li.receivedQty) > 0.0001);
                const fallbackStatus = po.sentAt
                  ? 'RELEASED'
                  : po.approvedAt
                    ? 'APPROVED_TO_SEND'
                    : 'PENDING_APPROVAL';
                const nextPoStatus = allComplete
                  ? 'COMPLETED'
                  : anyReceived
                    ? 'PARTIAL_RECEIVED'
                    : fallbackStatus;
                await tx.purchaseOrder.update({
                  where: { id: po.id },
                  data: { status: nextPoStatus },
                });
              }
            }
          }

          await tx.stockLedger.delete({ where: { id: entry.id } });
          await tx.stockUnit.delete({ where: { id: lockedUnit.id } });
          unitDeleted = true;
        } else {
          await tx.stockLedger.delete({ where: { id: entry.id } });
        }

        if (entry.movementType === 'OPENING' || lockedUnit?.isOpening) {
          const os = entry.item.openingStock;
          if (os) {
            const nextOs = computeReversedOpeningStock(
              {
                grossKg: Number(os.grossKg),
                coreKg: Number(os.coreKg),
                netKg: Number(os.netKg),
                mtr: Number(os.mtr),
                nosRolls: os.nosRolls,
              },
              {
                grossKg: Number(entry.grossKg),
                coreKg: Number(entry.coreKg),
                deltaNetKg: Number(entry.deltaNetKg),
                deltaMtr: Number(entry.deltaMtr),
                deltaNos: Number(entry.deltaNos),
              }
            );
            await tx.openingStock.update({
              where: { itemId: entry.itemId },
              data: nextOs,
            });
          }
        }
      } else if (entry.movementType === 'OUTWARD_ISSUE') {
        if (lockedUnit && unitSnapshot) {
          if (laterUnitLedgers.length > 0) {
            return {
              errorStatus: 409,
              errorMsg: `Roll ${lockedUnit.rollNo} has ${laterUnitLedgers.length} newer transaction(s) (such as a Balance Return) after this Outward Issue. Delete those newer entries first.`,
            };
          }
          const restored = computeRestoredUnitAfterOutward(unitSnapshot, {
            deltaNetKg: Number(entry.deltaNetKg),
            deltaMtr: Number(entry.deltaMtr),
            deltaNos: Number(entry.deltaNos),
          });
          if (!restored.ok) {
            return { errorStatus: 409, errorMsg: restored.error };
          }
          await tx.stockUnit.update({
            where: { id: lockedUnit.id },
            data: restored.next,
          });
        }
        await tx.stockLedger.delete({ where: { id: entry.id } });
      } else if (entry.movementType === 'RETURN') {
        if (lockedUnit && unitSnapshot) {
          if (laterUnitLedgers.length > 0) {
            return {
              errorStatus: 409,
              errorMsg: `Roll ${lockedUnit.rollNo} has ${laterUnitLedgers.length} newer transaction(s) after this Balance Return. Delete those newer entries first.`,
            };
          }
          if (otherUnitLedgers.length === 0) {
            await tx.stockLedger.delete({ where: { id: entry.id } });
            await tx.stockUnit.delete({ where: { id: lockedUnit.id } });
            unitDeleted = true;
          } else {
            const reverted = computeRevertedUnitAfterReturn(unitSnapshot, {
              deltaNetKg: Number(entry.deltaNetKg),
              deltaMtr: Number(entry.deltaMtr),
              deltaNos: Number(entry.deltaNos),
            });
            if (!reverted.ok) {
              return { errorStatus: 409, errorMsg: reverted.error };
            }
            await tx.stockUnit.update({
              where: { id: lockedUnit.id },
              data: reverted.next,
            });
            await tx.stockLedger.delete({ where: { id: entry.id } });
          }
        } else {
          await tx.stockLedger.delete({ where: { id: entry.id } });
        }
      } else if (entry.movementType === 'ADJUSTMENT') {
        if (lockedUnit && unitSnapshot) {
          if (laterUnitLedgers.length > 0) {
            return {
              errorStatus: 409,
              errorMsg: `Roll ${lockedUnit.rollNo} has ${laterUnitLedgers.length} newer transaction(s) after this Adjustment. Delete those newer entries first.`,
            };
          }
          const deltaKg = Number(entry.deltaNetKg);
          const nextKg = round3(unitSnapshot.remainingNetKg - deltaKg);
          if (nextKg < -0.001 || nextKg > unitSnapshot.initialNetKg + 0.001) {
            return {
              errorStatus: 409,
              errorMsg: `Reversing this adjustment on ${lockedUnit.rollNo} would produce an invalid balance (${nextKg} kg).`,
            };
          }
          const clampedKg = Math.max(0, Math.min(unitSnapshot.initialNetKg, nextKg));
          const clampedMtr = Math.max(0, round2(unitSnapshot.remainingMtr - Number(entry.deltaMtr)));
          const clampedNos = Math.max(0, unitSnapshot.remainingNos - Math.round(Number(entry.deltaNos)));
          const nextStatus =
            clampedKg <= 0.0001
              ? 'CONSUMED'
              : clampedKg < unitSnapshot.initialNetKg - 0.001
                ? 'PARTIAL'
                : 'IN_STOCK';
          await tx.stockUnit.update({
            where: { id: lockedUnit.id },
            data: {
              remainingNetKg: clampedKg,
              remainingMtr: clampedMtr,
              remainingNos: clampedNos,
              status: nextStatus,
              balanceRoll: nextStatus !== 'CONSUMED',
            },
          });
        }
        await tx.stockLedger.delete({ where: { id: entry.id } });
      }

      // Recalculate running closing balances chronologically across all remaining entries for this item
      const remainingItemLedgers = await tx.stockLedger.findMany({
        where: { itemId: entry.itemId },
        orderBy: [{ entryDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          movementType: true,
          stockUnitId: true,
          deltaNetKg: true,
          deltaMtr: true,
          deltaNos: true,
          closingNetKg: true,
          closingMtr: true,
          closingNos: true,
        },
      });
      const updates = computeRunningLedgerUpdates(
        remainingItemLedgers.map((r) => ({
          id: r.id,
          movementType: r.movementType,
          stockUnitId: r.stockUnitId,
          deltaNetKg: Number(r.deltaNetKg),
          deltaMtr: Number(r.deltaMtr),
          deltaNos: Number(r.deltaNos),
          closingNetKg: Number(r.closingNetKg),
          closingMtr: Number(r.closingMtr),
          closingNos: Number(r.closingNos),
        }))
      );
      for (const upd of updates) {
        await tx.stockLedger.update({
          where: { id: upd.id },
          data: {
            closingNetKg: upd.closingNetKg,
            closingMtr: upd.closingMtr,
            closingNos: upd.closingNos,
          },
        });
      }

      const [updatedOpening, liveAgg] = await Promise.all([
        tx.openingStock.findUnique({ where: { itemId: entry.itemId } }),
        tx.stockUnit.aggregate({
          where: { itemId: entry.itemId, status: { in: ['IN_STOCK', 'PARTIAL'] } },
          _sum: { remainingNetKg: true },
        }),
      ]);

      return {
        ok: true,
        deletedId: entry.id,
        movementType: entry.movementType,
        itemId: entry.itemId,
        skuCode: entry.item.skuCode,
        displayName: entry.item.displayName,
        rollNo: lockedUnit?.rollNo ?? null,
        deltaNetKg: Number(entry.deltaNetKg),
        unitDeleted,
        adjustedOpeningKg: updatedOpening ? Number(updatedOpening.netKg) : 0,
        adjustedClosingKg: Number(liveAgg._sum.remainingNetKg ?? 0),
        auditBefore: {
          movementType: entry.movementType,
          entryDate: entry.entryDate.toISOString(),
          itemId: entry.itemId,
          skuCode: entry.item.skuCode,
          rollNo: lockedUnit?.rollNo ?? null,
          deltaNetKg: Number(entry.deltaNetKg),
          closingNetKg: Number(entry.closingNetKg),
          openingNetKg: entry.item.openingStock ? Number(entry.item.openingStock.netKg) : 0,
        },
      };
    });

  if ('errorStatus' in txResult) {
    return txResult;
  }

  await recordAuditLog(prismaClient, {
    userId,
    action: 'LEDGER_DELETE',
    entityType: 'STOCK_LEDGER',
    entityId: ledgerId,
    before: txResult.auditBefore,
    after: {
      unitDeleted: txResult.unitDeleted,
      adjustedOpeningKg: txResult.adjustedOpeningKg,
      adjustedClosingKg: txResult.adjustedClosingKg,
    },
  });

  const { auditBefore: _unused, ...cleanResult } = txResult;
  return cleanResult;
}
