export function createShapeNameEditor(item, onRename, { nameKey = 'label', kind = 'part', article = 'a' } = {}) {
  const container = document.createElement('div');
  container.className = 'shape-name-editor';
  const name = document.createElement('span');
  name.className = 'shape-name';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'shape-rename-btn';
  button.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M11.9 1.5a1.5 1.5 0 0 1 2.1 2.1l-8.6 8.6-3.1.7.7-3.1 8.9-8.3ZM2 14h12v1H2z"/></svg>';
  const error = document.createElement('span');
  error.className = 'shape-name-error';
  error.setAttribute('role', 'alert');

  function showName() {
    name.textContent = item[nameKey];
    name.title = item[nameKey];
    button.setAttribute('aria-label', `Rename ${item[nameKey]}`);
    button.title = `Rename ${item[nameKey]}`;
    container.replaceChildren(name, button);
  }

  button.addEventListener('click', (event) => {
    event.stopPropagation();
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'shape-name-input';
    input.value = item[nameKey];
    input.setAttribute('aria-label', `${kind[0].toUpperCase()}${kind.slice(1)} name`);
    container.replaceChildren(input, error);
    error.textContent = '';
    input.focus();
    input.select();
    let finished = false;

    function finish() {
      if (finished) return;
      const label = input.value.trim();
      if (!label) {
        error.textContent = `Enter ${article} ${kind} name.`;
        input.setAttribute('aria-invalid', 'true');
        return;
      }
      finished = true;
      item[nameKey] = label;
      showName();
      onRename();
    }

    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('input', () => {
      error.textContent = '';
      input.removeAttribute('aria-invalid');
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        finish();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finished = true;
        showName();
        button.focus();
      }
      e.stopPropagation();
    });
    input.addEventListener('blur', finish);
  });
  showName();
  return container;
}
