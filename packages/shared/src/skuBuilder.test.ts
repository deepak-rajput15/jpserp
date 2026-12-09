import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildDefineSku, parseUnlamFabricSpec, buildUnlamFabricSku } from './skuBuilder.js';
import { canUserViewRates, hasPermission, sanitizeRates } from './rbac.js';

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
});

describe('3-Tier RBAC & Rate Masking', () => {
  it('allows Tier 1 full access and rate visibility', () => {
    const owner = { tier: 'TIER_1' as const, departmentCode: 'ACCOUNTS_ADMIN' as const, canViewRates: false };
    assert.equal(hasPermission(owner, 'STAFF_MANAGE'), true);
    assert.equal(canUserViewRates(owner), true);
  });

  it('hides rates from Tier 3 and non-accounts Tier 2 by default', () => {
    const storeMgr = { tier: 'TIER_2' as const, departmentCode: 'STORE' as const, canViewRates: false };
    const operator = { tier: 'TIER_3' as const, departmentCode: 'STORE' as const, canViewRates: true };
    assert.equal(canUserViewRates(storeMgr), false);
    assert.equal(canUserViewRates(operator), false);
    assert.equal(hasPermission(storeMgr, 'MASTER_CREATE'), true);
    assert.equal(hasPermission(operator, 'MASTER_CREATE'), false);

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
