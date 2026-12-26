import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateBatch } from '../src/desktop.js';
const bounds = { x: -9, y: -9, width: 100, height: 100 };
test('batch accepts window-relative coordinates, drag, key, type, wait and Escape', () => {
  assert.doesNotThrow(() =>
    validateBatch(
      [
        { kind: 'click', x: 0, y: 99 },
        { kind: 'drag', x: 5, y: 5, toX: 50, toY: 50, steps: 6 },
        { kind: 'key', keys: '{DEL}' },
        { kind: 'type', text: 'RAM_D0' },
        { kind: 'wait', ms: 100 },
        { kind: 'escape' },
      ],
      bounds,
    ),
  );
  assert.throws(() => validateBatch([{ kind: 'drag', x: 5, y: 5, toX: 100, toY: 50 }], bounds));
  assert.throws(() => validateBatch([{ kind: 'wait', ms: 5 }], bounds));
  assert.throws(() => validateBatch([{ kind: 'wait', ms: 5000 }], bounds));
});
test('batch rejects out-of-window, fractional and oversized input before dispatch', () => {
  for (const x of [-1, 100, 1.5, NaN])
    assert.throws(() => validateBatch([{ kind: 'click', x, y: 2 }], bounds));
  assert.throws(() => validateBatch([], bounds));
  assert.throws(() =>
    validateBatch(
      Array.from({ length: 41 }, () => ({ kind: 'escape' })),
      bounds,
    ),
  );
  assert.doesNotThrow(() =>
    validateBatch(
      Array.from({ length: 40 }, () => ({ kind: 'escape' })),
      bounds,
    ),
  );
});
