export function createViewportContextMenu({ canvas, groups, canOpen = () => true }) {
  const doc = canvas.ownerDocument;
  const win = doc.defaultView;
  const menu = doc.createElement('div');
  menu.className = 'viewport-context-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Viewport actions');
  menu.hidden = true;

  for (const group of groups) {
    const section = doc.createElement('div');
    section.className = 'viewport-context-menu-group';
    section.setAttribute('role', 'group');
    section.setAttribute('aria-label', group.label);
    const heading = doc.createElement('div');
    heading.className = 'viewport-context-menu-heading';
    heading.textContent = group.label;
    section.append(heading);
    for (const action of group.actions) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.textContent = action.label;
      button.addEventListener('click', () => {
        close(true);
        action.run();
      });
      section.append(button);
    }
    menu.append(section);
  }
  doc.body.append(menu);

  let gesture = null;
  function close(focusCanvas = false) {
    if (menu.hidden) return;
    menu.hidden = true;
    if (focusCanvas) canvas.focus({ preventScroll: true });
  }

  function open(x, y) {
    menu.hidden = false;
    menu.style.left = '0px';
    menu.style.top = '0px';
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(0, Math.min(x, win.innerWidth - rect.width))}px`;
    menu.style.top = `${Math.max(0, Math.min(y, win.innerHeight - rect.height))}px`;
    menu.querySelector('[role="menuitem"]')?.focus();
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button === 2) {
      gesture = { x: event.clientX, y: event.clientY, dragged: false };
    }
  });
  canvas.addEventListener('pointermove', (event) => {
    if (gesture && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 5) {
      gesture.dragged = true;
    }
  });
  canvas.addEventListener('pointerup', (event) => {
    if (event.button !== 2 || !gesture) return;
    const { dragged, x, y } = gesture;
    gesture = null;
    if (!dragged && Math.hypot(event.clientX - x, event.clientY - y) <= 5 && canOpen()) {
      open(event.clientX, event.clientY);
    }
  });
  canvas.addEventListener('pointercancel', () => { gesture = null; });
  canvas.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    if (event.button !== 2 && canOpen()) {
      const rect = canvas.getBoundingClientRect();
      open(rect.left + rect.width / 2, rect.top + rect.height / 2);
    }
  });
  menu.addEventListener('contextmenu', (event) => event.preventDefault());
  doc.addEventListener('pointerdown', (event) => {
    if (!menu.contains(event.target)) close();
  }, true);
  win.addEventListener('resize', () => close());
  win.addEventListener('scroll', () => close(), true);
  win.addEventListener('keydown', (event) => {
    if (!menu.hidden && event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      close(true);
    }
  }, true);
  menu.addEventListener('keydown', (event) => {
    const items = [...menu.querySelectorAll('[role="menuitem"]')];
    const current = items.indexOf(doc.activeElement);
    let next;
    if (event.key === 'ArrowDown') next = (current + 1) % items.length;
    else if (event.key === 'ArrowUp') next = (current - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'Tab') {
      close();
      return;
    } else return;
    event.preventDefault();
    items[next]?.focus();
  });

  return { close, get isOpen() { return !menu.hidden; } };
}
