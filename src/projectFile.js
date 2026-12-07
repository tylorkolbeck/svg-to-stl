import { isValidTransform } from './itemTransform.js';

const NUMBER_SETTINGS = {
  targetWidth: [5, 400],
  defaultDepth: [0.2, 100],
  curveSegments: [2, 48],
  bevelSize: [0.05, 5],
  bevelThickness: [0.05, 5],
  bevelSegments: [1, 6],
  baseThickness: [0.4, 50],
  basePadding: [0, 50],
  baseRadius: [0, 50],
};

const BOOLEAN_SETTINGS = ['flipY', 'includeStrokes', 'bevelEnabled', 'baseEnabled'];
const COLOR = /^#[0-9a-f]{6}$/i;

export function validateProject(project) {
  if (!project || typeof project !== 'object' || Array.isArray(project) ||
      project.format !== 'svg-to-stl-project' || project.version !== 1) {
    throw new Error('Unsupported or invalid project file.');
  }
  if (typeof project.name !== 'string' || typeof project.svgText !== 'string' || !project.svgText.trim()) {
    throw new Error('Project name or SVG source is invalid.');
  }
  const settings = project.settings;
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    throw new Error('Project settings are missing.');
  }
  for (const [key, [min, max]] of Object.entries(NUMBER_SETTINGS)) {
    if (typeof settings[key] !== 'number' || !Number.isFinite(settings[key]) ||
        settings[key] < min || settings[key] > max) {
      throw new Error(`Invalid project setting: ${key}.`);
    }
  }
  for (const key of BOOLEAN_SETTINGS) {
    if (typeof settings[key] !== 'boolean') throw new Error(`Invalid project setting: ${key}.`);
  }
  if (!['cutout', 'stack', 'raw'].includes(settings.overlapMode) ||
      typeof settings.baseColor !== 'string' || !COLOR.test(settings.baseColor) ||
      typeof settings.exportName !== 'string') {
    throw new Error('Invalid project display or export settings.');
  }
  if (!Array.isArray(project.shapeEdits)) throw new Error('Project shape edits are missing.');
  const ids = new Set();
  for (const edit of project.shapeEdits) {
    if (!edit || typeof edit.id !== 'string' || !edit.id || ids.has(edit.id) ||
        !(edit.label === undefined || (typeof edit.label === 'string' && edit.label.trim())) ||
        typeof edit.color !== 'string' || !COLOR.test(edit.color) || typeof edit.visible !== 'boolean' ||
        !['solid', 'cutout'].includes(edit.role) ||
        !(edit.customDepth === null || (typeof edit.customDepth === 'number' &&
          Number.isFinite(edit.customDepth) && edit.customDepth >= 0.2)) ||
        typeof edit.zOffset !== 'number' || !Number.isFinite(edit.zOffset) ||
        !(edit.transform === undefined || isValidTransform(edit.transform))) {
      throw new Error('Invalid or duplicate project shape edit.');
    }
    ids.add(edit.id);
  }
  return project;
}
