export function createWorkareaMenu(doc, { onNewProject } = {}) {
  const menu = doc.getElementById('file-menu');
  const toggle = doc.getElementById('file-menu-btn');
  const list = doc.getElementById('file-menu-list');
  const submenus = [...menu.querySelectorAll('.submenu')];
  const dialog = doc.getElementById('settings-dialog');

  function closeSubmenus(except = null) {
    for (const submenu of submenus) {
      if (submenu === except) continue;
      submenu.querySelector('.submenu-btn').setAttribute('aria-expanded', 'false');
      submenu.querySelector('.submenu-list').classList.add('hidden');
    }
  }

  for (const item of list.querySelectorAll(':scope > button, :scope > a')) {
    item.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'mouse') closeSubmenus();
    });
  }

  function closeMenu() {
    closeSubmenus();
    list.classList.add('hidden');
    toggle.setAttribute('aria-expanded', 'false');
  }

  function openSubmenu(submenu) {
    closeSubmenus(submenu);
    submenu.querySelector('.submenu-btn').setAttribute('aria-expanded', 'true');
    submenu.querySelector('.submenu-list').classList.remove('hidden');
  }

  toggle.addEventListener('click', () => {
    if (toggle.getAttribute('aria-expanded') === 'true') closeMenu();
    else {
      list.classList.remove('hidden');
      toggle.setAttribute('aria-expanded', 'true');
    }
  });
  for (const submenu of submenus) {
    const button = submenu.querySelector('.submenu-btn');
    button.addEventListener('click', () => openSubmenu(submenu));
    submenu.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'mouse') openSubmenu(submenu);
    });
  }
  list.addEventListener('click', (event) => {
    if (event.target.closest('button:not(.submenu-btn), a')) closeMenu();
  });
  doc.addEventListener('pointerdown', (event) => {
    if (!menu.contains(event.target)) closeMenu();
  });
  menu.addEventListener('focusout', (event) => {
    if (!menu.contains(event.relatedTarget)) closeMenu();
  });
  doc.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || toggle.getAttribute('aria-expanded') !== 'true') return;
    event.preventDefault();
    const expanded = submenus.find((submenu) =>
      submenu.querySelector('.submenu-btn').getAttribute('aria-expanded') === 'true');
    if (expanded) {
      closeSubmenus();
      expanded.querySelector('.submenu-btn').focus();
    } else {
      closeMenu();
      toggle.focus();
    }
  });
  doc.getElementById('settings-btn').addEventListener('click', () => {
    closeMenu();
    dialog.showModal();
  });
  doc.getElementById('close-settings-btn').addEventListener('click', () => dialog.close());
  doc.getElementById('new-project-btn').addEventListener('click', () => onNewProject?.());
  doc.getElementById('open-project-btn').addEventListener('click', () => doc.getElementById('project-file').click());
  doc.getElementById('import-svg-btn').addEventListener('click', () => doc.getElementById('svg-file').click());

  return {
    get active() { return toggle.getAttribute('aria-expanded') === 'true' || dialog.open; },
  };
}
