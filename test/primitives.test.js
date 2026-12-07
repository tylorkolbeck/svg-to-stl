import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { JSDOM } from 'jsdom';
import { createCube, createPrimitive, nextPrimitiveId } from '../src/geometry/primitives.js';
import { moveOperation } from '../src/operations/move.js';
import { scaleOperation } from '../src/operations/scale.js';
import { buildModelGroup, parseSvgShapes, exportObjectToBinaryStlBlob, exportObjectTo3mfBlob, disposeGroup } from '../src/svgPipeline.js';

const { window } = new JSDOM('');
globalThis.DOMParser = window.DOMParser;
globalThis.XMLSerializer = window.XMLSerializer;

const options = {
  targetWidth: 80, defaultDepth: 4, overlapMode: 'raw', bevelEnabled: true,
  bevelSize: 1, bevelThickness: 1, bevelSegments: 2, baseEnabled: false,
  baseThickness: 2, basePadding: 0, baseRadius: 0, baseColor: '#222222',
  wireframe: false, selectedShapeIds: new Set(),
};

test('cube geometry is 10 mm on every axis and independent of SVG width', async () => {
  const parsed = parseSvgShapes('<svg xmlns="http://www.w3.org/2000/svg"><rect x="30" y="40" width="100" height="50"/></svg>', 12, false);
  const cube = createCube('primitive-1');
  parsed.items.push(cube);
  for (const targetWidth of [80, 200]) {
    const built = buildModelGroup(parsed, { ...options, targetWidth });
    const mesh = built.group.children.find((part) => part.userData.shapeId === cube.id);
    const box = new THREE.Box3().setFromObject(mesh);
    assert.deepEqual(box.min.toArray(), [-5, -5, 0]);
    assert.deepEqual(box.max.toArray(), [5, 5, 10]);
    assert.ok((await exportObjectToBinaryStlBlob(built.group).arrayBuffer()).byteLength > 84);
    disposeGroup(built.group);
    disposeGroup(built.ghostGroup);
  }
});

test('cube-only scenes build and export without SVG bounds', async () => {
  const cube = createCube('primitive-1');
  const parsed = { items: [cube], bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0 } };
  const built = buildModelGroup(parsed, options);
  assert.deepEqual(built.dimensions, { width: 10, height: 10, depth: 10 });
  assert.equal((await exportObjectToBinaryStlBlob(built.group).arrayBuffer()).byteLength, 84 + 12 * 50);
  assert.ok((await exportObjectTo3mfBlob(built.group, 'Cube')).size > 0);
  disposeGroup(built.group);
  disposeGroup(built.ghostGroup);
});

test('one model builds SVGs, cubes and transformed sketch bodies without exporting faces or hidden sketches', () => {
  const parsed = parseSvgShapes('<svg xmlns="http://www.w3.org/2000/svg"><rect width="100" height="50"/></svg>', 12, false);
  const cube = createCube('primitive-1');
  const sketch = {
    id: 'sketch-1', label: 'Sketch', color: '#123456', visible: true, depth: 4,
    plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] },
    points: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 2 }],
    transform3d: { sx: 2, sy: 3, sz: 1, tx: 30, ty: 10, tz: 5 },
  };
  const face = { ...sketch, id: 'sketch-2', depth: 0 };
  const hidden = { ...sketch, id: 'sketch-3', visible: false };
  parsed.items.push(cube, sketch, face, hidden);
  for (const targetWidth of [80, 200]) {
    const built = buildModelGroup(parsed, { ...options, targetWidth, selectedShapeIds: new Set([sketch.id]) });
    const mesh = built.group.children.find((part) => part.userData.shapeId === sketch.id);
    assert.ok(mesh);
    assert.equal(mesh.material.emissiveIntensity, 0.35);
    assert.equal(mesh.material.color.getHexString(), '123456');
    const box = new THREE.Box3().setFromObject(mesh);
    assert.deepEqual(box.min.toArray(), [30, 10, 5]);
    assert.deepEqual(box.max.toArray(), [36, 16, 9]);
    assert.equal(built.group.children.some((part) => [face.id, hidden.id].includes(part.userData.shapeId)), false);
    assert.equal(built.visibleCount, 3);
    const allBounds = new THREE.Box3().setFromObject(built.group);
    const size = allBounds.getSize(new THREE.Vector3());
    assert.deepEqual(built.dimensions, { width: size.x, height: size.y, depth: size.z });
    disposeGroup(built.group);
    disposeGroup(built.ghostGroup);
  }
});

test('sketch-only models build bodies and leave faces out of printable geometry', () => {
  const sketch = {
    id: 'sketch-1', label: 'Sketch', color: '#123456', visible: true, depth: 0,
    plane: { origin: [4, 5, 6], u: [1, 0, 0], v: [0, 0, 1] },
    points: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 2 }],
  };
  const model = { items: [sketch], bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0 } };
  const face = buildModelGroup(model, options);
  assert.equal(face.triangles, 0);
  assert.equal(face.group.children.length, 0);
  disposeGroup(face.group);
  disposeGroup(face.ghostGroup);
  sketch.depth = 4;
  const body = buildModelGroup(model, options);
  assert.ok(body.triangles > 0);
  assert.deepEqual(body.dimensions, { width: 3, height: 4, depth: 2 });
  assert.equal(body.visibleCount, 1);
  disposeGroup(body.group);
  disposeGroup(body.ghostGroup);
});

test('SVG cutouts and overlap modes do not alter sketch bodies', () => {
  const parsed = parseSvgShapes('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>', 12, false);
  parsed.items[0].role = 'cutout';
  const sketch = {
    id: 'sketch-1', label: 'Sketch', color: '#123456', visible: true, depth: 4,
    plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] },
    points: [{ x: -2, y: -2 }, { x: 2, y: -2 }, { x: 2, y: 2 }, { x: -2, y: 2 }],
  };
  parsed.items.push(sketch);
  for (const overlapMode of ['cutout', 'stack', 'raw']) {
    const built = buildModelGroup(parsed, { ...options, overlapMode });
    const mesh = built.group.children.find((part) => part.userData.shapeId === sketch.id);
    assert.ok(mesh);
    assert.equal(mesh.geometry.attributes.position.count / 3, 12);
    const box = new THREE.Box3().setFromObject(mesh);
    assert.deepEqual(box.min.toArray(), [-2, -2, 0]);
    assert.deepEqual(box.max.toArray(), [2, 2, 4]);
    disposeGroup(built.group);
    disposeGroup(built.ghostGroup);
  }
});

test('mixed SVG and cube movement and scaling use consistent world coordinates', () => {
  const cube = createCube('primitive-1');
  const svg = {
    id: 'shape-1', contour: [{ x: 120, y: 200 }, { x: 140, y: 220 }],
    customDepth: 4, zOffset: 0, transform: { sx: 1, sy: 1, tx: 0, ty: 0 },
  };
  const context = { defaultDepth: 4, svgPerMm: 2, svgCenter: { x: 100, y: 200 } };
  moveOperation.start([svg, cube], context).commit({ x: 3, y: 0, z: 2 });
  assert.equal(svg.transform.tx, 6);
  assert.equal(cube.transform.tx, 3);
  assert.equal(cube.zOffset, 2);
  assert.equal(moveOperation.start([cube], context).initialValue.x, 3);
  const before = { ...cube.transform };
  const scale = scaleOperation.start([svg, cube], context);
  scale.preview({ x: 2, y: 2, z: 1 });
  assert.equal(cube.transform.sx, 2);
  assert.equal(cube.transform.tx, -4.5);
  assert.equal(svg.transform.tx, -109);
  scale.cancel();
  assert.deepEqual(cube.transform, before);
});

test('primitive IDs and definitions are validated', () => {
  assert.equal(nextPrimitiveId([createCube('primitive-1')]), 'primitive-2');
  assert.equal(createPrimitive({ id: 'primitive-3', type: 'cube', size: 12 }).customDepth, 12);
  assert.throws(() => createPrimitive({ id: 'primitive-1', type: 'sphere', size: 10 }), /Unsupported/);
  assert.throws(() => createCube('primitive-1', NaN), /Invalid/);
  assert.throws(() => createCube('primitive-1', 401), /Invalid/);
});
