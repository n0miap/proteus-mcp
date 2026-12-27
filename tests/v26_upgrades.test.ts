import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  choosePowerGroundOrientation,
  planInsideOutBusRoutes,
  detectCollinearWireOverlaps,
  computeStaggeredColumnLayout,
} from '../src/layout.js';
import { getPinout, loadPinouts } from '../src/pinouts.js';
import { PROTEUS_KEY_MAP, resolveProteusKey } from '../src/desktop.js';
import { normalizeDeleteItem, assertNoPickupCollision } from '../src/proteus.js';
import { config, getCustomKey } from '../src/common.js';

test('v2.6 choosePowerGroundOrientation picks 0-bend orientation for all 4 pin sides', () => {
  assert.equal(choosePowerGroundOrientation('left', 'POWER'), 'rotate_ccw');
  assert.equal(choosePowerGroundOrientation('right', 'POWER'), 'rotate_cw');
  assert.equal(choosePowerGroundOrientation('top', 'POWER'), 'default');
  assert.equal(choosePowerGroundOrientation('bottom', 'POWER'), 'mirror_y');

  assert.equal(choosePowerGroundOrientation('left', 'GROUND'), 'rotate_cw');
  assert.equal(choosePowerGroundOrientation('right', 'GROUND'), 'rotate_ccw');
  assert.equal(choosePowerGroundOrientation('bottom', 'GROUND'), 'default');
  assert.equal(choosePowerGroundOrientation('top', 'GROUND'), 'mirror_y');
});

test('v2.6 planInsideOutBusRoutes orders 0->n from innermost bit last-to-first and keeps level pins straight', () => {
  const from = [
    { x: 100, y: 100 },
    { x: 100, y: 120 },
    { x: 100, y: 140 },
  ];
  const to = [
    { x: 300, y: 200 },
    { x: 300, y: 220 },
    { x: 300, y: 240 },
  ];
  const routes = planInsideOutBusRoutes({
    from,
    to,
    corridorStartX: 200,
    pitchPx: 12,
    order: 'auto',
  });
  assert.deepEqual(
    routes.map((r) => r.index),
    [2, 1, 0],
  );
  assert.deepEqual(routes[0].waypoints, [
    { x: 200, y: 140 },
    { x: 200, y: 240 },
  ]);
  assert.deepEqual(routes[2].waypoints, [
    { x: 224, y: 100 },
    { x: 224, y: 200 },
  ]);

  const level = planInsideOutBusRoutes({
    from: [{ x: 100, y: 200 }],
    to: [{ x: 400, y: 200 }],
    corridorStartX: 250,
    pitchPx: 12,
  });
  assert.deepEqual(level[0].waypoints, []);
});

test('v2.6 detectCollinearWireOverlaps catches overlapping wires and allows clean parallel lanes', () => {
  const clean = detectCollinearWireOverlaps([
    [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 200 },
    ],
    [
      { x: 100, y: 112 },
      { x: 212, y: 112 },
      { x: 212, y: 212 },
    ],
  ]);
  assert.equal(clean.length, 0);

  const overlapping = detectCollinearWireOverlaps([
    [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
    ],
    [
      { x: 200, y: 100 },
      { x: 400, y: 100 },
    ],
  ]);
  assert.equal(overlapping.length, 1);
  assert.equal(overlapping[0].orientation, 'horizontal');
  assert.equal(overlapping[0].overlapStart, 200);
  assert.equal(overlapping[0].overlapEnd, 300);
});

test('v2.6 computeStaggeredColumnLayout interleaves two columns with space-first offsets', () => {
  const pts = computeStaggeredColumnLayout({
    count: 4,
    originX: 100,
    originY: 200,
    colGapPx: 240,
    rowPitchPx: 80,
  });
  assert.equal(pts.length, 4);
  assert.deepEqual(pts[0], { index: 0, column: 0, x: 100, y: 200 });
  assert.deepEqual(pts[1], { index: 1, column: 0, x: 100, y: 280 });
  assert.deepEqual(pts[2], { index: 2, column: 1, x: 340, y: 240 });
  assert.deepEqual(pts[3], { index: 3, column: 1, x: 340, y: 320 });
});

test('v2.6 ic-pinouts.json has verified 74LS138 and 74LS283 heights and offsets', () => {
  const catalog = loadPinouts();
  assert.ok(
    parseFloat(catalog.version) >= 2.6,
    `Expected ic-pinouts version >= 2.6, got ${catalog.version}`,
  );

  const p138 = getPinout('74LS138')!;
  assert.equal(p138.boxH, 9);
  assert.equal(p138.pins.find((p) => p.sdfName === 'E1')?.offset, 6);
  assert.equal(p138.pins.find((p) => p.sdfName === 'E2')?.offset, 7);
  assert.equal(p138.pins.find((p) => p.sdfName === 'E3')?.offset, 8);

  const p283 = getPinout('74LS283')!;
  assert.equal(p283.boxH, 12);
  assert.equal(p283.pins.find((p) => p.sdfName === 'C0')?.offset, 11);
  assert.equal(p283.pins.find((p) => p.sdfName === 'C4')?.offset, 11);
});

test('v2.6 keys, delete normalization, pickup collision guard, and customKeys work', () => {
  assert.equal(PROTEUS_KEY_MAP.page_up, '{PGUP}');
  assert.equal(PROTEUS_KEY_MAP.page_down, '{PGDN}');

  const oldCustom = config.customKeys;
  try {
    config.customKeys = { zoom_fit: '+{F8}', mode_terminals: '%3' };
    assert.equal(resolveProteusKey('zoom_fit'), '+{F8}');
    assert.equal(getCustomKey('mode_terminals'), '%3');
    assert.equal(resolveProteusKey('zoom_in'), '{F6}');
  } finally {
    config.customKeys = oldCustom;
  }

  assert.deepEqual(normalizeDeleteItem({ kind: 'box', x1: 10, y1: 20, x2: 30, y2: 40 }), {
    kind: 'box',
    x: 10,
    y: 20,
    toX: 30,
    toY: 40,
  });
  assert.throws(() => normalizeDeleteItem({ kind: 'box', x: 10, y: 20 } as any));

  assert.throws(() => assertNoPickupCollision({ x: 300, y: 400 }, [{ x: 301, y: 402 }]));
  assert.doesNotThrow(() => assertNoPickupCollision({ x: 330, y: 400 }, [{ x: 300, y: 400 }]));
});
