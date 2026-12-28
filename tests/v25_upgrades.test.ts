import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseSdf, auditNetlist } from '../src/netlist.js';
import {
  listPinoutParts,
  getPinout,
  computeExpectedFootprint,
  detectBoxOverlap,
  matchPinsToTips,
} from '../src/pinouts.js';
import {
  previewClickPoint,
  compactSimTestResult,
  pipeline,
  runPlan,
  canAutoRecoverPat,
} from '../src/proteus.js';
import { filterInspection, compactScanResult, compileSafeRegex } from '../src/desktop.js';
import { config } from '../src/common.js';

test('v2.5 parseSdf separates GT from powerNets and auditNetlist catches orphanGtNets + verifySpec', () => {
  const sdf = `*PARTLIST,5
U1,IC,74LS08
U2,IC,74LS04
P1,PROBE,LOGICPROBE
S1,STATE,LOGICSTATE
T1,TOGGLE,LOGICTOGGLE

*NETLIST,6
VCC/VDD,2,CLASS=POWER
VCC,PT
U1,PS,VCC

GND,2
GND,PR
U1,PS,GND

SIG_OK,3
SIG_OK,GT
U1,IO,A
S1,IO,Q0

ORPHAN_DEF,2
ORPHAN_DEF,GT
U1,IO,B

OUT_NET,2
U1,IO,Y
P1,IO,D0

CLK_NET,2
U2,IO,A
T1,IO,Q0
`;
  const nl = parseSdf(sdf);
  assert.ok(nl.powerNets?.includes('VCC/VDD'));
  assert.ok(nl.powerNets?.includes('GND'));
  assert.ok(!nl.powerNets?.includes('SIG_OK'));
  assert.ok(!nl.powerNets?.includes('ORPHAN_DEF'));
  assert.ok(nl.gtNets?.includes('SIG_OK'));
  assert.ok(nl.gtNets?.includes('ORPHAN_DEF'));

  const auditFail = auditNetlist(nl, { compact: true });
  assert.equal(auditFail.ok, false);
  assert.equal(auditFail.summary.powerNetCount, 2);
  assert.equal(auditFail.summary.gtNetCount, 2);
  assert.equal(auditFail.summary.orphanGtNetCount, 1);
  assert.deepEqual(auditFail.orphanGtNets, [{ net: 'ORPHAN_DEF', pin: 'U1.B' }]);

  const specPass = auditNetlist(nl, {
    compact: true,
    verifySpec: {
      icPins: {
        U1: { VCC: 'VCC', GND: 'GND', A: 'SIG_OK', Y: 'OUT_NET' },
      },
      gates: [{ type: '74LS08', exactCount: 1 }],
      requiredProbes: ['OUT_NET'],
      requiredControls: ['SIG_OK', 'CLK_NET'],
    },
  });
  assert.equal(specPass.verifySpecResult?.ok, true);
  assert.equal(specPass.verifySpecResult?.errorCount, 0);

  const specFail = auditNetlist(nl, {
    compact: true,
    verifySpec: {
      icPins: { U1: { A: 'WRONG_NET' } },
      gates: [{ type: '74LS86', minCount: 1 }],
      requiredProbes: ['SIG_OK'],
      requiredControls: ['OUT_NET'],
    },
  });
  assert.equal(specFail.verifySpecResult?.ok, false);
  assert.equal(specFail.verifySpecResult?.errorCount, 4);
  assert.ok(JSON.stringify(specFail).length <= 1500);

  // Verify compact output stays <= 1.5KB even with 70 single-pin LOGICPROBE/LOGICSTATE parts
  const manyParts = ['U1,IC,74LS08'];
  const manyNets: string[] = [];
  for (let i = 0; i < 70; i++) {
    const ref = i % 2 === 0 ? `LOGICPROBE#${i}` : `LOGICSTATE#${i}`;
    manyParts.push(`${ref},ACTIVE,${i % 2 === 0 ? 'LOGICPROBE' : 'LOGICSTATE'}`);
    manyNets.push(`NET_${i},2\n${ref},IO,${i % 2 === 0 ? 'D0' : 'Q0'}\nU1,IO,P${i}`);
  }
  const bigNl = parseSdf(
    `*PARTLIST,${manyParts.length}\n${manyParts.join('\n')}\n\n*NETLIST,${manyNets.length}\n${manyNets.join('\n\n')}\n`,
  );
  const bigCompact = auditNetlist(bigNl, { compact: true });
  assert.equal(bigCompact.singlePinParts, undefined);
  assert.ok(JSON.stringify(bigCompact).length <= 1500);
});

test('v2.5 previewClickPoint uses >=24px offset and stays inside safe canvas bounds', () => {
  const bounds = { x: 0, y: 0, width: 1920, height: 1080 };
  const p = previewClickPoint(600, 400, bounds, 12);
  assert.ok(Math.hypot(p.x - 600, p.y - 400) >= 24);
  assert.notEqual(Math.abs(p.x - 600), 5);

  const nearRight = previewClickPoint(1860, 400, bounds, 12);
  assert.ok(nearRight.x <= 1850);
  assert.ok(Math.hypot(nearRight.x - 1860, nearRight.y - 400) >= 24);

  const nearLeft = previewClickPoint(222, 400, bounds, 12);
  assert.ok(nearLeft.x >= 220);
  assert.ok(nearLeft.x > 222);
});

test('v2.5 pinouts catalog loads all 24 parts, records 74LS195 quirk, and detects overlaps', () => {
  const parts = listPinoutParts();
  assert.ok(parts.length >= 24, `Expected >=24 parts, got ${parts.length}`);
  const p195 = getPinout('74LS195')!;
  assert.ok(p195);
  assert.ok(p195.quirks?.some((q) => /active-HIGH/i.test(q)));

  const p157 = getPinout('74LS157')!;
  const p257 = getPinout('74LS257')!;
  assert.equal(p157.pins.find((p) => p.sdfName === '$A$/B')?.offset, 10);
  assert.equal(p257.pins.find((p) => p.sdfName === '$OE$')?.offset, 10);
  assert.equal(p257.pins.find((p) => p.sdfName === '$A$/B')?.offset, 11);

  const fp = computeExpectedFootprint('74LS245', 500, 400, 12, 'default');
  assert.equal(fp.width, 120); // (6 + 4) * 12
  assert.equal(fp.height, 156); // (12 + 1) * 12

  const ov = detectBoxOverlap(fp, [{ x: 480, y: 380, width: 80, height: 140 }], 24, {
    dx: 312,
    dy: 264,
  });
  assert.equal(ov.overlaps, true);
  assert.ok((ov.suggestedX ?? 0) >= 500 + 312);

  const mapped = matchPinsToTips(
    p195,
    {
      x: 400,
      y: 300,
      width: 72,
      height: 132,
      pins: { left: [{ x: 376, y: 384 }], right: [] },
    },
    ['K', 'Q0', 'NONEXISTENT'],
    12,
    'default',
  );
  assert.deepEqual(mapped.unknownPins, ['NONEXISTENT']);
  assert.equal(mapped.matched[0].source, 'scan');
  assert.equal(mapped.matched[0].x, 376);
  assert.equal(mapped.matched[1].source, 'computed');
});

test('v2.5 compact summarizers shrink passed steps and preserve failed diagnostics', () => {
  const full = {
    pid: 123,
    snapshotId: 'snap-1',
    passed: false,
    totalSteps: 2,
    passedSteps: 1,
    failedSteps: 1,
    steps: [
      {
        name: 'ADD ok',
        passed: true,
        yellowContention: 0,
        probes: { P0: 1, P1: 0, P2: 1, P3: 0 },
        buses: { ALU_OUT: { hex: '0x05', bin: '00000101', valid: true } },
      },
      {
        name: 'SUB bad',
        passed: false,
        yellowContention: 1,
        probes: { P0: 0 },
        mismatches: [{ probe: 'P0', expected: 1, actual: 0 }],
      },
    ],
  };
  const compact = compactSimTestResult(full);
  assert.equal(compact.maxYellowContention, 1);
  assert.deepEqual(compact.steps[0], {
    name: 'ADD ok',
    passed: true,
    y: 0,
    buses: { ALU_OUT: '0x05' },
  });
  assert.deepEqual(compact.steps[1], full.steps[1]);

  const filt = filterInspection(
    {
      pid: 1,
      title: 'Test',
      bounds: { x: 0, y: 0, width: 100, height: 100 },
      controls: Array.from({ length: 80 }, (_, i) => ({
        name: i % 2 === 0 ? `Btn${i}` : `Edit${i}`,
        automationId: String(i),
        type: 'ControlType.Button',
        class: 'Button',
        value: null,
        enabled: true,
        offscreen: false,
        x: 0,
        y: 0,
        width: 10,
        height: 10,
      })),
    },
    { filter: 'Btn', maxItems: 5 },
  );
  assert.equal(filt.controls.length, 5);
  assert.equal((filt as any).totalControls, 80);
  assert.equal((filt as any).truncated, true);

  const sc = compactScanResult({
    pid: 1,
    snapshotId: 's',
    gridPitchPx: 12,
    bounds: { x: 0, y: 0, width: 1000, height: 800 },
    icBoxes: [
      { x: 1, y: 2, width: 3, height: 4, centerX: 2, centerY: 4, pins: { left: [{ x: 0, y: 0 }] } },
    ],
    logicDots: { redHigh: 1, blueLow: 2, grayHiZ: 3, yellowContention: 0 },
  });
  assert.equal(sc.icBoxes[0].pins, undefined);
});

test('v2.5 pipeline 60-step cap, runPlan report generation, and PAT sandbox-only guard', async () => {
  assert.equal(
    canAutoRecoverPat('C:\\Projects\\8bit-comp\\ai_exp\\foo_ai_exp_20261227-030017.pdsprj'),
    true,
  );
  assert.equal(canAutoRecoverPat('C:\\Projects\\8bit-comp\\8bit computer.pdsprj'), false);
  assert.equal(canAutoRecoverPat(undefined), false);

  const compactPipe = await pipeline({
    compact: true,
    steps: [
      { tool: 'wait', args: { ms: 10 } },
      { tool: 'wait', args: { ms: 10 } },
    ],
  });
  assert.equal(compactPipe.ok, true);
  assert.deepEqual(compactPipe.results[0].summary, { waitedMs: 10 });

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'proteus-plan-'));
  const planPath = path.join(tmpDir, 'plan.json');
  await fs.writeFile(
    planPath,
    JSON.stringify({
      steps: [
        { tool: 'wait', args: { ms: 10 } },
        { tool: 'wait', args: { ms: 12 } },
      ],
    }),
    'utf8',
  );
  // Outside allowedRoots must be rejected
  await assert.rejects(runPlan({ planPath }), /outside|allowed/i);

  // Add tmpDir temporarily to allowedRoots for functional runPlan test
  config.allowedRoots.push(tmpDir);
  try {
    const run = await runPlan({ planPath });
    assert.equal(run.ok, true);
    assert.equal(run.completed, 2);
    assert.ok(JSON.stringify(run).length <= 1500);
    const savedReport = JSON.parse(await fs.readFile(run.reportPath, 'utf8'));
    assert.equal(savedReport.results.length, 2);
    await fs.unlink(run.reportPath).catch(() => {});

    const tooBig = path.join(tmpDir, 'big.json');
    await fs.writeFile(
      tooBig,
      JSON.stringify({
        steps: Array.from({ length: 121 }, () => ({ tool: 'wait', args: { ms: 10 } })),
      }),
      'utf8',
    );
    await assert.rejects(runPlan({ planPath: tooBig }), /1\.\.120/);
  } finally {
    const idx = config.allowedRoots.indexOf(tmpDir);
    if (idx !== -1) config.allowedRoots.splice(idx, 1);
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('v2.5 security & geometry regressions: pipeline allowlists, safe regex, orientation pin transforms, and named singlePinParts', async () => {
  // pipeline rejects invalid control.action, raw keys, and non-sandbox restart_project
  const badCtrl = await pipeline({
    steps: [{ tool: 'control', args: { name: 'x', action: 'close_window', force: true } }],
  });
  assert.equal(badCtrl.ok, false);
  assert.match(badCtrl.results[0].error, /invoke\|set_value\|click_control/);

  const badKeys = await pipeline({
    steps: [{ tool: 'keys', args: { keys: '%{F4}' } }],
  });
  assert.equal(badKeys.ok, false);
  assert.match(badKeys.results[0].error, /PROTEUS_KEY_MAP/);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'proteus-restart-'));
  const nonSandboxFile = path.join(tmpDir, 'real_project.pdsprj');
  await fs.writeFile(nonSandboxFile, '', 'utf8');
  config.allowedRoots.push(tmpDir);
  try {
    const badRestart = await pipeline({
      steps: [{ tool: 'restart_project', args: { file: nonSandboxFile } }],
    });
    assert.equal(badRestart.ok, false);
    assert.match(badRestart.results[0].error, /non-sandbox project/i);
  } finally {
    const idx = config.allowedRoots.indexOf(tmpDir);
    if (idx !== -1) config.allowedRoots.splice(idx, 1);
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  // compileSafeRegex / filterInspection rejects invalid syntax & nested quantifiers
  assert.throws(() => compileSafeRegex('[unclosed', 'filter'), /Invalid filter regex/);
  assert.throws(() => compileSafeRegex('(a+)+$', 'filter'), /nested quantifiers/);

  // matchPinsToTips preserves requestedKey and transforms offsets across all 5 orientations
  const p173 = getPinout('74LS173')!; // boxW=6, boxH=11, D0 offset=1 left, $OE1$ offset=7 left
  const baseBox = { x: 100, y: 100, width: 60, height: 110 };
  const defMatch = matchPinsToTips(p173, baseBox, ['OE1'], 10, 'default').matched[0];
  assert.equal(defMatch.requestedKey, 'OE1');
  assert.equal(defMatch.side, 'left');
  assert.equal(defMatch.y, 170);

  const myMatch = matchPinsToTips(p173, baseBox, ['D0'], 10, 'mirror_y').matched[0];
  assert.equal(myMatch.side, 'left');
  assert.equal(myMatch.y, 200); // 100 + (11 - 1) * 10

  const rotBox = { x: 100, y: 100, width: 110, height: 60 };
  const cwMatch = matchPinsToTips(p173, rotBox, ['D0'], 10, 'rotate_cw').matched[0];
  assert.equal(cwMatch.side, 'top');
  assert.equal(cwMatch.x, 200); // 100 + (11 - 1) * 10

  const ccwMatch = matchPinsToTips(p173, rotBox, ['D0'], 10, 'rotate_ccw').matched[0];
  assert.equal(ccwMatch.side, 'bottom');
  assert.equal(ccwMatch.x, 110); // 100 + 1 * 10

  // singlePinParts compact mode omits named LOGICPROBE/LOGICSTATE/LOGICTOGGLE parts
  const namedNl = parseSdf(`*PARTLIST,2
P1,PROBE,LOGICPROBE
R1,RES,10k

*NETLIST,2
N1,1
P1,IO,D0

N2,1
R1,PS,1
`);
  const namedAudit = auditNetlist(namedNl, { compact: true });
  assert.deepEqual(namedAudit.singlePinParts, ['R1']);
});
