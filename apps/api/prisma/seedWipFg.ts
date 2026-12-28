import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PrismaClient, PartyRole } from '@prisma/client';
import { computeBagBomMetrics } from '@jps/shared';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WIP_SEED_PATH = path.join(__dirname, 'wip-fg-seed.json');

interface WipSeedPayload {
  fabricSpecs: Array<{
    skuCode: string;
    displayName: string;
    rawSpec: string;
    attributes: Record<string, unknown>;
    serialNo: number;
    keyBadge: string | null;
    partyLabel: string | null;
    planningMode: string;
    status: string;
    personName: string | null;
    remark: string | null;
    openingStock: { grossKg: number; coreKg: number; netKg: number; mtr: number } | null;
    excelRefManualMtr: number | null;
    excelRefExtraMtr: number | null;
    runLooms: number;
    pctGranule: number;
    pctMod: number;
    pctAh: number;
    pctBp: number;
    pctTpt: number;
    pctElasto: number;
  }>;
  bagBoms: Array<{
    categoryCode: string;
    skuCode: string;
    displayName: string;
    brandGroup: string;
    partyName: string;
    serialNo: number;
    buyerItemCode: string | null;
    bagWeightKg: number;
    widthMm: number;
    heightMm: number;
    coil: number;
    filmType: string;
    metalType: string;
    layer1Gsm: number;
    inkGsm: number;
    adh1Gsm: number;
    layer2Gsm: number;
    adh2Gsm: number;
    layer3Gsm: number;
    unlamFabricSku: string | null;
    fabWidthInch: number;
    fabHeightInch: number;
    fabDenier: number;
    fabMesh: number;
    fabColor: string | null;
    nivadSpec: string | null;
    threadColor: string | null;
    pattaColor: string | null;
    linerSize: string | null;
    linerWeightGms: number;
    wipPntKg: number;
    wipMetPetKg: number;
    wipLamMtr: number;
    wipCsPcs: number;
    wipPbPcs: number;
    readyFgPcs: number;
    excelOrderBalPcs: number;
  }>;
  boppSchedules: Array<{
    serialNo: number;
    orderDate: string | null;
    bagSkuCode: string | null;
    jobName: string;
    marketingRemark: string | null;
    filmSizeMm: number;
    circumMm: number;
    filmSpec: string;
    numBags: number;
    extraThanOrder: number;
    bufferPercent: number;
    cylReady: boolean;
    pressureOk: boolean;
    inkType: string;
    priority: number;
    readyStatus: string | null;
  }>;
}

function makePartyCode(name: string): string {
  const clean = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 18);
  return `CUS-${clean || 'BUYER'}`;
}

export async function seedWipAndFgFromExcels(
  prisma: PrismaClient,
  catMap: Map<string, string>,
  uploaderUserId?: string
) {
  if (!fs.existsSync(WIP_SEED_PATH)) {
    console.log('Skipping wip-fg-seed.json (file not found)');
    return;
  }

  const raw = fs.readFileSync(WIP_SEED_PATH, 'utf-8');
  const data: WipSeedPayload = JSON.parse(raw);

  const unlamCatId = catMap.get('UNLAM_FABRIC');
  if (!unlamCatId) throw new Error('UNLAM_FABRIC category missing');

  // Track which items already have active StockUnits so we never duplicate opening rolls
  const existingUnitAgg = await prisma.stockUnit.groupBy({
    by: ['itemId'],
    _count: { _all: true },
  });
  const itemsWithUnits = new Set(existingUnitAgg.map((r) => r.itemId));

  // 1. Upsert all 427 UNLAM_FABRIC specs & FabricPlanningSpec from FABRIC CONSOLIDATE.xlsx
  console.log(`6. Seeding ${data.fabricSpecs.length} Unlam Fabric Consolidate specs & recipes...`);
  const unlamSkuToId = new Map<string, string>();
  const existingUnlam = await prisma.item.findMany({
    where: { categoryId: unlamCatId },
    select: { id: true, skuCode: true, aliases: true },
  });
  for (const row of existingUnlam) {
    unlamSkuToId.set(row.skuCode, row.id);
  }

  let newFabricItems = 0;
  let newFabricUnits = 0;

  for (const fsSpec of data.fabricSpecs) {
    let itemId = unlamSkuToId.get(fsSpec.skuCode);
    if (!itemId) {
      const created = await prisma.item.create({
        data: {
          categoryId: unlamCatId,
          skuCode: fsSpec.skuCode,
          displayName: fsSpec.displayName,
          aliases: fsSpec.rawSpec.toUpperCase() !== fsSpec.displayName.toUpperCase() ? [fsSpec.rawSpec] : [],
          baseUom: 'KG',
          secondaryUom: 'MTR',
          attributes: fsSpec.attributes as object,
        },
      });
      itemId = created.id;
      unlamSkuToId.set(fsSpec.skuCode, itemId);
      newFabricItems++;
    }

    if (fsSpec.openingStock && !itemsWithUnits.has(itemId)) {
      const os = fsSpec.openingStock;
      await prisma.openingStock.upsert({
        where: { itemId },
        update: {},
        create: {
          itemId,
          grossKg: os.grossKg,
          coreKg: os.coreKg,
          netKg: os.netKg,
          mtr: os.mtr,
          nosRolls: 1,
          source: 'FABRIC_CONSOLIDATE_SEED',
        },
      });

      const rollNo = `OP-FC-${fsSpec.serialNo}-${fsSpec.skuCode.slice(0, 26)}`;
      const existingRoll = await prisma.stockUnit.findUnique({ where: { rollNo } });
      if (!existingRoll) {
        const unit = await prisma.stockUnit.create({
          data: {
            rollNo,
            itemId,
            inwardDate: new Date('2025-08-29'),
            grossKg: os.grossKg,
            coreKg: os.coreKg,
            initialNetKg: os.netKg,
            remainingNetKg: os.netKg,
            initialMtr: os.mtr,
            remainingMtr: os.mtr,
            initialNos: 1,
            remainingNos: 1,
            mtrMode: 'MANUAL',
            status: 'IN_STOCK',
            isOpening: true,
          },
        });
        await prisma.stockLedger.create({
          data: {
            movementType: 'OPENING',
            entryDate: new Date('2025-08-29'),
            itemId,
            stockUnitId: unit.id,
            grossKg: os.grossKg,
            coreKg: os.coreKg,
            deltaNetKg: os.netKg,
            closingNetKg: os.netKg,
            deltaMtr: os.mtr,
            closingMtr: os.mtr,
            deltaNos: 1,
            closingNos: 1,
            remarks: 'Opening Unlam Fabric Stock (FABRIC CONSOLIDATE 29.8.25 OK)',
          },
        });
        itemsWithUnits.add(itemId);
        newFabricUnits++;
      }
    }

    await prisma.fabricPlanningSpec.upsert({
      where: { itemId },
      update: {
        serialNo: fsSpec.serialNo,
        keyBadge: fsSpec.keyBadge,
        partyLabel: fsSpec.partyLabel,
        planningMode: fsSpec.planningMode,
        status: fsSpec.status,
        personName: fsSpec.personName,
        remark: fsSpec.remark,
        excelRefManualMtr: fsSpec.excelRefManualMtr,
        excelRefExtraMtr: fsSpec.excelRefExtraMtr,
        runLooms: fsSpec.runLooms,
        pctGranule: fsSpec.pctGranule,
        pctMod: fsSpec.pctMod,
        pctAh: fsSpec.pctAh,
        pctBp: fsSpec.pctBp,
        pctTpt: fsSpec.pctTpt,
        pctElasto: fsSpec.pctElasto,
      },
      create: {
        itemId,
        serialNo: fsSpec.serialNo,
        keyBadge: fsSpec.keyBadge,
        partyLabel: fsSpec.partyLabel,
        planningMode: fsSpec.planningMode,
        status: fsSpec.status,
        personName: fsSpec.personName,
        remark: fsSpec.remark,
        excelRefManualMtr: fsSpec.excelRefManualMtr,
        excelRefExtraMtr: fsSpec.excelRefExtraMtr,
        runLooms: fsSpec.runLooms,
        pctGranule: fsSpec.pctGranule,
        pctMod: fsSpec.pctMod,
        pctAh: fsSpec.pctAh,
        pctBp: fsSpec.pctBp,
        pctTpt: fsSpec.pctTpt,
        pctElasto: fsSpec.pctElasto,
      },
    });
  }

  // 2. Ensure Customer Parties exist for FORTUNE, KB, DAAWAT, MISC
  const allParties = await prisma.party.findMany({ select: { id: true, name: true, partyCode: true, roles: true } });
  const partyByNormName = new Map<string, { id: string; name: string }>();
  for (const p of allParties) {
    partyByNormName.set(p.name.trim().toUpperCase(), { id: p.id, name: p.name });
  }

  async function resolveOrCreateCustomer(rawName: string): Promise<string> {
    const norm = rawName.trim().toUpperCase() || 'MISCELLANEOUS';
    const direct = partyByNormName.get(norm);
    if (direct) return direct.id;
    // Partial match against known brand names (e.g. ADANI, KRBL)
    for (const [k, v] of partyByNormName.entries()) {
      if (norm.includes(k) && k.length >= 4) return v.id;
    }
    let code = makePartyCode(norm);
    let suffix = 1;
    while (allParties.some((p) => p.partyCode === code)) {
      suffix++;
      code = `${makePartyCode(norm).slice(0, 16)}_${suffix}`;
    }
    const created = await prisma.party.create({
      data: {
        partyCode: code,
        name: norm,
        roles: ['CUSTOMER'] as PartyRole[],
      },
    });
    allParties.push({ id: created.id, name: created.name, partyCode: created.partyCode, roles: created.roles });
    partyByNormName.set(norm, { id: created.id, name: created.name });
    return created.id;
  }

  // 3. Upsert all 789 FG Bag Items, BagBomSpecs, Ready FG Opening StockUnits, & Open Orders
  console.log(`7. Seeding ${data.bagBoms.length} FG Bag BOMs, WIP balances, Ready FG stock & Open Orders...`);
  const bagSkuToId = new Map<string, string>();
  const existingBags = await prisma.item.findMany({
    where: { category: { code: { in: ['FILM_BAGS', 'UNLAM_BAGS', 'LAM_BAGS', 'KP_LAM_BAGS'] } } },
    select: { id: true, skuCode: true },
  });
  for (const b of existingBags) {
    bagSkuToId.set(b.skuCode, b.id);
  }

  let newBagItems = 0;
  let newReadyUnits = 0;
  const orderLinesByGroupParty = new Map<
    string,
    {
      partyId: string;
      brandGroup: string;
      poNumber: string;
      lines: Array<{
        itemId: string;
        buyerItemCode: string | null;
        description: string;
        orderedPcs: number;
      }>;
    }
  >();

  for (const bom of data.bagBoms) {
    const catId = catMap.get(bom.categoryCode) ?? catMap.get('FILM_BAGS');
    if (!catId) continue;

    const partyId = await resolveOrCreateCustomer(bom.partyName);
    const unlamFabricItemId = bom.unlamFabricSku ? (unlamSkuToId.get(bom.unlamFabricSku) ?? null) : null;
    const metrics = computeBagBomMetrics({
      widthMm: bom.widthMm,
      heightMm: bom.heightMm,
      coil: bom.coil,
      layer1Gsm: bom.layer1Gsm,
      inkGsm: bom.inkGsm,
      adh1Gsm: bom.adh1Gsm,
      layer2Gsm: bom.layer2Gsm,
      adh2Gsm: bom.adh2Gsm,
      layer3Gsm: bom.layer3Gsm,
      fabWidthInch: bom.fabWidthInch,
      fabHeightInch: bom.fabHeightInch,
      fabDenier: bom.fabDenier,
      fabMesh: bom.fabMesh,
    });
    const bagWtGms = Number((metrics.lamGm + metrics.fabGmsPerBag).toFixed(2)) || 50;
    const bagSizeLabel = bom.widthMm > 0 && bom.heightMm > 0 ? `${bom.widthMm}x${bom.heightMm}mm` : `${bom.bagWeightKg}KG`;

    let bagItemId = bagSkuToId.get(bom.skuCode);
    if (!bagItemId) {
      const created = await prisma.item.create({
        data: {
          categoryId: catId,
          skuCode: bom.skuCode,
          displayName: bom.displayName,
          aliases: bom.buyerItemCode ? [bom.buyerItemCode] : [],
          baseUom: 'PCS',
          secondaryUom: 'KG',
          attributes: {
            bagSize: bagSizeLabel,
            bagWeightGms: bagWtGms,
            bagWeightKg: bom.bagWeightKg,
            brandGroup: bom.brandGroup,
            filmType: bom.filmType,
          },
        },
      });
      bagItemId = created.id;
      bagSkuToId.set(bom.skuCode, bagItemId);
      newBagItems++;
    }

    await prisma.bagBomSpec.upsert({
      where: { itemId: bagItemId },
      update: {
        brandGroup: bom.brandGroup,
        partyId,
        serialNo: bom.serialNo,
        buyerItemCode: bom.buyerItemCode,
        bagWeightKg: bom.bagWeightKg,
        widthMm: bom.widthMm,
        heightMm: bom.heightMm,
        coil: bom.coil,
        filmType: bom.filmType,
        metalType: bom.metalType,
        layer1Gsm: bom.layer1Gsm,
        inkGsm: bom.inkGsm,
        adh1Gsm: bom.adh1Gsm,
        layer2Gsm: bom.layer2Gsm,
        adh2Gsm: bom.adh2Gsm,
        layer3Gsm: bom.layer3Gsm,
        unlamFabricItemId,
        fabWidthInch: bom.fabWidthInch,
        fabHeightInch: bom.fabHeightInch,
        fabDenier: bom.fabDenier,
        fabMesh: bom.fabMesh,
        fabColor: bom.fabColor,
        nivadSpec: bom.nivadSpec,
        threadColor: bom.threadColor,
        pattaColor: bom.pattaColor,
        linerSize: bom.linerSize,
        linerWeightGms: bom.linerWeightGms,
        wipPntKg: bom.wipPntKg,
        wipMetPetKg: bom.wipMetPetKg,
        wipLamMtr: bom.wipLamMtr,
        wipCsPcs: bom.wipCsPcs,
        wipPbPcs: bom.wipPbPcs,
      },
      create: {
        itemId: bagItemId,
        brandGroup: bom.brandGroup,
        partyId,
        serialNo: bom.serialNo,
        buyerItemCode: bom.buyerItemCode,
        bagWeightKg: bom.bagWeightKg,
        widthMm: bom.widthMm,
        heightMm: bom.heightMm,
        coil: bom.coil,
        filmType: bom.filmType,
        metalType: bom.metalType,
        layer1Gsm: bom.layer1Gsm,
        inkGsm: bom.inkGsm,
        adh1Gsm: bom.adh1Gsm,
        layer2Gsm: bom.layer2Gsm,
        adh2Gsm: bom.adh2Gsm,
        layer3Gsm: bom.layer3Gsm,
        unlamFabricItemId,
        fabWidthInch: bom.fabWidthInch,
        fabHeightInch: bom.fabHeightInch,
        fabDenier: bom.fabDenier,
        fabMesh: bom.fabMesh,
        fabColor: bom.fabColor,
        nivadSpec: bom.nivadSpec,
        threadColor: bom.threadColor,
        pattaColor: bom.pattaColor,
        linerSize: bom.linerSize,
        linerWeightGms: bom.linerWeightGms,
        wipPntKg: bom.wipPntKg,
        wipMetPetKg: bom.wipMetPetKg,
        wipLamMtr: bom.wipLamMtr,
        wipCsPcs: bom.wipCsPcs,
        wipPbPcs: bom.wipPbPcs,
      },
    });

    // Seed READY FG StockUnit once if > 0 and item has no StockUnits yet
    if (bom.readyFgPcs > 0 && !itemsWithUnits.has(bagItemId)) {
      const estNetKg = Number(((bom.readyFgPcs * bagWtGms) / 1000).toFixed(3));
      const rollNo = `OP-FG-${bom.brandGroup.slice(0, 3)}-${bom.serialNo}-${bagItemId.slice(0, 6).toUpperCase()}`;
      const existingRoll = await prisma.stockUnit.findUnique({ where: { rollNo } });
      if (!existingRoll) {
        const fgUnit = await prisma.stockUnit.create({
          data: {
            rollNo,
            itemId: bagItemId,
            vendorId: partyId,
            companyName: 'JPS FG READY STORE',
            inwardDate: new Date('2026-12-25'),
            grossKg: estNetKg,
            coreKg: 0,
            initialNetKg: estNetKg,
            remainingNetKg: estNetKg,
            initialMtr: 0,
            remainingMtr: 0,
            initialNos: bom.readyFgPcs,
            remainingNos: bom.readyFgPcs,
            status: 'IN_STOCK',
            isOpening: true,
          },
        });
        await prisma.stockLedger.create({
          data: {
            movementType: 'OPENING',
            entryDate: new Date('2026-12-25'),
            itemId: bagItemId,
            stockUnitId: fgUnit.id,
            vendorId: partyId,
            departmentCode: 'DISPATCH',
            jobName: bom.displayName,
            grossKg: estNetKg,
            coreKg: 0,
            deltaNetKg: estNetKg,
            closingNetKg: estNetKg,
            deltaNos: bom.readyFgPcs,
            closingNos: bom.readyFgPcs,
            remarks: `Opening Ready FG Stock (NEW WIP ${bom.brandGroup})`,
          },
        });
        itemsWithUnits.add(bagItemId);
        newReadyUnits++;
      }
    }

    if (bom.excelOrderBalPcs > 0) {
      const groupKey = bom.brandGroup === 'MISC' ? `MISC::${partyId}` : bom.brandGroup;
      const poNumber =
        bom.brandGroup === 'MISC'
          ? `PO-WIP-MISC-${partyId.slice(0, 6).toUpperCase()}`
          : `PO-WIP-${bom.brandGroup}-26`;
      const existing = orderLinesByGroupParty.get(groupKey) ?? {
        partyId,
        brandGroup: bom.brandGroup,
        poNumber,
        lines: [],
      };
      existing.lines.push({
        itemId: bagItemId,
        buyerItemCode: bom.buyerItemCode,
        description: bom.displayName,
        orderedPcs: bom.excelOrderBalPcs,
      });
      orderLinesByGroupParty.set(groupKey, existing);
    }
  }

  // 4. Create Opening CustomerOrders for active NEW WIP order balances
  let seededOrders = 0;
  for (const grp of orderLinesByGroupParty.values()) {
    const existingCo = await prisma.customerOrder.findUnique({
      where: {
        customerId_poNumber_amendmentNo: {
          customerId: grp.partyId,
          poNumber: grp.poNumber,
          amendmentNo: '',
        },
      },
    });
    if (existingCo) continue;

    await prisma.customerOrder.create({
      data: {
        poNumber: grp.poNumber,
        poDate: new Date('2026-12-25'),
        amendmentNo: '',
        customerId: grp.partyId,
        status: 'IN_PRODUCTION',
        sourceType: 'EXCEL_SEED',
        remarks: `Initial pending order balances imported from NEW WIP.xlsx (${grp.brandGroup})`,
        uploadedById: uploaderUserId ?? null,
        verifiedById: uploaderUserId ?? null,
        verifiedAt: new Date('2026-12-25'),
        items: {
          create: grp.lines.map((ln, idx) => ({
            sNo: idx + 1,
            itemId: ln.itemId,
            buyerItemCode: ln.buyerItemCode,
            itemDescription: ln.description,
            orderedQty: ln.orderedPcs,
            uom: 'PCS',
            pcsMultiplier: 1,
            totalPcs: ln.orderedPcs,
            dispatchedPcs: 0,
          })),
        },
      },
    });
    seededOrders++;
  }

  // 5. Seed BoppScheduleEntry from BOPP ORDER SHEET.xlsx
  const existingBoppCount = await prisma.boppScheduleEntry.count();
  let seededBopp = 0;
  if (existingBoppCount === 0 && data.boppSchedules.length > 0) {
    await prisma.boppScheduleEntry.createMany({
      data: data.boppSchedules.map((bs) => ({
        serialNo: bs.serialNo,
        orderDate: bs.orderDate ? new Date(bs.orderDate) : null,
        bagItemId: bs.bagSkuCode ? (bagSkuToId.get(bs.bagSkuCode) ?? null) : null,
        jobName: bs.jobName,
        marketingRemark: bs.marketingRemark,
        filmSizeMm: bs.filmSizeMm,
        circumMm: bs.circumMm,
        filmSpec: bs.filmSpec,
        numBags: bs.numBags,
        extraThanOrder: bs.extraThanOrder,
        bufferPercent: bs.bufferPercent,
        cylReady: bs.cylReady,
        pressureOk: bs.pressureOk,
        inkType: bs.inkType,
        priority: bs.priority,
        readyStatus: bs.readyStatus,
      })),
    });
    seededBopp = data.boppSchedules.length;
  }

  console.log(
    `WIP/FG Excel Seed Summary: NewUnlamFabric=${newFabricItems}, NewFabricUnits=${newFabricUnits}, NewBagItems=${newBagItems}, NewReadyUnits=${newReadyUnits}, OpenCustomerOrders=${seededOrders}, BoppScheduleRows=${seededBopp}`
  );
}
