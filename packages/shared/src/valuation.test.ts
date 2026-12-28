import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  VALUATION_TYPES,
  computeValuationFromObservations,
  sanitizeRates,
} from './index.js';

describe('Item Valuation Engine (9 valuation types & RBAC masking)', () => {
  it('computes all 9 valuation types accurately with IST FY/Qtr/Month/FromDate bounds', () => {
    const res = computeValuationFromObservations({
      itemId: 'item-1',
      nowIstYmd: '2026-12-28',
      fromDate: '2026-11-15',
      presentMarketPrice: 355.5,
      marketPriceUpdatedAt: '2026-12-28T10:00:00Z',
      selectedType: 'QUARTERLY_AVG',
      observations: [
        // Prior FY (outside annual FY 2026-27)
        { rate: 200, qty: 100, dateYmd: '2026-02-10', source: 'GRN' },
        // Q1 FY 2026-27 (inside annual, outside Oct-Dec quarter)
        { rate: 260, qty: 100, dateYmd: '2026-05-05', source: 'GRN' },
        // Oct-Dec Quarter (before fromDate 2026-11-15)
        { rate: 300, qty: 100, dateYmd: '2026-10-20', source: 'GRN' },
        // After fromDate 2026-11-15 (inside Qtr, outside Dec month)
        { rate: 320, qty: 300, dateYmd: '2026-11-20', source: 'GRN' },
        // Current month Dec 2026
        { rate: 400, qty: 100, dateYmd: '2026-12-10', source: 'GRN' },
        { rate: 360, qty: 100, dateYmd: '2026-12-22', source: 'PO' },
      ],
    });

    assert.equal(VALUATION_TYPES.length, 9);
    // Weighted avg all: (200*100 + 260*100 + 300*100 + 320*300 + 400*100 + 360*100) / 800 = 248000 / 800 = 310
    assert.equal(res.values.FROM_BEGINNING_AVG.value, 310);
    assert.equal(res.values.LATEST_PURCHASE_PRICE.value, 360);
    assert.equal(res.values.PRESENT_MARKET_PRICE.value, 355.5);
    // This month (Dec): (400*100 + 360*100)/200 = 380
    assert.equal(res.values.THIS_MONTH_AVG.value, 380);
    // Qtr (Oct-Dec): (300*100 + 320*300 + 400*100 + 360*100)/600 = 202000/600 = 336.67
    assert.equal(res.values.QUARTERLY_AVG.value, 336.67);
    assert.equal(res.selectedRate, 336.67);
    // Annual FY 2026-27 (Apr-Mar): (260*100 + 202000)/700 = 228000/700 = 325.71
    assert.equal(res.values.ANNUAL_AVG.value, 325.71);
    // From 2026-11-15: (320*300 + 400*100 + 360*100)/500 = 172000/500 = 344
    assert.equal(res.values.FROM_DATE_AVG.value, 344);
    assert.equal(res.values.LOWEST.value, 200);
    assert.equal(res.values.HIGHEST.value, 400);
  });

  it('handles empty observations honestly while still returning manual market price', () => {
    const res = computeValuationFromObservations({
      itemId: 'item-empty',
      nowIstYmd: '2026-12-28',
      presentMarketPrice: 120,
      marketPriceUpdatedAt: '2026-12-28T09:00:00Z',
      selectedType: 'PRESENT_MARKET_PRICE',
      observations: [],
    });
    assert.equal(res.values.FROM_BEGINNING_AVG.value, null);
    assert.equal(res.values.LATEST_PURCHASE_PRICE.value, null);
    assert.equal(res.values.LOWEST.value, null);
    assert.equal(res.values.HIGHEST.value, null);
    assert.equal(res.values.PRESENT_MARKET_PRICE.value, 120);
    assert.equal(res.selectedRate, 120);
  });

  it('masks all new valuation rate keys for non-rate viewers', () => {
    const masked = sanitizeRates(
      {
        itemId: 'x',
        presentMarketPrice: 300,
        valuationRate: 280,
        valuation: { selectedRate: 280 },
        closingValueInr: 50000,
        avgRatePerKg: 280,
      },
      false
    );
    assert.equal(masked.presentMarketPrice, null);
    assert.equal(masked.valuationRate, null);
    assert.equal(masked.valuation, null);
    assert.equal(masked.closingValueInr, null);
    assert.equal(masked.avgRatePerKg, null);
  });
});
