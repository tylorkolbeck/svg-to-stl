import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateProject } from '../src/projectFile.js';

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

test('accepts a round-tripped project with zero base spacing', () => {
  const original = project();
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(original))), original);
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
  unknownVersion.version = 2;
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
