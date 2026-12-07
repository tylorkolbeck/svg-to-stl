import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareProject, validateProject } from '../src/projectFile.js';

function project() {
  return {
    format: 'svg-to-stl-project',
    version: 1,
    name: 'Example',
    svgText: '<svg></svg>',
    settings: {
      targetWidth: 80, defaultDepth: 4, curveSegments: 12, overlapMode: 'cutout',
      flipY: true, includeStrokes: true, bevelEnabled: false, bevelSize: 0.4,
      bevelThickness: 0.4, bevelSegments: 2, baseEnabled: true, baseThickness: 2,
      basePadding: 0, baseRadius: 0, baseColor: '#1e293b', exportName: 'example',
    },
    shapeEdits: [{
      id: 'shape-1', color: '#123abc', visible: true, role: 'solid',
      customDepth: null, zOffset: -2,
    }],
  };
}

test('accepts a legacy project with zero base spacing', () => {
  const original = project();
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(original))), original);
});

test('warns only when a legacy plate or plate target was actually used', () => {
  const legacy = project();
  assert.match(prepareProject(legacy).warnings[0], /base plate/i);
  legacy.settings.baseEnabled = false;
  assert.deepEqual(prepareProject(legacy).warnings, []);
});

test('accepts optional part names and rejects invalid names', () => {
  const named = project();
  named.shapeEdits[0].label = 'Top layer';
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(named))), named);
  for (const label of ['', '   ', 42, null]) {
    const invalid = project();
    invalid.shapeEdits[0].label = label;
    assert.throws(() => validateProject(invalid), /shape edit/);
  }
});

test('rejects unsupported and malformed project files', () => {
  const unknownVersion = project();
  unknownVersion.version = 12;
  assert.throws(() => validateProject(unknownVersion), /Unsupported/);

  const badSettings = project();
  badSettings.settings.flipY = 'false';
  assert.throws(() => validateProject(badSettings), /flipY/);

  const duplicateShapes = project();
  duplicateShapes.shapeEdits.push({ ...duplicateShapes.shapeEdits[0] });
  assert.throws(() => validateProject(duplicateShapes), /duplicate/);

  const badColor = project();
  badColor.shapeEdits[0].color = ['#123abc'];
  assert.throws(() => validateProject(badColor), /shape edit/);
});

test('version 11 permits empty projects without changing older format validation', () => {
  const empty = project();
  Object.assign(empty, {
    version: 11, svgText: '', svgSources: [], primitives: [], sketches: [],
    shapeEdits: [], itemOrder: [],
    svgBounds: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 },
  });
  assert.deepEqual(prepareProject(empty).project, empty);
  empty.version = 10;
  assert.throws(() => validateProject(empty), /no SVG/);
});

test('version 10 validates and preserves deleted SVG part IDs', () => {
  const current = project();
  current.version = 10;
  current.svgText = '';
  current.primitives = [];
  current.sketches = [];
  current.svgBounds = { minX: 0, minY: 0, maxX: 10, maxY: 5, width: 10, height: 5 };
  current.svgSources = [{ id: 'svg-1', name: 'SVG', svgText: '<svg/>', bounds: current.svgBounds,
    flipY: true, visible: true, deletedShapeIds: ['svg-1-shape-2'] }];
  current.itemOrder = ['shape-1'];
  assert.deepEqual(prepareProject(JSON.parse(JSON.stringify(current))).project, current);
  for (const deletedShapeIds of ['shape-1', [''], ['a', 'a'], [null]]) {
    const invalid = structuredClone(current);
    invalid.svgSources[0].deletedShapeIds = deletedShapeIds;
    assert.throws(() => validateProject(invalid), /SVG source/);
  }
  const old = structuredClone(current);
  old.version = 9;
  assert.throws(() => validateProject(old), /SVG source/);
});

test('version 9 preserves SVG faces while older projects and cubes cannot use zero depth', () => {
  const current = project();
  current.version = 9;
  current.svgText = '';
  current.primitives = [];
  current.sketches = [];
  current.svgBounds = { minX: 0, minY: 0, maxX: 10, maxY: 5, width: 10, height: 5 };
  current.svgSources = [{ id: 'svg-1', name: 'SVG', svgText: '<svg/>', bounds: current.svgBounds,
    flipY: true, visible: true, importAsFaces: true }];
  current.itemOrder = ['shape-1'];
  current.shapeEdits[0].customDepth = 0;
  assert.deepEqual(prepareProject(JSON.parse(JSON.stringify(current))).project, current);
  const old = structuredClone(current);
  old.version = 8;
  delete old.svgSources[0].importAsFaces;
  assert.throws(() => validateProject(old), /shape edit/);
  const cube = structuredClone(current);
  cube.primitives.push({ id: 'primitive-1', type: 'cube', size: 10 });
  cube.shapeEdits.push({ ...cube.shapeEdits[0], id: 'primitive-1' });
  assert.throws(() => validateProject(cube), /primitive/);
});

test('validates version 3 fixed-plane sketches, including sketch-only projects', () => {
  const withSketch = project();
  withSketch.version = 3;
  withSketch.svgText = '';
  withSketch.shapeEdits = [];
  withSketch.primitives = [];
  withSketch.sketches = [{
    id: 'sketch-1', label: 'Sketch 1', color: '#3b82f6', depth: 3, visible: false,
    plane: { origin: [0, 0, 5], u: [1, 0, 0], v: [0, 1, 0] },
    points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 2 }],
  }];
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(withSketch))), withSketch);
  for (const change of [
    (p) => { p.sketches[0].plane.u = [0, 0, 0]; },
    (p) => { p.sketches[0].depth = 0.1; },
    (p) => { p.sketches[0].visible = 'false'; },
    (p) => { p.sketches.push(structuredClone(p.sketches[0])); },
    (p) => { p.sketches[0].points = []; },
  ]) {
    const invalid = structuredClone(withSketch);
    change(invalid);
    assert.throws(() => validateProject(invalid));
  }
  const transformed = structuredClone(withSketch);
  transformed.version = 4;
  transformed.sketches[0].transform3d = { sx: 2, sy: 1, sz: 3, tx: 4, ty: 5, tz: 6 };
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(transformed))), transformed);
  transformed.sketches[0].transform3d.sz = 0;
  assert.throws(() => validateProject(transformed), /sketch/i);
});

test('validates version 5 targeted cutouts and rejects dangling targets', () => {
  const withCutout = project();
  withCutout.version = 5;
  withCutout.primitives = [];
  withCutout.sketches = [{
    id: 'sketch-1', label: 'Cutter', color: '#3b82f6', depth: 3, visible: true,
    role: 'cutout', cutoutTargets: ['shape-1', '@base-plate'], reverse: true,
    plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] },
    points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 2 }],
  }];
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(withCutout))), withCutout);
  const prepared = prepareProject(withCutout);
  assert.deepEqual(prepared.project.sketches[0].cutoutTargets, ['shape-1']);
  assert.deepEqual(withCutout.sketches[0].cutoutTargets, ['shape-1', '@base-plate']);
  assert.match(prepared.warnings[0], /base plate/i);
  for (const targets of [['missing'], ['sketch-1'], ['shape-1', 'shape-1'], [null]]) {
    const invalid = structuredClone(withCutout);
    invalid.sketches[0].cutoutTargets = targets;
    assert.throws(() => validateProject(invalid), /sketch|target/i);
  }
  const oldVersion = structuredClone(withCutout);
  oldVersion.version = 4;
  assert.throws(() => validateProject(oldVersion), /version 5/i);
});

test('version 6 projects need no plate settings and reject plate targets', () => {
  const current = project();
  current.version = 6;
  current.primitives = [];
  current.sketches = [];
  for (const key of ['baseEnabled', 'baseThickness', 'basePadding', 'baseRadius', 'baseColor']) {
    delete current.settings[key];
  }
  assert.deepEqual(prepareProject(current), { project: current, warnings: [] });
  current.sketches.push({
    id: 'sketch-1', label: 'Cutter', color: '#3b82f6', depth: 3, visible: true,
    role: 'cutout', cutoutTargets: ['@base-plate'],
    plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] },
    points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 2 }],
  });
  assert.throws(() => validateProject(current), /target/);
});

test('version 7 validates multiple SVG sources and scene order', () => {
  const current = project();
  current.version = 7;
  current.svgText = '';
  current.primitives = [];
  current.sketches = [];
  const bounds = { minX: 0, minY: 0, maxX: 10, maxY: 5, width: 10, height: 5 };
  current.svgBounds = bounds;
  current.svgSources = [
    { id: 'svg-1', name: 'first.svg', svgText: '<svg/>', bounds, flipY: true },
    { id: 'svg-2', name: 'second.svg', svgText: '<svg/>', bounds, flipY: true },
  ];
  current.itemOrder = ['shape-1'];
  assert.deepEqual(validateProject(structuredClone(current)), current);
  const withParentVisibility = structuredClone(current);
  withParentVisibility.version = 8;
  withParentVisibility.svgSources[0].visible = false;
  withParentVisibility.svgSources[1].visible = true;
  assert.deepEqual(validateProject(structuredClone(withParentVisibility)), withParentVisibility);
  const missingVisibility = structuredClone(withParentVisibility);
  delete missingVisibility.svgSources[0].visible;
  assert.throws(() => validateProject(missingVisibility), /SVG source/);
  const badVisibility = structuredClone(withParentVisibility);
  badVisibility.svgSources[0].visible = 'false';
  assert.throws(() => validateProject(badVisibility), /SVG source/);
  for (const change of [
    (p) => { p.svgSources[1].id = 'svg-1'; },
    (p) => { p.svgSources[0].bounds.width = 3; },
    (p) => { p.svgSources[0].svgText = ''; },
    (p) => { p.itemOrder.push('shape-1'); },
    (p) => { p.svgSources[0].legacyIds = p.svgSources[1].legacyIds = true; },
  ]) {
    const invalid = structuredClone(current);
    change(invalid);
    assert.throws(() => validateProject(invalid), /SVG|bounds/i);
  }
});

test('validates version 2 primitive definitions and permits cube-only projects', () => {
  const withCube = project();
  withCube.version = 2;
  withCube.primitives = [{ id: 'primitive-1', type: 'cube', size: 10 }];
  withCube.shapeEdits.push({
    id: 'primitive-1', color: '#3b82f6', visible: true, role: 'solid',
    customDepth: 10, zOffset: 0,
  });
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(withCube))), withCube);
  const cubeOnly = structuredClone(withCube);
  cubeOnly.svgText = '';
  cubeOnly.shapeEdits.shift();
  assert.deepEqual(validateProject(cubeOnly), cubeOnly);
  for (const primitive of [
    { id: 'primitive-1', type: 'sphere', size: 10 },
    { id: 'primitive-1', type: 'cube', size: 0 },
    { id: 'primitive-2', type: 'cube', size: 10 },
  ]) {
    const invalid = structuredClone(withCube);
    invalid.primitives = [primitive];
    assert.throws(() => validateProject(invalid), /primitive/);
  }
});

test('accepts an optional shape transform and rejects invalid ones', () => {
  const withTransform = project();
  withTransform.shapeEdits[0].transform = { sx: 1.5, sy: 1.5, tx: -3, ty: 2 };
  assert.deepEqual(validateProject(withTransform), withTransform);

  for (const bad of [{ sx: 0, sy: 1, tx: 0, ty: 0 }, { sx: 1, sy: 1, tx: NaN, ty: 0 }, 'x']) {
    const invalid = project();
    invalid.shapeEdits[0].transform = bad;
    assert.throws(() => validateProject(invalid), /shape edit/);
  }
});

test('validates optional build plate settings', () => {
  const ok = project();
  ok.settings.plateWidth = 220;
  ok.settings.plateHeight = 180;
  assert.doesNotThrow(() => validateProject(ok));
  for (const value of [5, 5000, '200']) {
    const bad = project();
    bad.settings.plateWidth = value;
    assert.throws(() => validateProject(bad), /plateWidth/);
  }
});
