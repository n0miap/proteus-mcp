import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  loadPinouts,
  getPinout,
  listPinoutsByDomain,
  normalize74Family,
  matchPinsToTips,
} from '../src/pinouts.js';
import { isFastMode, getSettleMs } from '../src/common.js';
import { computeTerminalLabelOffset, clearMenuCommandCache } from '../src/proteus.js';
import {
  parseAnalogReading,
  planAnalogFeedbackLoop,
  detectCollinearWireOverlaps,
} from '../src/layout.js';
import { listTemplates, expandTemplate } from '../src/templates.js';

const ROOT = path.resolve(process.cwd());

test('v2.8 unified ic-pinouts.json schema, aliases, 74HC<->74LS normalization, and deleted stub', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'data', 'part-geometry.json')), false);
  const cat = loadPinouts();
  assert.equal(cat.version, '2.8.0');
  assert.ok(cat.parts.length >= 60, `Expected >=60 parts, got ${cat.parts.length}`);

  for (const p of cat.parts) {
    assert.ok(p.part && p.domain && typeof p.verified === 'boolean', `Invalid entry: ${p.part}`);
    assert.ok(p.boxW > 0 && p.boxH > 0, `Invalid box size on ${p.part}`);
    const seenPins = new Set<string>();
    for (const pin of p.pins) {
      const key = `${pin.side}:${pin.offset}:${pin.name}`;
      assert.equal(seenPins.has(key), false, `Duplicate pin ${key} on ${p.part}`);
      seenPins.add(key);
    }
  }

  // Domain counts
  assert.ok(listPinoutsByDomain('digital').length >= 40);
  assert.ok(listPinoutsByDomain('analog').length >= 10);

  // Alias lookups
  assert.equal(getPinout('28C64')?.part, '2864');
  assert.equal(getPinout('28C16')?.part, '2816');
  assert.equal(getPinout('CD4066')?.part, '4066');
  assert.equal(getPinout('CD4051')?.part, '4051');
  assert.equal(getPinout('CD4017')?.part, '4017');

  // simModel flags verified on Proteus 8.17
  assert.equal(getPinout('2864')?.simModel, false);
  assert.equal(getPinout('2816')?.simModel, false);
  assert.equal(getPinout('27C256')?.simModel, true);
  assert.equal(getPinout('LM358')?.simModel, false);
  assert.equal(getPinout('LM324')?.simModel, false);
  assert.equal(getPinout('LM741')?.simModel, true);
  assert.equal(getPinout('AD633')?.simModel, true);
  assert.equal(getPinout('TL074')?.simModel, true);

  // 74HC/HCT/ALS <-> 74LS family normalization
  assert.equal(normalize74Family('74HC00'), '74LS00');
  assert.equal(normalize74Family('74HCT245'), '74LS245');
  assert.equal(normalize74Family('74ALS173'), '74LS173');
  assert.equal(getPinout('74HC00')?.part, '74LS00');
  assert.equal(getPinout('74LS574')?.part, '74HC574');
  assert.equal(getPinout('74HC173')?.part, '74LS173');
  assert.equal(getPinout('74HCT245')?.part, '74LS245');
});

test('v2.8 matchPinsToTips automatically applies pinTipOffset (74LS32 +1g, LOGICPROBE 0g)', () => {
  const orGate = getPinout('74LS32');
  assert.ok(orGate);
  assert.deepEqual(orGate.pinTipOffset, { dxGrids: 1, dyGrids: 0 });
  const { matched } = matchPinsToTips(orGate, { x: 100, y: 100, width: 60, height: 40 }, ['A'], 10);
  // left pin without offset = 100 - 20 = 80; with dxGrids=+1 => 90
  assert.equal(matched[0].x, 90);

  const probe = getPinout('LOGICPROBE');
  assert.ok(probe);
  assert.deepEqual(probe.pinTipOffset, { dxGrids: 0, dyGrids: 0 });
});

test('v2.8 isFastMode & getSettleMs preserve safe defaults when fastMode is false', () => {
  assert.equal(typeof isFastMode(), 'boolean');
  assert.equal(getSettleMs(100), isFastMode() ? 65 : 100);
  assert.equal(getSettleMs(20, 15), isFastMode() ? 15 : 20);
  // Smoke-check menu cache clear helper doesn't throw
  assert.doesNotThrow(() => clearMenuCommandCache(999999));
  assert.doesNotThrow(() => clearMenuCommandCache());
});

test('v2.8 computeTerminalLabelOffset handles tight 9px zoom and all POWER orientations', () => {
  // Backward-compatible default cases
  assert.deepEqual(computeTerminalLabelOffset('default', 5), { dx: -4, dy: 0 });
  assert.deepEqual(computeTerminalLabelOffset('mirror_x', 12), { dx: 9, dy: 0 });
  // Tight 9 px/grid DEFAULT uses 0.72 ratio -> 6px
  assert.deepEqual(computeTerminalLabelOffset('default', 9, 'DEFAULT'), { dx: -6, dy: 0 });
  assert.deepEqual(computeTerminalLabelOffset('mirror_x', 9, 'DEFAULT'), { dx: 6, dy: 0 });
  // POWER stem offsets for all 4 orientations
  assert.deepEqual(computeTerminalLabelOffset('default', 12, 'POWER'), { dx: 0, dy: -9 });
  assert.deepEqual(computeTerminalLabelOffset('mirror_y', 12, 'POWER'), { dx: 0, dy: 9 });
  assert.deepEqual(computeTerminalLabelOffset('rotate_ccw', 12, 'POWER'), { dx: -9, dy: 0 });
  assert.deepEqual(computeTerminalLabelOffset('rotate_cw', 12, 'POWER'), { dx: 9, dy: 0 });
});

test('v2.8 parseAnalogReading parses SI prefixes, signs, and OCR glitches', () => {
  assert.equal(parseAnalogReading('-12.0V').value, -12);
  assert.equal(parseAnalogReading('-12.0V').unit, 'V');
  assert.equal(parseAnalogReading('+4.98').value, 4.98);
  assert.equal(parseAnalogReading('350 mV').value, 0.35);
  assert.equal(parseAnalogReading('-1.25mA').value, -0.00125);
  assert.equal(parseAnalogReading('100uV').value, 0.0001);
  assert.equal(parseAnalogReading('2.5kV').value, 2500);
  // OCR glitches: O->0, Unicode minus -> -, l/I->1
  assert.equal(parseAnalogReading('−O.00V').value, 0);
  assert.equal(parseAnalogReading('l.25V').value, 1.25);
  // Unicode Ohm unit preserved (no \b break on \W char)
  assert.equal(parseAnalogReading('500Ω').value, 500);
  assert.equal(parseAnalogReading('500Ω').unit, 'Ω');
  assert.equal(parseAnalogReading('4.7kΩ').value, 4700);
  assert.equal(parseAnalogReading('4.7kΩ').unit, 'Ω');
  // Invalid / blank
  assert.equal(parseAnalogReading('').valid, false);
  assert.equal(parseAnalogReading('NO SIGNAL').valid, false);
});

test('v2.8 planAnalogFeedbackLoop enforces 1-axis summing node and open-space-first order', () => {
  const plan = planAnalogFeedbackLoop({
    opampLeftX: 600,
    minusPinY: 400,
    outPinX: 660,
    outPinY: 388,
    feedbackLeftX: 570,
    feedbackRightX: 630,
    feedbackY: 300,
    gridPitchPx: 12,
    inputResistors: [
      { rightPinX: 480, y: 360, name: 'R3' },
      { rightPinX: 480, y: 420, name: 'R4' },
    ],
    summingNodeOffsetGrids: 3,
  });
  assert.equal(plan.sumX, 564);
  assert.equal(plan.feedbackDropOutX, 660);
  assert.equal(plan.segments[0].label, 'R3_to_sum');
  assert.equal(plan.segments[0].to.x, plan.sumX);
  assert.equal(plan.segments[2].label, 'sum_to_minus_ip');
  assert.equal(plan.segments[2].to.x, 600);
  const polys = plan.segments.map((s) => [s.from, s.to]);
  assert.equal(detectCollinearWireOverlaps(polys).length, 0);
  // Inline resistor (firstIn.y === minusPinY) emits zero zero-length segments
  const inlinePlan = planAnalogFeedbackLoop({
    opampLeftX: 600,
    minusPinY: 400,
    outPinX: 660,
    outPinY: 400,
    feedbackLeftX: 564,
    feedbackRightX: 660,
    feedbackY: 300,
    gridPitchPx: 12,
    inputResistors: [{ rightPinX: 480, y: 400, name: 'R1' }],
    summingNodeOffsetGrids: 3,
  });
  for (const s of inlinePlan.segments) {
    assert.ok(
      s.from.x !== s.to.x || s.from.y !== s.to.y,
      `Zero-length segment emitted: ${s.label}`,
    );
  }
});

test('v2.8 templates generate valid deterministic step plans for all 9 blueprints', () => {
  const list = listTemplates();
  assert.equal(list.length, 9);
  const baseParams = { originX: 300, originY: 200, gridPitchPx: 12 };
  for (const t of list) {
    const params =
      t.name === 'quickVerifyAnalog'
        ? { meters: [{ name: 'VOUT', x: 500, y: 400, expected: -5 }] }
        : baseParams;
    const steps = expandTemplate(t.name, params);
    assert.ok(Array.isArray(steps) && steps.length > 0, `Template ${t.name} returned empty steps`);
    for (const s of steps) assert.ok(typeof s.tool === 'string' && s.tool.length > 0);
  }
  // LM741 (BJT) gets rComp=true by default; TL074 (JFET) gets rComp=false by default
  const lmSteps = expandTemplate('opampIntegrator', { ...baseParams, part: 'LM741' });
  const tlSteps = expandTemplate('opampIntegrator', { ...baseParams, part: 'TL074' });
  const lmRes = lmSteps.find((s) => s.tool === 'place_components' && s.args?.device === 'RES');
  const tlRes = tlSteps.find((s) => s.tool === 'place_components' && s.args?.device === 'RES');
  assert.equal(lmRes?.args?.items.length, 2);
  assert.equal(tlRes?.args?.items.length, 1);

  // AD633 uses horizontal rotate_cw +/-15V and rotate_ccw Z->GND
  const mulSteps = expandTemplate('analogMultiplierStage', baseParams);
  assert.ok(
    mulSteps.some(
      (s) =>
        s.tool === 'place_terminals' &&
        s.args?.terminalType === 'POWER' &&
        s.args?.orientation === 'rotate_cw',
    ),
  );
  assert.ok(
    mulSteps.some(
      (s) =>
        s.tool === 'place_terminals' &&
        s.args?.terminalType === 'GROUND' &&
        s.args?.orientation === 'rotate_ccw',
    ),
  );
  // quickVerifyAnalog must emit valid simulation action 'start' (never 'run')
  const qvaSteps = expandTemplate('quickVerifyAnalog', {
    meters: [{ name: 'VOUT', x: 500, y: 400, expected: -5 }],
  });
  const simStep = qvaSteps.find((s) => s.tool === 'simulation');
  assert.equal(simStep?.args?.action, 'start');
});

test('v2.8 CLI helpers (sync-skill --check, gen-plan --list, probe-catalog --help) succeed', () => {
  const syncRes = spawnSync(process.execPath, ['scripts/sync-skill.mjs', '--check'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(syncRes.status, 0, syncRes.stderr || syncRes.stdout);

  const genRes = spawnSync(process.execPath, ['scripts/gen-plan.mjs', '--list'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(genRes.status, 0, genRes.stderr || genRes.stdout);
  assert.match(genRes.stdout, /opampIntegrator/);
  assert.match(genRes.stdout, /analogMultiplierStage/);

  const probeRes = spawnSync(process.execPath, ['scripts/probe-catalog.mjs', '--help'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(probeRes.status, 0, probeRes.stderr || probeRes.stdout);
  assert.match(probeRes.stdout, /probe-catalog\.mjs/);

  const probeGuardRes = spawnSync(
    process.execPath,
    [
      'scripts/probe-catalog.mjs',
      '--parts',
      'TL074',
      '--sandbox',
      'C:/Projects/proteus-mcp/original.pdsprj',
    ],
    { cwd: ROOT, encoding: 'utf8' },
  );
  assert.notEqual(probeGuardRes.status, 0);
  assert.match(probeGuardRes.stderr, /non-sandbox/i);
});
