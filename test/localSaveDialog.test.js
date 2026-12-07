import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { createLocalSaveDialog } from '../src/localSaveDialog.js';

function setup(options = {}) {
  const doc = new JSDOM(readFileSync(new URL('../index.html', import.meta.url), 'utf8')).window.document;
  const dialog = doc.getElementById('save-local-project-dialog');
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  const saves = [];
  const ui = createLocalSaveDialog({
    doc,
    findMatches: options.findMatches || (() => []),
    confirmReplace: options.confirmReplace || (() => true),
    save: options.save || ((...args) => saves.push(args)),
  });
  const input = doc.getElementById('save-local-project-name');
  const error = doc.getElementById('save-local-project-error');
  const submit = () => doc.getElementById('save-local-project-form')
    .dispatchEvent(new doc.defaultView.Event('submit', { bubbles: true, cancelable: true }));
  return { doc, dialog, ui, input, error, submit, saves };
}

test('first save asks for a name, validates it, and cancel leaves it unsaved', () => {
  const { doc, ui, input, error, submit, saves } = setup();
  ui.show('Proposed');
  assert.equal(input.value, 'Proposed');
  input.value = '   ';
  submit();
  assert.match(error.textContent, /enter a project name/i);
  assert.equal(ui.open, true);
  doc.getElementById('cancel-save-local-project-btn').click();
  assert.equal(ui.open, false);
  assert.deepEqual(saves, []);
  ui.show('Proposed');
  input.value = '  Final name  ';
  ui.show('Ignored');
  assert.equal(input.value, '  Final name  ');
  submit();
  assert.deepEqual(saves, [['Final name', null]]);
  assert.equal(ui.open, false);
});

test('existing names require confirmation and ambiguous duplicates cannot be overwritten', () => {
  let matches = [{ id: 'existing' }];
  let confirmed = false;
  const { ui, error, submit, saves } = setup({
    findMatches: () => matches,
    confirmReplace: () => confirmed,
  });
  ui.show('Existing');
  submit();
  assert.equal(ui.open, true);
  assert.deepEqual(saves, []);
  matches = [{ id: 'existing' }, { id: 'other' }];
  confirmed = true;
  submit();
  assert.match(error.textContent, /multiple local projects/i);
  assert.deepEqual(saves, []);
  matches = [{ id: 'existing' }];
  submit();
  assert.deepEqual(saves, [['Existing', 'existing']]);
  assert.equal(ui.open, false);
});

test('a storage error stays visible in the dialog and permits retry', () => {
  let fail = true;
  const { ui, error, submit } = setup({
    save: () => { if (fail) throw new Error('Storage unavailable'); },
  });
  ui.show('Project');
  submit();
  assert.match(error.textContent, /storage unavailable/i);
  assert.equal(ui.open, true);
  fail = false;
  submit();
  assert.equal(ui.open, false);
});
