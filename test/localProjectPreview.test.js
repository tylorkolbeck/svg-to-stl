import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { captureProjectPreview, createLocalProjectPreview } from '../src/localProjectPreview.js';

test('capture renders the current view into a bounded opaque thumbnail', () => {
  const calls = [];
  const context = {
    fillRect: (...args) => calls.push(['fill', ...args]),
    drawImage: (...args) => calls.push(['draw', ...args]),
  };
  const canvas = {
    getContext: () => context,
    toDataURL: (...args) => {
      calls.push(['encode', ...args]);
      return 'data:image/webp;base64,AAAA';
    },
  };
  const source = { width: 1200, height: 900 };
  const scene = {};
  const camera = {};
  const renderer = {
    domElement: source,
    getContext: () => ({ isContextLost: () => false }),
    render: (...args) => calls.push(['render', ...args]),
  };
  const preview = captureProjectPreview({ renderer, scene, camera, doc: { createElement: () => canvas } });
  assert.equal(preview, 'data:image/webp;base64,AAAA');
  assert.equal(canvas.width, 267);
  assert.equal(canvas.height, 200);
  assert.equal(context.fillStyle, '#10141c');
  assert.deepEqual(calls, [
    ['render', scene, camera], ['fill', 0, 0, 267, 200],
    ['draw', source, 0, 0, 267, 200], ['encode', 'image/webp', 0.75],
  ]);
  renderer.getContext = () => ({ isContextLost: () => true });
  assert.throws(() => captureProjectPreview({ renderer, scene, camera, doc: {} }), /viewport is unavailable/i);
});

test('project selection shows its preview or an explicit placeholder', () => {
  const doc = new JSDOM(readFileSync(new URL('../index.html', import.meta.url), 'utf8')).window.document;
  const ui = createLocalProjectPreview(doc);
  const image = doc.getElementById('local-project-preview-image');
  const message = doc.getElementById('local-project-preview-message');
  ui.show(null);
  assert.equal(image.hidden, true);
  assert.match(message.textContent, /select a project/i);
  ui.show({ project: { name: 'Old' } });
  assert.match(message.textContent, /open and save/i);
  ui.show({ project: { name: 'New' }, preview: 'data:image/webp;base64,AAAA' });
  assert.equal(image.hidden, false);
  assert.equal(image.alt, 'Saved viewport preview of New');
  assert.equal(message.hidden, true);
  ui.show({ project: { name: 'Invalid' }, preview: 'https://example.test/image.png' });
  assert.equal(image.hidden, true);
  assert.match(message.textContent, /preview unavailable/i);
  ui.show({ project: { name: 'Broken' }, preview: 'data:image/png;base64,AAAA' });
  image.dispatchEvent(new doc.defaultView.Event('error'));
  assert.equal(image.hidden, true);
  assert.match(message.textContent, /preview unavailable/i);
});
