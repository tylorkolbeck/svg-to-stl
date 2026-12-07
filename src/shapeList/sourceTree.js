import { createShapeNameEditor } from './shapeName.js';
import { createVisibilityButton } from './visibility.js';

export function createSourceTree(source, children, count, collapsed, { onToggle, onRename = () => {}, onVisibilityChange }) {
  const group = document.createElement('div');
  group.className = 'shape-source';
  group.dataset.sourceId = source.id;
  const header = document.createElement('div');
  header.className = 'shape-source-header';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'shape-source-toggle';
  button.setAttribute('aria-expanded', String(!collapsed));
  button.setAttribute('aria-label', `${collapsed ? 'Expand' : 'Collapse'} ${source.name}`);
  button.textContent = collapsed ? '\u25b8' : '\u25be';
  const countLabel = document.createElement('span');
  countLabel.className = 'shape-source-count';
  countLabel.textContent = String(count);
  button.addEventListener('click', onToggle);
  const visibility = createVisibilityButton(source, onVisibilityChange, { nameKey: 'name' });
  const name = createShapeNameEditor(source, () => {
    button.setAttribute('aria-label', `${collapsed ? 'Expand' : 'Collapse'} ${source.name}`);
    visibility.setAttribute('aria-label', `Visibility for ${source.name}`);
    visibility.title = `${source.visible === false ? 'Show' : 'Hide'} ${source.name}`;
    onRename();
  }, { nameKey: 'name', kind: 'SVG', article: 'an' });
  header.append(button, visibility, name, countLabel);
  group.append(header);
  if (!collapsed) {
    const container = document.createElement('div');
    container.className = 'shape-source-children';
    for (const child of children) container.append(child);
    group.append(container);
  }
  return group;
}
