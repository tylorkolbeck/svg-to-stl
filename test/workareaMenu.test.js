import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { createWorkareaMenu } from '../src/workareaMenu.js';

function setup(options = {}) {
  const dom = new JSDOM(readFileSync(new URL('../index.html', import.meta.url), 'utf8'));
  const doc = dom.window.document;
  const dialog = doc.getElementById('settings-dialog');
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  const ui = createWorkareaMenu(doc, options);
  return { doc, ui, window: dom.window };
}

test('file menu opens submenus, closes on Escape or outside click, and routes file actions', () => {
  const { doc, ui, window } = setup();
  const file = doc.getElementById('file-menu-btn');
  const importButton = doc.querySelector('[aria-controls="import-menu"]');
  const exportButton = doc.querySelector('[aria-controls="export-menu"]');
  let imports = 0;
  doc.getElementById('svg-file').addEventListener('click', () => imports++);
  file.click();
  assert.equal(ui.active, true);
  const hover = new window.MouseEvent('pointerenter');
  Object.defineProperty(hover, 'pointerType', { value: 'mouse' });
  exportButton.parentElement.dispatchEvent(hover);
  exportButton.click();
  assert.equal(exportButton.getAttribute('aria-expanded'), 'true');
  importButton.click();
  assert.equal(exportButton.getAttribute('aria-expanded'), 'false');
  assert.equal(importButton.getAttribute('aria-expanded'), 'true');
  doc.getElementById('import-svg-btn').click();
  assert.equal(imports, 1);
  assert.equal(ui.active, false);
  file.click();
  importButton.click();
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(importButton.getAttribute('aria-expanded'), 'false');
  assert.equal(ui.active, true);
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(ui.active, false);
  assert.equal(doc.activeElement, file);
  file.click();
  doc.body.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }));
  assert.equal(ui.active, false);
});

test('settings opens modally and project open invokes the file picker', () => {
  const { doc, ui } = setup();
  let opens = 0;
  doc.getElementById('project-file').addEventListener('click', () => opens++);
  doc.getElementById('file-menu-btn').click();
  doc.getElementById('open-project-btn').click();
  assert.equal(opens, 1);
  assert.equal(ui.active, false);
  doc.getElementById('settings-btn').click();
  assert.equal(ui.active, true);
  doc.getElementById('close-settings-btn').click();
  assert.equal(ui.active, false);
});

test('icon-only File and Settings controls remain accessible and clickable', () => {
  const { doc, ui } = setup();
  const file = doc.getElementById('file-menu-btn');
  const settings = doc.getElementById('settings-btn');
  assert.equal(file.getAttribute('aria-label'), 'File');
  assert.equal(settings.getAttribute('aria-label'), 'Settings');
  file.querySelector('svg').dispatchEvent(new doc.defaultView.MouseEvent('click', { bubbles: true }));
  assert.equal(ui.active, true);
  settings.querySelector('svg').dispatchEvent(new doc.defaultView.MouseEvent('click', { bubbles: true }));
  assert.equal(doc.getElementById('settings-dialog').open, true);
  assert.equal(file.getAttribute('aria-expanded'), 'false');
});

test('New invokes the new-project action and closes the file menu', () => {
  let starts = 0;
  const { doc, ui } = setup({ onNewProject: () => starts++ });
  doc.getElementById('file-menu-btn').click();
  doc.getElementById('new-project-btn').click();
  assert.equal(starts, 1);
  assert.equal(ui.active, false);
});

test('documentation opens separately and closes the file menu', () => {
  const { doc, ui, window } = setup();
  const link = doc.querySelector('#file-menu a');
  link.addEventListener('click', (event) => event.preventDefault());
  doc.getElementById('file-menu-btn').click();
  const importButton = doc.querySelector('[aria-controls="import-menu"]');
  importButton.click();
  const hover = new window.MouseEvent('pointerenter');
  Object.defineProperty(hover, 'pointerType', { value: 'mouse' });
  link.dispatchEvent(hover);
  assert.equal(importButton.getAttribute('aria-expanded'), 'false');
  assert.equal(link.getAttribute('href'), './docs/index.html');
  assert.equal(link.target, '_blank');
  assert.ok(link.rel.split(' ').includes('noopener'));
  link.click();
  assert.equal(ui.active, false);
});
