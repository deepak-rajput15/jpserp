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
});
