import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  WIP_FG_CHAIN_PAIRS,
  SECONDARY_WIP_FG_KEYS,
  computeBagBomMetrics,
  computeBagWipCascade,
  computeBagRmOverrideCap,
  validateBagManualOverride,
  computeFabricConsolidateRow,
  computeFabricManualOverrideCap,
  computeBoppScheduleMetrics,
} from './wipCalculations.js';

describe('WIP & FG Master Calculations', () => {
  it('defines all photo-paired WIP <-> FG chain mappings and secondary keys', () => {
    assert.equal(WIP_FG_CHAIN_PAIRS.length, 4);
    assert.deepEqual(
      WIP_FG_CHAIN_PAIRS.map((p) => [p.wipKeyNumber, p.fgKeyNumber]),
      [
        [13, 18],
        [15, 19],
        [16, 20],
        [17, 21],
      ]
    );
    assert.deepEqual(
      SECONDARY_WIP_FG_KEYS.map((s) => s.keyNumber),
      [14, 10, 11, 12, 9]
    );
  });

  it('computes exact NEW WIP BOM grammage and per-bag consumption', () => {
    const m = computeBagBomMetrics({
      widthMm: 450,
      heightMm: 780,
      coil: 2,
      layer1Gsm: 14,
      inkGsm: 2,
      adh1Gsm: 2,
      layer2Gsm: 14,
      adh2Gsm: 10,
      layer3Gsm: 0,
      fabWidthInch: 18,
      fabHeightInch: 31,
      fabDenier: 750,
      fabMesh: 10,
    });

    assert.equal(m.sizeMm, 900);
    // ptdGm = ((14 + 2)/1e6) * 450 * 780 = 5.616
    assert.equal(m.ptdGm, 5.616);
    // metGm = ((16 + 2 + 14)/1e6) * 450 * 780 = 11.232
    assert.equal(m.metGm, 11.232);
    // lamGm = ((32 + 10)/1e6) * 450 * 780 = 14.742
    assert.equal(m.lamGm, 14.742);
    assert.equal(m.fabMtrPerBag, 0.78);
    assert.ok(m.film1KgPerBag > 0);
    assert.ok(m.film2KgPerBag > 0);
    assert.ok(m.fabGsm > 60 && m.fabGsm < 70);
  });

  it('cascades stage-wise WIP & Ready FG against Auto Order Balance and Manual Override', () => {
    const res = computeBagWipCascade({
      widthMm: 450,
      heightMm: 780,
      coil: 2,
      layer1Gsm: 14,
      inkGsm: 2,
      adh1Gsm: 2,
      layer2Gsm: 14,
      adh2Gsm: 10,
      layer3Gsm: 0,
      fabWidthInch: 18,
      fabHeightInch: 31,
      fabDenier: 750,
      fabMesh: 10,
      autoOrderBalPcs: 10000,
      isManualOverride: true,
      manualOrderPcs: 12000,
      extraBufferPcs: 500,
      wipPntKg: 5.616, // = 1,000 NOS
      wipMetPetKg: 11.232, // = 1,000 NOS
      wipLamMtr: 780, // = 1,000 NOS
      wipCsPcs: 1000,
      wipPbPcs: 500,
      readyFgPcs: 1500,
    });

    assert.equal(res.effectiveOrderBalPcs, 12000);
    assert.equal(res.effectiveTargetPcs, 12500);
    assert.equal(res.wipPrintNos, 1000);
    assert.equal(res.wipMetNos, 1000);
    assert.equal(res.wipLamNos, 1000);
    assert.equal(res.totalWipAndReadyNos, 6000);
    // rqdFabNos = 12500 - (1500 + 500 + 1000 + 1000) = 8500
    assert.equal(res.rqdFabNos, 8500);
    // rqdMpetNos = 8500 - 1000 = 7500
    assert.equal(res.rqdMpetNos, 7500);
    // rqdPetNos = 7500 - 1000 = 6500
    assert.equal(res.rqdPetNos, 6500);
    assert.equal(res.rqdFabMtr, 6630);
    assert.ok(res.makePetKg > 0 && res.makeMpetKg > 0);
  });

  it('enforces Raw Material + WIP Cap strictly for Manual Overrides', () => {
    const bom = {
      widthMm: 450,
      heightMm: 780,
      coil: 2,
      layer1Gsm: 14,
      inkGsm: 2,
      adh1Gsm: 2,
      layer2Gsm: 14,
      adh2Gsm: 10,
      layer3Gsm: 0,
      fabWidthInch: 18,
      fabHeightInch: 31,
      fabDenier: 750,
      fabMesh: 10,
    };
    const rmCap = computeBagRmOverrideCap({
      bom,
      wipPrintNos: 500,
      wipMetNos: 500,
      wipLamNos: 500,
      wipCsNos: 0,
      wipPbNos: 0,
      readyFgPcs: 1000,
      freeFilm1Kg: 50, // plenty (~10k pcs)
      freeFilm2Kg: 50, // plenty (~10k pcs)
      freeFabricMtr: 780, // = 1,000 bags (0.78 mtr/bag)
      freeGranulesKg: 0,
      fabWeightKgPerMtr: 0.06,
      requiresFabric: true,
    });

    // Post-lam = 1000 + 500 = 1500, + 1000 from 780 mtr fabric = 2500 maxAllowedTotalPcs
    assert.equal(rmCap.maxAllowedTotalPcs, 2500);
    const limiting = rmCap.bounds.find((b) => b.limiting);
    assert.equal(limiting?.component, 'FABRIC_AND_GRANULES');

    const overCap = validateBagManualOverride({
      proposedTotalTargetPcs: 2600,
      autoOrderBalPcs: 2000,
      extraBufferPcs: 600,
      rmCap,
    });
    assert.equal(overCap.ok, false);
    if (!overCap.ok) {
      assert.match(overCap.error, /exceeds available Raw Material/i);
    }

    const withinCap = validateBagManualOverride({
      proposedTotalTargetPcs: 2500,
      autoOrderBalPcs: 2000,
      extraBufferPcs: 500,
      rmCap,
    });
    assert.equal(withinCap.ok, true);

    // Downward manual adjustment without extra buffer is allowed even if RM stock is tight
    const downward = validateBagManualOverride({
      proposedTotalTargetPcs: 1800,
      autoOrderBalPcs: 2000,
      extraBufferPcs: 0,
      rmCap,
    });
    assert.equal(downward.ok, true);
  });

  it('computes FABRIC CONSOLIDATE loom days, HOLD alarm, Granule % BOM, and RM cap', () => {
    const row = computeFabricConsolidateRow({
      widthInch: 20,
      qlty: 3.0, // 0.06 kg/mtr
      presentMtr: 5000,
      orderReqMtr: 8000,
      isManualOverride: true,
      manualReqMtr: 8500,
      extraBufferMtr: 500,
      runLooms: 2,
      loomCapacityMtrPerDay: 2000,
      pctGranule: 90,
      pctMod: 2,
      pctAh: 2,
      pctBp: 4,
      pctTpt: 2,
      pctElasto: 0,
    });

    assert.equal(row.effectiveReqMtr, 9000);
    assert.equal(row.toMakeMtr, 4000);
    assert.equal(row.loomDays, 1); // 4000 / 2 / 2000
    assert.equal(row.holdAlarm, false);
    assert.equal(row.kgMake, 240); // 20 * 3 * 4000 / 1000
    assert.equal(row.granuleKg, 216); // 90% of 240
    assert.equal(row.bpKg, 9.6); // 4% of 240

    const excessRow = computeFabricConsolidateRow({
      widthInch: 20,
      qlty: 3.0,
      presentMtr: 6000,
      orderReqMtr: 4000,
      isManualOverride: false,
      extraBufferMtr: 0,
      runLooms: 1,
      loomCapacityMtrPerDay: 2000,
      pctGranule: 100,
      pctMod: 0,
      pctAh: 0,
      pctBp: 0,
      pctTpt: 0,
      pctElasto: 0,
    });
    assert.equal(excessRow.holdAlarm, true);
    assert.equal(excessRow.excessMtr, 2000);
    assert.equal(excessRow.toMakeMtr, 0);

    const cap = computeFabricManualOverrideCap({
      presentMtr: 5000,
      widthInch: 20,
      qlty: 3.0,
      availableGranulesKg: 120,
    });
    assert.equal(cap.weavableMtr, 2000);
    assert.equal(cap.maxAllowedTotalMtr, 7000);
  });

  it('computes BOPP ORDER SHEET +5% buffer, 115 m/min run time, and shift hours', () => {
    const m = computeBoppScheduleMetrics({
      filmSizeMm: 900,
      circumMm: 780,
      numBags: 10000,
      bufferPercent: 5,
      rotoSpeedMpm: 115,
      rotoShiftMtr: 30000,
      fabLamShiftMtr: 60000,
    });

    assert.equal(m.mtr, 7800);
    assert.equal(m.mtrWithBuffer, 8190);
    // (8190 / 115) = 71.2 min
    assert.equal(m.timeMinutes, 71.2);
    // rotoPerHour = 3750 -> 7800 / 3750 = 2.08 hrs
    assert.equal(m.rotoHours, 2.08);
    // fabLamPerHour = 7500 -> 7800 / 7500 = 1.04 hrs
    assert.equal(m.fabLamHours, 1.04);
  });
});
