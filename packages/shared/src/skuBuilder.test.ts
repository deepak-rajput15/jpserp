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
import {
  applyPlasticFilmMetrics,
  calcPlasticFilmGmsPerMtr,
  calcPlasticFilmGsm,
  getCategorySubTypeConfig,
  getInkCompanyOptions,
  matchesCategorySubType,
  matchesInkCompany,
} from './categories.js';
import {
  computeCustomerPoMathAudit,
  computeGeminiCostEstimate,
  derivePanFromGstin,
  inferUomPcsMultiplier,
  suggestPartyCode,
} from './customerPo.js';
import {
  buildStockReportCsvRows,
  computeVendorInvoiceMathAudit,
  distributeWeightAcrossUnits,
  normalizeVendorItemKey,
  parseVendorPackagingSpec,
  resolveSplitUnitWeights,
} from './vendorInward.js';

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

describe('RM Sub-Category Helpers', () => {
  it('resolves RM sub-type options and accurately matches film, ink, and paper attributes', () => {
    const filmCfg = getCategorySubTypeConfig('PLASTIC_FILM');
    assert.ok(filmCfg);
    assert.equal(filmCfg.fieldKey, 'filmType');
    assert.equal(filmCfg.options.includes('PET'), true);

    assert.equal(getCategorySubTypeConfig('SOLVENT'), null);

    assert.equal(matchesCategorySubType({ filmType: 'PET' }, 'PLASTIC_FILM', 'filmType', 'PET'), true);
    assert.equal(matchesCategorySubType({ inkType: 'FLEXTRUSION ARSR' }, 'INK', 'inkType', 'ARSR'), true);
    assert.equal(matchesCategorySubType({ inkType: 'GR EXTRULAM NON ARSR' }, 'INK', 'inkType', 'ARSR'), false);
    assert.equal(matchesCategorySubType({ inkType: 'GR EXTRULAM NON ARSR' }, 'INK', 'inkType', 'NON ARSR'), true);

    assert.equal(matchesInkCompany({ manufacturer: 'SAKATA' }, 'SAKATA'), true);
    assert.equal(matchesInkCompany({ manufacturer: 'hti' }, 'HTI'), true);
    assert.equal(matchesInkCompany({ manufacturer: 'HTI' }, 'SAKATA'), false);
    assert.deepEqual(
      getInkCompanyOptions([
        { name: 'SAKATA', roles: ['VENDOR', 'MANUFACTURER'], suppliedCategories: ['INK'] },
        { name: 'UFLEX', roles: ['VENDOR', 'MANUFACTURER'], suppliedCategories: ['PLASTIC_FILM'] },
        { name: 'TRADER CO', roles: ['VENDOR'], suppliedCategories: ['INK'] },
        { name: 'HTI', roles: ['MANUFACTURER'], suppliedCategories: ['INK', 'SOLVENT'] },
      ]),
      ['HTI', 'SAKATA']
    );
  });
});

describe('Plastic Film Metric Formulas', () => {
  it('computes GSM = Micron * Density and Gms/Mtr = (GSM / 1000) * Size(mm)', () => {
    const gsm = calcPlasticFilmGsm(18, 0.91);
    assert.equal(gsm, 16.38);
    assert.equal(calcPlasticFilmGmsPerMtr(gsm!, 670), 10.975);

    const petGsm = calcPlasticFilmGsm(12, 1.4);
    assert.equal(petGsm, 16.8);
    assert.equal(calcPlasticFilmGmsPerMtr(petGsm!, 800), 13.44);

    assert.equal(calcPlasticFilmGsm(0, 0.91), null);
    assert.equal(calcPlasticFilmGmsPerMtr(16.5, 0), null);

    const enriched = applyPlasticFilmMetrics({ filmType: 'PET', sizeMm: 670, micron: 12, density: 1.4 });
    assert.equal(enriched.gsm, 16.8);
    assert.equal(enriched.gmsPerMtr, 11.256);
  });
});

describe('Customer PO Intake Helpers & Verification Guards', () => {
  it('derives buyer PAN from GSTIN, suggests CUS code, and handles TS multiplier & math audit', () => {
    assert.equal(derivePanFromGstin('24AABCZ1234D1Z5'), 'AABCZ1234D');
    assert.equal(derivePanFromGstin('INVALID'), '');
    assert.equal(suggestPartyCode('Zydus Wellness Products Ltd.', ['CUSTOMER']), 'CUS-ZYDUS_WELLNESS_P');
    assert.equal(inferUomPcsMultiplier('TS'), 1000);
    assert.equal(inferUomPcsMultiplier('NOS'), 1);

    const exact = computeCustomerPoMathAudit(
      [{ sNo: 1, orderedQty: 60, uom: 'TS', pcsMultiplier: 1000, unitRate: 27900, gstRate: 18 }],
      { subtotalAmount: 1674000, gstAmount: 301320, grandTotal: 1975320 }
    );
    assert.equal(exact.hasMismatch, false);
    assert.equal(exact.computedGrandTotal, 1975320);

    const mismatched = computeCustomerPoMathAudit(
      [{ sNo: 1, orderedQty: 100, uom: 'NOS', unitRate: 50, taxableAmount: 5500, gstRate: 18 }],
      { grandTotal: 5900 }
    );
    assert.equal(mismatched.hasMismatch, true);
    assert.ok(mismatched.warnings.length >= 1);
  });

  it('enforces Customer PO RBAC permissions and masks financial amounts for non-rate viewers', () => {
    const t3 = {
      tier: 'TIER_3' as const,
      departmentCode: 'DISPATCH' as const,
      canViewRates: false,
      allowedModules: ['DISPATCH'],
    };
    const t2 = {
      tier: 'TIER_2' as const,
      departmentCode: 'DISPATCH' as const,
      canViewRates: false,
      allowedModules: ['DISPATCH'],
    };
    assert.equal(hasPermission(t3, 'CUSTOMER_PO_READ'), true);
    assert.equal(hasPermission(t3, 'CUSTOMER_PO_CREATE'), true);
    assert.equal(hasPermission(t3, 'CUSTOMER_PO_VERIFY'), false);
    assert.equal(hasPermission(t2, 'CUSTOMER_PO_VERIFY'), true);

    const sanitized = sanitizeRates(
      { poNumber: '4500076215', grandTotal: 1975320, estimatedCostInr: 0.25, items: [{ unitRate: 27900, orderedQty: 60 }] },
      false
    );
    assert.equal(sanitized.grandTotal, null);
    assert.equal(sanitized.estimatedCostInr, null);
    assert.equal(sanitized.items[0].unitRate, null);
    assert.equal(sanitized.items[0].orderedQty, 60);
  });

  it('calculates Gemini 2.5 Flash USD/INR cost accurately from prompt, output, and thinking tokens', () => {
    const cost = computeGeminiCostEstimate({
      promptTokens: 2000,
      candidatesTokens: 400,
      thoughtsTokens: 1600,
      usdToInr: 86,
    });
    // input: 2000 / 1e6 * 0.30 = 0.0006
    // output+thinking: 2000 / 1e6 * 2.50 = 0.0050 -> total = 0.0056 USD * 86 = 0.4816 INR
    assert.equal(cost.totalTokens, 4000);
    assert.equal(cost.inputCostUsd, 0.0006);
    assert.equal(cost.outputCostUsd, 0.005);
    assert.equal(cost.totalCostUsd, 0.0056);
    assert.equal(cost.totalCostInr, 0.4816);
  });
});

describe('Module 8 AI Vendor Inward Helpers', () => {
  it('parses drum/bucket/roll packaging strings accurately against billed weight', () => {
    // Jagriti Solvent: "10 X 210.0" -> 10 drums of 210 kg
    const p1 = parseVendorPackagingSpec('10 X 210.0', 2100);
    assert.equal(p1.unitCount, 10);
    assert.equal(p1.packSizeKg, 210);
    assert.equal(p1.totalKg, 2100);

    // Revex Ink: "20 X 8" -> 8 buckets of 20 kg = 160 kg; "20 X 1" -> 1 bucket of 20 kg
    const p2 = parseVendorPackagingSpec('20 X 8', 160);
    assert.equal(p2.unitCount, 8);
    assert.equal(p2.packSizeKg, 20);
    assert.equal(p2.totalKg, 160);

    const p2b = parseVendorPackagingSpec('20 X 1', 20);
    assert.equal(p2b.unitCount, 1);
    assert.equal(p2b.packSizeKg, 20);
    assert.equal(p2b.totalKg, 20);

    // Sneha Unlam Fabric: "9 R/B/P" -> 9 rolls for 1864.40 kg
    const p3 = parseVendorPackagingSpec('9 R/B/P', 1864.4);
    assert.equal(p3.unitCount, 9);
    assert.equal(p3.packSizeKg, 207.16);
    assert.equal(p3.totalKg, 1864.4);
  });

  it('canonicalizes vendor item aliases and audits invoice taxable/GST/freight totals', () => {
    assert.equal(
      normalizeVendorItemKey('LAMITOP ARSR WHITE 110 PR-2B / PR-19'),
      'LAMITOP ARSR WHITE 110 PR 2B PR 19'
    );

    const okAudit = computeVendorInvoiceMathAudit(
      [
        { sNo: 1, include: true, netKg: 2100, ratePerKg: 76.5, gstRate: 18 },
        { sNo: 2, include: false, netKg: 100, ratePerKg: 50, gstRate: 18 }, // excluded
      ],
      { freightAmount: 0, extractedGrandTotal: 189567 }
    );
    assert.equal(okAudit.computedTaxable, 160650);
    assert.equal(okAudit.computedGst, 28917);
    assert.equal(okAudit.computedGrandTotal, 189567);
    assert.equal(okAudit.hasMismatch, false);

    const mismatchAudit = computeVendorInvoiceMathAudit(
      [{ sNo: 1, include: true, netKg: 100, ratePerKg: 200, gstRate: 18 }],
      { freightAmount: 1000, extractedGrandTotal: 30000 }
    );
    assert.equal(mismatchAudit.computedGrandTotal, 24780);
    assert.equal(mismatchAudit.hasMismatch, true);
    assert.equal(mismatchAudit.warnings.length > 0, true);
  });

  it('distributes drum/roll weights cleanly and resolves Gross/Core vs Net-only split units', () => {
    // 10 drums of 210 kg each -> [210 x 10]
    const w10 = distributeWeightAcrossUnits(2100, 10, 210);
    assert.equal(w10.length, 10);
    assert.equal(w10[0], 210);
    assert.equal(w10.reduce((a, b) => a + b, 0), 2100);

    // Uneven total 100 kg split across 3 bags -> 33.333, 33.333, 33.334 = exact 100 kg
    const w3 = distributeWeightAcrossUnits(100, 3);
    assert.deepEqual(w3, [33.333, 33.333, 33.334]);

    // Gross + Core provided on a split drum/reel row
    assert.deepEqual(resolveSplitUnitWeights({ grossKg: 225, coreKg: 15, netKg: 0 }), {
      grossKg: 225,
      coreKg: 15,
      netKg: 210,
    });
    // Net-only provided (Plastic Film / vendor bill Net weight)
    assert.deepEqual(resolveSplitUnitWeights({ netKg: 180 }), {
      grossKg: 180,
      coreKg: 0,
      netKg: 180,
    });
  });

  it('exports stock report rolls & drums into separate numbered CSV headings and columns', () => {
    const matrix = buildStockReportCsvRows({
      periodLabel: 'Monthly Stock Report — December 2026',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      includeRates: false,
      rows: [
        {
          keyNumber: 1,
          categoryName: 'Plastic Film',
          skuCode: 'PLAS-850',
          displayName: '850 X 12 PET',
          openingKg: 750,
          inwardKg: 0,
          productionInKg: 0,
          outwardKg: 0,
          productionConsumeKg: 0,
          closingKg: 750,
          openingMtr: 28835.07,
          closingMtr: 28835.07,
          openingNos: 3,
          closingNos: 3,
          openingLocked: false,
          closingRolls: [
            { rollNo: 'R1', remainingNetKg: 100, remainingMtr: 3844.68, remainingNos: 1 },
            { rollNo: 'R2', remainingNetKg: 250, remainingMtr: 9611.69, remainingNos: 1 },
            { rollNo: 'R3', remainingNetKg: 400, remainingMtr: 15378.7, remainingNos: 1 },
          ],
        },
        {
          keyNumber: 2,
          categoryName: 'Ink',
          skuCode: 'INK-BLK',
          displayName: 'BLACK 1000',
          openingKg: 60,
          inwardKg: 0,
          productionInKg: 0,
          outwardKg: 0,
          productionConsumeKg: 0,
          closingKg: 60,
          openingMtr: 0,
          closingMtr: 0,
          openingNos: 3,
          closingNos: 3,
          openingLocked: false,
          closingRolls: [{ rollNo: 'OP-INK-1', remainingNetKg: 60, remainingMtr: 0, remainingNos: 3 }],
        },
      ],
      summary: {
        itemCount: 2,
        totalOpeningKg: 810,
        totalInwardKg: 0,
        totalProductionInKg: 0,
        totalOutwardKg: 0,
        totalProductionConsumeKg: 0,
        totalClosingKg: 810,
        totalOpeningMtr: 28835.07,
        totalClosingMtr: 28835.07,
        totalOpeningNos: 6,
        totalClosingNos: 6,
        totalClosingValueInr: null,
      },
    });

    const header = matrix[1];
    assert.equal(header.includes('Balance Return (+Kg)'), true);
    assert.equal(header.includes('Prod Use (-Kg)'), true);
    assert.equal(header.includes('Roll / Drum Details'), false);
    assert.equal(header.includes('Roll/Drum 1 No'), true);
    assert.equal(header.includes('Roll/Drum 1 Net (Kg)'), true);
    assert.equal(header.includes('Roll/Drum 1 Mtr / Nos'), true);
    assert.equal(header.includes('Roll/Drum 3 No'), true);
    assert.equal(header.includes('Roll/Drum 3 Net (Kg)'), true);

    const filmRow = matrix[2];
    const inkRow = matrix[3];
    const totalRow = matrix[4];
    const idx1 = header.indexOf('Roll/Drum 1 No');
    assert.deepEqual(filmRow.slice(idx1, idx1 + 9), [
      'R1', 100, '3844.68 m',
      'R2', 250, '9611.69 m',
      'R3', 400, '15378.7 m',
    ]);
    assert.deepEqual(inkRow.slice(idx1, idx1 + 6), ['OP-INK-1', 60, '3 nos', '', '', '']);
    assert.equal(totalRow[header.indexOf('Roll/Drum 1 Net (Kg)')], 160);
    assert.equal(totalRow[header.indexOf('Roll/Drum 3 Net (Kg)')], 400);
  });
});
