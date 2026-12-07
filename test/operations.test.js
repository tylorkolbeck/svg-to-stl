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
import { axisDragDelta, moveOperation } from '../src/operations/move.js';
import {
  MIN_SCALE_FACTOR,
  scaleFactorsByRatio,
  scaleOperation,
  scaleRatioFromDrag,
  withAxisValue,
} from '../src/operations/scale.js';
import { selectionBounds } from '../src/itemTransform.js';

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

const squareItem = (id, x, y, extra = {}) => ({
  id,
  customDepth: null,
  zOffset: 0,
  transform: { sx: 1, sy: 1, tx: 0, ty: 0 },
  contour: [{ x, y }, { x: x + 10, y }, { x: x + 10, y: y + 10 }, { x, y: y + 10 }],
  ...extra,
});

test('move shifts X/Y by svg units and Z by mm, and cancel restores', () => {
  const items = [squareItem('a', 0, 0), squareItem('b', 20, 0, { zOffset: 1 })];
  const session = moveOperation.start(items, { svgPerMm: 2 });
  assert.deepEqual(session.initialValue, { x: 0, y: 0, z: 0 });
  assert.equal(session.preview({ x: 3, y: -1, z: 2 }).ok, true);
  assert.deepEqual(items[0].transform, { sx: 1, sy: 1, tx: 6, ty: -2 });
  assert.equal(items[1].zOffset, 3);
  session.preview({ x: 1, y: 0, z: 0 });
  assert.equal(items[0].transform.tx, 2);
  assert.equal(session.preview({ x: NaN, y: 0, z: 0 }).ok, false);
  session.cancel();
  assert.deepEqual(items[0].transform, { sx: 1, sy: 1, tx: 0, ty: 0 });
  assert.equal(items[1].zOffset, 1);
});

test('single-part moves reopen at the stored origin offset and cancel without changing it', () => {
  const item = squareItem('a', 10, 20);
  const first = moveOperation.start([item], { svgPerMm: 2 });
  first.commit({ x: 3, y: -2, z: 5 });
  const saved = JSON.parse(JSON.stringify(item));
  const second = moveOperation.start([saved], { svgPerMm: 2 });
  assert.deepEqual(second.initialValue, { x: 3, y: -2, z: 5 });
  second.preview({ x: 7, y: -2, z: 6 });
  assert.deepEqual(saved.transform, { sx: 1, sy: 1, tx: 14, ty: -4 });
  assert.equal(saved.zOffset, 6);
  second.cancel();
  assert.deepEqual(saved.transform, item.transform);
  assert.equal(saved.zOffset, 5);
  const third = moveOperation.start([saved], { svgPerMm: 2 });
  third.commit({ x: 0, y: 0, z: 0 });
  assert.equal(saved.transform.tx, 0);
  assert.equal(saved.transform.ty, 0);
  assert.equal(saved.zOffset, 0);
});

test('origin follows a part center when scaling individually or with other parts', () => {
  const a = squareItem('a', 0, 0);
  const b = squareItem('b', 20, 0);
  scaleOperation.start([a], { defaultDepth: 4 }).commit({ x: 2, y: 2, z: 1 });
  assert.deepEqual(moveOperation.start([a], { svgPerMm: 1 }).initialValue, { x: 0, y: 0, z: 0 });
  scaleOperation.start([a, b], { defaultDepth: 4 }).commit({ x: 2, y: 1, z: 1 });
  assert.deepEqual(moveOperation.start([a], { svgPerMm: 1 }).initialValue, { x: -7.5, y: 0, z: 0 });
  assert.deepEqual(moveOperation.start([b], { svgPerMm: 1 }).initialValue, { x: 12.5, y: 0, z: 0 });
});

test('moving multiple previously moved parts remains relative and preserves spacing', () => {
  const a = squareItem('a', 0, 0, { transform: { sx: 1, sy: 1, tx: 4, ty: -2 }, zOffset: 3 });
  const b = squareItem('b', 20, 0, { transform: { sx: 1, sy: 1, tx: -6, ty: 5 }, zOffset: -1 });
  const move = moveOperation.start([a, b], { svgPerMm: 2 });
  assert.deepEqual(move.initialValue, { x: 0, y: 0, z: 0 });
  move.commit({ x: 2, y: 3, z: -2 });
  assert.deepEqual([a.transform.tx, b.transform.tx], [8, -2]);
  assert.deepEqual([a.transform.ty, b.transform.ty], [4, 11]);
  assert.deepEqual([a.zOffset, b.zOffset], [1, -3]);
});

test('reopened move values avoid floating-point noise without changing the saved transform', () => {
  const item = squareItem('a', 13, 27);
  moveOperation.start([item], { svgPerMm: 2.3 }).commit({ x: 12, y: -7, z: 0 });
  const saved = { ...item.transform };
  const reopened = moveOperation.start([item], { svgPerMm: 2.3 });
  assert.deepEqual(reopened.initialValue, { x: 12, y: -7, z: 0 });
  reopened.commit(reopened.initialValue);
  assert.deepEqual(item.transform, saved);
});

test('axisDragDelta projects the mouse movement onto the axis', () => {
  assert.equal(axisDragDelta(20, 5, { x: 2, y: 0 }), 10);
  assert.equal(axisDragDelta(0, -30, { x: 0, y: -3 }), 10);
  assert.equal(axisDragDelta(10, 10, { x: 0, y: 0 }), 0);
});

test('scale about the selection centre keeps the centre fixed', () => {
  const items = [squareItem('a', 0, 0), squareItem('b', 20, 0)];
  const session = scaleOperation.start(items, { defaultDepth: 4 });
  assert.deepEqual(session.initialValue, { x: 1, y: 1, z: 1 });
  session.preview({ x: 2, y: 2, z: 1 });
  const bounds = selectionBounds(items);
  assert.deepEqual([bounds.minX, bounds.maxX], [-15, 45]);
  assert.equal(items[0].customDepth, null);
  session.preview({ x: 1, y: 1, z: 1.5 });
  assert.equal(items[0].customDepth, 6);
  assert.deepEqual(items[0].transform, { sx: 1, sy: 1, tx: 0, ty: 0 });
  assert.equal(session.preview({ x: 0, y: 1, z: 1 }).ok, false);
  session.cancel();
  assert.equal(items[0].customDepth, null);
  assert.deepEqual(selectionBounds(items).maxX, 30);
});

test('scale Z keeps the lowest shape on the bed', () => {
  const items = [squareItem('a', 0, 0, { zOffset: 2, customDepth: 4 }), squareItem('b', 0, 0, { zOffset: 4 })];
  const session = scaleOperation.start(items, { defaultDepth: 2 });
  session.commit({ x: 1, y: 1, z: 2 });
  assert.equal(items[0].zOffset, 2);
  assert.equal(items[1].zOffset, 6);
  assert.equal(items[0].customDepth, 8);
  assert.equal(items[1].customDepth, 4);
});

test('scale helpers keep uniform values and drag ratios', () => {
  assert.deepEqual(withAxisValue({ x: 1, y: 2, z: 3 }, 'y', 1.5, true), { x: 1.5, y: 1.5, z: 1.5 });
  assert.deepEqual(withAxisValue({ x: 1, y: 2, z: 3 }, 'y', 1.5, false), { x: 1, y: 1.5, z: 3 });
  assert.deepEqual(scaleFactorsByRatio({ x: 1, y: 2, z: 1 }, 1.5), { x: 1.5, y: 3, z: 1.5 });
  assert.equal(scaleRatioFromDrag(100, 150), 1.5);
  assert.equal(scaleRatioFromDrag(0, 150), 1);
  assert.equal(scaleRatioFromDrag(100, 0), MIN_SCALE_FACTOR);
});

test('registry exposes move and scale', () => {
  const manager = createOperations();
  const items = [squareItem('a', 0, 0)];
  assert.ok(manager.start('move', items, { svgPerMm: 1 }));
  manager.cancel();
  assert.ok(manager.start('scale', items, { defaultDepth: 4 }));
});
