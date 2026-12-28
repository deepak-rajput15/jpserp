import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createItemSchema, sanitizeRates, upsertBagBomSchema } from '@jps/shared';
import { buildApp } from '../app.js';
import { prisma } from '../lib/prisma.js';

function createMockSnapshotFixtures() {
  const bagItemId = '11111111-1111-4111-8111-111111111101';
  const fabItemId = '22222222-2222-4222-8222-222222222201';
  const filmItemId = '33333333-3333-4333-8333-333333333301';
  const metalFilmItemId = '33333333-3333-4333-8333-333333333302';

  const bagSpec = {
    id: 'bom-1',
    itemId: bagItemId,
    brandGroup: 'FORTUNE',
    serialNo: 1,
    partyId: 'party-1',
    buyerItemCode: 'ADANI-5KG',
    bagWeightKg: 0.085,
    widthMm: 450,
    heightMm: 780,
    coil: 2,
    filmType: 'GLOSSY',
    metalType: 'PET',
    layer1Gsm: 14,
    inkGsm: 2,
    adh1Gsm: 2,
    layer2Gsm: 14,
    adh2Gsm: 10,
    layer3Gsm: 0,
    unlamFabricItemId: fabItemId,
    paperItemId: null,
    fabWidthInch: 18,
    fabHeightInch: 31,
    fabDenier: 750,
    fabMesh: 10,
    fabColor: 'MILKY',
    fabSpecNote: null,
    nivadSpec: 'ORANGE',
    threadColor: 'WHITE',
    pattaColor: null,
    linerSize: null,
    linerWeightGms: 0,
    wipPntKg: 5.616, // 1000 NOS
    wipMetPetKg: 0,
    wipLamMtr: 780, // 1000 NOS
    wipCsPcs: 0,
    wipPbPcs: 0,
    isManualOverride: false,
    manualOrderPcs: null,
    extraBufferPcs: 0,
    overrideReason: null,
    autoOrderSnapshotPcs: 0,
    overrideById: null,
    overrideAt: null,
    overrideBy: null,
    party: { id: 'party-1', name: 'ADANI WILMAR' },
    unlamFabricItem: {
      id: fabItemId,
      skuCode: '18 PP MILKY TUB',
      displayName: '18 PP MILKY TUB',
      attributes: { widthInch: 18, qlty: 3.0, denierWeight: 3.0 },
    },
    item: {
      id: bagItemId,
      skuCode: 'FG-FORTUNE-5KG',
      displayName: 'FORTUNE BESAN 5KG',
      category: { code: 'FILM_BAGS', name: 'FILM BAGS' },
    },
  };

  const fabricSpec = {
    id: 'fab-spec-1',
    itemId: fabItemId,
    serialNo: 1,
    keyBadge: 'KEY 13',
    partyLabel: 'ADANI',
    planningMode: 'PROGRAMMED',
    status: 'ACTIVE',
    personName: 'RAKESH',
    remark: 'TEST',
    widthInch: 18,
    polymer: 'PP',
    qlty: 3.0, // 0.054 kg/mtr
    color: 'MILKY',
    form: 'TUB',
    orderReqMtr: 0,
    excelRefManualMtr: null,
    excelRefExtraMtr: null,
    isManualOverride: false,
    manualReqMtr: null,
    extraBufferMtr: 0,
    overrideReason: null,
    autoOrderSnapshotMtr: 0,
    overrideById: null,
    overrideAt: null,
    overrideBy: null,
    runLooms: 1,
    loomCapacityMtrPerDay: 2000,
    pctGranule: 90,
    pctMod: 2,
    pctAh: 2,
    pctBp: 4,
    pctTpt: 2,
    pctElasto: 0,
    item: {
      id: fabItemId,
      skuCode: '18 PP MILKY TUB',
      displayName: '18 PP MILKY TUB',
      attributes: { widthInch: 18, qlty: 3.0, denierWeight: 3.0 },
    },
  };

  const activeUnits = [
    {
      itemId: fabItemId,
      grossKg: 54,
      coreKg: 0,
      remainingNetKg: 54,
      remainingMtr: 780, // supports 1,000 bags
      remainingNos: 1,
      item: {
        id: fabItemId,
        skuCode: '18 PP MILKY TUB',
        displayName: '18 PP MILKY TUB',
        attributes: { widthInch: 18, polymer: 'PP', denierWeight: 3.0 },
        category: { keyNumber: 13, code: 'UNLAM_FABRIC', name: 'UNLAM FABRIC', group: 'WIP_FG' },
      },
    },
    {
      itemId: filmItemId,
      grossKg: 100,
      coreKg: 0,
      remainingNetKg: 100,
      remainingMtr: 8000,
      remainingNos: 1,
      item: {
        id: filmItemId,
        skuCode: '450 GLOSSY 14MIC',
        displayName: '450 GLOSSY 14MIC',
        attributes: { filmType: 'GLOSSY', sizeMm: 450, micron: 14 },
        category: { keyNumber: 1, code: 'PLASTIC_FILM', name: 'PLASTIC FILM', group: 'RM' },
      },
    },
    {
      itemId: metalFilmItemId,
      grossKg: 100,
      coreKg: 0,
      remainingNetKg: 100,
      remainingMtr: 8000,
      remainingNos: 1,
      item: {
        id: metalFilmItemId,
        skuCode: '450 METAL 14MIC',
        displayName: '450 METAL 14MIC',
        attributes: { filmType: 'METAL', sizeMm: 450, micron: 14 },
        category: { keyNumber: 1, code: 'PLASTIC_FILM', name: 'PLASTIC FILM', group: 'RM' },
      },
    },
    {
      itemId: '44444444-4444-4444-8444-444444444401',
      grossKg: 54,
      coreKg: 0,
      remainingNetKg: 54, // 54 kg PP granules / 0.054 kg per mtr = 1,000 mtr weavable!
      remainingMtr: 0,
      remainingNos: 1,
      item: {
        id: '44444444-4444-4444-8444-444444444401',
        skuCode: 'PP-RAFFIA-H110MA',
        displayName: 'PP RAFFIA H110MA',
        attributes: { polymer: 'PP' },
        category: { keyNumber: 4, code: 'PLASTIC_GRANULES', name: 'PLASTIC GRANULES', group: 'RM' },
      },
    },
  ];

  const categories = [
    { id: 'cat-13', keyNumber: 13, code: 'UNLAM_FABRIC', name: 'UNLAM FABRIC', group: 'WIP_FG' },
    { id: 'cat-16', keyNumber: 16, code: 'FILM_LAM_FABRIC', name: 'FILM LAM FABRIC', group: 'WIP_FG' },
    { id: 'cat-20', keyNumber: 20, code: 'FILM_BAGS', name: 'FILM BAGS', group: 'FG' },
  ];

  return { bagItemId, fabItemId, bagSpec, fabricSpec, activeUnits, categories };
}

describe('WIP & FG Planner API Guardrails, RM Cap & RBAC', () => {
  it('enforces auth & RBAC department isolation on WIP routes', async () => {
    const app = await buildApp();
    try {
      const unauth = await app.inject({ method: 'GET', url: '/api/v1/wip/overview' });
      assert.equal(unauth.statusCode, 401);

      // Store-only operator lacks OVERVIEW / PRODUCTION / DISPATCH modules
      const storeToken = app.jwt.sign({
        userId: 'u-store',
        empCode: 'STR001',
        name: 'Store Staff',
        tier: 'TIER_3',
        departmentId: 'd-store',
        departmentCode: 'STORE',
        canViewRates: false,
      });

      const storeForbidden = await app.inject({
        method: 'GET',
        url: '/api/v1/wip/overview',
        headers: { authorization: `Bearer ${storeToken}` },
      });
      assert.equal(storeForbidden.statusCode, 403);
    } finally {
      await app.close();
    }
  });

  it('enforces strict Raw Material Stock Cap on Manual Overrides and sets MANUAL OVERRIDE tag', async () => {
    const app = await buildApp();
    const fixtures = createMockSnapshotFixtures();

    const origBagFindMany = prisma.bagBomSpec.findMany.bind(prisma.bagBomSpec);
    const origBagUpdate = prisma.bagBomSpec.update.bind(prisma.bagBomSpec);
    const origFabFindMany = prisma.fabricPlanningSpec.findMany.bind(prisma.fabricPlanningSpec);
    const origFabUpdate = prisma.fabricPlanningSpec.update.bind(prisma.fabricPlanningSpec);
    const origOrderFindMany = prisma.customerOrderItem.findMany.bind(prisma.customerOrderItem);
    const origUnitFindMany = prisma.stockUnit.findMany.bind(prisma.stockUnit);
    const origCatFindMany = prisma.category.findMany.bind(prisma.category);
    const origItemGroupBy = prisma.item.groupBy.bind(prisma.item);
    const origAuditCreate = prisma.auditLog.create.bind(prisma.auditLog);
    const origTransaction = prisma.$transaction.bind(prisma);
    const origExecuteRaw = prisma.$executeRaw.bind(prisma);

    try {
      // Stub prisma methods deterministically for in-sandbox test execution
      (prisma as unknown as Record<string, unknown>).$transaction = async (
        fn: (tx: typeof prisma) => Promise<unknown>
      ) => fn(prisma);
      (prisma as unknown as Record<string, unknown>).$executeRaw = async () => 0;
      (prisma.bagBomSpec as unknown as Record<string, unknown>).findMany = async () => [fixtures.bagSpec];
      (prisma.bagBomSpec as unknown as Record<string, unknown>).update = async ({
        data,
      }: {
        data: Record<string, unknown>;
      }) => {
        Object.assign(fixtures.bagSpec, data);
        return fixtures.bagSpec;
      };
      (prisma.fabricPlanningSpec as unknown as Record<string, unknown>).findMany = async () => [
        fixtures.fabricSpec,
      ];
      (prisma.fabricPlanningSpec as unknown as Record<string, unknown>).update = async ({
        data,
      }: {
        data: Record<string, unknown>;
      }) => {
        Object.assign(fixtures.fabricSpec, data);
        return fixtures.fabricSpec;
      };
      (prisma.customerOrderItem as unknown as Record<string, unknown>).findMany = async () => [
        {
          itemId: fixtures.bagItemId,
          totalPcs: 1500,
          dispatchedPcs: 500, // autoOrderBalPcs = 1000
          order: { poNumber: 'PO-TEST-01' },
        },
      ];
      (prisma.stockUnit as unknown as Record<string, unknown>).findMany = async () => fixtures.activeUnits;
      (prisma.category as unknown as Record<string, unknown>).findMany = async () => fixtures.categories;
      (prisma.item as unknown as Record<string, unknown>).groupBy = async () => [
        { categoryId: 'cat-13', _count: { _all: 1 } },
        { categoryId: 'cat-20', _count: { _all: 1 } },
      ];
      (prisma.auditLog as unknown as Record<string, unknown>).create = async () => ({ id: 'audit-1' });

      const prodToken = app.jwt.sign({
        userId: 'u-prod',
        empCode: 'PRD001',
        name: 'Production Manager',
        tier: 'TIER_2',
        departmentId: 'd-prod',
        departmentCode: 'LAMINATION_PRINTING',
        canViewRates: false,
      });

      // 1. Overview returns live snapshot & RM pools
      const overviewRes = await app.inject({
        method: 'GET',
        url: '/api/v1/wip/overview',
        headers: { authorization: `Bearer ${prodToken}` },
      });
      assert.equal(overviewRes.statusCode, 200);
      const overviewJson = overviewRes.json();
      assert.equal(overviewJson.kpis.totalAutoOrderPcs, 1000);
      assert.equal(overviewJson.rmPools.totalGranulesKg, 54);
      assert.equal(overviewJson.rmPools.totalUnlamFabricMtr, 780);

      // 2. Bag Manual Override ABOVE RM capacity must be blocked (400)
      // Current support = 1000 wipLam + 1000 fab (780 mtr) + 1282 granules (54kg = 1000mtr / 0.78) = 3282 PCS max
      const badBagOverride = await app.inject({
        method: 'PUT',
        url: `/api/v1/wip/orders-matrix/${fixtures.bagItemId}/override`,
        headers: { authorization: `Bearer ${prodToken}` },
        payload: {
          manualOrderPcs: 2000,
          extraBufferPcs: 2500, // total = 4500 > 3282 maxAllowedTotalPcs!
          overrideReason: 'Over capacity attempt',
        },
      });
      assert.equal(badBagOverride.statusCode, 400);
      const badJson = badBagOverride.json();
      assert.equal(badJson.maxAllowedTotalPcs, 3282);
      assert.match(badJson.error, /exceeds available Raw Material/i);

      // 3. Bag Manual Override WITHIN RM capacity succeeds & flags MANUAL OVERRIDE
      const okBagOverride = await app.inject({
        method: 'PUT',
        url: `/api/v1/wip/orders-matrix/${fixtures.bagItemId}/override`,
        headers: { authorization: `Bearer ${prodToken}` },
        payload: {
          manualOrderPcs: 2500,
          extraBufferPcs: 500, // total = 3000 <= 3282
          overrideReason: 'Urgent festive dispatch buffer',
        },
      });
      assert.equal(okBagOverride.statusCode, 200);
      assert.equal(fixtures.bagSpec.isManualOverride, true);
      assert.equal(fixtures.bagSpec.manualOrderPcs, 2500);
      assert.equal(fixtures.bagSpec.extraBufferPcs, 500);

      // 4. Clear Manual Override resets flags
      const clearBagOverride = await app.inject({
        method: 'PUT',
        url: `/api/v1/wip/orders-matrix/${fixtures.bagItemId}/override`,
        headers: { authorization: `Bearer ${prodToken}` },
        payload: { clearOverride: true },
      });
      assert.equal(clearBagOverride.statusCode, 200);
      assert.equal(fixtures.bagSpec.isManualOverride, false);

      // 5. Fabric Consolidate Manual Override ABOVE (present 780 + weavable 1000 = 1780 mtr) must fail (400)
      const badFabOverride = await app.inject({
        method: 'PUT',
        url: `/api/v1/wip/fabric-consolidate/${fixtures.fabItemId}/plan`,
        headers: { authorization: `Bearer ${prodToken}` },
        payload: {
          manualReqMtr: 2500,
          extraBufferMtr: 0,
        },
      });
      assert.equal(badFabOverride.statusCode, 400);
      assert.equal(badFabOverride.json().maxAllowedTotalMtr, 1780);

      // 6. Fabric Consolidate Manual Override WITHIN 1780 mtr succeeds
      const okFabOverride = await app.inject({
        method: 'PUT',
        url: `/api/v1/wip/fabric-consolidate/${fixtures.fabItemId}/plan`,
        headers: { authorization: `Bearer ${prodToken}` },
        payload: {
          manualReqMtr: 1500,
          extraBufferMtr: 200, // 1700 <= 1780
          overrideReason: 'Loom beam reserve',
        },
      });
      assert.equal(okFabOverride.statusCode, 200);
      assert.equal(fixtures.fabricSpec.isManualOverride, true);
    } finally {
      (prisma.bagBomSpec as unknown as Record<string, unknown>).findMany = origBagFindMany;
      (prisma.bagBomSpec as unknown as Record<string, unknown>).update = origBagUpdate;
      (prisma.fabricPlanningSpec as unknown as Record<string, unknown>).findMany = origFabFindMany;
      (prisma.fabricPlanningSpec as unknown as Record<string, unknown>).update = origFabUpdate;
      (prisma.customerOrderItem as unknown as Record<string, unknown>).findMany = origOrderFindMany;
      (prisma.stockUnit as unknown as Record<string, unknown>).findMany = origUnitFindMany;
      (prisma.category as unknown as Record<string, unknown>).findMany = origCatFindMany;
      (prisma.item as unknown as Record<string, unknown>).groupBy = origItemGroupBy;
      (prisma.auditLog as unknown as Record<string, unknown>).create = origAuditCreate;
      (prisma as unknown as Record<string, unknown>).$transaction = origTransaction;
      (prisma as unknown as Record<string, unknown>).$executeRaw = origExecuteRaw;
      await app.close();
    }
  });

  it('validates Dispatch Challan -> CustomerOrder linkage guards', async () => {
    const app = await buildApp();
    const origPartyFindUnique = prisma.party.findUnique.bind(prisma.party);
    const origOrderFindUnique = prisma.customerOrder.findUnique.bind(prisma.customerOrder);

    try {
      (prisma.party as unknown as Record<string, unknown>).findUnique = async () => ({
        id: '11111111-1111-4111-8111-111111111199',
        name: 'ADANI WILMAR',
        gstin: null,
        address: null,
        city: null,
        state: null,
        pincode: null,
      });
      (prisma.customerOrder as unknown as Record<string, unknown>).findUnique = async () => ({
        id: '99999999-9999-4999-8999-999999999901',
        customerId: '11111111-1111-4111-8111-111111111199',
        status: 'CANCELLED',
      });

      const dispatchToken = app.jwt.sign({
        userId: 'u-disp',
        empCode: 'DSP001',
        name: 'Dispatch Officer',
        tier: 'TIER_2',
        departmentId: 'd-disp',
        departmentCode: 'DISPATCH',
        canViewRates: false,
      });

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/dispatch/challans',
        headers: { authorization: `Bearer ${dispatchToken}` },
        payload: {
          customerId: '11111111-1111-4111-8111-111111111199',
          customerOrderId: '99999999-9999-4999-8999-999999999901',
          items: [
            {
              stockUnitId: '11111111-1111-4111-8111-111111111122',
              qtyPcs: 100,
              qtyBales: 1,
              netKg: 10,
            },
          ],
        },
      });
      assert.equal(res.statusCode, 400);
      assert.match(res.json().error, /cancelled Customer Order/i);
    } finally {
      (prisma.party as unknown as Record<string, unknown>).findUnique = origPartyFindUnique;
      (prisma.customerOrder as unknown as Record<string, unknown>).findUnique = origOrderFindUnique;
      await app.close();
    }
  });

  it('validates all 18 BOPP Bag onboarding keys and masks Freight/Overhead/Discount for non-rate viewers', async () => {
    const sample18Keys = {
      brandGroup: 'FORTUNE' as const,
      partyId: '11111111-1111-4111-8111-111111111199',
      packSizeKg: 26,
      bagWeightKg: 0.098,
      widthMm: 500,
      heightMm: 810,
      coil: 1,
      filmType: 'MATT' as const,
      metalType: 'PET' as const,
      layer1Gsm: 14,
      inkGsm: 2,
      adh1Gsm: 2,
      layer2Gsm: 14,
      adh2Gsm: 15,
      layer3Gsm: 0,
      lamSizeMm: 505,
      lamGaugeGsm: 18,
      lamColour: 'Milky White',
      unlamFabricItemId: '22222222-2222-4222-8222-222222222201',
      fabWidthInch: 19,
      fabHeightInch: 32,
      fabDenier: 800,
      fabMesh: 10,
      fabColor: 'MILKY',
      nivadSpec: 'Orange 20mm',
      threadColor: 'White PP',
      linerSize: '19x33 LDPE 150G',
      linerWeightGms: 28,
      cylinderSpec: '810mm Circum x 510mm Width',
      cylinderCount: 6,
      cylinderStatus: 'READY' as const,
      centreSeal: true,
      centreSealSpec: '15mm Back Seam',
      pinchBottom: true,
      pinchBottomSpec: 'Hot-Melt Step Cut',
      gussetSpec: 'Side Gusset 100mm',
      stitchingTop: 'Open / Hemmed',
      stitchingBottom: 'Double Stitch',
      freightCost: 1.75,
      overheadCost: 2.15,
      discountPct: 5,
      costMethod: 'PER_BAG' as const,
      poTolerancePct: 10,
      poRefBatch: 'PO-26-DEC-BATCH1',
      wipPntKg: 120,
      wipMetPetKg: 80,
      wipLamMtr: 2500,
      wipCsPcs: 400,
      wipPbPcs: 350,
    };

    const masterParsed = createItemSchema.safeParse({
      categoryCode: 'FILM_BAGS',
      displayName: 'FORTUNE ATTA 26KG BOPP',
      baseUom: 'PCS',
      secondaryUom: 'KG',
      boppBagSpec: sample18Keys,
    });
    assert.equal(masterParsed.success, true);

    const bomParsed = upsertBagBomSchema.safeParse({
      itemId: '11111111-1111-4111-8111-111111111101',
      ...sample18Keys,
    });
    assert.equal(bomParsed.success, true);

    // Rate masking verification for Freight, Overhead, Discount
    const masked = sanitizeRates({ spec: sample18Keys }, false);
    assert.equal(masked.spec.freightCost, null);
    assert.equal(masked.spec.overheadCost, null);
    assert.equal(masked.spec.discountPct, null);
    assert.equal(masked.spec.costMethod, 'PER_BAG');
    assert.equal(masked.spec.packSizeKg, 26);
    assert.equal(masked.spec.centreSeal, true);
    assert.equal(masked.spec.pinchBottom, true);

    const unmasked = sanitizeRates({ spec: sample18Keys }, true);
    assert.equal(unmasked.spec.freightCost, 1.75);
    assert.equal(unmasked.spec.overheadCost, 2.15);
    assert.equal(unmasked.spec.discountPct, 5);
  });
});
