export function createVisibilityButton(item, onChange, { nameKey = 'label' } = {}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'shape-visibility-btn';

  function render() {
    const visible = item.visible !== false;
    const label = `${visible ? 'Hide' : 'Show'} ${item[nameKey]}`;
    button.setAttribute('aria-label', `Visibility for ${item[nameKey]}`);
    button.setAttribute('aria-pressed', String(visible));
    button.title = label;
    button.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/>
      <circle cx="12" cy="12" r="3"/>
      ${visible ? '' : '<path d="M3 3l18 18"/>'}
    </svg>`;
  }

  button.addEventListener('click', (event) => {
    event.stopPropagation();
    item.visible = item.visible === false;
    render();
    onChange();
  });
  render();
  return button;
}
