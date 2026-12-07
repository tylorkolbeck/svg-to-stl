import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js';
import { JSDOM } from 'jsdom';
import {
  createSketchGeometry, planeFromNormal, pointAtLength, rayToSketchPoint,
  sketchFrame, sketchPointToWorld, validateProfile, validateSketch,
} from '../src/geometry/sketch.js';
import { exportByColorGroups, exportObjectTo3mfBlob, exportObjectToBinaryStlBlob } from '../src/svgPipeline.js';

const plane = { origin: [2, 3, 4], u: [1, 0, 0], v: [0, 0, 1] };
const square = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 2 }, { x: 0, y: 2 }];

test('projects rays onto arbitrary sketch planes and recovers world coordinates', () => {
  const ray = new THREE.Ray(new THREE.Vector3(3, 10, 5), new THREE.Vector3(0, -1, 0));
  const point = rayToSketchPoint(ray, plane);
  assert.deepEqual(point, { x: 1, y: 1 });
  assert.deepEqual(sketchPointToWorld(point, plane).toArray(), [3, 3, 5]);
  assert.equal(rayToSketchPoint(new THREE.Ray(ray.origin, new THREE.Vector3(1, 0, 0)), plane), null);
});

test('constructs fixed orthonormal planes from face normals', () => {
  const frame = sketchFrame(planeFromNormal(new THREE.Vector3(1, 2, 3), new THREE.Vector3(1, 1, 1)));
  assert.ok(frame.normal.distanceTo(new THREE.Vector3(1, 1, 1).normalize()) < 1e-10);
  assert.throws(() => sketchFrame({ ...plane, u: [2, 0, 0] }), /orthonormal/);
});

test('applies exact segment lengths in the pointer direction', () => {
  assert.deepEqual(pointAtLength({ x: 0, y: 0 }, { x: 3, y: 4 }, 10), { x: 6, y: 8 });
  assert.throws(() => pointAtLength({ x: 0, y: 0 }, { x: 0, y: 0 }, 1), /direction/);
  assert.throws(() => pointAtLength({ x: 0, y: 0 }, { x: 1, y: 0 }, 0), /length/);
});

test('rejects degenerate and self-intersecting profiles', () => {
  assert.equal(validateProfile(square), square);
  assert.throws(() => validateProfile([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }]), /area|overlap/);
  assert.throws(() => validateProfile([square[0], square[2], square[1], square[3]]), /intersect/);
  assert.throws(() => validateProfile([square[0], square[1], square[1]]), /nonzero/);
  assert.throws(() => validateProfile([
    { x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 },
  ]), /overlap|intersect/);
});

test('builds a face or a body along the fixed plane normal', () => {
  const face = createSketchGeometry(plane, square);
  const body = createSketchGeometry(plane, square, 5);
  face.computeBoundingBox();
  body.computeBoundingBox();
  assert.deepEqual(face.boundingBox.min.toArray(), [2, 3, 4]);
  assert.deepEqual(face.boundingBox.max.toArray(), [5, 3, 6]);
  assert.deepEqual(body.boundingBox.min.toArray(), [2, -2, 4]);
  assert.deepEqual(body.boundingBox.max.toArray(), [5, 3, 6]);
  face.dispose();
  body.dispose();
  assert.throws(() => validateSketch({
    id: 'sketch-1', label: 'Sketch', color: '#123456', plane, points: square, depth: 0.1,
  }), /Extrusion/);
});

test('STL export keeps sketch geometry in model coordinates despite viewer rotation', async () => {
  const holder = new THREE.Group();
  holder.rotation.x = -Math.PI / 2;
  const model = new THREE.Group();
  holder.add(model);
  model.add(new THREE.Mesh(createSketchGeometry(plane, square, 5), new THREE.MeshBasicMaterial()));
  holder.updateMatrixWorld(true);
  const data = new DataView(await (await exportObjectToBinaryStlBlob(model).arrayBuffer()));
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < data.getUint32(80, true); i++) {
    for (let vertex = 0; vertex < 3; vertex++) {
      for (let axis = 0; axis < 3; axis++) {
        const value = data.getFloat32(84 + 50 * i + 12 + 12 * vertex + 4 * axis, true);
        min[axis] = Math.min(min[axis], value);
        max[axis] = Math.max(max[axis], value);
      }
    }
  }
  assert.deepEqual(min, [2, -2, 4]);
  assert.deepEqual(max, [5, 3, 6]);
  model.children[0].geometry.dispose();
  model.children[0].material.dispose();
});

test('3MF export includes an arbitrary-plane extrusion with the correct dimensions', async () => {
  const { window } = new JSDOM('');
  globalThis.DOMParser = window.DOMParser;
  const holder = new THREE.Group();
  holder.rotation.x = -Math.PI / 2;
  const model = new THREE.Group();
  holder.add(model);
  const mesh = new THREE.Mesh(createSketchGeometry(plane, square, 5), new THREE.MeshStandardMaterial());
  model.add(mesh);
  holder.updateMatrixWorld(true);
  const bytes = await (await exportObjectTo3mfBlob(model, 'Sketch')).arrayBuffer();
  const loaded = new ThreeMFLoader().parse(bytes);
  const size = new THREE.Box3().setFromObject(loaded).getSize(new THREE.Vector3());
  assert.ok(size.distanceTo(new THREE.Vector3(3, 5, 2)) < 1e-5);
  mesh.geometry.dispose();
  mesh.material.dispose();
});

test('transformed sketch exports preserve geometry in STL and 3MF', async () => {
  const previousParser = globalThis.DOMParser;
  const dom = new JSDOM('');
  globalThis.DOMParser = dom.window.DOMParser;
  const holder = new THREE.Group();
  holder.rotation.x = -Math.PI / 2;
  const model = new THREE.Group();
  holder.add(model);
  const mesh = new THREE.Mesh(createSketchGeometry(plane, square, 5), new THREE.MeshStandardMaterial());
  mesh.scale.set(2, 3, 4);
  mesh.position.set(10, 20, 30);
  mesh.userData.colorHex = '#123456';
  model.add(mesh);
  holder.updateMatrixWorld(true);
  try {
    const blobs = [exportObjectToBinaryStlBlob(model), exportByColorGroups(model)[0].blob];
    for (const blob of blobs) {
      const data = new DataView(await blob.arrayBuffer());
      const bounds = new THREE.Box3();
      for (let i = 0; i < data.getUint32(80, true); i++) {
        for (let vertex = 0; vertex < 3; vertex++) {
          const offset = 84 + 50 * i + 12 + 12 * vertex;
          bounds.expandByPoint(new THREE.Vector3(
            data.getFloat32(offset, true), data.getFloat32(offset + 4, true), data.getFloat32(offset + 8, true)
          ));
        }
      }
      assert.deepEqual(bounds.min.toArray(), [14, 14, 46]);
      assert.deepEqual(bounds.max.toArray(), [20, 29, 54]);
    }
    const loaded = new ThreeMFLoader().parse(await (await exportObjectTo3mfBlob(model)).arrayBuffer());
    const size = new THREE.Box3().setFromObject(loaded).getSize(new THREE.Vector3());
    assert.ok(size.distanceTo(new THREE.Vector3(6, 15, 8)) < 1e-5);
  } finally {
    mesh.geometry.dispose();
    mesh.material.dispose();
    globalThis.DOMParser = previousParser;
    dom.window.close();
  }
});
