import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOperations } from '../src/operations/index.js';
import { createOperationManager } from '../src/operations/manager.js';
import {
  depthFromDrag,
  extrudeOperation,
  mmPerPixel,
  parseExtrudeDepth,
} from '../src/operations/extrude.js';

const makeItems = () => [
  { id: 'a', customDepth: null },
  { id: 'b', customDepth: 6 },
];

test('parseExtrudeDepth enforces the minimum height', () => {
  assert.deepEqual(parseExtrudeDepth(2.5), { ok: true, depth: 2.5 });
  assert.deepEqual(parseExtrudeDepth('3'), { ok: true, depth: 3 });
  for (const bad of ['', NaN, 0.1, -1, null, 'abc']) {
    assert.equal(parseExtrudeDepth(bad).ok, false);
  }
});

test('depthFromDrag snaps to 0.1 mm and clamps at the minimum', () => {
  assert.equal(depthFromDrag(4, 10, 0.05), 4.5);
  assert.equal(depthFromDrag(4, 7, 0.06), 4.4);
  assert.equal(depthFromDrag(1, -1000, 0.05), 0.2);
});

test('mmPerPixel scales with distance and field of view', () => {
  assert.ok(Math.abs(mmPerPixel(100, 90, 200) - 1) < 1e-9);
  assert.ok(mmPerPixel(200, 90, 200) > mmPerPixel(100, 90, 200));
});

test('extrude preview applies one absolute depth and cancel restores each original', () => {
  const items = makeItems();
  const session = extrudeOperation.start(items, { defaultDepth: 4 });
  assert.equal(session.initialValue, 4);
  assert.equal(session.preview(9).ok, true);
  assert.deepEqual(items.map((i) => i.customDepth), [9, 9]);
  session.cancel();
  assert.deepEqual(items.map((i) => i.customDepth), [null, 6]);
});

test('extrude rejects invalid depths without changing items', () => {
  const items = makeItems();
  const session = extrudeOperation.start(items, { defaultDepth: 4 });
  const result = session.preview(0.05);
  assert.equal(result.ok, false);
  assert.match(result.error, /0\.2/);
  assert.deepEqual(items.map((i) => i.customDepth), [null, 6]);
});

test('manager runs one operation at a time and commit keeps the result', () => {
  const ops = createOperations();
  const items = makeItems();
  assert.equal(ops.start('extrude', [], { defaultDepth: 4 }), null);
  assert.ok(ops.start('extrude', items, { defaultDepth: 4 }));
  assert.equal(ops.start('extrude', items, { defaultDepth: 4 }), null);

  assert.equal(ops.commit(0.1).ok, false);
  assert.ok(ops.active, 'failed commit leaves the operation active');
  assert.equal(ops.commit(3).ok, true);
  assert.equal(ops.active, null);
  assert.deepEqual(items.map((i) => i.customDepth), [3, 3]);
  assert.equal(ops.cancel(), false);
});

test('manager cancel restores state and unknown operations throw', () => {
  const ops = createOperations();
  const items = makeItems();
  ops.start('extrude', items, { defaultDepth: 4 });
  ops.preview(8);
  assert.equal(ops.cancel(), true);
  assert.equal(ops.active, null);
  assert.deepEqual(items.map((i) => i.customDepth), [null, 6]);
  assert.throws(() => ops.start('nope', items), /Unknown operation/);
  assert.equal(createOperationManager([]).preview(1).ok, false);
});
