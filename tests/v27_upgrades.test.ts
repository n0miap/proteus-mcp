import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  isWirePixelVerified,
  calibrateViewportCenterY,
  isHiZBusSpec,
  planHorizontalPowerGnd,
  planChevronFanIn,
  planCompactBusSpine,
  computeCalibrationOffset,
  detectCollinearWireOverlaps,
} from '../src/layout.js';
import { getPinout, loadPinouts } from '../src/pinouts.js';
import { resolveSafeOutputFile, exportGraphics } from '../src/proteus.js';
import { config } from '../src/common.js';

test('v2.7 isWirePixelVerified rejects highlight-only changes and requires greenDelta > 0', () => {
  assert.equal(isWirePixelVerified(undefined), false);
  assert.equal(isWirePixelVerified({ greenDelta: 0, changed: true }), false);
  assert.equal(isWirePixelVerified({ greenDelta: -46, changed: true }), false);
  assert.equal(isWirePixelVerified({ greenDelta: -3, changed: false }), false);
  assert.equal(isWirePixelVerified({ greenDelta: 1, changed: true }), true);
  assert.equal(isWirePixelVerified({ greenDelta: 42 }), true);
});

test('v2.7 calibrateViewportCenterY returns calibrated zoom CY offsets', () => {
  assert.equal(calibrateViewportCenterY(1), 556);
  assert.equal(calibrateViewportCenterY(2), 556);
  assert.equal(calibrateViewportCenterY(3), 551);
  assert.equal(calibrateViewportCenterY(4), 551);
});

test('v2.7 isHiZBusSpec matches Hi-Z variants and rejects numeric bus literals', () => {
  for (const s of ['HIZ', 'hiz', 'Hi-Z', ' z ', 'GRAY', 'gray']) {
    assert.equal(isHiZBusSpec(s), true, `Expected true for ${s}`);
  }
  for (const s of ['0xA5', '0x00', '0b1010', 0, 165, null, undefined]) {
    assert.equal(isHiZBusSpec(s), false, `Expected false for ${String(s)}`);
  }
});

test('v2.7 planHorizontalPowerGnd plans 74LS173 3-pin GND straight-first and 74LS245 POWER', () => {
  const gnd = planHorizontalPowerGnd({
    pinX: 1200,
    pinY: 400,
    side: 'left',
    terminalType: 'GROUND',
    termOffsetGrids: 7,
    tieBarOffsetGrids: 3,
    extraPinYs: [390, 410],
    pitchPx: 10,
  });
  assert.equal(gnd.terminal.orientation, 'rotate_cw');
  assert.equal(gnd.terminal.x, 1130);
  assert.equal(gnd.pinTip.x, 1140);
  assert.equal(gnd.tieBarX, 1170);
  // First wire must be middle pin straight into horizontal GROUND tip
  assert.deepEqual(gnd.wires[0], {
    from: { x: 1200, y: 400 },
    to: { x: 1140, y: 400 },
    waypoints: [],
  });
  assert.equal(gnd.wires.length, 3);
  assert.deepEqual(gnd.wires[1].waypoints, [{ x: 1170, y: 390 }]);
  assert.deepEqual(gnd.wires[2].waypoints, [{ x: 1170, y: 410 }]);

  const pwr = planHorizontalPowerGnd({
    pinX: 1600,
    pinY: 500,
    side: 'left',
    terminalType: 'POWER',
    pitchPx: 10,
  });
  assert.equal(pwr.terminal.orientation, 'rotate_ccw');
  assert.equal(pwr.wires.length, 1);
  assert.deepEqual(pwr.wires[0].waypoints, []);
});

test('v2.7 planChevronFanIn produces symmetric 0-overlap > < chevron routes', () => {
  const pitch = 10;
  const topFrom = [0, 1, 2, 3].map((k) => ({ x: 100, y: 100 + k * pitch }));
  const bottomFrom = [0, 1, 2, 3].map((k) => ({ x: 100, y: 300 + k * pitch }));
  const to = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ x: 400, y: 200 + k * pitch }));
  const routes = planChevronFanIn({ topFrom, bottomFrom, to, innerBendX: 220, pitchPx: pitch });
  assert.equal(routes.length, 8);
  // Top bendX strictly decreasing (Q0 farthest right -> Q3 innermost)
  const topBends = routes.filter((r) => r.half === 'top').map((r) => r.bendX);
  assert.deepEqual(topBends, [250, 240, 230, 220]);
  // Bottom bendX strictly increasing (Q0 innermost -> Q3 farthest right)
  const botBends = routes.filter((r) => r.half === 'bottom').map((r) => r.bendX);
  assert.deepEqual(botBends, [220, 230, 240, 250]);
  // Verify zero collinear overlaps
  const polys = routes.map((r) => [r.from, ...r.waypoints, r.to]);
  assert.equal(detectCollinearWireOverlaps(polys).length, 0);
});

test('v2.7 planCompactBusSpine packs 8 lanes tightly at 1g with bottom-left header', () => {
  const spine = planCompactBusSpine({
    width: 8,
    spineStartX: 1940,
    topY: 270,
    bottomY: 1100,
    pitchPx: 10,
    headerAnchor: 'bottom_left',
    headerGapGrids: 6,
  });
  assert.equal(spine.laneSpacingPx, 10);
  assert.equal(spine.lanes.length, 8);
  assert.equal(spine.lanes[0].x, 1940);
  assert.equal(spine.lanes[7].x, 2010);
  assert.equal(spine.lanes[0].topY, 270);
  assert.equal(spine.lanes[0].bottomY, 1100);
  assert.equal(spine.header[0].label, 'BUS7');
  assert.equal(spine.header[0].y, 1030);
  assert.equal(spine.header[7].label, 'BUS0');
  assert.equal(spine.header[7].y, 1100);
  assert.equal(spine.header[7].x, 1880);
});

test('v2.7 computeCalibrationOffset recovers uniform shift despite outliers and rejects poor match', () => {
  const expected = {
    ALU_CLK: { x: 315, y: 295, kind: 'toggle' },
    ALU_CLR: { x: 315, y: 336, kind: 'toggle' },
    OP1: { x: 315, y: 376, kind: 'state' },
    OP0: { x: 315, y: 417, kind: 'state' },
    ALU_A7: { x: 517, y: 295, kind: 'state' },
    ALU_B7: { x: 720, y: 295, kind: 'state' },
  };
  const detected = [
    ...Object.values(expected).map((e) => ({
      kind: 'state_or_toggle',
      centerX: e.x + 270,
      centerY: e.y - 55,
    })),
    // Noise / outlier boxes
    { kind: 'state_or_toggle', centerX: 100, centerY: 100 },
    { kind: 'probe', centerX: 1405, centerY: 240 },
  ];
  const cal = computeCalibrationOffset(expected, detected);
  assert.equal(cal.dx, 270);
  assert.equal(cal.dy, -55);
  assert.equal(cal.matched, 6);
  assert.equal(cal.confidence, 1);
  assert.equal(cal.maxResidualPx, 0);

  assert.throws(() =>
    computeCalibrationOffset(expected, [{ kind: 'state_or_toggle', centerX: 10, centerY: 10 }]),
  );
});

test('v2.7 ic-pinouts.json documents 74LS32 +1g pin offset and LOGICPROBE pin tip', () => {
  const catalog = loadPinouts();
  assert.ok(catalog.version.startsWith('2.'), `Unexpected catalog version ${catalog.version}`);
  const p32 = getPinout('74LS32')!;
  assert.ok((p32.quirks ?? []).some((q) => q.includes('+1g')));
  const probe = getPinout('LOGICPROBE')!;
  assert.ok((probe.quirks ?? []).some((q) => q.includes('AT the placement click coordinate')));
});

test('v2.7 resolveSafeOutputFile blocks traversal, symlinks, protected files, and invalid format', async () => {
  const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'proteus-v27-sec-'));
  const allowDir = path.join(tmpBase, 'allowed');
  const outsideFile = path.join(tmpBase, 'outside.png');
  await fs.mkdir(allowDir, { recursive: true });
  await fs.writeFile(outsideFile, 'secret');
  const linkPath = path.join(allowDir, 'evil_link.png');
  const oldRoots = config.allowedRoots;
  config.allowedRoots = [allowDir];
  try {
    await assert.rejects(() => resolveSafeOutputFile('relative.png'));
    await assert.rejects(() => resolveSafeOutputFile(path.join(allowDir, '..')));
    await assert.rejects(() =>
      resolveSafeOutputFile(path.join(allowDir, 'board.pdsprj'), { blockProtected: true }),
    );
    await assert.rejects(() =>
      resolveSafeOutputFile(path.join(allowDir, 'board.pdsprj.bak.123'), { blockProtected: true }),
    );
    const ok = await resolveSafeOutputFile(path.join(allowDir, 'out.png'), {
      blockProtected: true,
    });
    assert.equal(ok, path.join(await fs.realpath(allowDir), 'out.png'));
    // Symlink check (may require elevated privileges on some Windows setups)
    let linked = false;
    try {
      await fs.symlink(outsideFile, linkPath);
      linked = true;
    } catch {
      linked = false;
    }
    if (linked) {
      await assert.rejects(() => resolveSafeOutputFile(linkPath));
    }
    await assert.rejects(() =>
      exportGraphics({ outputPath: path.join(allowDir, 'x.png'), format: 'invalid' as any }),
    );
  } finally {
    config.allowedRoots = oldRoots;
    await fs.rm(tmpBase, { recursive: true, force: true });
  }
});

test('v2.7 computeCalibrationOffset enforces 1-to-1 matching so one box cannot match multiple controls', () => {
  const expected = {
    C1: { x: 100, y: 100 },
    C2: { x: 104, y: 100 },
    C3: { x: 108, y: 100 },
    C4: { x: 112, y: 100 },
  };
  // Only 1 detected box — must NOT inflate to 4/4 matches!
  assert.throws(() =>
    computeCalibrationOffset(expected, [{ kind: 'state_or_toggle', centerX: 104, centerY: 100 }], {
      tolerancePx: 20,
    }),
  );
});
