import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  expandLayout,
  layout,
  signalPairs,
  validateSignalPlan,
  expandLabels,
  expandSeries,
  computeLabelSpacingGrids,
  parseBusValue,
  formatBusValue,
} from '../src/layout.js';
import { validateBatch } from '../src/desktop.js';
import { deviceItems } from '../src/proteus.js';
import type { Inspection } from '../src/desktop.js';
test('device list returns visible window-relative centers, fails closed on missing windows', () => {
  const s = {
    bounds: { x: -9, y: -9 },
    controls: [
      { type: 'ControlType.Window', enabled: true },
      {
        type: 'ControlType.ListItem',
        name: 'res',
        enabled: true,
        offscreen: false,
        x: 40,
        y: 260,
        width: 117,
        height: 16,
      },
      { type: 'ControlType.ListItem', name: 'hidden', enabled: true, offscreen: true },
    ],
  } as Inspection;
  assert.deepEqual(deviceItems(s), [{ name: 'RES', x: 108, y: 277 }]);
  s.controls[0].enabled = false;
  assert.throws(() => deviceItems(s), /Unexpected dialog/);
  assert.throws(() => deviceItems({ ...s, controls: [] }), /verify application window/);
});

const row = {
  kind: 'wire',
  start: [1285, 597],
  step: [-142, 0],
  end: [1454, 738],
  endStep: [0, 19],
  count: 8,
};
const bounds = { x: -9, y: -9, width: 1938, height: 1098 };
const plan = (...groups: unknown[]) => expandLayout(layout.parse(groups));
test('verified batches reject mismatched counts, shared pins and overlapping coordinates before input', () => {
  const two = layout.parse([{ ...row, count: 2 }]);
  const pairs = signalPairs.parse([
    ['R1.2', 'D1.A'],
    ['R2.2', 'D2.A'],
  ]);
  assert.doesNotThrow(() => validateSignalPlan(two, pairs));
  assert.throws(() => validateSignalPlan(two, pairs.slice(1)), /one signal pair/);
  assert.throws(() => validateSignalPlan(two, [pairs[0], ['r1.2', 'D2.A']]), /reuse a pin/);
  assert.throws(
    () => validateSignalPlan(layout.parse([{ ...row, count: 2, step: [0, 0] }]), pairs),
    /reuse an endpoint/,
  );
  assert.throws(
    () =>
      validateSignalPlan(
        layout.parse([{ kind: 'place', count: 2, start: [1, 2], step: [2, 3] }]),
        pairs,
      ),
    /no placements/,
  );
  assert.throws(() => signalPairs.parse([['U1', 'D1.A']]));
});
test('eight LED cathodes fan out to P1.0 through P1.7 in one batch', () => {
  const actions = plan(row);
  validateBatch(actions, bounds);
  assert.equal(actions.length, 16);
  assert.deepEqual(actions.slice(-2), [
    { kind: 'click', x: 291, y: 597 },
    { kind: 'click', x: 1454, y: 871 },
  ]);
});
test('row placement preserves guarded clicks, selector and Escape; rounds only once', () => {
  const actions = plan({
    kind: 'place',
    select: [75, 357],
    count: 8,
    start: [291, 398],
    step: [141.6, 0],
  });
  assert.equal(actions.length, 18);
  assert.deepEqual(actions[0], { kind: 'click', x: 75, y: 357 });
  assert.deepEqual(actions[15], { kind: 'click', x: 1282, y: 398 });
  assert.deepEqual(actions[15], actions[16]);
  assert.deepEqual(actions[17], { kind: 'escape' });
});
test('invalid or oversized rows fail before any input', () => {
  assert.throws(() => plan(row, row, row), /40 actions/);
  assert.doesNotThrow(() => plan(row, row));
  assert.throws(() => plan({ ...row, end: row.start }), /coincide/);
  assert.throws(() => plan({ kind: 'place', count: 2, start: [1, 2], step: [0, 0] }), /Duplicate/);
  assert.throws(() => validateBatch(plan({ ...row, step: [-200, 0] }), bounds), /outside/);
  assert.throws(() => plan({ ...row, count: 0 }));
  assert.throws(() => plan({ ...row, step: [1] }));
});

test('a reusable pickup point starts each preview without moving the target', () => {
  const g = { kind: 'place', count: 2, start: [100, 200], step: [50, 0], pickup: [80, 150] };
  assert.deepEqual(plan(g), [
    { kind: 'click', x: 80, y: 150 },
    { kind: 'click', x: 100, y: 200 },
    { kind: 'click', x: 80, y: 150 },
    { kind: 'click', x: 150, y: 200 },
    { kind: 'escape' },
  ]);
  assert.throws(() => plan(g, { ...g, count: 1, start: [80, 150] }), /Pickup point/);
  assert.throws(() => validateBatch(plan({ ...g, pickup: [-1, 0] }), bounds), /outside/);
});

test('manual right angle routes fit eight pairs and omit a redundant corner', () => {
  const a = plan({ ...row, bend: 'vertical' });
  assert.equal(a.length, 24);
  assert.deepEqual(a[1], { kind: 'click', x: 1285, y: 738 });
  assert.deepEqual(a[22], { kind: 'click', x: 291, y: 871 });
  assert.deepEqual(plan({ ...row, bend: 'horizontal' })[1], { kind: 'click', x: 1454, y: 597 });
  assert.equal(plan({ ...row, count: 1, bend: 'vertical', end: [1285, 800] }).length, 2);
  assert.throws(() => plan({ ...row, count: 14, bend: 'vertical' }), /40 actions/);
});

test('expandLabels supports ascending, descending, tilde overbars, zero-padding and rejects bad prefixes', () => {
  assert.deepEqual(expandLabels(['BUS0..BUS3']), ['BUS0', 'BUS1', 'BUS2', 'BUS3']);
  assert.deepEqual(expandLabels(['RAM_D3..0']), ['RAM_D3', 'RAM_D2', 'RAM_D1', 'RAM_D0']);
  assert.deepEqual(expandLabels(['~CS0..~CS2']), ['~CS0', '~CS1', '~CS2']);
  assert.deepEqual(expandLabels(['D00..D03']), ['D00', 'D01', 'D02', 'D03']);
  assert.deepEqual(expandLabels(['CLK', 'A0..A1']), ['CLK', 'A0', 'A1']);
  assert.throws(() => expandLabels(['BUS0..RAM3']), /Mismatched/);
  assert.throws(() => expandLabels(['X0..X70']), /64/);
});

test('expandSeries computes rounded positions from anchor for expanded labels', () => {
  const items = expandSeries([
    { startX: 100, startY: 200, dy: 12.5, labels: ['A0..A2'], labelOffsetX: -6 },
  ]);
  assert.deepEqual(items, [
    { x: 100, y: 200, label: 'A0', labelOffsetX: -6 },
    { x: 100, y: 213, label: 'A1', labelOffsetX: -6 },
    { x: 100, y: 225, label: 'A2', labelOffsetX: -6 },
  ]);
});

test('computeLabelSpacingGrids scales adaptively and ignores ~ overbar chars', () => {
  assert.equal(computeLabelSpacingGrids(['A0..A3'], 'wired_bus').grids, 6);
  assert.equal(computeLabelSpacingGrids(['BUS0..7'], 'wired_bus').grids, 7);
  assert.equal(computeLabelSpacingGrids(['RAM_D0..7'], 'wired_bus').grids, 9);
  assert.equal(computeLabelSpacingGrids(['~RAM_D0..7'], 'wired_bus').grids, 9);
  assert.equal(computeLabelSpacingGrids(['ALU_CARRY_OUT'], 'wired_bus').grids, 15);
  assert.equal(
    computeLabelSpacingGrids(['BUS0'], 'facing_terminals', { otherSideLabels: ['RAM_D0'] }).grids,
    13,
  );
  assert.equal(
    computeLabelSpacingGrids(['RAM_D0..7'], 'testbench_col', { partWidthGrids: 5 }).grids,
    14,
  );
});

test('parseBusValue and formatBusValue handle hex, binary, decimal, and non-binary states', () => {
  assert.deepEqual(parseBusValue('0xAA', 8), [1, 0, 1, 0, 1, 0, 1, 0]);
  assert.deepEqual(parseBusValue('0b0111', 4), [0, 1, 1, 1]);
  assert.deepEqual(parseBusValue(5, 4), [0, 1, 0, 1]);
  assert.throws(() => parseBusValue('0x100', 8), /out of range/);
  assert.throws(() => parseBusValue('0xZZ', 8), /Invalid/);
  assert.deepEqual(formatBusValue({ A3: 1, A2: 0, A1: 1, A0: 0 }, ['A3', 'A2', 'A1', 'A0']), {
    valid: true,
    hex: '0xA',
    bin: '1010',
    dec: 10,
    bits: [1, 0, 1, 0],
  });
  const partial = formatBusValue({ A1: 1, A0: 'HIZ' }, ['A1', 'A0']);
  assert.equal(partial.valid, false);
  assert.equal(partial.hex, null);
  assert.equal(partial.bin, '1Z');
});
