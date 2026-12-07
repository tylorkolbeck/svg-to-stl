import { isValidTransform } from './itemTransform.js';
import { validateSketch } from './geometry/sketch.js';
import { pruneCutoutTargets } from './geometry/cutoutTargets.js';

const NUMBER_SETTINGS = {
  targetWidth: [5, 400],
  defaultDepth: [0.2, 100],
  curveSegments: [2, 48],
  bevelSize: [0.05, 5],
  bevelThickness: [0.05, 5],
  bevelSegments: [1, 6],
};

const BOOLEAN_SETTINGS = ['flipY', 'includeStrokes', 'bevelEnabled'];
const COLOR = /^#[0-9a-f]{6}$/i;
const LEGACY_BASE_PLATE_TARGET = '@base-plate';

export function validateProject(project) {
  if (!project || typeof project !== 'object' || Array.isArray(project) ||
      project.format !== 'svg-to-stl-project' || ![1, 2, 3, 4, 5, 6].includes(project.version)) {
    throw new Error('Unsupported or invalid project file.');
  }
  if (typeof project.name !== 'string' || typeof project.svgText !== 'string' ||
      (project.version === 1 && !project.svgText.trim())) {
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
  if (project.version >= 2) {
    if (!Array.isArray(project.primitives)) throw new Error('Project primitives are missing.');
    const primitiveIds = new Set();
    for (const primitive of project.primitives) {
      if (!primitive || primitive.type !== 'cube' || typeof primitive.id !== 'string' ||
          !primitive.id.startsWith('primitive-') || primitiveIds.has(primitive.id) ||
          !ids.has(primitive.id) || !Number.isFinite(primitive.size) || primitive.size < 0.2 || primitive.size > 400) {
        throw new Error('Invalid or duplicate project primitive.');
      }
      primitiveIds.add(primitive.id);
    }
    if (project.version >= 3) {
      if (!Array.isArray(project.sketches)) throw new Error('Project sketches are missing.');
      const sketchIds = new Set();
      for (const sketch of project.sketches) {
        validateSketch(sketch);
        if (project.version < 5 && (sketch.role !== undefined || sketch.cutoutTargets !== undefined ||
            sketch.reverse !== undefined)) {
          throw new Error('Sketch cutouts or reversed extrusions require a version 5 project.');
        }
        if (sketchIds.has(sketch.id) || ids.has(sketch.id)) throw new Error('Duplicate sketch ID.');
        sketchIds.add(sketch.id);
      }
      const targetIds = new Set([...ids, ...sketchIds]);
      if (project.version <= 5) targetIds.add(LEGACY_BASE_PLATE_TARGET);
      for (const sketch of project.sketches) {
        if (sketch.cutoutTargets?.some((id) => !targetIds.has(id))) {
          throw new Error('A sketch cutout target does not exist.');
        }
      }
    }
    if (!project.svgText.trim() && primitiveIds.size === 0 &&
        !(project.version >= 3 && project.sketches.length)) {
      throw new Error('Project has no SVG, primitives or sketches.');
    }
  }
  return project;
}

export function prepareProject(project) {
  validateProject(project);
  const copy = structuredClone(project);
  const removedTargets = pruneCutoutTargets([
    ...copy.shapeEdits,
    ...(copy.sketches || []),
  ]);
  const warnings = [];
  if (copy.settings.baseEnabled === true || removedTargets) {
    warnings.push('This project used a base plate or plate cutout targets, which are no longer supported and were removed. SVG shapes and cubes are no longer raised by the plate thickness.');
  }
  return { project: copy, warnings };
}
