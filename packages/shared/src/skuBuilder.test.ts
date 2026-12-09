import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefineSku,
  parseUnlamFabricSpec,
  buildUnlamFabricSku,
  parseInkSpec,
} from './skuBuilder.js';
import {
  canUserViewRates,
  getEffectiveModules,
  hasModuleAccess,
  hasPermission,
  sanitizeRates,
} from './rbac.js';

describe('DEFINE SKU Builder', () => {
  it('builds BF-PWL-TSS accurately', () => {
    const sku = buildDefineSku({
      product: 'B',
      layerType: 'F',
      polymer: 'P',
      colorStyle: 'W',
      lamination: 'L',
      form: 'T',
      bottomType: 'S',
      topType: 'S',
    });
    assert.equal(sku, 'BF-PWL-TSS');
  });

  it('parses UNLAM. FABRIC specs and normalizes spelling variants', () => {
    const parsed = parseUnlamFabricSpec('11.8 PP 3.15 TRANSPARANT TUBE');
    assert.ok(parsed);
    assert.equal(parsed.widthInch, 11.8);
    assert.equal(parsed.polymer, 'PP');
    assert.equal(parsed.denierWeight, 3.15);
    assert.equal(parsed.styleColor, 'TRANSPARENT');
    assert.equal(parsed.form, 'TUBE');
    assert.equal(buildUnlamFabricSku(parsed), 'UF-11_8-PP3_15-TRANSPARENT-T');
  });

  it('parses Ink invoice descriptions into Series, Type, Colour & Code', () => {
    const parsed = parseInkSpec('XGL-0365 ARSR TR. YELLOW 260 PR-24');
    assert.ok(parsed);
    assert.equal(parsed.inkSeries, 'XGL-0365');
    assert.equal(parsed.inkType, 'ARSR');
    assert.equal(parsed.colour, 'TR. YELLOW 260');
    assert.equal(parsed.code, 'PR-24');

    const med = parseInkSpec('XGL-0365 MEDIUM PR-24-D020');
    assert.ok(med);
    assert.equal(med.inkSeries, 'XGL-0365');
    assert.equal(med.inkType, 'MEDIUM');
    assert.equal(med.colour, 'MEDIUM');
    assert.equal(med.code, 'PR-24-D020');
  });
});

describe('3-Tier RBAC & Rate Masking', () => {
  it('allows Tier 1 full access and rate visibility', () => {
    const owner = { tier: 'TIER_1' as const, departmentCode: 'ACCOUNTS_ADMIN' as const, canViewRates: false };
    assert.equal(hasPermission(owner, 'STAFF_MANAGE'), true);
    assert.equal(canUserViewRates(owner), true);
  });

  it('isolates Store staff to Store module & hides rates from Tier 3 and non-accounts Tier 2 by default', () => {
    const storeMgr = { tier: 'TIER_2' as const, departmentCode: 'STORE' as const, canViewRates: false };
    const operator = { tier: 'TIER_3' as const, departmentCode: 'STORE' as const, canViewRates: true };
    const accountsMgr = { tier: 'TIER_2' as const, departmentCode: 'ACCOUNTS_ADMIN' as const, canViewRates: false };
    assert.equal(canUserViewRates(storeMgr), false);
    assert.equal(canUserViewRates(operator), false);
    assert.equal(canUserViewRates(accountsMgr), true);

    assert.deepEqual(getEffectiveModules(storeMgr), ['STORE']);
    assert.deepEqual(getEffectiveModules(operator), ['STORE']);
    assert.equal(hasModuleAccess(storeMgr, 'STORE'), true);
    assert.equal(hasModuleAccess(storeMgr, 'OVERVIEW'), false);
    assert.equal(hasModuleAccess(storeMgr, 'MASTERS'), false);
    assert.equal(hasPermission(storeMgr, 'INWARD_CREATE'), true);
    assert.equal(hasPermission(storeMgr, 'MASTER_CREATE'), false);
    assert.equal(hasPermission(storeMgr, 'PO_READ'), false);
    assert.equal(hasPermission(storeMgr, 'PRODUCTION_READ'), false);
    assert.equal(hasPermission(accountsMgr, 'MASTER_CREATE'), true);
    assert.equal(hasPermission(operator, 'MASTER_CREATE'), false);

    const storePlusPo = { ...storeMgr, allowedModules: ['STORE', 'PROCUREMENT'] };
    assert.equal(hasPermission(storePlusPo, 'PO_SEND'), true);
    assert.equal(hasPermission(storePlusPo, 'PRODUCTION_READ'), false);

    const fakeDecimal = { toJSON: () => '60.500' };
    const createdAt = new Date('2026-12-09T10:00:00Z');
    const sanitized = sanitizeRates(
      { name: 'Sakata Ink', rate: 450, remainingNetKg: fakeDecimal, createdAt, attributes: { presentPrice: 320 } },
      false
    );
    assert.equal(sanitized.rate, null);
    assert.equal(sanitized.attributes.presentPrice, null);
    assert.equal(sanitized.remainingNetKg, '60.500');
    assert.equal(sanitized.createdAt, createdAt);
  });
});
