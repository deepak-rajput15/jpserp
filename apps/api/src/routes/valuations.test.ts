import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { VALUATION_TYPES } from '@jps/shared';
import { buildApp } from '../app.js';

describe('Item Valuation API Routes & RBAC Guards', () => {
  it('exposes all 9 valuation types to authenticated users and strictly gates rate endpoints by VIEW_RATES', async () => {
    const app = await buildApp();
    try {
      const unauth = await app.inject({ method: 'GET', url: '/api/v1/valuations/types' });
      assert.equal(unauth.statusCode, 401);

      const storeToken = app.jwt.sign({
        userId: 'u-store',
        empCode: 'OPR001',
        name: 'Store Operator',
        tier: 'TIER_3',
        departmentId: 'd-store',
        departmentCode: 'STORE',
        canViewRates: false,
      });

      const typesRes = await app.inject({
        method: 'GET',
        url: '/api/v1/valuations/types',
        headers: { authorization: `Bearer ${storeToken}` },
      });
      assert.equal(typesRes.statusCode, 200);
      assert.equal(typesRes.json().types.length, VALUATION_TYPES.length);

      const itemId = '00000000-0000-0000-0000-000000000001';
      // Store user without VIEW_RATES must be blocked (403)
      const storeVal = await app.inject({
        method: 'GET',
        url: `/api/v1/items/${itemId}/valuations`,
        headers: { authorization: `Bearer ${storeToken}` },
      });
      assert.equal(storeVal.statusCode, 403);

      const storeBatch = await app.inject({
        method: 'POST',
        url: '/api/v1/items/valuations/batch',
        headers: { authorization: `Bearer ${storeToken}` },
        payload: { itemIds: [itemId], valuationType: 'LOWEST' },
      });
      assert.equal(storeBatch.statusCode, 403);

      const storeMkt = await app.inject({
        method: 'PUT',
        url: `/api/v1/items/${itemId}/market-price`,
        headers: { authorization: `Bearer ${storeToken}` },
        payload: { presentMarketPrice: 300 },
      });
      assert.equal(storeMkt.statusCode, 403);

      // Owner gets validation check on bad ID / payload
      const ownerToken = app.jwt.sign({
        userId: 'u-own',
        empCode: 'OWN001',
        name: 'Owner',
        tier: 'TIER_1',
        departmentId: 'd-admin',
        departmentCode: 'ACCOUNTS_ADMIN',
        canViewRates: true,
      });
      const badBatch = await app.inject({
        method: 'POST',
        url: '/api/v1/items/valuations/batch',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { itemIds: ['not-a-uuid'], valuationType: 'HIGHEST' },
      });
      assert.equal(badBatch.statusCode, 400);

      const badMkt = await app.inject({
        method: 'PUT',
        url: `/api/v1/items/${itemId}/market-price`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { presentMarketPrice: -50 },
      });
      assert.equal(badMkt.statusCode, 400);
    } finally {
      await app.close();
    }
  });
});
