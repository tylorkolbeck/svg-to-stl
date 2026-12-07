import { isValidTransform } from './itemTransform.js';
import { validateSketch } from './geometry/sketch.js';
import { pruneCutoutTargets } from './geometry/cutoutTargets.js';
import { PLATE_LIMITS } from './viewport/buildPlate.js';

const NUMBER_SETTINGS = {
  curveSegments: [2, 48],
};

// Optional so projects saved before build-plate settings still load.
const OPTIONAL_NUMBER_SETTINGS = {
  plateWidth: [PLATE_LIMITS.min, PLATE_LIMITS.max],
  plateHeight: [PLATE_LIMITS.min, PLATE_LIMITS.max],
};

const BOOLEAN_SETTINGS = ['flipY', 'includeStrokes'];
const COLOR = /^#[0-9a-f]{6}$/i;
const LEGACY_BASE_PLATE_TARGET = '@base-plate';

function validBounds(bounds, allowEmpty = false) {
  if (!bounds || !['minX', 'minY', 'maxX', 'maxY', 'width', 'height']
    .every((key) => Number.isFinite(bounds[key]))) return false;
  return bounds.width === bounds.maxX - bounds.minX &&
    bounds.height === bounds.maxY - bounds.minY &&
    bounds.height >= 0 && (allowEmpty ? bounds.width >= 0 : bounds.width > 0);
}

export function validateProject(project) {
  if (!project || typeof project !== 'object' || Array.isArray(project) ||
      project.format !== 'svg-to-stl-project' || ![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].includes(project.version)) {
    throw new Error('Unsupported or invalid project file.');
  }
  if (typeof project.name !== 'string' || typeof project.svgText !== 'string' ||
      (project.version === 1 && !project.svgText.trim())) {
    throw new Error('Project name or SVG source is invalid.');
  }
  if (project.version >= 7) {
    if (!Array.isArray(project.svgSources) || !validBounds(project.svgBounds, true) ||
        !Array.isArray(project.itemOrder) ||
        project.itemOrder.some((id) => typeof id !== 'string' || !id) ||
        new Set(project.itemOrder).size !== project.itemOrder.length) {
      throw new Error('Project SVG sources or bounds are invalid.');
    }
    const sourceIds = new Set();
    let legacyIds = false;
    for (const source of project.svgSources) {
      if (!source || typeof source.id !== 'string' || !/^svg-[1-9]\d*$/.test(source.id) ||
          sourceIds.has(source.id) || typeof source.name !== 'string' || !source.name.trim() ||
          typeof source.svgText !== 'string' || !source.svgText.trim() || !validBounds(source.bounds, true) ||
          typeof source.flipY !== 'boolean' ||
          (project.version >= 8 ? typeof source.visible !== 'boolean' :
            source.visible !== undefined && typeof source.visible !== 'boolean') ||
          (source.legacyIds !== undefined && typeof source.legacyIds !== 'boolean') ||
          (source.legacyClipPaths !== undefined && typeof source.legacyClipPaths !== 'boolean') ||
          (source.importAsFaces !== undefined && (project.version < 9 || typeof source.importAsFaces !== 'boolean')) ||
          (source.deletedShapeIds !== undefined && (project.version < 10 ||
            !Array.isArray(source.deletedShapeIds) ||
            source.deletedShapeIds.some((id) => typeof id !== 'string' || !id) ||
            new Set(source.deletedShapeIds).size !== source.deletedShapeIds.length)) ||
          (source.legacyIds && legacyIds)) {
        throw new Error('Invalid or duplicate project SVG source.');
      }
      sourceIds.add(source.id);
      if (source.legacyIds) legacyIds = true;
    }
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
  for (const [key, [min, max]] of Object.entries(OPTIONAL_NUMBER_SETTINGS)) {
    if (settings[key] === undefined) continue;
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
          Number.isFinite(edit.customDepth) &&
          (edit.customDepth >= 0.2 || (project.version >= 9 && edit.customDepth === 0)))) ||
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
      if (project.shapeEdits.find((edit) => edit.id === primitive.id).customDepth === 0) {
        throw new Error('A primitive cannot have zero height.');
      }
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
    if (project.version < 11 && !project.svgText.trim() && !(project.version >= 7 && project.svgSources.length) && primitiveIds.size === 0 &&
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
