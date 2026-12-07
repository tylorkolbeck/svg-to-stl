import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createShapeNameEditor } from '../src/shapeList/shapeName.js';
import { selectionInfo, formatSelectionInfo } from '../src/shapeList/selectionInfo.js';

test('selection information uses effective heights and reports mixed values', () => {
  const items = [
    { id: 'a', customDepth: null, zOffset: 0 },
    { id: 'b', customDepth: 4, zOffset: -2 },
  ];
  assert.equal(selectionInfo(items, new Set(), 4), null);
  const one = selectionInfo(items, new Set(['a']), 4);
  assert.equal(formatSelectionInfo(one), '1 selected \u2022 H: 4 mm \u2022 Z offset: 0 mm');
  const both = selectionInfo(items, new Set(['a', 'b']), 4);
  assert.equal(both.height, 4);
  assert.equal(both.zOffset, null);
  items[1].customDepth = 7;
  assert.match(formatSelectionInfo(selectionInfo(items, new Set(['a', 'b']), 4)), /H: Mixed/);
  const sketch = {
    id: 'sketch-1', depth: 0, points: [],
    plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] },
  };
  assert.equal(selectionInfo([sketch], new Set([sketch.id]), 4).height, 0);
  sketch.depth = 9;
  assert.equal(selectionInfo([sketch], new Set([sketch.id]), 4).height, 9);
});

test('part renaming commits, cancels and rejects empty names', () => {
  const dom = new JSDOM('<!doctype html><body></body>');
  const previousDocument = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    const item = { label: 'Original' };
    let changes = 0;
    const editor = createShapeNameEditor(item, () => { changes++; });
    document.body.append(editor);
    editor.querySelector('button').click();
    let input = editor.querySelector('input');
    input.value = '  New name  ';
    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.equal(item.label, 'New name');
    assert.equal(changes, 1);
    editor.querySelector('button').click();
    input = editor.querySelector('input');
    input.value = '   ';
    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.equal(item.label, 'New name');
    assert.equal(editor.querySelector('[role="alert"]').textContent, 'Enter a part name.');
    input.value = 'Cancelled';
    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(item.label, 'New name');
    assert.equal(changes, 1);
  } finally {
    globalThis.document = previousDocument;
    dom.window.close();
  }
});
