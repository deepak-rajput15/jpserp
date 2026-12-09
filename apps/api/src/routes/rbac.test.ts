import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.js';
import { resolveReportPeriod } from '../lib/stockReport.js';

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
});
