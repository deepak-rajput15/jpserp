import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.js';
import { prisma } from '../lib/prisma.js';
import { resetAllRateLimiters } from '../lib/rateLimit.js';
import { applySafeFileHeaders } from '../lib/safeFileHeaders.js';
import { decryptSecret, encryptSecret, isEncryptedSecret } from '../lib/secretCrypto.js';

describe('Security, RBAC, Crypto & Rate-Limit Hardening', () => {
  it('blocks untrusted CORS origins and attaches security headers (C-1, M-1)', async () => {
    const app = await buildApp();
    try {
      const evilRes = await app.inject({
        method: 'GET',
        url: '/health',
        headers: { origin: 'https://evil-attacker.example.com' },
      });
      assert.equal(evilRes.statusCode, 200);
      assert.equal(evilRes.headers['access-control-allow-origin'], undefined);
      assert.equal(evilRes.headers['x-content-type-options'], 'nosniff');
      assert.equal(evilRes.headers['x-frame-options'], 'DENY');
      assert.equal(evilRes.headers['referrer-policy'], 'strict-origin-when-cross-origin');

      const localRes = await app.inject({
        method: 'GET',
        url: '/health',
        headers: { origin: 'http://localhost:5173' },
      });
      assert.equal(localRes.headers['access-control-allow-origin'], 'http://localhost:5173');
    } finally {
      await app.close();
    }
  });

  it('blocks Store-only operators from Customer Orders (C-2) and view-only rate users from writing rates (H-3)', async () => {
    const app = await buildApp();
    try {
      const storeToken = app.jwt.sign({
        userId: 'u-store',
        empCode: 'OPR001',
        name: 'Store Operator',
        tier: 'TIER_3',
        departmentId: 'd-store',
        departmentCode: 'STORE',
        canViewRates: false,
        allowedModules: ['STORE'],
      });
      assert.equal(
        (await app.inject({ method: 'GET', url: '/api/v1/customer-orders', headers: { authorization: `Bearer ${storeToken}` } })).statusCode,
        403
      );
      assert.equal(
        (await app.inject({ method: 'POST', url: '/api/v1/customer-orders/extract', headers: { authorization: `Bearer ${storeToken}` }, payload: {} })).statusCode,
        403
      );
      assert.equal(
        (await app.inject({ method: 'GET', url: '/api/v1/customer-orders/ai-status', headers: { authorization: `Bearer ${storeToken}` } })).statusCode,
        403
      );

      // Tier 2 manager granted VIEW_RATES on STORE only (no PARTY_EDIT / MASTERS) cannot write vendor rates
      const storeRateViewerToken = app.jwt.sign({
        userId: 'u-store-mgr',
        empCode: 'MGR001',
        name: 'Store Manager',
        tier: 'TIER_2',
        departmentId: 'd-store',
        departmentCode: 'STORE',
        canViewRates: true,
        allowedModules: ['STORE'],
      });
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/parties/p1/rates',
            headers: { authorization: `Bearer ${storeRateViewerToken}` },
            payload: { itemId: '00000000-0000-0000-0000-000000000001', ratePerUnit: 120 },
          })
        ).statusCode,
        403
      );
    } finally {
      await app.close();
    }
  });

  it('revokes suspended/demoted JWTs immediately when verifyUserInDb is enabled (H-1)', async () => {
    const origFindUnique = prisma.user.findUnique.bind(prisma.user);
    const app = await buildApp({ verifyUserInDb: true });
    try {
      const token = app.jwt.sign({
        userId: 'u-admin',
        empCode: 'OWN001',
        name: 'Admin',
        tier: 'TIER_1',
        departmentId: 'd1',
        departmentCode: 'ACCOUNTS_ADMIN',
        canViewRates: true,
      });

      // Simulate account suspended in DB
      (prisma.user as unknown as Record<string, unknown>).findUnique = async () => ({
        id: 'u-admin',
        empCode: 'OWN001',
        name: 'Admin',
        tier: 'TIER_1',
        departmentId: 'd1',
        canViewRates: true,
        allowedModules: [],
        isActive: false,
        department: { code: 'ACCOUNTS_ADMIN' },
      });
      const suspendedRes = await app.inject({
        method: 'GET',
        url: '/api/v1/staff',
        headers: { authorization: `Bearer ${token}` },
      });
      assert.equal(suspendedRes.statusCode, 401);

      // Simulate account demoted to TIER_3 STORE in DB
      (prisma.user as unknown as Record<string, unknown>).findUnique = async () => ({
        id: 'u-admin',
        empCode: 'OWN001',
        name: 'Admin',
        tier: 'TIER_3',
        departmentId: 'd-store',
        canViewRates: false,
        allowedModules: ['STORE'],
        isActive: true,
        department: { code: 'STORE' },
      });
      const demotedRes = await app.inject({
        method: 'GET',
        url: '/api/v1/staff',
        headers: { authorization: `Bearer ${token}` },
      });
      assert.equal(demotedRes.statusCode, 403);
    } finally {
      (prisma.user as unknown as Record<string, unknown>).findUnique = origFindUnique;
      await app.close();
    }
  });

  it('throttles login brute-force attempts with HTTP 429 (H-2)', async () => {
    resetAllRateLimiters();
    const origFindFirst = prisma.user.findFirst.bind(prisma.user);
    const app = await buildApp();
    try {
      (prisma.user as unknown as Record<string, unknown>).findFirst = async () => null;
      let saw429 = false;
      for (let i = 0; i < 14; i++) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          payload: { identifier: 'TEST_USER_RATE', password: 'WrongPassword!' },
        });
        if (i < 12) {
          assert.equal(res.statusCode, 401);
        } else if (res.statusCode === 429) {
          saw429 = true;
          assert.ok(res.headers['retry-after']);
        }
      }
      assert.equal(saw429, true);
    } finally {
      (prisma.user as unknown as Record<string, unknown>).findFirst = origFindFirst;
      resetAllRateLimiters();
      await app.close();
    }
  });

  it('prevents cross-department Tier-2 ticket edits (H-7)', async () => {
    const origTicketFindUnique = prisma.supportTicket.findUnique.bind(prisma.supportTicket);
    const app = await buildApp();
    try {
      (prisma.supportTicket as unknown as Record<string, unknown>).findUnique = async () => ({
        id: 't-1',
        createdById: 'other-user',
        assignedToId: 'other-mgr',
        targetDepartment: 'EXTRUSION_LOOMS',
      });
      const storeMgrToken = app.jwt.sign({
        userId: 'u-store-mgr',
        empCode: 'MGR001',
        name: 'Store Manager',
        tier: 'TIER_2',
        departmentId: 'd-store',
        departmentCode: 'STORE',
        canViewRates: false,
        allowedModules: ['STORE'],
      });
      const res = await app.inject({
        method: 'PATCH',
        url: '/api/v1/tickets/t-1',
        headers: { authorization: `Bearer ${storeMgrToken}` },
        payload: { status: 'CLOSED' },
      });
      assert.equal(res.statusCode, 403);
    } finally {
      (prisma.supportTicket as unknown as Record<string, unknown>).findUnique = origTicketFindUnique;
      await app.close();
    }
  });

  it('sanitizes inline file headers against SVG/HTML XSS (H-5) and encrypts secrets via AES-256-GCM (H-6)', () => {
    const svgHeaders: Record<string, string> = {};
    applySafeFileHeaders(
      { header: (k: string, v: string) => { svgHeaders[k.toLowerCase()] = v; } } as never,
      'evil"\r\n.svg',
      'image/svg+xml'
    );
    assert.equal(svgHeaders['content-type'], 'application/octet-stream');
    assert.ok(svgHeaders['content-disposition'].startsWith('attachment;'));
    assert.equal(svgHeaders['x-content-type-options'], 'nosniff');
    assert.match(svgHeaders['content-security-policy'], /sandbox/);

    const pdfHeaders: Record<string, string> = {};
    applySafeFileHeaders(
      { header: (k: string, v: string) => { pdfHeaders[k.toLowerCase()] = v; } } as never,
      'invoice.pdf',
      'application/pdf'
    );
    assert.equal(pdfHeaders['content-type'], 'application/pdf');
    assert.ok(pdfHeaders['content-disposition'].startsWith('inline;'));
    assert.equal(pdfHeaders['x-content-type-options'], 'nosniff');

    const encrypted = encryptSecret('AIzaSyTestSecretKey12345');
    assert.ok(isEncryptedSecret(encrypted));
    assert.notEqual(encrypted, 'AIzaSyTestSecretKey12345');
    assert.equal(decryptSecret(encrypted), 'AIzaSyTestSecretKey12345');
    // Legacy plaintext backward compatibility
    assert.equal(decryptSecret('legacy-plain-key'), 'legacy-plain-key');
  });

  it('compresses large JSON payloads (M-5), masks team PII for TIER_3 (M-8), and enforces L-1/L-3/L-4/L-5 guards', async () => {
    const origUserFindMany = prisma.user.findMany.bind(prisma.user);
    const origUserFindUnique = prisma.user.findUnique.bind(prisma.user);
    const origUserCount = prisma.user.count.bind(prisma.user);
    const origPoFindUnique = prisma.purchaseOrder.findUnique.bind(prisma.purchaseOrder);
    const origSchedFindUnique = prisma.boppScheduleEntry.findUnique.bind(prisma.boppScheduleEntry);
    const app = await buildApp();
    try {
      const opToken = app.jwt.sign({
        userId: 'u-op',
        empCode: 'OPR001',
        name: 'Store Op',
        tier: 'TIER_3',
        departmentId: 'd-store',
        departmentCode: 'STORE',
        canViewRates: false,
      });
      const ownerToken = app.jwt.sign({
        userId: 'u-own',
        empCode: 'OWN001',
        name: 'Owner',
        tier: 'TIER_1',
        departmentId: 'd-admin',
        departmentCode: 'ACCOUNTS_ADMIN',
        canViewRates: true,
      });

      // M-8 + M-5: TIER_3 /team masks other users' PII while keeping own record, and gzip triggers on >=1KB JSON
      (prisma.user as unknown as Record<string, unknown>).findMany = async () =>
        Array.from({ length: 12 }, (_, i) => ({
          id: i === 0 ? 'u-op' : `u-${i}`,
          empCode: `EMP${i}`,
          name: `Employee Number ${i} Long Name`,
          phone: `99990000${String(i).padStart(2, '0')}`,
          email: `emp${i}@jps.local`,
          tier: i === 1 ? 'TIER_1' : 'TIER_3',
          department: { code: 'STORE', name: 'Raw Material & General Store' },
          designation: 'Operator',
          bio: 'Private bio note',
          bloodGroup: 'O+',
          joiningDate: '2025-01-01',
          avatarUrl: null,
        }));

      const teamRes = await app.inject({
        method: 'GET',
        url: '/api/v1/team',
        headers: { authorization: `Bearer ${opToken}`, 'accept-encoding': 'gzip' },
      });
      assert.equal(teamRes.statusCode, 200);
      assert.equal(teamRes.headers['content-encoding'], 'gzip');
      const { gunzipSync } = await import('node:zlib');
      const teamJson = JSON.parse(gunzipSync(teamRes.rawPayload).toString('utf8'));
      const self = teamJson.members.find((m: { id: string }) => m.id === 'u-op');
      const other = teamJson.members.find((m: { id: string }) => m.id === 'u-1');
      assert.equal(self.phone, '9999000000');
      assert.equal(other.phone, null);
      assert.equal(other.email, null);
      assert.equal(other.bloodGroup, null);
      assert.equal(other.bio, null);

      // L-1: Cannot suspend the last active TIER_1 Owner
      (prisma.user as unknown as Record<string, unknown>).findUnique = async () => ({
        id: 'u-own',
        tier: 'TIER_1',
        isActive: true,
        departmentId: 'd-admin',
        department: { code: 'ACCOUNTS_ADMIN' },
      });
      (prisma.user as unknown as Record<string, unknown>).count = async () => 0;
      const lastOwnerRes = await app.inject({
        method: 'PATCH',
        url: '/api/v1/staff/u-own',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { isActive: false },
      });
      assert.equal(lastOwnerRes.statusCode, 409);

      // L-3: Cannot cancel an already COMPLETED PO
      (prisma.purchaseOrder as unknown as Record<string, unknown>).findUnique = async () => ({
        id: 'po-1',
        poNumber: 'PO-1',
        status: 'COMPLETED',
        items: [],
      });
      const cancelDone = await app.inject({
        method: 'POST',
        url: '/api/v1/purchase-orders/po-1/cancel',
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      assert.equal(cancelDone.statusCode, 409);

      // L-4: sku/preview rejects invalid body via Zod
      const badSku = await app.inject({
        method: 'POST',
        url: '/api/v1/sku/preview',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { product: '' },
      });
      assert.equal(badSku.statusCode, 400);

      // L-5: DELETE bopp-schedule/:id returns 404 when entry missing
      (prisma.boppScheduleEntry as unknown as Record<string, unknown>).findUnique = async () => null;
      const delMissing = await app.inject({
        method: 'DELETE',
        url: '/api/v1/wip/bopp-schedule/missing-id',
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      assert.equal(delMissing.statusCode, 404);
    } finally {
      (prisma.user as unknown as Record<string, unknown>).findMany = origUserFindMany;
      (prisma.user as unknown as Record<string, unknown>).findUnique = origUserFindUnique;
      (prisma.user as unknown as Record<string, unknown>).count = origUserCount;
      (prisma.purchaseOrder as unknown as Record<string, unknown>).findUnique = origPoFindUnique;
      (prisma.boppScheduleEntry as unknown as Record<string, unknown>).findUnique = origSchedFindUnique;
      await app.close();
    }
  });
});
