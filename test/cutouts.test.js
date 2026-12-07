import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { computeMeshVolume, Evaluator } from 'three-bvh-csg';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js';
import { JSDOM } from 'jsdom';
import { createCube } from '../src/geometry/primitives.js';
import { BASE_PLATE_TARGET, pruneCutoutTargets } from '../src/geometry/cutoutTargets.js';
import { isWatertightMesh } from '../src/geometry/meshValidation.js';
import {
  buildModelGroup, disposeGroup, exportByColorGroups, exportObjectTo3mfBlob,
  exportObjectToBinaryStlBlob, parseSvgShapes,
} from '../src/svgPipeline.js';

const dom = new JSDOM('');
globalThis.DOMParser = dom.window.DOMParser;
globalThis.XMLSerializer = dom.window.XMLSerializer;

const options = {
  targetWidth: 10, defaultDepth: 4, overlapMode: 'raw', bevelEnabled: false,
  baseEnabled: false, baseThickness: 2, basePadding: 0, baseRadius: 0,
  baseColor: '#222222', wireframe: false, selectedShapeIds: new Set(),
};
const bounds = { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0 };
const cutter = () => ({
  id: 'sketch-1', label: 'Cutter', color: '#123456', visible: true,
  role: 'cutout', cutoutTargets: [], depth: 12,
  plane: { origin: [0, 0, -1], u: [1, 0, 0], v: [0, 1, 0] },
  points: [{ x: -1, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 1 }, { x: -1, y: 1 }],
});

function volume(mesh) {
  mesh.updateWorldMatrix(true, false);
  return computeMeshVolume(mesh);
}
function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-3, `${actual} != ${expected}`);
}
function find(built, id) {
  return built.group.children.find((mesh) => mesh.userData.shapeId === id);
}
function dispose(built) {
  disposeGroup(built.group);
  disposeGroup(built.ghostGroup);
}

test('sketch cutters subtract only checked targets and stop when hidden', () => {
  const first = createCube('primitive-1');
  const second = createCube('primitive-2');
  const cut = cutter();
  cut.cutoutTargets = [first.id];
  const model = { items: [first, second, cut], bounds };
  let built = buildModelGroup(model, { ...options, selectedShapeIds: new Set([cut.id]) });
  assert.deepEqual(built.errors, []);
  close(volume(find(built, first.id)), 960);
  assert.equal(isWatertightMesh(find(built, first.id)), true);
  close(volume(find(built, second.id)), 1000);
  assert.equal(find(built, cut.id), undefined);
  assert.equal(built.ghostGroup.children.length, 1);
  dispose(built);
  cut.visible = false;
  built = buildModelGroup(model, options);
  close(volume(find(built, first.id)), 1000);
  assert.equal(built.ghostGroup.children.length, 0);
  dispose(built);
  cut.visible = true;
  cut.cutoutTargets = [];
  built = buildModelGroup(model, options);
  close(volume(find(built, first.id)), 1000);
  dispose(built);
});

test('transformed XZ cutters subtract from a transformed sketch body', () => {
  const body = {
    id: 'sketch-2', label: 'Body', color: '#abcdef', visible: true, depth: 10,
    plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] },
    points: [{ x: -5, y: -5 }, { x: 5, y: -5 }, { x: 5, y: 5 }, { x: -5, y: 5 }],
    transform3d: { sx: 1, sy: 2, sz: 1, tx: 3, ty: 0, tz: 0 },
  };
  const cut = cutter();
  cut.plane = { origin: [0, 6, 3], u: [1, 0, 0], v: [0, 0, 1] };
  cut.points = [{ x: -1, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 4 }, { x: -1, y: 4 }];
  cut.transform3d = { sx: 2, sy: 1, sz: 1, tx: 1, ty: 0, tz: 0 };
  cut.cutoutTargets = [body.id];
  const built = buildModelGroup({ items: [body, cut], bounds }, options);
  assert.deepEqual(built.errors, []);
  close(volume(find(built, body.id)), 1808);
  dispose(built);
});

test('a reversed cutter on a cube face cuts inward', () => {
  const cut = cutter();
  cut.plane = { ...cut.plane, origin: [0, 0, 10] };
  cut.reverse = true;
  cut.cutoutTargets = ['primitive-1'];
  const built = buildModelGroup({ items: [createCube('primitive-1'), cut], bounds }, options);
  assert.deepEqual(built.errors, []);
  const mesh = find(built, 'primitive-1');
  close(volume(mesh), 960);
  assert.equal(isWatertightMesh(mesh), true);
  dispose(built);
});

test('a cutter touching a solid without entering it leaves the solid unchanged', () => {
  const cut = cutter();
  cut.plane = { ...cut.plane, origin: [0, 0, 10] };
  cut.cutoutTargets = ['primitive-1'];
  const built = buildModelGroup({ items: [createCube('primitive-1'), cut], bounds }, options);
  assert.deepEqual(built.errors, []);
  close(volume(find(built, 'primitive-1')), 1000);
  dispose(built);
});

test('multiple sketch cutouts subtract sequentially and fully removed bodies disappear', () => {
  const first = cutter();
  first.cutoutTargets = ['primitive-1'];
  const second = { ...cutter(), id: 'sketch-2', label: 'Second cutter', cutoutTargets: ['primitive-1'],
    transform3d: { sx: 1, sy: 1, sz: 1, tx: 3, ty: 0, tz: 0 } };
  const model = { items: [createCube('primitive-1'), first, second], bounds };
  let built = buildModelGroup(model, options);
  assert.deepEqual(built.errors, []);
  close(volume(find(built, 'primitive-1')), 920);
  assert.equal(isWatertightMesh(find(built, 'primitive-1')), true);
  dispose(built);
  first.points = [{ x: -6, y: -6 }, { x: 6, y: -6 }, { x: 6, y: 6 }, { x: -6, y: 6 }];
  built = buildModelGroup(model, options);
  assert.deepEqual(built.errors, []);
  assert.equal(find(built, 'primitive-1'), undefined);
  dispose(built);
});

test('angled, nonuniformly scaled cutters preserve a watertight transformed body', () => {
  const r = Math.SQRT1_2;
  const transform3d = { sx: 2, sy: 1, sz: 0.5, tx: 3, ty: 0, tz: 2 };
  const body = {
    id: 'sketch-2', label: 'Body', color: '#abcdef', visible: true, depth: 10,
    plane: { origin: [0, 0, 0], u: [r, 0, r], v: [0, 1, 0] },
    points: [{ x: -5, y: -5 }, { x: 5, y: -5 }, { x: 5, y: 5 }, { x: -5, y: 5 }],
    transform3d,
  };
  const cut = {
    ...cutter(), plane: { ...body.plane, origin: [r, 0, -r] },
    transform3d, cutoutTargets: [body.id],
  };
  const built = buildModelGroup({ items: [body, cut], bounds }, options);
  assert.deepEqual(built.errors, []);
  const mesh = find(built, body.id);
  close(volume(mesh), 960);
  assert.equal(isWatertightMesh(mesh), true);
  dispose(built);
});

test('base plate and SVG bodies are separately targetable', () => {
  const model = parseSvgShapes('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>', 12, false);
  const cut = cutter();
  model.items.push(cut);
  const withBase = { ...options, baseEnabled: true };
  cut.cutoutTargets = [BASE_PLATE_TARGET];
  let built = buildModelGroup(model, withBase);
  close(volume(built.group.children.find((mesh) => mesh.userData.isBasePlate)), 192);
  close(volume(find(built, 'shape-1')), 400);
  dispose(built);
  cut.cutoutTargets = ['shape-1'];
  built = buildModelGroup(model, withBase);
  close(volume(built.group.children.find((mesh) => mesh.userData.isBasePlate)), 200);
  close(volume(find(built, 'shape-1')), 384);
  dispose(built);
});

test('legacy cube cutouts also subtract intersecting sketch solids', () => {
  const legacyCut = createCube('primitive-1', 2);
  legacyCut.role = 'cutout';
  legacyCut.zOffset = 1;
  const body = {
    ...cutter(), id: 'sketch-2', label: 'Body', role: 'solid', depth: 5,
    plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] },
    points: [{ x: -5, y: -5 }, { x: 5, y: -5 }, { x: 5, y: 5 }, { x: -5, y: 5 }],
  };
  const built = buildModelGroup({ items: [legacyCut, body], bounds }, options);
  assert.deepEqual(built.errors, []);
  close(volume(find(built, body.id)), 492);
  dispose(built);
});

test('mixed STL, color STL and 3MF exports contain intersecting and separate solids', async () => {
  const first = createCube('primitive-1');
  first.color = '#ff0000';
  const second = createCube('primitive-2');
  second.color = '#0000ff';
  const cut = cutter();
  cut.cutoutTargets = [first.id];
  const stlVolume = async (blob, checkWatertight = false) => {
    const geometry = new STLLoader().parse(await blob.arrayBuffer());
    const mesh = new THREE.Mesh(geometry);
    if (checkWatertight) assert.equal(isWatertightMesh(mesh), true);
    const result = volume(mesh);
    geometry.dispose();
    mesh.material.dispose();
    return result;
  };
  for (const offset of [4, 20]) {
    second.transform.tx = offset;
    const built = buildModelGroup({ items: [first, second, cut], bounds }, options);
    assert.deepEqual(built.errors, []);
    close(await stlVolume(exportObjectToBinaryStlBlob(built.group), offset === 20), 1960);
    const colorVolumes = new Map();
    for (const entry of exportByColorGroups(built.group)) colorVolumes.set(entry.colorKey, await stlVolume(entry.blob, true));
    close(colorVolumes.get('ff0000'), 960);
    close(colorVolumes.get('0000ff'), 1000);
    const loaded = new ThreeMFLoader().parse(await (await exportObjectTo3mfBlob(built.group)).arrayBuffer());
    loaded.updateMatrixWorld(true);
    let total = 0;
    loaded.traverse((object) => {
      if (object.isMesh) {
        assert.equal(isWatertightMesh(object), true);
        total += volume(object);
      }
    });
    close(total, 1960);
    disposeGroup(loaded);
    dispose(built);
  }
});

test('deleting or replacing targets removes references without reassigning them', () => {
  const cut = cutter();
  cut.cutoutTargets = ['shape-1', 'primitive-1', BASE_PLATE_TARGET];
  const cube = createCube('primitive-1');
  const items = [{ id: 'shape-1' }, cube, cut];
  assert.equal(pruneCutoutTargets(items, ['shape-1']), 1);
  assert.deepEqual(cut.cutoutTargets, ['primitive-1', BASE_PLATE_TARGET]);
  assert.equal(pruneCutoutTargets(items.filter((item) => item !== cube)), 1);
  assert.deepEqual(cut.cutoutTargets, [BASE_PLATE_TARGET]);
});

test('reports CSG failures instead of presenting the result as successful', () => {
  const cut = cutter();
  cut.cutoutTargets = ['primitive-1'];
  const original = Evaluator.prototype.evaluate;
  const originalError = console.error;
  Evaluator.prototype.evaluate = () => { throw new Error('test failure'); };
  console.error = () => {};
  try {
    const built = buildModelGroup({ items: [createCube('primitive-1'), cut], bounds }, options);
    assert.match(built.errors[0], /Cutter.*Cube.*test failure/);
    dispose(built);
  } finally {
    Evaluator.prototype.evaluate = original;
    console.error = originalError;
  }
});
