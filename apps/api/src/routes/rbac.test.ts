import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  balanceReturnEntrySchema,
  createCustomerOrderSchema,
  createItemSchema,
  createPartySchema,
  emailPoSchema,
  extractCustomerPoSchema,
  inwardEntrySchema,
  outwardEntrySchema,
  receivePoSchema,
  updatePartySchema,
} from '@jps/shared';
import { buildApp } from '../app.js';
import { resolvePricingForLine } from './purchaseOrders.js';
import { resolveReportPeriod } from '../lib/stockReport.js';
import { generatePurchaseOrderPdf } from '../lib/poPdf.js';
import { getMailStatus } from '../lib/mailer.js';
import {
  GEMINI_STRUCTURED_MODELS,
  detectWatermarkFlags,
  extractPoFromTextHeuristic,
  selectRelevantPdfPages,
} from '../lib/customerPoExtractor.js';
import {
  extractVendorBillHeuristic,
  inferRmCategoryFromText,
} from '../lib/vendorInwardExtractor.js';
import {
  computeRestoredUnitAfterOutward,
  computeReversedOpeningStock,
  computeRevertedUnitAfterReturn,
  computeRunningLedgerUpdates,
} from '../lib/ledgerDelete.js';

describe('API Health & Auth Guard', () => {
  it('returns ok on /health', async () => {
    const app = await buildApp();
    const res = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { status: 'ok', service: 'jps-erp-api' });
    await app.close();
  });

  it('blocks unauthenticated access to /api/v1/staff and /api/v1/items', async () => {
    const app = await buildApp();
    const staffRes = await app.inject({ method: 'GET', url: '/api/v1/staff' });
    assert.equal(staffRes.statusCode, 401);

    const itemsRes = await app.inject({ method: 'GET', url: '/api/v1/items' });
    assert.equal(itemsRes.statusCode, 401);
    await app.close();
  });

  it('enforces 3-tier RBAC on JWT-authenticated requests without DB hit', async () => {
    const app = await buildApp();
    const tier3Token = app.jwt.sign({
      userId: 'u3',
      empCode: 'OPR001',
      name: 'Operator',
      tier: 'TIER_3',
      departmentId: 'd1',
      departmentCode: 'STORE',
      canViewRates: false,
    });
    const tier2Token = app.jwt.sign({
      userId: 'u2',
      empCode: 'MGR001',
      name: 'Store Mgr',
      tier: 'TIER_2',
      departmentId: 'd1',
      departmentCode: 'STORE',
      canViewRates: false,
    });

    // Tier 3 cannot access /api/v1/staff or POST /api/v1/items
    const t3Staff = await app.inject({
      method: 'GET',
      url: '/api/v1/staff',
      headers: { authorization: `Bearer ${tier3Token}` },
    });
    assert.equal(t3Staff.statusCode, 403);

    const t3CreateItem = await app.inject({
      method: 'POST',
      url: '/api/v1/items',
      headers: { authorization: `Bearer ${tier3Token}` },
      payload: { categoryCode: 'SOLVENT', displayName: 'TEST' },
    });
    assert.equal(t3CreateItem.statusCode, 403);

    // Tier 2 Store Mgr cannot onboard staff (Tier 1 only) or upsert vendor rates
    const t2CreateStaff = await app.inject({
      method: 'POST',
      url: '/api/v1/staff',
      headers: { authorization: `Bearer ${tier2Token}` },
      payload: {},
    });
    assert.equal(t2CreateStaff.statusCode, 403);

    const t2Rates = await app.inject({
      method: 'POST',
      url: '/api/v1/parties/p1/rates',
      headers: { authorization: `Bearer ${tier2Token}` },
      payload: {},
    });
    assert.equal(t2Rates.statusCode, 403);

    await app.close();
  });

  it('guards Module 2 inventory endpoints and validates inward/outward payloads', async () => {
    const app = await buildApp();
    const unauth = await app.inject({ method: 'GET', url: '/api/v1/inventory/stock' });
    assert.equal(unauth.statusCode, 401);

    const tier3Token = app.jwt.sign({
      userId: 'u3',
      empCode: 'OPR001',
      name: 'Operator',
      tier: 'TIER_3',
      departmentId: 'd1',
      departmentCode: 'STORE',
      canViewRates: false,
    });

    const badInward = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/inward',
      headers: { authorization: `Bearer ${tier3Token}` },
      payload: {
        itemId: '00000000-0000-0000-0000-000000000001',
        grossKg: 10,
        coreKg: 12,
      },
    });
    assert.equal(badInward.statusCode, 400);

    const badOutward = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/outward',
      headers: { authorization: `Bearer ${tier3Token}` },
      payload: {
        stockUnitId: '00000000-0000-0000-0000-000000000001',
        issueKg: 5,
      },
    });
    assert.equal(badOutward.statusCode, 400);

    const badReturnMissingTarget = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/return',
      headers: { authorization: `Bearer ${tier3Token}` },
      payload: {
        departmentCode: 'LAMINATION_PRINTING',
        jobName: 'JOB-101',
        grossKg: 50,
        coreKg: 2,
      },
    });
    assert.equal(badReturnMissingTarget.statusCode, 400);

    const badReturnCoreGtGross = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/return',
      headers: { authorization: `Bearer ${tier3Token}` },
      payload: {
        itemId: '00000000-0000-0000-0000-000000000001',
        departmentCode: 'LAMINATION_PRINTING',
        jobName: 'JOB-101',
        grossKg: 10,
        coreKg: 12,
      },
    });
    assert.equal(badReturnCoreGtGross.statusCode, 400);

    const validFilmOpeningRolls = createItemSchema.safeParse({
      categoryCode: 'PLASTIC_FILM',
      displayName: '670 PET 12 MICRON',
      openingStock: {
        rolls: [
          { netKg: 100, mtr: 4000 },
          { netKg: 200, mtr: 8000 },
        ],
      },
    });
    assert.equal(validFilmOpeningRolls.success, true);

    const validFilmInwardRolls = inwardEntrySchema.safeParse({
      itemId: '00000000-0000-0000-0000-000000000001',
      rolls: [
        { rollNo: 'R-1', netKg: 100, mtr: 4000 },
        { rollNo: 'R-2', netKg: 200, mtr: 8000 },
      ],
    });
    assert.equal(validFilmInwardRolls.success, true);

    const validBatchOutward = outwardEntrySchema.safeParse({
      departmentCode: 'LAMINATION_PRINTING',
      jobName: 'ADANI JOB-1',
      items: [
        { stockUnitId: '00000000-0000-0000-0000-000000000001', issueKg: 100, issueMtr: 3844.68, balanceRoll: false },
        { stockUnitId: '00000000-0000-0000-0000-000000000002', issueKg: 150, issueMtr: 5767, balanceRoll: true },
      ],
    });
    assert.equal(validBatchOutward.success, true);

    const dupBatchOutward = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/outward',
      headers: { authorization: `Bearer ${tier3Token}` },
      payload: {
        departmentCode: 'LAMINATION_PRINTING',
        jobName: 'ADANI JOB-1',
        items: [
          { stockUnitId: '00000000-0000-0000-0000-000000000001', issueKg: 50, balanceRoll: false },
          { stockUnitId: '00000000-0000-0000-0000-000000000001', issueKg: 50, balanceRoll: false },
        ],
      },
    });
    assert.equal(dupBatchOutward.statusCode, 400);

    await app.close();
  });

  it('guards Module 3 production verification and validates job payloads', async () => {
    const app = await buildApp();
    const unauth = await app.inject({ method: 'GET', url: '/api/v1/production/jobs' });
    assert.equal(unauth.statusCode, 401);

    const tier3Token = app.jwt.sign({
      userId: 'u3',
      empCode: 'OPR001',
      name: 'Operator',
      tier: 'TIER_3',
      departmentId: 'd1',
      departmentCode: 'EXTRUSION_LOOMS',
      canViewRates: false,
    });

    // Tier 3 cannot verify jobs
    const verifyAttempt = await app.inject({
      method: 'POST',
      url: '/api/v1/production/jobs/job1/verify',
      headers: { authorization: `Bearer ${tier3Token}` },
    });
    assert.equal(verifyAttempt.statusCode, 403);

    // Invalid production job (empty inputs/outputs)
    const badJob = await app.inject({
      method: 'POST',
      url: '/api/v1/production/jobs',
      headers: { authorization: `Bearer ${tier3Token}` },
      payload: { jobType: 'LAMINATION', jobName: 'TEST', inputs: [], outputs: [] },
    });
    assert.equal(badJob.statusCode, 400);

    await app.close();
  });

  it('enforces Module 4 PO 3-tier workflow (Tier 1 OK/Amend vs Tier 2 Send)', async () => {
    const app = await buildApp();
    const unauth = await app.inject({ method: 'GET', url: '/api/v1/purchase-orders' });
    assert.equal(unauth.statusCode, 401);

    const tier2Token = app.jwt.sign({
      userId: 'u2',
      empCode: 'MGR001',
      name: 'Store Mgr',
      tier: 'TIER_2',
      departmentId: 'd1',
      departmentCode: 'STORE',
      canViewRates: false,
    });
    const tier3Token = app.jwt.sign({
      userId: 'u3',
      empCode: 'OPR001',
      name: 'Operator',
      tier: 'TIER_3',
      departmentId: 'd1',
      departmentCode: 'STORE',
      canViewRates: false,
    });

    // Tier 2 cannot call /approve (Tier 1 only)
    const t2Approve = await app.inject({
      method: 'POST',
      url: '/api/v1/purchase-orders/po1/approve',
      headers: { authorization: `Bearer ${tier2Token}` },
      payload: {},
    });
    assert.equal(t2Approve.statusCode, 403);

    // Tier 3 cannot call /send (Tier 1/2 only)
    const t3Send = await app.inject({
      method: 'POST',
      url: '/api/v1/purchase-orders/po1/send',
      headers: { authorization: `Bearer ${tier3Token}` },
    });
    assert.equal(t3Send.statusCode, 403);

    await app.close();
  });

  it('strictly isolates Store-only staff from Overview, Masters mutations, Production & POs', async () => {
    const app = await buildApp();
    const storeMgrToken = app.jwt.sign({
      userId: 'u-store-mgr',
      empCode: 'MGR001',
      name: 'Store Mgr',
      tier: 'TIER_2',
      departmentId: 'd-store',
      departmentCode: 'STORE',
      canViewRates: false,
      allowedModules: [],
    });
    const prodMgrToken = app.jwt.sign({
      userId: 'u-prod-mgr',
      empCode: 'MGR003',
      name: 'Loom Sup',
      tier: 'TIER_2',
      departmentId: 'd-loom',
      departmentCode: 'EXTRUSION_LOOMS',
      canViewRates: false,
      allowedModules: [],
    });

    // Store-only user cannot access Factory Overview, Staff, Production, or Procurement POs
    const ov = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard/summary',
      headers: { authorization: `Bearer ${storeMgrToken}` },
    });
    assert.equal(ov.statusCode, 403);

    const st = await app.inject({
      method: 'GET',
      url: '/api/v1/staff',
      headers: { authorization: `Bearer ${storeMgrToken}` },
    });
    assert.equal(st.statusCode, 403);

    const pr = await app.inject({
      method: 'GET',
      url: '/api/v1/production/jobs',
      headers: { authorization: `Bearer ${storeMgrToken}` },
    });
    assert.equal(pr.statusCode, 403);

    const po = await app.inject({
      method: 'GET',
      url: '/api/v1/purchase-orders',
      headers: { authorization: `Bearer ${storeMgrToken}` },
    });
    assert.equal(po.statusCode, 403);

    // Production-only user cannot access Store Stock summary or Store Inward
    const invStock = await app.inject({
      method: 'GET',
      url: '/api/v1/inventory/stock',
      headers: { authorization: `Bearer ${prodMgrToken}` },
    });
    assert.equal(invStock.statusCode, 403);

    const invInward = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/inward',
      headers: { authorization: `Bearer ${prodMgrToken}` },
      payload: {},
    });
    assert.equal(invInward.statusCode, 403);

    // Store-only user cannot access Dispatch & Bag Conversion endpoints
    const storeDisp = await app.inject({
      method: 'GET',
      url: '/api/v1/dispatch/summary',
      headers: { authorization: `Bearer ${storeMgrToken}` },
    });
    assert.equal(storeDisp.statusCode, 403);

    await app.close();
  });

  it('guards Module 5 Finishing & Dispatch endpoints and enforces Dispatch-only RBAC isolation', async () => {
    const app = await buildApp();

    const unauthDisp = await app.inject({ method: 'GET', url: '/api/v1/dispatch/summary' });
    assert.equal(unauthDisp.statusCode, 401);

    const dispatchClerkToken = app.jwt.sign({
      userId: 'u-disp-1',
      empCode: 'OPR003',
      name: 'Sunil Dispatch Clerk',
      tier: 'TIER_3',
      departmentId: 'd-disp',
      departmentCode: 'DISPATCH',
      canViewRates: false,
      allowedModules: [],
    });

    // Dispatch-only user cannot access Store Stock, Production, POs, or Staff Admin
    const dispToStore = await app.inject({
      method: 'GET',
      url: '/api/v1/inventory/stock',
      headers: { authorization: `Bearer ${dispatchClerkToken}` },
    });
    assert.equal(dispToStore.statusCode, 403);

    const dispToProd = await app.inject({
      method: 'GET',
      url: '/api/v1/production/jobs',
      headers: { authorization: `Bearer ${dispatchClerkToken}` },
    });
    assert.equal(dispToProd.statusCode, 403);

    const dispToPo = await app.inject({
      method: 'GET',
      url: '/api/v1/purchase-orders',
      headers: { authorization: `Bearer ${dispatchClerkToken}` },
    });
    assert.equal(dispToPo.statusCode, 403);

    // Dispatch clerk CAN reach Bag Conversion & Dispatch Challan validation handlers
    const badRun = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/runs',
      headers: { authorization: `Bearer ${dispatchClerkToken}` },
      payload: {
        stage: 'CUTTING',
        jobName: 'TEST BAG',
        fgItemId: 'not-a-uuid',
        outputBagPcs: 0,
        outputGrossKg: 10,
        inputs: [],
      },
    });
    assert.equal(badRun.statusCode, 400);

    const badChallan = await app.inject({
      method: 'POST',
      url: '/api/v1/dispatch/challans',
      headers: { authorization: `Bearer ${dispatchClerkToken}` },
      payload: {
        customerId: 'not-a-uuid',
        items: [],
      },
    });
    assert.equal(badChallan.statusCode, 400);

    await app.close();
  });

  it('guards Module 6 Notification & Support Ticket endpoints and validates ticket payloads', async () => {
    const app = await buildApp();

    const unauthNotif = await app.inject({ method: 'GET', url: '/api/v1/notifications' });
    assert.equal(unauthNotif.statusCode, 401);

    const unauthTicket = await app.inject({ method: 'GET', url: '/api/v1/tickets' });
    assert.equal(unauthTicket.statusCode, 401);

    const oprToken = app.jwt.sign({
      userId: 'u-opr-1',
      empCode: 'OPR001',
      name: 'Vikram Store Operator',
      tier: 'TIER_3',
      departmentId: 'd-store',
      departmentCode: 'STORE',
      canViewRates: false,
      allowedModules: [],
    });

    // Any authenticated operator can submit tickets (validation fires -> 400 instead of 403)
    const badTicket = await app.inject({
      method: 'POST',
      url: '/api/v1/tickets',
      headers: { authorization: `Bearer ${oprToken}` },
      payload: { title: 'x', description: '' },
    });
    assert.equal(badTicket.statusCode, 400);

    await app.close();
  });

  it('guards User Profile & Team Directory endpoints and rejects unsafe SVG avatar payloads', async () => {
    const app = await buildApp();

    const unauthTeam = await app.inject({ method: 'GET', url: '/api/v1/team' });
    assert.equal(unauthTeam.statusCode, 401);

    const unauthMe = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/me',
      payload: { name: 'Hacker' },
    });
    assert.equal(unauthMe.statusCode, 401);

    const oprToken = app.jwt.sign({
      userId: 'u-opr-1',
      empCode: 'OPR001',
      name: 'Vikram Store Operator',
      tier: 'TIER_3',
      departmentId: 'd-store',
      departmentCode: 'STORE',
      canViewRates: false,
      allowedModules: [],
    });

    // Reject SVG data URIs to avoid XSS via inline avatar images
    const badSvgAvatar = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${oprToken}` },
      payload: {
        name: 'Vikram Operator',
        avatarUrl: 'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+',
      },
    });
    assert.equal(badSvgAvatar.statusCode, 400);

    // Reject javascript: URLs
    const badJsAvatar = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${oprToken}` },
      payload: {
        name: 'Vikram Operator',
        avatarUrl: 'javascript:alert(1)',
      },
    });
    assert.equal(badJsAvatar.statusCode, 400);

    // Instant avatar endpoint requires auth and rejects unsafe SVG URI
    const unauthAvatar = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/me/avatar',
      payload: { avatarUrl: null },
    });
    assert.equal(unauthAvatar.statusCode, 401);

    const badInstantSvg = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/me/avatar',
      headers: { authorization: `Bearer ${oprToken}` },
      payload: {
        avatarUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      },
    });
    assert.equal(badInstantSvg.statusCode, 400);

    await app.close();
  });

  it('resolves Daily / Monthly / Yearly / FY periods and enforces Stock Reports RBAC', async () => {
    const leapFeb = resolveReportPeriod({ periodType: 'MONTHLY', month: '2024-02' });
    assert.equal(leapFeb.ok, true);
    if (leapFeb.ok) {
      assert.equal(leapFeb.value.startDate, '2024-02-01');
      assert.equal(leapFeb.value.endDate, '2024-02-29');
    }

    const fy = resolveReportPeriod({ periodType: 'YEARLY', year: '2026', yearMode: 'FY' });
    assert.equal(fy.ok, true);
    if (fy.ok) {
      assert.equal(fy.value.startDate, '2026-04-01');
      assert.equal(fy.value.endDate, '2027-03-31');
    }

    const badCustom = resolveReportPeriod({ periodType: 'CUSTOM', from: '2026-12-15', to: '2026-12-01' });
    assert.equal(badCustom.ok, false);

    const app = await buildApp();

    const unauth = await app.inject({ method: 'GET', url: '/api/v1/inventory/reports' });
    assert.equal(unauth.statusCode, 401);

    const prodMgrToken = app.jwt.sign({
      userId: 'u-prod-mgr',
      empCode: 'MGR003',
      name: 'Loom Sup',
      tier: 'TIER_2',
      departmentId: 'd-loom',
      departmentCode: 'EXTRUSION_LOOMS',
      canViewRates: false,
      allowedModules: [],
    });
    const prodBlocked = await app.inject({
      method: 'GET',
      url: '/api/v1/inventory/reports?periodType=MONTHLY&month=2026-12',
      headers: { authorization: `Bearer ${prodMgrToken}` },
    });
    assert.equal(prodBlocked.statusCode, 403);

    const storeOprToken = app.jwt.sign({
      userId: 'u-opr-1',
      empCode: 'OPR001',
      name: 'Vikram Store Operator',
      tier: 'TIER_3',
      departmentId: 'd-store',
      departmentCode: 'STORE',
      canViewRates: false,
      allowedModules: [],
    });
    const badPeriod = await app.inject({
      method: 'GET',
      url: '/api/v1/inventory/reports?periodType=MONTHLY&month=invalid',
      headers: { authorization: `Bearer ${storeOprToken}` },
    });
    assert.equal(badPeriod.statusCode, 400);

    await app.close();
  });

  it('supports MANUFACTURER and multi-role VENDOR + MANUFACTURER party payloads & guards', async () => {
    const dual = createPartySchema.safeParse({
      name: 'SIEGWERK INDIA PVT LTD',
      roles: ['VENDOR', 'MANUFACTURER'],
      gstin: '08AABCS1234K1Z5',
      pincode: '301707',
    });
    assert.equal(dual.success, true);

    const mfgOnly = createPartySchema.safeParse({
      name: 'DIC INKS MANUFACTURING',
      roles: ['MANUFACTURER'],
    });
    assert.equal(mfgOnly.success, true);

    const patchDual = updatePartySchema.safeParse({
      roles: ['VENDOR', 'MANUFACTURER'],
    });
    assert.equal(patchDual.success, true);

    const emptyRoles = createPartySchema.safeParse({
      name: 'NO ROLE CO',
      roles: [],
    });
    assert.equal(emptyRoles.success, false);

    const app = await buildApp();
    const adminToken = app.jwt.sign({
      userId: 'u-admin',
      empCode: 'OWN001',
      name: 'Manoj Admin',
      tier: 'TIER_1',
      departmentId: 'd-admin',
      departmentCode: 'ACCOUNTS_ADMIN',
      canViewRates: true,
    });
    const tier3Token = app.jwt.sign({
      userId: 'u-opr',
      empCode: 'OPR001',
      name: 'Operator',
      tier: 'TIER_3',
      departmentId: 'd-store',
      departmentCode: 'STORE',
      canViewRates: false,
    });

    const badRoleFilter = await app.inject({
      method: 'GET',
      url: '/api/v1/parties?role=UNKNOWN_ROLE',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(badRoleFilter.statusCode, 400);

    const t3PatchBlocked = await app.inject({
      method: 'PATCH',
      url: '/api/v1/parties/p1',
      headers: { authorization: `Bearer ${tier3Token}` },
      payload: { roles: ['VENDOR', 'MANUFACTURER'] },
    });
    assert.equal(t3PatchBlocked.statusCode, 403);

    const badPatchBody = await app.inject({
      method: 'PATCH',
      url: '/api/v1/parties/p1',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { roles: [] },
    });
    assert.equal(badPatchBody.statusCode, 400);

    await app.close();
  });

  it('preserves manual unitPrice for JPS_DECIDED and leaves BLANK null when allowManualOverride is true', async () => {
    const jpsDecided = await resolvePricingForLine('item-1', 'supp-1', 'JPS_DECIDED', 240, true);
    assert.equal(jpsDecided.unitPrice, 240);

    const jpsZero = await resolvePricingForLine('item-1', 'supp-1', 'JPS_DECIDED', 0, true);
    assert.equal(jpsZero.unitPrice, 0);

    const blankLine = await resolvePricingForLine('item-1', 'supp-1', 'BLANK', 500, true);
    assert.equal(blankLine.unitPrice, null);
  });

  it('validates multi-item batch GRN payloads and preserves single-item legacy compatibility', async () => {
    const item1 = '11111111-1111-4111-8111-111111111111';
    const item2 = '22222222-2222-4222-8222-222222222222';

    const validBatch = receivePoSchema.safeParse({
      invoiceDetail: 'INV-9001 / 12-Dec-26',
      receivedDate: '2026-12-12',
      remark: 'Gate entry lot',
      items: [
        { poItemId: item1, qtyReceived: 2, grossKg: 45, coreKg: 5, rollNo: 'LOT-A1' },
        { poItemId: item2, qtyReceived: 5, grossKg: 112.5, coreKg: 2.5, remark: 'Clean drums' },
      ],
    });
    assert.equal(validBatch.success, true);

    const legacySingle = receivePoSchema.safeParse({
      poItemId: item1,
      invoiceDetail: 'CH-102',
      qtyReceived: 1,
      grossKg: 25,
      coreKg: 2,
    });
    assert.equal(legacySingle.success, true);

    const emptyBatch = receivePoSchema.safeParse({
      invoiceDetail: 'INV-9002',
      items: [],
    });
    assert.equal(emptyBatch.success, false);

    const badWeightBatch = receivePoSchema.safeParse({
      invoiceDetail: 'INV-9003',
      items: [
        { poItemId: item1, qtyReceived: 1, grossKg: 25, coreKg: 2 },
        { poItemId: item2, qtyReceived: 1, grossKg: 5, coreKg: 5 },
      ],
    });
    assert.equal(badWeightBatch.success, false);

    const app = await buildApp();
    const adminToken = app.jwt.sign({
      userId: 'u-admin',
      empCode: 'OWN001',
      name: 'Manoj Admin',
      tier: 'TIER_1',
      departmentId: 'd-admin',
      departmentCode: 'ACCOUNTS_ADMIN',
      canViewRates: true,
    });

    const apiRejectEmpty = await app.inject({
      method: 'POST',
      url: '/api/v1/purchase-orders/po-1/receive',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { invoiceDetail: 'INV-9002', items: [] },
    });
    assert.equal(apiRejectEmpty.statusCode, 400);

    const apiRejectBadWeight = await app.inject({
      method: 'POST',
      url: '/api/v1/purchase-orders/po-1/receive',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        invoiceDetail: 'INV-9003',
        items: [{ poItemId: item1, qtyReceived: 2, grossKg: 4, coreKg: 5 }],
      },
    });
    assert.equal(apiRejectBadWeight.statusCode, 400);

    await app.close();
  });

  it('generates official PO PDFs, validates PO email payloads, and enforces dispatch RBAC', async () => {
    const validMail = emailPoSchema.safeParse({
      to: 'sales@sakata.example.com',
      cc: ['accounts@jps.example.com'],
      subject: 'PO SAKATA-2612-382',
      message: 'Please supply on schedule.',
      autoRelease: true,
    });
    assert.equal(validMail.success, true);

    const badMail = emailPoSchema.safeParse({
      to: 'not-an-email',
      cc: ['bad-cc'],
    });
    assert.equal(badMail.success, false);

    const samplePo = {
      poNumber: 'SAKATA-2612-382',
      poDate: '2026-12-12',
      expectedDeliveryDate: '2026-12-15',
      concernedDepartment: 'LAMINATION_PRINTING',
      status: 'RELEASED',
      gstType: 'INTRA',
      freightCharges: 0,
      paymentTerms: '30 Days from GRN',
      freightTerms: 'FOR Factory Gate',
      supplier: {
        name: 'SAKATA INX INDIA',
        partyCode: 'VND-SAKATA',
        email: 'sales@sakata.example.com',
        city: 'Bhiwadi',
        state: 'Rajasthan',
        pincode: '301707',
        gstin: '08AAACS4521D1Z4',
      },
      items: [
        {
          sNo: 1,
          descriptionOverride: 'MEDIUM (XGL 0365 PR 24)',
          hsnCode: '3215',
          pricingMode: 'JPS_DECIDED',
          unitPrice: 240,
          gstRate: 18,
          orderedQty: 40,
          uom: 'KG',
          tolerance: '5%',
          item: { displayName: 'MEDIUM (XGL 0365 PR 24)' },
        },
      ],
    };
    const company = {
      legalName: 'JPS Packaging Pvt. Ltd.',
      addressLine: 'Plot SP-1',
      city: 'Bhiwadi',
      state: 'Rajasthan',
      pincode: '301707',
      gstin: '08AABCJ0000A1Z5',
    };

    const withRates = await generatePurchaseOrderPdf(samplePo, company, { includeRates: true });
    assert.equal(withRates.filename, 'PO-SAKATA-2612-382.pdf');
    assert.equal(withRates.buffer.subarray(0, 5).toString('utf8'), '%PDF-');
    assert.ok(withRates.buffer.length > 1000);
    assert.equal(withRates.totals.taxableSubtotal, 9600);
    assert.equal(withRates.totals.grandTotal, 11328);

    const maskedRates = await generatePurchaseOrderPdf(samplePo, company, { includeRates: false });
    assert.equal(maskedRates.totals.grandTotal, 0);

    const origHost = process.env.SMTP_HOST;
    const origUser = process.env.SMTP_USER;
    const origPass = process.env.SMTP_PASS;
    try {
      delete process.env.SMTP_HOST;
      delete process.env.SMTP_USER;
      delete process.env.SMTP_PASS;
      assert.equal(getMailStatus().smtpConfigured, false);

      process.env.SMTP_HOST = 'smtp.example.com';
      process.env.SMTP_USER = 'buyer@example.com';
      process.env.SMTP_PASS = 'secret';
      const configured = getMailStatus();
      assert.equal(configured.smtpConfigured, true);
      assert.equal(configured.fromAddress, 'buyer@example.com');
    } finally {
      if (origHost !== undefined) process.env.SMTP_HOST = origHost;
      else delete process.env.SMTP_HOST;
      if (origUser !== undefined) process.env.SMTP_USER = origUser;
      else delete process.env.SMTP_USER;
      if (origPass !== undefined) process.env.SMTP_PASS = origPass;
      else delete process.env.SMTP_PASS;
    }

    const app = await buildApp();
    const adminToken = app.jwt.sign({
      userId: 'u-admin',
      empCode: 'OWN001',
      name: 'Manoj Admin',
      tier: 'TIER_1',
      departmentId: 'd-admin',
      departmentCode: 'ACCOUNTS_ADMIN',
      canViewRates: true,
    });
    const tier3Token = app.jwt.sign({
      userId: 'u-opr',
      empCode: 'OPR001',
      name: 'Operator',
      tier: 'TIER_3',
      departmentId: 'd-lam',
      departmentCode: 'LAMINATION_PRINTING',
      canViewRates: false,
      allowedModules: ['PROCUREMENT'],
    });
    const storeOnlyToken = app.jwt.sign({
      userId: 'u-store',
      empCode: 'STR001',
      name: 'Store Clerk',
      tier: 'TIER_3',
      departmentId: 'd-store',
      departmentCode: 'STORE',
      canViewRates: false,
      allowedModules: ['STORE'],
    });

    const unauthStatus = await app.inject({ method: 'GET', url: '/api/v1/purchase-orders/mail-status' });
    assert.equal(unauthStatus.statusCode, 401);

    const storeBlocked = await app.inject({
      method: 'GET',
      url: '/api/v1/purchase-orders/mail-status',
      headers: { authorization: `Bearer ${storeOnlyToken}` },
    });
    assert.equal(storeBlocked.statusCode, 403);

    const okStatus = await app.inject({
      method: 'GET',
      url: '/api/v1/purchase-orders/mail-status',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(okStatus.statusCode, 200);

    const unauthPdf = await app.inject({ method: 'GET', url: '/api/v1/purchase-orders/po-1/pdf' });
    assert.equal(unauthPdf.statusCode, 401);

    const t3EmailBlocked = await app.inject({
      method: 'POST',
      url: '/api/v1/purchase-orders/po-1/email',
      headers: { authorization: `Bearer ${tier3Token}` },
      payload: { to: 'sales@sakata.example.com' },
    });
    assert.equal(t3EmailBlocked.statusCode, 403);

    const badEmailPayload = await app.inject({
      method: 'POST',
      url: '/api/v1/purchase-orders/po-1/email',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { to: 'bad-email' },
    });
    assert.equal(badEmailPayload.statusCode, 400);

    if (!process.env.SMTP_HOST) {
      const noSmtpRes = await app.inject({
        method: 'POST',
        url: '/api/v1/purchase-orders/po-1/email',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { to: 'sales@sakata.example.com', autoRelease: true },
      });
      assert.equal(noSmtpRes.statusCode, 422);
    }

    await app.close();
  });

  it('validates multi-RM suppliedCategories on parties and guards categoryCode filter', async () => {
    const validMultiRm = createPartySchema.safeParse({
      name: 'SAKATA INX',
      roles: ['VENDOR', 'MANUFACTURER'],
      suppliedCategories: ['INK', 'SOLVENT', 'PLASTIC_FILM'],
    });
    assert.equal(validMultiRm.success, true);

    const invalidRm = createPartySchema.safeParse({
      name: 'BAD RM VENDOR',
      roles: ['VENDOR'],
      suppliedCategories: ['NON_EXISTENT_RM'],
    });
    assert.equal(invalidRm.success, false);

    const validPatchRm = updatePartySchema.safeParse({
      suppliedCategories: ['PLASTIC_GRANULES', 'LINER'],
    });
    assert.equal(validPatchRm.success, true);

    const invalidPatchRm = updatePartySchema.safeParse({
      suppliedCategories: ['UNKNOWN_CODE'],
    });
    assert.equal(invalidPatchRm.success, false);

    const app = await buildApp();
    const adminToken = app.jwt.sign({
      userId: 'u-admin',
      empCode: 'OWN001',
      name: 'Manoj Admin',
      tier: 'TIER_1',
      departmentId: 'd-admin',
      departmentCode: 'ACCOUNTS_ADMIN',
      canViewRates: true,
    });

    const badCatQuery = await app.inject({
      method: 'GET',
      url: '/api/v1/parties?role=VENDOR&categoryCode=FAKE_RM',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(badCatQuery.statusCode, 400);

    const badPatchPayload = await app.inject({
      method: 'PATCH',
      url: '/api/v1/parties/p1',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { suppliedCategories: ['FAKE_RM'] },
    });
    assert.equal(badPatchPayload.statusCode, 400);

    await app.close();
  });

  it('validates multi-roll balance return payloads (batch Original Rolls, Net-only Plastic Film, and By-Item RET rolls)', async () => {
    const unit1 = '11111111-1111-4111-8111-111111111111';
    const unit2 = '22222222-2222-4222-8222-222222222222';
    const item1 = '33333333-3333-4333-8333-333333333333';

    const validBatchUnits = balanceReturnEntrySchema.safeParse({
      departmentCode: 'LAMINATION_PRINTING',
      jobName: 'JOB-RET-101',
      mtrMode: 'AUTO',
      items: [
        { stockUnitId: unit1, netKg: 35.5, grossKg: 0, coreKg: 0, mtr: 2087 },
        { stockUnitId: unit2, grossKg: 42, coreKg: 2, mtr: 0 },
      ],
    });
    assert.equal(validBatchUnits.success, true);

    const validByItemMultiRet = balanceReturnEntrySchema.safeParse({
      departmentCode: 'LAMINATION_PRINTING',
      jobName: 'JOB-RET-102',
      itemId: item1,
      mtrMode: 'AUTO',
      rolls: [
        { rollNo: 'RET-1', netKg: 25, mtr: 1469.72 },
        { rollNo: 'RET-2', netKg: 40, mtr: 2351.56 },
      ],
    });
    assert.equal(validByItemMultiRet.success, true);

    const badBatchWeights = balanceReturnEntrySchema.safeParse({
      departmentCode: 'LAMINATION_PRINTING',
      jobName: 'JOB-RET-BAD',
      items: [{ stockUnitId: unit1, grossKg: 2, coreKg: 5, mtr: 0 }],
    });
    assert.equal(badBatchWeights.success, false);

    const app = await buildApp();
    const adminToken = app.jwt.sign({
      userId: 'u-admin',
      empCode: 'OWN001',
      name: 'Manoj Admin',
      tier: 'TIER_1',
      departmentId: 'd-admin',
      departmentCode: 'ACCOUNTS_ADMIN',
      canViewRates: true,
    });

    const dupUnitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/return',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        departmentCode: 'LAMINATION_PRINTING',
        jobName: 'JOB-DUP-UNIT',
        items: [
          { stockUnitId: unit1, netKg: 10, grossKg: 0, coreKg: 0, mtr: 500 },
          { stockUnitId: unit1, netKg: 15, grossKg: 0, coreKg: 0, mtr: 750 },
        ],
      },
    });
    assert.equal(dupUnitRes.statusCode, 400);

    const dupRollNoRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/return',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        departmentCode: 'LAMINATION_PRINTING',
        jobName: 'JOB-DUP-ROLLNO',
        itemId: item1,
        mtrMode: 'MANUAL',
        rolls: [
          { rollNo: 'RET-SAME', netKg: 12, mtr: 600 },
          { rollNo: 'RET-SAME', netKg: 18, mtr: 900 },
        ],
      },
    });
    assert.equal(dupRollNoRes.statusCode, 400);

    await app.close();
  });
});

describe('Module 7 AI Customer PO Intake & Guardrails', () => {
  it('trims boilerplate STCPO pages while preserving item tables and QC spec pages', () => {
    const pages = [
      'Purchase Order Header #4500076215 Buyer Zydus Wellness',
      'Line Items HSN 39232990 Basic Price 27900 TS',
      'Tax Summary CGST SGST Grand Total',
      'STCPO STANDARD TERMS AND CONDITIONS Force Majeure Arbitration',
      'GENERAL TERMS AND CONDITIONS Anti Bribery Confidentiality',
      'SAFETY INSTRUCTIONS Indemnity Jurisdiction',
      'DETAILED GUIDELINES Termination',
      'QC PARAMETERS Size 21.5x42 Weight GMS 240 Micron 18',
    ];
    const selected = selectRelevantPdfPages(pages, 8);
    assert.deepEqual(selected, [1, 2, 3, 8]);
  });

  it('detects DRAFT/UNAUTHORIZED watermarks and excludes JPS GSTIN in heuristic fallback', () => {
    const flags = detectWatermarkFlags('WARNING: DRAFT PO - NOT VALID FOR SUPPLY');
    assert.equal(flags.includes('DRAFT_PO'), true);
    assert.equal(flags.includes('NOT_VALID_FOR_SUPPLY'), true);

    const draft = extractPoFromTextHeuristic(
      [
        'GOODRICH CEREALS LIMITED',
        'GSTIN: 06AAACG1234K1Z8',
        'PO No: GCL/2026/916 Date: 18/12/2026',
        'Vendor: JPS PLASTICS PVT LTD GSTIN: 09AAACJ3433B1Z2',
        '25 KG BOPP LAMINATED PP BAG 20000 NOS 14.50',
        'Grand Total: INR 342200.00',
      ].join('\n'),
      'PO_916.pdf'
    );
    assert.equal(draft.poNumber, 'GCL/2026/916');
    assert.equal(draft.buyerGstin, '06AAACG1234K1Z8');
    assert.equal(draft.buyerPan, 'AAACG1234K');
    assert.equal(draft.items[0].orderedQty, 20000);
    assert.equal(draft.items[0].uom, 'NOS');
  });

  it('enforces RBAC, watermark ack, and inline new-customer guardrails on /api/v1/customer-orders', async () => {
    const validExtract = extractCustomerPoSchema.safeParse({
      fileName: 'po.pdf',
      mimeType: 'application/pdf',
      fileBase64: 'JVBERi0xLjQKJcOkw7zDtsOf',
    });
    assert.equal(validExtract.success, true);

    const validOrder = createCustomerOrderSchema.safeParse({
      poNumber: 'PO-2026-101',
      poDate: '2026-12-20',
      inlineNewCustomer: { name: 'Akross Agri Pvt Ltd', gstin: '27AAACA1111B1Z2' },
      items: [{ sNo: 1, itemDescription: '10kg BOPP Bag', orderedQty: 5000, uom: 'NOS', unitRate: 12 }],
    });
    assert.equal(validOrder.success, true);

    const app = await buildApp();
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/customer-orders' })).statusCode, 401);

    const tier3Token = app.jwt.sign({
      userId: 'u3',
      empCode: 'OPR002',
      name: 'Dispatch Opr',
      tier: 'TIER_3',
      departmentId: 'd-disp',
      departmentCode: 'DISPATCH',
      canViewRates: false,
    });
    const tier2Token = app.jwt.sign({
      userId: 'u2',
      empCode: 'MGR002',
      name: 'Dispatch Mgr',
      tier: 'TIER_2',
      departmentId: 'd-disp',
      departmentCode: 'DISPATCH',
      canViewRates: false,
    });
    const adminToken = app.jwt.sign({
      userId: 'u-admin',
      empCode: 'OWN001',
      name: 'Manoj Admin',
      tier: 'TIER_1',
      departmentId: 'd-admin',
      departmentCode: 'ACCOUNTS_ADMIN',
      canViewRates: true,
    });

    // Only Tier 1 Admin can change Gemini API config & only VIEW_RATES roles can view AI billing telemetry
    const t2AiCfg = await app.inject({
      method: 'PUT',
      url: '/api/v1/customer-orders/ai-config',
      headers: { authorization: `Bearer ${tier2Token}` },
      payload: { geminiApiKey: 'test-key' },
    });
    assert.equal(t2AiCfg.statusCode, 403);

    const t2AiUsage = await app.inject({
      method: 'GET',
      url: '/api/v1/customer-orders/ai-usage',
      headers: { authorization: `Bearer ${tier2Token}` },
    });
    assert.equal(t2AiUsage.statusCode, 403);

    // Tier 3 cannot onboard a brand-new Customer directly (requires Tier 1/2 PARTY_CREATE)
    const t3NewCust = await app.inject({
      method: 'POST',
      url: '/api/v1/customer-orders',
      headers: { authorization: `Bearer ${tier3Token}` },
      payload: {
        poNumber: 'PO-NEW-CUST',
        poDate: '2026-12-20',
        inlineNewCustomer: { name: 'Unboarded Co' },
        items: [{ sNo: 1, itemDescription: 'Bag', orderedQty: 100, uom: 'NOS', unitRate: 10 }],
      },
    });
    assert.equal(t3NewCust.statusCode, 403);

    // Confirmed PO with DRAFT watermark warning requires explicit watermarkAck checkbox
    const unackedWatermark = await app.inject({
      method: 'POST',
      url: '/api/v1/customer-orders',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        poNumber: 'PO-DRAFT-MARK',
        poDate: '2026-12-20',
        status: 'CONFIRMED',
        aiWarnings: ['Document watermark / notice detected: DRAFT_PO'],
        watermarkAck: false,
        inlineNewCustomer: { name: 'Draft Customer' },
        items: [{ sNo: 1, itemDescription: 'Bag', orderedQty: 100, uom: 'NOS', unitRate: 10 }],
      },
    });
    assert.equal(unackedWatermark.statusCode, 400);

    await app.close();
  });

  it('infers RM categories, parses vendor bill heuristics without self-GSTIN, and enforces Store & Tier-2 RBAC', async () => {
    assert.equal(inferRmCategoryFromText('BOPP FILM 12 MIC', '39202020'), 'PLASTIC_FILM');
    assert.equal(inferRmCategoryFromText('XGL-0365 MEDIUM', '32151990'), 'INK');
    assert.equal(inferRmCategoryFromText('TOLUENE', '29023000'), 'SOLVENT');
    assert.equal(inferRmCategoryFromText('KRAFT PAPER 100 GSM', '4804'), 'PAPER');
    assert.equal(inferRmCategoryFromText('PP 19 T G UNLAMINATED FABRIC', '39269080'), 'UNLAM_FABRIC_PUR');

    const heuristic = extractVendorBillHeuristic(`
      Supplier: JAGRITI PLASTICS GSTIN: 09AAAFJ1234K1Z5
      Buyer: JPS PLASTICS PVT LTD GSTIN: 09AAACJ3433B1Z2
      Invoice No: JP/26-27/1142 Order No: 3301
      Vehicle No: UP17AT4921 Grand Total: 1,89,567.00
    `);
    assert.equal(heuristic.vendorGstin, '09AAAFJ1234K1Z5');
    assert.equal(heuristic.invoiceNumber, 'JP/26-27/1142');
    assert.equal(heuristic.poNumber, '3301');
    assert.equal(heuristic.vehicleNo, 'UP17AT4921');
    assert.equal(heuristic.grandTotal, 189567);

    const app = await buildApp();
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/inventory/ai-inward/docs' })).statusCode, 401);

    // User outside STORE module (Dispatch Tier 3) must be blocked by requireModule('STORE')
    const dispatchToken = app.jwt.sign({
      userId: 'u-disp',
      empCode: 'OPR002',
      name: 'Dispatch Opr',
      tier: 'TIER_3',
      departmentId: 'd-disp',
      departmentCode: 'DISPATCH',
      canViewRates: false,
    });
    const noStoreRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/ai-inward/extract',
      headers: { authorization: `Bearer ${dispatchToken}` },
      payload: {
        fileName: 'bill.png',
        mimeType: 'image/png',
        fileBase64: Buffer.from('test').toString('base64'),
      },
    });
    assert.equal(noStoreRes.statusCode, 403);

    // Store Tier 3 has STORE module & INWARD_CREATE, but CANNOT inline-create a new Vendor (requires PARTY_CREATE)
    const storeTier3Token = app.jwt.sign({
      userId: 'u-store3',
      empCode: 'OPR003',
      name: 'Store Opr',
      tier: 'TIER_3',
      departmentId: 'd-store',
      departmentCode: 'STORE',
      canViewRates: false,
    });
    const forbiddenVendorRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/ai-inward',
      headers: { authorization: `Bearer ${storeTier3Token}` },
      payload: {
        invoiceNumber: 'INV-9001',
        entryDate: '2026-12-23',
        inlineNewVendor: { name: 'Unboarded Chemical Supplier' },
        items: [{ sNo: 1, itemId: '11111111-1111-4111-8111-111111111111', netKg: 210 }],
      },
    });
    assert.equal(forbiddenVendorRes.statusCode, 403);

    // Multi-unit split payloads with Gross/Core weights validate cleanly across Onboarding, Inward & AI Inward
    const splitOpeningValid = createItemSchema.safeParse({
      categoryCode: 'SOLVENT',
      displayName: 'ETHYL ACETATE SPLIT TEST',
      openingStock: {
        grossKg: 440,
        coreKg: 20,
        netKg: 420,
        nosRolls: 2,
        rolls: [
          { rollNo: 'DRUM-1', grossKg: 220, coreKg: 10, netKg: 210, mtr: 0 },
          { rollNo: 'DRUM-2', grossKg: 220, coreKg: 10, netKg: 210, mtr: 0 },
        ],
      },
    });
    assert.equal(splitOpeningValid.success, true);

    const splitInwardGrossCoreValid = inwardEntrySchema.safeParse({
      itemId: '11111111-1111-4111-8111-111111111111',
      nosCount: 2,
      rolls: [
        { rollNo: 'D1', grossKg: 220, coreKg: 10 },
        { rollNo: 'D2', netKg: 210 },
      ],
    });
    assert.equal(splitInwardGrossCoreValid.success, true);

    await app.close();
  });

  it('validates Movement Ledger deletion RBAC, opening adjustment math, and running closing balance recalculation', async () => {
    // 1. Opening Stock reversal math
    const nextOs = computeReversedOpeningStock(
      { grossKg: 750, coreKg: 0, netKg: 750, mtr: 28835.07, nosRolls: 3 },
      { grossKg: 250, coreKg: 0, deltaNetKg: 250, deltaMtr: 9611.69, deltaNos: 1 }
    );
    assert.deepEqual(nextOs, {
      grossKg: 500,
      coreKg: 0,
      netKg: 500,
      mtr: 19223.38,
      nosRolls: 2,
    });

    // Clamps cleanly at 0 when seeded EXCEL_SEED row has nosRolls=0 but deltaNos=1
    const clampedOs = computeReversedOpeningStock(
      { grossKg: 148.5, coreKg: 2, netKg: 146.5, mtr: 3143, nosRolls: 0 },
      { grossKg: 148.5, coreKg: 2, deltaNetKg: 146.5, deltaMtr: 3143, deltaNos: 1 }
    );
    assert.deepEqual(clampedOs, { grossKg: 0, coreKg: 0, netKg: 0, mtr: 0, nosRolls: 0 });

    // 2. Return & Outward rollback guards
    const revertRet = computeRevertedUnitAfterReturn(
      {
        rollNo: '0PR1',
        initialNetKg: 100,
        remainingNetKg: 20,
        initialMtr: 5878.89,
        remainingMtr: 1175.78,
        initialNos: 1,
        remainingNos: 1,
      },
      { deltaNetKg: 20, deltaMtr: 1175.78, deltaNos: 1 }
    );
    assert.equal(revertRet.ok, true);
    if (revertRet.ok) {
      assert.equal(revertRet.next.remainingNetKg, 0);
      assert.equal(revertRet.next.remainingNos, 0);
      assert.equal(revertRet.next.status, 'CONSUMED');
    }

    const blockedOutward = computeRestoredUnitAfterOutward(
      {
        rollNo: '0PR1',
        initialNetKg: 100,
        remainingNetKg: 20,
        initialMtr: 5878.89,
        remainingMtr: 1175.78,
        initialNos: 1,
        remainingNos: 1,
      },
      { deltaNetKg: -100, deltaMtr: -5878.89, deltaNos: -1 }
    );
    assert.equal(blockedOutward.ok, false);

    const restoredOutward = computeRestoredUnitAfterOutward(
      {
        rollNo: '0PR1',
        initialNetKg: 100,
        remainingNetKg: 0,
        initialMtr: 0,
        remainingMtr: 0,
        initialNos: 1,
        remainingNos: 0,
      },
      { deltaNetKg: -100, deltaMtr: -5878.89, deltaNos: -1 }
    );
    assert.equal(restoredOutward.ok, true);
    if (restoredOutward.ok) {
      assert.equal(restoredOutward.next.remainingNetKg, 100);
      assert.equal(restoredOutward.next.remainingNos, 1);
      assert.equal(restoredOutward.next.status, 'IN_STOCK');
    }

    // 3. Running closing balance recalculation after removing R1 (100 kg)
    const updates = computeRunningLedgerUpdates([
      {
        id: 'l2',
        movementType: 'OPENING',
        stockUnitId: 'u2',
        deltaNetKg: 250,
        deltaMtr: 9611.69,
        deltaNos: 1,
        closingNetKg: 350,
        closingMtr: 13456.37,
        closingNos: 2,
      },
      {
        id: 'l3',
        movementType: 'OPENING',
        stockUnitId: 'u3',
        deltaNetKg: 400,
        deltaMtr: 15378.7,
        deltaNos: 1,
        closingNetKg: 750,
        closingMtr: 28835.07,
        closingNos: 3,
      },
    ]);
    assert.deepEqual(updates, [
      { id: 'l2', closingNetKg: 250, closingMtr: 9611.69, closingNos: 1 },
      { id: 'l3', closingNetKg: 650, closingMtr: 24990.39, closingNos: 2 },
    ]);

    // 4. HTTP RBAC + param guards on DELETE /api/v1/inventory/ledger/:id
    const app = await buildApp();
    const unauth = await app.inject({
      method: 'DELETE',
      url: '/api/v1/inventory/ledger/11111111-1111-4111-8111-111111111111',
    });
    assert.equal(unauth.statusCode, 401);

    const storeTier3Token = app.jwt.sign({
      userId: 'u3',
      empCode: 'OPR001',
      name: 'Store Operator',
      tier: 'TIER_3',
      departmentId: 'd1',
      departmentCode: 'STORE',
      canViewRates: false,
    });
    const forbiddenRes = await app.inject({
      method: 'DELETE',
      url: '/api/v1/inventory/ledger/11111111-1111-4111-8111-111111111111',
      headers: { authorization: `Bearer ${storeTier3Token}` },
    });
    assert.equal(forbiddenRes.statusCode, 403);

    const tier1Token = app.jwt.sign({
      userId: 'u1',
      empCode: 'OWN001',
      name: 'Owner',
      tier: 'TIER_1',
      departmentId: 'd1',
      departmentCode: 'ACCOUNTS_ADMIN',
      canViewRates: true,
    });
    const badIdRes = await app.inject({
      method: 'DELETE',
      url: '/api/v1/inventory/ledger/not-a-uuid',
      headers: { authorization: `Bearer ${tier1Token}` },
    });
    assert.equal(badIdRes.statusCode, 400);

    const models: string[] = GEMINI_STRUCTURED_MODELS.map((m) => m.model);
    assert.equal(models.includes('gemini-2.5-flash-lite'), false);
    assert.equal(models.includes('gemini-3.5-flash-lite'), true);
    assert.equal(models.includes('gemini-2.5-flash'), true);

    await app.close();
  });
});
