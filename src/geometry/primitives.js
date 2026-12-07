import { identityTransform } from '../itemTransform.js';

export function createCube(id, size = 10) {
  if (typeof id !== 'string' || !id || !Number.isFinite(size) || size < 0.2 || size > 400) {
    throw new Error('Invalid cube definition.');
  }
  const half = size / 2;
  return {
    id,
    primitive: { type: 'cube', size },
    label: 'Cube',
    defaultColor: '#3b82f6',
    color: '#3b82f6',
    visible: true,
    role: 'solid',
    customDepth: size,
    zOffset: 0,
    transform: identityTransform(),
    contour: [
      { x: -half, y: -half }, { x: half, y: -half },
      { x: half, y: half }, { x: -half, y: half },
    ],
    holes: [],
  };
}

export function nextPrimitiveId(items) {
  const ids = new Set(items.map((item) => item.id));
  let number = 1;
  while (ids.has(`primitive-${number}`)) number++;
  return `primitive-${number}`;
}

export function createPrimitive(definition) {
  if (definition.type === 'cube') return createCube(definition.id, definition.size);
  throw new Error(`Unsupported primitive type: ${definition.type}`);
}
