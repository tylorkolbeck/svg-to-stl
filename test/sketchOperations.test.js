import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { JSDOM } from 'jsdom';
import { createCube } from '../src/geometry/primitives.js';
import { createSketchGeometry, validateSketch } from '../src/geometry/sketch.js';
import {
  applySketchTransform, sketchDepth, sketchExtrusionVector, sketchWorldBounds,
} from '../src/geometry/sketchTransform.js';
import { extrudeOperation } from '../src/operations/extrude.js';
import { createExtrudeUi } from '../src/operations/extrudeUi.js';
import { createOperationManager } from '../src/operations/manager.js';
import { moveOperation } from '../src/operations/move.js';
import { scaleOperation } from '../src/operations/scale.js';

const root2 = Math.SQRT1_2;
const makeSketch = () => ({
  id: 'sketch-1', label: 'Sketch', color: '#123456', visible: true, depth: 4,
  plane: { origin: [2, 3, 5], u: [root2, 0, root2], v: [0, 1, 0] },
  points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }],
});
const context = { defaultDepth: 4, svgPerMm: 1, svgCenter: { x: 0, y: 0 } };
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test('moving sketches uses world coordinates and cancel restores their original transform', () => {
  const sketch = makeSketch();
  const cube = createCube('primitive-1');
  const before = sketchWorldBounds(sketch);
  const move = moveOperation.start([sketch, cube], context);
  assert.equal(move.preview({ x: 3, y: -2, z: 7 }).ok, true);
  const after = sketchWorldBounds(sketch);
  close(after.min.x - before.min.x, 3);
  close(after.min.y - before.min.y, -2);
  close(after.min.z - before.min.z, 7);
  assert.equal(cube.transform.tx, 3);
  assert.equal(cube.zOffset, 7);
  move.cancel();
  assert.equal(sketch.transform3d, undefined);
  assert.equal(cube.transform.tx, 0);
  moveOperation.start([sketch], context).commit({ x: 3, y: -2, z: 7 });
  const restored = JSON.parse(JSON.stringify(sketch));
  assert.deepEqual(moveOperation.start([restored], context).initialValue, { x: 3, y: -2, z: 7 });
  assert.equal(validateSketch(restored), restored);
});

test('nonuniform world scaling preserves the bottom and transforms an angled extrusion', () => {
  const sketch = makeSketch();
  const before = sketchWorldBounds(sketch);
  const pivot = before.getCenter(new THREE.Vector3());
  const scale = scaleOperation.start([sketch], context);
  assert.equal(scale.preview({ x: 2, y: 3, z: 0.5 }).ok, true);
  const after = sketchWorldBounds(sketch);
  close(after.min.x, pivot.x + 2 * (before.min.x - pivot.x));
  close(after.max.y, pivot.y + 3 * (before.max.y - pivot.y));
  close(after.min.z, before.min.z);
  close(after.max.z, before.min.z + 0.5 * (before.max.z - before.min.z));
  close(sketchDepth(sketch), 4 * Math.hypot(root2 * 2, root2 * 0.5));
  const direction = sketchExtrusionVector(sketch).normalize();
  assert.ok(direction.x < 0 && direction.z > 0);
  const mesh = new THREE.Mesh(createSketchGeometry(sketch.plane, sketch.points, sketch.depth));
  applySketchTransform(mesh, sketch);
  const geometryBounds = new THREE.Box3().setFromObject(mesh);
  assert.ok(geometryBounds.min.distanceTo(after.min) < 1e-6);
  assert.ok(geometryBounds.max.distanceTo(after.max) < 1e-6);
  mesh.geometry.dispose();
  mesh.material.dispose();
  scale.cancel();
  assert.equal(sketch.transform3d, undefined);
});

test('reversed extrusion points and extends on the opposite side of the sketch plane', () => {
  const sketch = { ...makeSketch(), reverse: true };
  const direction = sketchExtrusionVector(sketch);
  assert.ok(direction.x > 0 && direction.z < 0);
  const mesh = new THREE.Mesh(createSketchGeometry(sketch.plane, sketch.points, sketch.depth, true));
  const bounds = new THREE.Box3().setFromObject(mesh);
  const expected = sketchWorldBounds(sketch);
  assert.ok(bounds.min.distanceTo(expected.min) < 1e-6);
  assert.ok(bounds.max.distanceTo(expected.max) < 1e-6);
  mesh.geometry.dispose();
  mesh.material.dispose();
});

test('mixed scaling uses the world bottom including the existing base plate', () => {
  const sketch = makeSketch();
  const cube = createCube('primitive-1');
  const initialSketch = sketchWorldBounds(sketch);
  const zBase = 2;
  const bottom = Math.min(initialSketch.min.z, zBase + cube.zOffset);
  const scale = scaleOperation.start([cube, sketch], { ...context, zBase });
  assert.equal(scale.commit({ x: 1, y: 1, z: 2 }).ok, true);
  close(sketchWorldBounds(sketch).min.z, bottom + 2 * (initialSketch.min.z - bottom));
  close(zBase + cube.zOffset, bottom + 2 * (zBase - bottom));
});

test('scaled sketches extrude by physical length and cancel atomically', () => {
  const sketch = makeSketch();
  const cube = createCube('primitive-1');
  scaleOperation.start([sketch], context).commit({ x: 2, y: 1, z: 0.5 });
  const initial = sketch.depth;
  const extrude = extrudeOperation.start([sketch, cube], context);
  assert.equal(extrude.preview(8).ok, true);
  close(sketchDepth(sketch), 8);
  assert.equal(cube.customDepth, 8);
  extrude.cancel();
  assert.equal(sketch.depth, initial);
  assert.equal(cube.customDepth, 10);
  assert.equal(extrudeOperation.start([sketch], context).commit(0.2).ok, true);
  close(sketchDepth(sketch), 0.2);
  validateSketch(sketch);
});

test('invalid sketch scaling leaves the whole mixed selection unchanged', () => {
  const sketch = { ...makeSketch(), depth: 0.2 };
  const cube = createCube('primitive-1');
  const scale = scaleOperation.start([cube, sketch], context);
  const result = scale.preview({ x: 0.1, y: 1, z: 0.1 });
  assert.equal(result.ok, false);
  assert.equal(sketch.transform3d, undefined);
  assert.deepEqual(cube.transform, { sx: 1, sy: 1, tx: 0, ty: 0 });
});

test('a face-only model has an extrusion handle without any solid meshes', () => {
  const dom = new JSDOM(`
    <div id="extrude-panel" class="hidden"></div>
    <input id="extrude-depth" type="number">
    <button id="extrude-handle" class="hidden"></button>
    <div id="extrude-error"></div><div id="extrude-hint"></div>
    <button id="extrude-btn"></button><button id="extrude-apply"></button>
    <button id="extrude-cancel"></button><canvas></canvas>`);
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  const sketch = { ...makeSketch(), depth: 0 };
  const holder = new THREE.Group();
  const zUpGroup = new THREE.Group();
  const overlays = new THREE.Group();
  const face = new THREE.Mesh(createSketchGeometry(sketch.plane, sketch.points), new THREE.MeshBasicMaterial());
  face.userData.shapeId = sketch.id;
  overlays.add(face);
  holder.add(zUpGroup, overlays);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(15, 15, 15);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  const canvas = dom.window.document.querySelector('canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 400 });
  try {
    const ui = createExtrudeUi({
      operations: createOperationManager([extrudeOperation]),
      state: { zUpGroup, ghostGroup: new THREE.Group(), selectedShapeIds: new Set([sketch.id]) },
      getCamera: () => camera,
      controls: { mouseButtons: {}, addEventListener() {} },
      renderer: { domElement: canvas }, modelHolder: holder, canvasWrap: canvas,
      getDefaultDepth: () => 4, getAnchor: () => null, getItems: () => [sketch],
      getAdditionalSelectionGroup: () => overlays, refresh() {}, onStart() {},
    });
    ui.start();
    assert.equal(dom.window.document.querySelector('#extrude-handle').classList.contains('hidden'), false);
    assert.equal(dom.window.document.querySelector('#extrude-hint').textContent, '');
    ui.cancel(false);
  } finally {
    face.geometry.dispose();
    face.material.dispose();
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
    dom.window.close();
  }
});
