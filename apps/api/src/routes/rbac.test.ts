import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.js';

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
});
