import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createViewportContextMenu } from '../src/viewport/contextMenu.js';

function setup(canOpen = () => true) {
  const { window } = new JSDOM('<canvas tabindex="0"></canvas><button id="outside">Outside</button>');
  const { document } = window;
  const canvas = document.querySelector('canvas');
  let added = 0;
  const contextMenu = createViewportContextMenu({
    canvas,
    canOpen,
    groups: [{ label: 'Add Parts', actions: [{ label: 'Cube', run: () => { added++; } }] }],
  });
  const menu = document.querySelector('[role="menu"]');
  menu.getBoundingClientRect = () => ({ width: 200, height: 100 });
  const pointer = (type, x, y, button = 2) => canvas.dispatchEvent(
    new window.MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button })
  );
  const rightClick = (x, y) => {
    pointer('pointerdown', x, y);
    pointer('pointerup', x, y);
  };
  return { window, document, canvas, menu, contextMenu, pointer, rightClick, added: () => added };
}

test('right click opens grouped actions within the window and runs the chosen action', () => {
  const { window, document, canvas, menu, contextMenu, rightClick, added } = setup();
  rightClick(window.innerWidth - 5, window.innerHeight - 5);
  assert.equal(contextMenu.isOpen, true);
  assert.equal(menu.style.left, `${window.innerWidth - 200}px`);
  assert.equal(menu.style.top, `${window.innerHeight - 100}px`);
  assert.equal(menu.querySelector('[role="group"]').getAttribute('aria-label'), 'Add Parts');
  const button = menu.querySelector('[role="menuitem"]');
  assert.equal(document.activeElement, button);
  button.click();
  assert.equal(added(), 1);
  assert.equal(contextMenu.isOpen, false);
  assert.equal(document.activeElement, canvas);
});

test('right dragging does not open the menu even when the pointer returns to its start', () => {
  const { contextMenu, pointer, rightClick } = setup();
  pointer('pointerdown', 20, 20);
  pointer('pointermove', 40, 20);
  pointer('pointerup', 20, 20);
  assert.equal(contextMenu.isOpen, false);
  rightClick(20, 20);
  assert.equal(contextMenu.isOpen, true);
});

test('menu dismisses without affecting other shortcuts and respects the operation guard', () => {
  let allowed = false;
  const { window, document, canvas, contextMenu, rightClick } = setup(() => allowed);
  rightClick(20, 20);
  assert.equal(contextMenu.isOpen, false);
  allowed = true;
  rightClick(20, 20);
  let laterShortcut = false;
  window.addEventListener('keydown', () => { laterShortcut = true; }, true);
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(contextMenu.isOpen, false);
  assert.equal(laterShortcut, false);
  assert.equal(document.activeElement, canvas);
  rightClick(20, 20);
  document.querySelector('#outside').dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }));
  assert.equal(contextMenu.isOpen, false);
});

test('keyboard context menu requests open the actions without a mouse gesture', () => {
  const { window, canvas, contextMenu } = setup();
  const event = new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 0 });
  canvas.dispatchEvent(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(contextMenu.isOpen, true);
});
