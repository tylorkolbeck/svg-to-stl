import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SAMPLE_SVGS } from './samples.js';
import { prepareProject } from './projectFile.js';
import { createHistory } from './history.js';
import { createLocalProjects } from './localProjects.js';
import { createLocalSaveDialog } from './localSaveDialog.js';
import { captureProjectPreview, createLocalProjectPreview } from './localProjectPreview.js';
import { reviveHistoryScene } from './historyScene.js';
import { createWorkareaMenu } from './workareaMenu.js';
import { createOperations, createExtrudeUi, createMoveUi, createScaleUi } from './operations/index.js';
import { createCameraViews } from './viewCube/cameraViews.js';
import { createViewCube } from './viewCube/viewCube.js';
import { createShapeNameEditor } from './shapeList/shapeName.js';
import { createVisibilityButton } from './shapeList/visibility.js';
import { selectionInfo, formatSelectionInfo } from './shapeList/selectionInfo.js';
import { createSourceTree } from './shapeList/sourceTree.js';
import { deleteItems } from './shapeList/deleteItems.js';
import { emptyBounds, nextSvgId, parseSource, parseSources, svgSourceName } from './svgSources.js';
import { isItemVisible } from './itemVisibility.js';
import { createSelectionOutline } from './viewport/selectionOutline.js';
import { createViewportContextMenu } from './viewport/contextMenu.js';
import './viewport/contextMenu.css';
import { createCube, createPrimitive, nextPrimitiveId } from './geometry/primitives.js';
import { createSketchUi } from './geometry/sketchUi.js';
import { isSvgFace, makeSvgBodies } from './geometry/svgFaces.js';
import { isSketch } from './geometry/sketchTransform.js';
import { pruneCutoutTargets } from './geometry/cutoutTargets.js';
import { createBuildPlate, normalizePlateSize, DEFAULT_PLATE_SIZE } from './viewport/buildPlate.js';
import { DEFAULT_EXTRUDE_DEPTH, SVG_UNITS_TO_MM } from './modelUnits.js';
import {
  parseSvgShapes,
  UnsupportedClipPathError,
  buildModelGroup,
  exportObjectToBinaryStlBlob,
  exportObjectTo3mfBlob,
  exportByColorGroups,
  disposeGroup,
} from './svgPipeline.js';

const $ = (id) => document.getElementById(id);
const workareaMenu = createWorkareaMenu(document, { onNewProject: startNewProject });

const state = {
  svgSources: [],
  collapsedSources: new Set(),
  model: null,
  sourceAlert: '',
  geometryErrors: [],
  selectedShapeIds: new Set(),
  lastSelectedShapeId: null,
  wireframe: false,
  zUpGroup: null,
  ghostGroup: null,
  faceGroup: null,
  lastStats: { width: 0, height: 0, depth: 0, triangles: 0, visibleCount: 0 },
};

// --- Three.js Viewport Setup (Y-up viewer, model rotated -90 deg X) ---
const canvasWrap = $('canvas-wrap');
const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 5000);
camera.position.set(0, 95, 130);

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: true,
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
canvasWrap.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.target.set(0, 4, 0);
controls.update();
const views = createCameraViews(camera, controls);
const viewCube = createViewCube({ host: $('viewport-pane'), views, controls, goHome: () => resetCamera(false) });
let orbitStart = null;
renderer.domElement.addEventListener('pointerdown', (event) => {
  if (event.button === 0) orbitStart = { x: event.clientX, y: event.clientY };
});
renderer.domElement.addEventListener('pointermove', (event) => {
  if (orbitStart && (event.buttons & 1) && Math.hypot(event.clientX - orbitStart.x, event.clientY - orbitStart.y) > 4) {
    views.beginOrbit();
    orbitStart = null;
  }
});
renderer.domElement.addEventListener('pointerup', () => { orbitStart = null; });
renderer.domElement.addEventListener('pointercancel', () => { orbitStart = null; });

// Lighting
scene.add(new THREE.AmbientLight(0xffffff, 0.72));
const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
keyLight.position.set(80, 140, 110);
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.55);
fillLight.position.set(-90, 60, -80);
scene.add(fillLight);

// Build plate (10 mm grid); size comes from settings and never affects model geometry
const buildPlate = createBuildPlate(scene);

// Viewport holder rotates Z-up slicer space onto Y-up build plate
const viewportModelHolder = new THREE.Group();
viewportModelHolder.rotation.x = -Math.PI / 2;
scene.add(viewportModelHolder);
const selectionOutline = createSelectionOutline(viewportModelHolder);

// --- Resize & Animation Loop ---
function resizeRenderer() {
  const w = canvasWrap.clientWidth || 1;
  const h = canvasWrap.clientHeight || 1;
  views.resize(w, h);
  renderer.setSize(w, h, false);
}

const resizeObserver = new ResizeObserver(resizeRenderer);
resizeObserver.observe(canvasWrap);
resizeRenderer();

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, views.camera);
  viewCube.render();
}
animate();

// --- Options & Geometry Rebuild ---
function getOptions() {
  return {
    defaultDepth: DEFAULT_EXTRUDE_DEPTH,
    plate: normalizePlateSize({ width: $('plate-width').value, height: $('plate-height').value }),
    curveSegments: Math.max(2, Math.min(48, Number($('curve-segments').value) || 12)),
    overlapMode: $('overlap-mode').value || 'cutout',
    flipY: $('flip-y').checked,
    includeStrokes: $('include-strokes').checked,
    wireframe: state.wireframe,
    selectedShapeIds: state.selectedShapeIds,
  };
}

function showAlert(msg) {
  state.sourceAlert = msg;
  renderAlert();
}

function renderAlert() {
  const msg = state.sourceAlert;
  const el = $('parse-alert');
  const geometryError = $('hud-error');
  geometryError.textContent = state.geometryErrors.length
    ? `${state.geometryErrors.join(' ')} Exports are disabled.` : '';
  geometryError.classList.toggle('hidden', state.geometryErrors.length === 0);
  if (!msg) {
    el.textContent = '';
    el.classList.add('hidden');
  } else {
    el.textContent = msg;
    el.classList.remove('hidden');
  }
}

function emptyParsedSvg() {
  return { items: [], warnings: [], bounds: emptyBounds() };
}

function sceneItems() {
  return state.model?.items || [];
}

function parseCurrentSvg() {
  const opts = getOptions();
  const independentItems = sceneItems().filter((item) => item.primitive || isSketch(item));
  const replacedSvgIds = sceneItems()
    .filter((item) => !item.primitive && !isSketch(item)).map((item) => item.id);
  const prevById = new Map(sceneItems().map((item) => [item.id, item]));

  try {
    const parsed = parseSources(state.svgSources, opts, state.model.bounds);
    const validIds = new Set([...parsed.items, ...independentItems].map((item) => item.id));
    for (const item of parsed.items) {
      const old = prevById.get(item.id);
      if (old) {
        item.label = old.label;
        item.color = old.color;
        item.visible = old.visible;
        item.role = old.role;
        item.customDepth = old.customDepth;
        item.zOffset = old.zOffset;
        item.transform = old.transform;
      }
    }
    for (const id of [...state.selectedShapeIds]) {
      if (!validIds.has(id)) state.selectedShapeIds.delete(id);
    }
    if (state.lastSelectedShapeId && !validIds.has(state.lastSelectedShapeId)) {
      state.lastSelectedShapeId = null;
    }

    const hasSvgShapes = parsed.items.length > 0;
    const updated = new Map([...parsed.items, ...independentItems].map((item) => [item.id, item]));
    parsed.items = sceneItems().filter((item) => updated.has(item.id)).map((item) => {
      const replacement = updated.get(item.id);
      updated.delete(item.id);
      return replacement;
    });
    parsed.items.push(...updated.values());
    state.model = parsed;
    const removedTargets = pruneCutoutTargets(state.model.items, replacedSvgIds);

    showAlert([
      state.svgSources.length && !hasSvgShapes && !state.svgSources.some((source) => source.deletedShapeIds?.length) &&
        'No fillable or stroked SVG paths were found.',
      state.svgSources.some((source) => source.legacyClipPaths) && 'This project uses legacy SVG clipping. Re-import the SVG to apply supported clip paths.',
      removedTargets && 'Some sketch cutout targets were removed because their shapes were replaced or no longer exist.',
      ...parsed.warnings,
    ].filter(Boolean).join(' '));
  } catch (err) {
    showAlert(`Failed to parse SVG: ${err.message}`);
    return;
  }

  sketchUi.renderList();
  renderShapeList();
  rebuildMesh();
}

function rebuildMesh() {
  if (!state.model) return;
  const opts = getOptions();

  if (state.zUpGroup) {
    viewportModelHolder.remove(state.zUpGroup);
    disposeGroup(state.zUpGroup);
    state.zUpGroup = null;
  }
  if (state.ghostGroup) {
    viewportModelHolder.remove(state.ghostGroup);
    disposeGroup(state.ghostGroup);
    state.ghostGroup = null;
  }
  if (state.faceGroup) {
    viewportModelHolder.remove(state.faceGroup);
    disposeGroup(state.faceGroup);
    state.faceGroup = null;
  }

  const built = buildModelGroup(state.model, opts);
  state.geometryErrors = built.errors;
  renderAlert();
  state.zUpGroup = built.group;
  state.ghostGroup = built.ghostGroup;
  state.faceGroup = built.faceGroup;
  state.lastStats = {
    ...built.dimensions,
    triangles: built.triangles,
    visibleCount: built.visibleCount,
  };
  viewportModelHolder.add(state.zUpGroup);
  viewportModelHolder.add(state.ghostGroup);
  viewportModelHolder.add(state.faceGroup);
  sketchUi.refreshOverlay();
  selectionOutline.update(state.zUpGroup, state.ghostGroup, state.selectedShapeIds, sketchUi.overlayGroup, state.faceGroup);

  const { width, height, depth, triangles } = state.lastStats;
  const hasGeo = triangles > 0;
  $('export-3mf-btn').disabled = !hasGeo || built.errors.length > 0;
  $('export-stl-btn').disabled = !hasGeo || built.errors.length > 0;
  $('export-colors-btn').disabled = !hasGeo || built.errors.length > 0;

  $('hud-stats').textContent = hasGeo
    ? `${width.toFixed(1)} \u00d7 ${height.toFixed(1)} \u00d7 ${depth.toFixed(1)} mm \u2022 ${triangles.toLocaleString()} tris`
    : 'No printable geometry';

  updateSelectionInfo();
  operationUis.forEach((ui) => ui.reposition());
}

function updateSelectionInfo() {
  const info = selectionInfo(sceneItems(), state.selectedShapeIds, getOptions().defaultDepth);
  const element = $('hud-selection');
  element.classList.toggle('hidden', !info);
  element.textContent = info ? formatSelectionInfo(info) : '';
}

function syncMeshColorsFromState() {
  if (!state.zUpGroup || !state.model?.items) return;
  const byId = new Map(sceneItems().map((item) => [item.id, item]));
  for (const child of state.zUpGroup.children) {
    const shapeId = child.userData?.shapeId;
    if (!shapeId) continue;
    const item = byId.get(shapeId);
    if (!item || !child.material) continue;
    child.material.color.set(item.color);
    child.userData.colorHex = item.color.toLowerCase();
  }
  for (const child of state.faceGroup.children) {
    const item = byId.get(child.userData.shapeId);
    if (item && item.role !== 'cutout') child.material.color.set(item.color);
  }
  sketchUi.refreshOverlay();
}

function syncMeshSelectionFromState() {
  if (!state.zUpGroup || !state.model?.items) return;
  const hasVisibleCutout = state.model.items.some(
    (item) => isItemVisible(item) && item.role === 'cutout'
  );
  if (hasVisibleCutout) {
    rebuildMesh();
    return;
  }
  for (const child of state.zUpGroup.children) {
    const shapeId = child.userData?.shapeId;
    if (!shapeId || !child.material?.emissive) continue;
    const isSelected = state.selectedShapeIds.has(shapeId);
    child.material.emissive.setHex(isSelected ? 0x2563eb : 0x000000);
    child.material.emissiveIntensity = isSelected ? 0.35 : 0;
  }
  selectionOutline.update(state.zUpGroup, state.ghostGroup, state.selectedShapeIds, sketchUi.overlayGroup, state.faceGroup);
}

function updateBulkBarUI() {
  const bar = $('shape-bulk-bar');
  const items = sceneItems();
  const hasSelection = items.some((item) => state.selectedShapeIds.has(item.id));
  for (const id of ['extrude-btn', 'move-btn', 'scale-btn']) {
    $(id).disabled = !hasSelection || sketchUi.active;
  }
  if (!items.length) {
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');

  const selCount = state.selectedShapeIds.size;
  const colorTextEl = $('bulk-color-text');
  const bulkColorInput = $('bulk-color');
  const selectAllBtn = $('select-all-shapes-btn');

  if (selCount > 0) {
    colorTextEl.textContent = `Selected (${selCount})`;
    colorTextEl.classList.add('active');
  } else {
    colorTextEl.textContent = `Selected (0)`;
    colorTextEl.classList.remove('active');
  }

  if (selectAllBtn) {
    const hasSelection = selCount > 0;
    selectAllBtn.textContent = hasSelection ? 'Clear' : 'All';
    selectAllBtn.classList.toggle('active', hasSelection);
  }

  const targetSolids =
    selCount > 0
      ? items.filter((i) => state.selectedShapeIds.has(i.id) && i.role !== 'cutout')
      : items.filter((i) => i.role !== 'cutout');
  bulkColorInput.disabled = targetSolids.length === 0;

  if (document.activeElement !== bulkColorInput && targetSolids.length > 0) {
    const firstColor = targetSolids[0].color;
    if (/^#[0-9a-f]{6}$/i.test(firstColor)) {
      bulkColorInput.value = firstColor;
    }
  }
}

function applyBulkColor(colorHex) {
  const items = sceneItems();
  if (!items.length) return;
  const hasSelection = state.selectedShapeIds.size > 0;
  const listEl = $('shape-list');
  let changed = false;

  for (const item of items) {
    if (item.role === 'cutout') continue;
    if (hasSelection && !state.selectedShapeIds.has(item.id)) continue;
    item.color = colorHex;
    changed = true;
    const rowColor = listEl.querySelector(
      `[data-id="${CSS.escape(item.id)}"] input[type="color"]`
    );
    if (rowColor) rowColor.value = colorHex;
  }

  if (changed) {
    syncMeshColorsFromState();
  }
}

function selectAllShapes() {
  const items = sceneItems();
  if (!items.length) return;
  const visibleItems = items.filter(isItemVisible);
  const targets = visibleItems.length ? visibleItems : items;
  state.selectedShapeIds.clear();
  for (const item of targets) {
    state.selectedShapeIds.add(item.id);
  }
  state.lastSelectedShapeId = targets[targets.length - 1]?.id || null;
  renderShapeList();
  syncMeshSelectionFromState();
}

function clearShapeSelection() {
  if (state.selectedShapeIds.size === 0) return;
  state.selectedShapeIds.clear();
  state.lastSelectedShapeId = null;
  renderShapeList();
  syncMeshSelectionFromState();
}

function removeItems(ids) {
  if (!state.model || !deleteItems(state, ids)) return;
  sketchUi.renderList();
  renderShapeList();
  rebuildMesh();
  recordHistory();
}

function renderShapeList() {
  const listEl = $('shape-list');
  const items = sceneItems();
  const countEl = $('shape-count');
  if (countEl) countEl.textContent = String(items.length);
  updateBulkBarUI();
  updateSelectionInfo();

  if (!items.length && !state.svgSources.length) {
    listEl.innerHTML =
      '<div class="hint">Import an SVG to customize colors, heights, Z-offsets, and cutouts.</div>';
    return;
  }

  listEl.innerHTML = '';
  const rows = new Map();
  for (const item of items) {
    if (item.sourceId && state.collapsedSources.has(item.sourceId)) continue;
    const sketch = isSketch(item);
    const row = document.createElement('div');
    row.className = 'shape-item';
    if (state.selectedShapeIds.has(item.id)) row.classList.add('selected');
    if (!isItemVisible(item)) row.classList.add('muted-item');
    row.dataset.id = item.id;

    const top = document.createElement('div');
    top.className = 'shape-top';
    if (item.primitive || sketch) top.classList.add('has-delete');

    const vis = createVisibilityButton(item, () => {
      cancelModelOperation();
      row.classList.toggle('muted-item', !isItemVisible(item));
      sketchUi.renderList();
      updateBulkBarUI();
      rebuildMesh();
      recordHistory();
    });

    const colorInput = document.createElement('input');
    colorInput.type = 'color';
    colorInput.value = item.color;
    colorInput.disabled = item.role === 'cutout';
    colorInput.title = item.role === 'cutout' ? 'Cutout subtracts from solids' : 'Shape color';
    colorInput.addEventListener('click', (e) => e.stopPropagation());
    colorInput.addEventListener('input', (e) => {
      e.stopPropagation();
      item.color = colorInput.value;
      syncMeshColorsFromState();
      updateBulkBarUI();
    });
    colorInput.addEventListener('change', () => {
      cancelModelOperation();
      recordHistory();
    });

    const nameEditor = createShapeNameEditor(item, () => {
      cancelModelOperation();
      sketchUi.renderList();
      renderShapeList();
      rebuildMesh();
      recordHistory();
    });

    const roleBtn = document.createElement('button');
    roleBtn.type = 'button';
    roleBtn.className = `role-btn ${item.role === 'cutout' ? 'cutout' : ''}`;
    roleBtn.textContent = item.role === 'cutout' ? 'Cutout' : sketch ? (item.depth ? 'Body' : 'Face') : isSvgFace(item) ? 'Face' : 'Solid';
    roleBtn.title = sketch ? 'Toggle body vs targeted cutout' : 'Toggle Solid vs CSG Cutout (subtracted from overlapping solids)';
    roleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      cancelActiveOperation(false);
      item.role = item.role === 'cutout' ? 'solid' : 'cutout';
      sketchUi.renderList();
      renderShapeList();
      rebuildMesh();
      recordHistory();
    });

    top.append(vis, colorInput, nameEditor, roleBtn);
    if (item.primitive || sketch) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'shape-delete-btn';
      remove.textContent = '\u00d7';
      remove.setAttribute('aria-label', `Delete ${item.label}`);
      remove.title = `Delete ${item.label}`;
      remove.addEventListener('click', (e) => {
        e.stopPropagation();
        cancelActiveOperation(false);
        removeItems(new Set([item.id]));
      });
      top.append(remove);
    }

    row.addEventListener('click', (e) => {
      if (e.shiftKey && state.lastSelectedShapeId) {
        const anchorIdx = items.findIndex((i) => i.id === state.lastSelectedShapeId);
        const targetIdx = items.findIndex((i) => i.id === item.id);
        if (anchorIdx >= 0 && targetIdx >= 0) {
          if (!e.ctrlKey && !e.metaKey) {
            state.selectedShapeIds.clear();
          }
          const start = Math.min(anchorIdx, targetIdx);
          const end = Math.max(anchorIdx, targetIdx);
          for (let idx = start; idx <= end; idx++) {
            state.selectedShapeIds.add(items[idx].id);
          }
        }
      } else if (e.ctrlKey || e.metaKey || e.shiftKey) {
        if (state.selectedShapeIds.has(item.id)) {
          state.selectedShapeIds.delete(item.id);
        } else {
          state.selectedShapeIds.add(item.id);
        }
        state.lastSelectedShapeId = item.id;
      } else if (state.selectedShapeIds.size === 1 && state.selectedShapeIds.has(item.id)) {
        state.selectedShapeIds.clear();
        state.lastSelectedShapeId = null;
      } else {
        state.selectedShapeIds.clear();
        state.selectedShapeIds.add(item.id);
        state.lastSelectedShapeId = item.id;
      }
      renderShapeList();
      syncMeshSelectionFromState();
    });

    row.append(top);
    rows.set(item.id, row);
  }
  for (const source of state.svgSources) {
    const sourceItems = items.filter((item) => item.sourceId === source.id);
    const children = sourceItems.map((item) => rows.get(item.id)).filter(Boolean);
    const focusControl = (className) =>
      listEl.querySelector(`[data-source-id="${CSS.escape(source.id)}"] .${className}`)?.focus();
    listEl.append(createSourceTree(source, children, sourceItems.length, state.collapsedSources.has(source.id), {
      onToggle: () => {
        if (state.collapsedSources.has(source.id)) state.collapsedSources.delete(source.id);
        else state.collapsedSources.add(source.id);
        renderShapeList();
        focusControl('shape-source-toggle');
      },
      onVisibilityChange: () => {
        cancelModelOperation();
        renderShapeList();
        sketchUi.renderList();
        rebuildMesh();
        recordHistory();
        focusControl('shape-visibility-btn');
      },
      onRename: () => {
        cancelModelOperation();
        recordHistory();
      },
      canMakeBodies: sourceItems.some(isSvgFace),
      onMakeBodies: () => {
        cancelActiveOperation(false);
        makeSvgBodies(sourceItems, source.id, getOptions().defaultDepth);
        renderShapeList();
        sketchUi.renderList();
        rebuildMesh();
        recordHistory();
        focusControl('mini-pill-btn');
      },
    }));
  }
  for (const item of items) {
    if (!item.sourceId) listEl.append(rows.get(item.id));
  }
}

// --- 3D Raycast Click Selection ---
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerDownPos = null;
let lastPointerPosition = null;
const operations = createOperations();
let suppressOperationContextMenu = false;

// Right-click (and Esc) cancel whichever operation is active. Add new operation UIs to this list.
const operationUiDeps = {
  operations,
  state,
  getCamera: () => views.camera,
  controls,
  renderer,
  modelHolder: viewportModelHolder,
  canvasWrap,
  getItems: sceneItems,
  getAdditionalSelectionGroup: () => sketchUi.overlayGroup,
  getAnchor: () => lastPointerPosition,
  refresh: () => {
    renderShapeList();
    sketchUi.renderList();
    rebuildMesh();
  },
  onStart: () => {
    pointerDownPos = null;
    sketchUi.renderList();
  },
  onCommit: () => recordHistory(),
};
const extrudeUi = createExtrudeUi({
  ...operationUiDeps,
  getDefaultDepth: () => getOptions().defaultDepth,
});
const operationContext = () => ({
  defaultDepth: getOptions().defaultDepth,
  svgPerMm: 1 / SVG_UNITS_TO_MM,
  svgCenter: {
    x: (state.model.bounds.minX + state.model.bounds.maxX) / 2,
    y: (state.model.bounds.minY + state.model.bounds.maxY) / 2,
  },
});
const moveUi = createMoveUi({ ...operationUiDeps, getContext: operationContext });
const scaleUi = createScaleUi({ ...operationUiDeps, getContext: operationContext });
const sketchUi = createSketchUi({
  state, renderer, controls, getCamera: () => views.camera, holder: viewportModelHolder,
  host: $('sketch-host'),
  isEditing: () => Boolean(operations.active),
  onTargetsChange: () => {
    renderShapeList();
    rebuildMesh();
    recordHistory();
  },
  onStart: () => {
    cancelActiveOperation(false);
    pointerDownPos = null;
  },
  onActivityChange: () => {
    updateBulkBarUI();
    if (historyReady) updateHistoryButtons();
  },
  onChange: () => {
    pruneCutoutTargets(state.model.items);
    const ids = new Set(sceneItems().map((item) => item.id));
    for (const id of state.selectedShapeIds) {
      if (!ids.has(id)) state.selectedShapeIds.delete(id);
    }
    if (!ids.has(state.lastSelectedShapeId)) state.lastSelectedShapeId = null;
    sketchUi.renderList();
    renderShapeList();
    rebuildMesh();
    recordHistory();
  },
});
const operationUis = [extrudeUi, moveUi, scaleUi, sketchUi];
const operationKeys = { e: extrudeUi, m: moveUi, s: scaleUi };

const historyFields = [
  'project-title', 'plate-width', 'plate-height', 'curve-segments',
  'overlap-mode', 'flip-y', 'include-strokes',
];
let historyReady = false;
let historyAvailability = { canUndo: false, canRedo: false };
let localProjectId = null;

function updateProjectTitle() {
  $('project-title-measure').textContent = $('project-title').value || ' ';
  const dirty = historyReady && history.isDirty();
  $('project-dirty').hidden = !dirty;
}

function updateHistoryButtons() {
  $('undo-btn').disabled = sketchUi.active ? !sketchUi.canUndoPoint : !historyAvailability.canUndo;
  $('redo-btn').disabled = sketchUi.active || !historyAvailability.canRedo;
}

const history = createHistory({
  capture: () => structuredClone({
    model: state.model,
    svgSources: state.svgSources,
    sourceAlert: state.sourceAlert,
    fields: Object.fromEntries(historyFields.map((id) => {
      const element = $(id);
      return [id, element.type === 'checkbox' ? element.checked : element.value];
    })),
  }),
  restore: (snapshot) => {
    const sceneSnapshot = reviveHistoryScene(snapshot);
    state.model = sceneSnapshot.model;
    state.svgSources = sceneSnapshot.svgSources;
    for (const [id, value] of Object.entries(snapshot.fields)) {
      const element = $(id);
      if (element.type === 'checkbox') element.checked = value;
      else element.value = value;
    }
    const ids = new Set(sceneItems().map((item) => item.id));
    for (const id of state.selectedShapeIds) {
      if (!ids.has(id)) state.selectedShapeIds.delete(id);
    }
    if (!ids.has(state.lastSelectedShapeId)) state.lastSelectedShapeId = null;
    buildPlate.setSize(getOptions().plate);
    showAlert(snapshot.sourceAlert);
    sketchUi.renderList();
    renderShapeList();
    rebuildMesh();
  },
  onChange: (availability) => {
    historyAvailability = availability;
    updateHistoryButtons();
    updateProjectTitle();
  },
});

function recordHistory() {
  if (historyReady) history.record();
}

function navigateHistory(redo = false) {
  if (sketchUi.active) {
    if (!redo) sketchUi.undoPoint();
    return;
  }
  cancelActiveOperation(false);
  if (redo) history.redo();
  else history.undo();
}

$('undo-btn').addEventListener('click', () => navigateHistory());
$('redo-btn').addEventListener('click', () => navigateHistory(true));

function cancelActiveOperation(focusCanvas = true) {
  return operationUis.some((ui) => ui.cancel(focusCanvas));
}

function cancelModelOperation() {
  if (operations.active) cancelActiveOperation(false);
}

const contextMenu = createViewportContextMenu({
  canvas: renderer.domElement,
  groups: [{ label: 'Add Parts', actions: [{ label: 'Cube', run: addCube }] }],
  canOpen: () => !operationUis.some((ui) => ui.active),
});

function cancelOnSecondaryClick(e) {
  if (!cancelActiveOperation()) return false;
  suppressOperationContextMenu = true;
  e.preventDefault();
  e.stopImmediatePropagation();
  return true;
}

window.addEventListener('pointermove', (e) => {
  lastPointerPosition = { x: e.clientX, y: e.clientY };
  if (e.button === 2 && (e.buttons & 2)) cancelOnSecondaryClick(e);
}, true);

window.addEventListener('pointerdown', (e) => {
  lastPointerPosition = { x: e.clientX, y: e.clientY };
  suppressOperationContextMenu = false;
  if (e.button === 2) cancelOnSecondaryClick(e);
}, true);

window.addEventListener('mousedown', (e) => {
  if (e.button === 2) cancelOnSecondaryClick(e);
}, true);

window.addEventListener('contextmenu', (e) => {
  if (!suppressOperationContextMenu) return;
  suppressOperationContextMenu = false;
  e.preventDefault();
  e.stopPropagation();
}, true);

renderer.domElement.tabIndex = 0;

renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || operationUis.some((ui) => ui.active)) return;
  pointerDownPos = { x: e.clientX, y: e.clientY };
  renderer.domElement.focus({ preventScroll: true });
});

renderer.domElement.addEventListener('pointerup', (e) => {
  if (e.button !== 0) return;
  if (!pointerDownPos || !state.zUpGroup) return;
  const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  pointerDownPos = null;
  if (dist > 5) return;

  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

  raycaster.setFromCamera(pointer, views.camera);
  const hits = raycaster.intersectObjects([...state.zUpGroup.children, ...state.faceGroup.children, ...sketchUi.overlayGroup.children], false);
  const selectable = hits.filter((h) => h.object?.userData?.shapeId);
  const nearest = selectable[0];
  const hitShape = nearest && (
    selectable.find((h) => h.object.userData.sketchId && h.distance - nearest.distance <= 1e-5) || nearest
  );

  const nextId = hitShape ? hitShape.object.userData.shapeId : null;
  const multiKey = e.shiftKey || e.ctrlKey || e.metaKey;

  if (multiKey) {
    if (!nextId) return;
    if (state.selectedShapeIds.has(nextId)) {
      state.selectedShapeIds.delete(nextId);
    } else {
      state.selectedShapeIds.add(nextId);
    }
    state.lastSelectedShapeId = nextId;
  } else if (nextId) {
    if (state.selectedShapeIds.size === 1 && state.selectedShapeIds.has(nextId)) {
      return;
    }
    state.selectedShapeIds.clear();
    state.selectedShapeIds.add(nextId);
    state.lastSelectedShapeId = nextId;
  } else {
    if (state.selectedShapeIds.size === 0) return;
    state.selectedShapeIds.clear();
    state.lastSelectedShapeId = null;
  }

  renderShapeList();
  syncMeshSelectionFromState();
  if (nextId && state.selectedShapeIds.has(nextId)) {
    const targetRow = $('shape-list').querySelector(`[data-id="${CSS.escape(nextId)}"]`);
    targetRow?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
});

// --- Keyboard Shortcuts ---
function isTextEditableElement(el) {
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const nonTextTypes = new Set([
      'checkbox',
      'radio',
      'color',
      'button',
      'submit',
      'reset',
      'range',
      'file',
    ]);
    return !nonTextTypes.has(el.type);
  }
  return false;
}

window.addEventListener(
  'keydown',
  (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (localSaveDialog.open) return;
      saveLocalProject();
      return;
    }
    const textEditing = isTextEditableElement(document.activeElement);
    const historyShortcut = (e.ctrlKey || e.metaKey) && !e.altKey &&
      (e.key.toLowerCase() === 'z' || (!e.metaKey && e.key.toLowerCase() === 'y'));
    if (historyShortcut && (operations.active ||
        (!textEditing && document.activeElement?.tagName !== 'SELECT'))) {
      const redo = e.key.toLowerCase() === 'y' || e.shiftKey;
      e.preventDefault();
      e.stopPropagation();
      navigateHistory(redo);
      return;
    }
    if (workareaMenu.active) return;
    if (contextMenu.isOpen) {
      return;
    }
    if (document.activeElement?.classList.contains('shape-name-input')) return;
    if (operationUis.some((ui) => ui.active)) {
      operationUis.find((ui) => ui.active).handleKeydown(e);
      return;
    }
    if (isTextEditableElement(document.activeElement)) return;
    if (document.activeElement?.tagName === 'SELECT') return;

    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      e.stopPropagation();
      selectAllShapes();
    } else if (e.key === 'Escape' && state.selectedShapeIds.size > 0) {
      e.preventDefault();
      clearShapeSelection();
    } else if (e.key === 'Delete' && !e.ctrlKey && !e.metaKey && !e.altKey &&
      !e.shiftKey && !e.repeat && state.selectedShapeIds.size > 0) {
      e.preventDefault();
      removeItems(new Set(state.selectedShapeIds));
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && operationKeys[e.key.toLowerCase()]) {
      if (state.selectedShapeIds.size > 0) {
        e.preventDefault();
        operationKeys[e.key.toLowerCase()].start();
      }
    }
  },
  true
);

$('bulk-color').addEventListener('input', () => {
  applyBulkColor($('bulk-color').value);
});
$('bulk-color').addEventListener('change', () => {
  cancelModelOperation();
  recordHistory();
});

// --- Camera Presets ---
function resetCamera(topDown = false) {
  views.beginOrbit();
  const span = Math.max(60, state.lastStats.width, state.lastStats.height);
  controls.target.set(0, Math.max(2, state.lastStats.depth / 2), 0);
  if (topDown) {
    views.camera.position.set(0, span * 1.65, 0.01);
  } else {
    views.camera.position.set(0, span * 1.05, span * 1.35);
  }
  views.frameAtDistance();
  controls.update();
  if (topDown && views.mode === 'hybrid') views.orient(new THREE.Vector3(0, 1, 0));
}

$('view-top-btn').addEventListener('click', () => resetCamera(true));
$('wireframe-btn').addEventListener('click', () => {
  state.wireframe = !state.wireframe;
  $('wireframe-btn').classList.toggle('active', state.wireframe);
  rebuildMesh();
});

function startNewProject() {
  if (!window.confirm('Start a new project? Any unsaved changes will be lost.')) return;

  cancelActiveOperation(false);
  state.svgSources = [];
  state.collapsedSources = new Set();
  state.model = emptyParsedSvg();
  state.selectedShapeIds.clear();
  state.lastSelectedShapeId = null;
  $('project-title').value = 'Untitled Model';
  $('plate-width').value = DEFAULT_PLATE_SIZE.width;
  $('plate-height').value = DEFAULT_PLATE_SIZE.height;
  $('curve-segments').value = 12;
  $('overlap-mode').value = 'cutout';
  $('flip-y').checked = true;
  $('include-strokes').checked = true;
  buildPlate.setSize(DEFAULT_PLATE_SIZE);
  showAlert('');
  setProjectStatus('New project started.');
  sketchUi.renderList();
  renderShapeList();
  rebuildMesh();
  resetCamera(false);
  localProjectId = null;
  history.reset();
}

function setProjectStatus(msg = '', isError = false) {
  const el = $('project-status');
  if (!msg) {
    el.textContent = '';
    el.classList.add('hidden');
    el.classList.remove('error');
    return;
  }
  el.textContent = msg;
  el.classList.remove('hidden');
  el.classList.toggle('error', isError);
}

// --- SVG Import Handlers ---
function loadSvgSource(svgText, suggestedName = 'model') {
  const options = getOptions();
  const source = { id: nextSvgId(state.svgSources), name: svgSourceName(suggestedName), visible: true, svgText, flipY: options.flipY, legacyClipPaths: false, importAsFaces: true };
  const parsed = parseSource(source, options, state.model?.bounds);
  if (!parsed.items.length) throw new Error('No fillable or stroked SVG paths were found in this file.');
  cancelActiveOperation(false);
  source.bounds = parsed.sourceBounds;
  state.svgSources.push(source);
  state.collapsedSources.add(source.id);
  if (!state.model) state.model = emptyParsedSvg();
  if (!state.model.bounds.width) state.model.bounds = parsed.bounds;
  for (const item of parsed.items) state.model.items.push(item);
  setProjectStatus('');
  showAlert(parsed.warnings.join(' '));
  sketchUi.renderList();
  renderShapeList();
  rebuildMesh();
  resetCamera(false);
  recordHistory();
}

function addCube() {
  cancelActiveOperation(false);
  const cube = createCube(nextPrimitiveId(state.model.items));
  const firstSketch = state.model.items.findIndex(isSketch);
  state.model.items.splice(firstSketch < 0 ? state.model.items.length : firstSketch, 0, cube);
  state.selectedShapeIds.clear();
  state.selectedShapeIds.add(cube.id);
  state.lastSelectedShapeId = cube.id;
  sketchUi.renderList();
  renderShapeList();
  rebuildMesh();
  recordHistory();
}
$('svg-file').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    loadSvgSource(await file.text(), file.name);
  } catch (err) {
    showAlert(`Could not import SVG: ${err.message}`);
  } finally {
    e.target.value = '';
  }
});

// Drag and drop on viewport
const viewportPane = $('viewport-pane');
const dropOverlay = $('drop-overlay');
let dragDepth = 0;

viewportPane.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragDepth += 1;
  dropOverlay.classList.remove('hidden');
});

viewportPane.addEventListener('dragover', (e) => {
  e.preventDefault();
});

viewportPane.addEventListener('dragleave', (e) => {
  e.preventDefault();
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.classList.add('hidden');
});

viewportPane.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.classList.add('hidden');
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  try {
    loadSvgSource(await file.text(), file.name);
  } catch (err) {
    showAlert(`Could not import SVG: ${err.message}`);
  }
});

// --- Geometry Control Listeners ---
['plate-width', 'plate-height'].forEach((id) => {
  $(id).addEventListener('input', () => {
    buildPlate.setSize(getOptions().plate);
    updateProjectTitle();
  });
  $(id).addEventListener('change', () => {
    cancelModelOperation();
    recordHistory();
  });
});

['curve-segments', 'flip-y', 'include-strokes'].forEach((id) => {
  $(id).addEventListener('change', () => {
    cancelModelOperation();
    parseCurrentSvg();
    recordHistory();
  });
  $('curve-segments').addEventListener('input', updateProjectTitle);
});

$('overlap-mode').addEventListener('change', () => {
  cancelModelOperation();
  rebuildMesh();
  recordHistory();
});
$('project-title').addEventListener('change', () => {
  cancelModelOperation();
  $('project-title').value = $('project-title').value.trim() || 'Untitled Model';
  recordHistory();
});
$('project-title').addEventListener('input', updateProjectTitle);

// $('reset-shapes-btn').addEventListener('click', () => {
//   if (!state.model?.items) return;
//   for (const item of state.model.items) {
//     item.color = item.defaultColor;
//     item.visible = true;
//     item.role = 'solid';
//     item.customDepth = null;
//     item.zOffset = 0;
//   }
//   state.selectedShapeIds.clear();
//   state.lastSelectedShapeId = null;
//   renderShapeList();
//   rebuildMesh();
// });

// --- Export Helpers ---
function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getBaseFilename(name = $('project-title').value) {
  return (
    name.trim()
      .replace(/\.(stl|3mf)$/i, '')
      .replace(/[^a-z0-9-_]+/gi, '-') || 'model'
  );
}

$('export-3mf-btn').addEventListener('click', async () => {
  if (!state.zUpGroup) return;
  const base = getBaseFilename();
  const btn = $('export-3mf-btn');
  btn.disabled = true;
  try {
    const blob = await exportObjectTo3mfBlob(state.zUpGroup, base);
    triggerDownload(blob, `${base}.3mf`);
  } catch (err) {
    setProjectStatus(`Could not export 3MF: ${err.message}`, true);
  } finally {
    btn.disabled = state.lastStats.triangles === 0 || state.geometryErrors.length > 0;
  }
});

$('export-stl-btn').addEventListener('click', () => {
  if (!state.zUpGroup) return;
  const blob = exportObjectToBinaryStlBlob(state.zUpGroup);
  triggerDownload(blob, `${getBaseFilename()}.stl`);
});

$('export-colors-btn').addEventListener('click', () => {
  if (!state.zUpGroup) return;
  const groups = exportByColorGroups(state.zUpGroup);
  const base = getBaseFilename();
  if (groups.length <= 1) {
    const blob = groups[0]?.blob || exportObjectToBinaryStlBlob(state.zUpGroup);
    triggerDownload(blob, `${base}.stl`);
    return;
  }
  groups.forEach((g, idx) => {
    setTimeout(() => {
      triggerDownload(g.blob, `${base}-${g.colorKey}.stl`);
    }, idx * 150);
  });
});

// --- Local Project Files ---
function collectProject(name = $('project-title').value.trim() || 'Untitled Model') {
  const opts = getOptions();
  const shapeEdits = sceneItems().filter((item) => !isSketch(item)).map((item) => ({
    id: item.id,
    label: item.label,
    color: item.color,
    visible: item.visible,
    role: item.role,
    customDepth: item.customDepth,
    zOffset: item.zOffset,
    transform: item.transform,
  }));
  const primitives = sceneItems()
    .filter((item) => item.primitive)
    .map((item) => ({ id: item.id, ...item.primitive }));
  const sketches = sceneItems().filter(isSketch);

  return {
    format: 'svg-to-stl-project',
    version: state.svgSources.length || sceneItems().length ? 10 : 11,
    name,
    svgText: '',
    svgSources: state.svgSources,
    svgBounds: state.model.bounds,
    itemOrder: sceneItems().map((item) => item.id),
    primitives,
    sketches,
    settings: {
      plateWidth: opts.plate.width,
      plateHeight: opts.plate.height,
      curveSegments: opts.curveSegments,
      overlapMode: opts.overlapMode,
      flipY: opts.flipY,
      includeStrokes: opts.includeStrokes,
      exportName: getBaseFilename(name),
    },
    shapeEdits,
  };
}

function applyLoadedProject(input) {
  const { project, warnings } = prepareProject(input);
  const s = project.settings;
  const primitives = project.version >= 2 ? project.primitives.map(createPrimitive) : [];
  const editsById = new Map(project.shapeEdits.map((edit) => [edit.id, edit]));
  const matchesEdits = (items) => {
    const all = [...items, ...primitives];
    return (project.version >= 11 || all.length > 0 || (project.version >= 3 && project.sketches.length > 0) ||
      (project.version >= 7 && project.svgSources.length > 0)) &&
      all.length === editsById.size &&
      new Set(all.map((item) => item.id)).size === all.length &&
      all.every((item) => editsById.has(item.id));
  };
  let parsed;
  let clipError;
  let legacyClipPaths = false;
  let sources;
  if (project.version >= 7) {
    sources = structuredClone(project.svgSources).map((source) => ({ visible: true, ...source }));
    parsed = parseSources(sources, s, project.svgBounds);
  } else {
    try {
      parsed = project.svgText.trim()
        ? parseSvgShapes(project.svgText, s.curveSegments, s.flipY, s.includeStrokes)
        : emptyParsedSvg();
    } catch (err) {
      if (!(err instanceof UnsupportedClipPathError)) throw err;
      clipError = err;
    }
    if (project.svgText.trim() && (!parsed || !matchesEdits(parsed.items))) {
      const legacy = parseSvgShapes(project.svgText, s.curveSegments, s.flipY, s.includeStrokes, {
        ignoreClipPaths: true,
      });
      if (matchesEdits(legacy.items)) {
        parsed = legacy;
        legacyClipPaths = true;
      }
    }
    sources = project.svgText.trim() && parsed ? [{
      id: 'svg-1', name: project.name || 'SVG', visible: true, svgText: project.svgText,
      bounds: parsed.bounds, flipY: s.flipY, legacyIds: true, legacyClipPaths,
    }] : [];
    for (const item of parsed?.items || []) {
      item.sourceId = 'svg-1';
      item.source = sources[0];
    }
  }
  if (!parsed || !matchesEdits(parsed.items)) {
    if (clipError) throw clipError;
    throw new Error('Project shapes do not match the SVG source.');
  }
  parsed.items.push(...primitives);
  for (const item of parsed.items) {
    const edit = editsById.get(item.id);
    if (edit.label !== undefined) item.label = edit.label;
    item.color = edit.color;
    item.visible = edit.visible;
    item.role = edit.role;
    item.customDepth = edit.customDepth;
    item.zOffset = edit.zOffset;
    if (edit.transform) item.transform = { ...edit.transform };
  }
  cancelActiveOperation(false);
  if (project.version >= 3) {
    parsed.items.push(...structuredClone(project.sketches).map((sketch) => ({ visible: true, ...sketch })));
  }
  if (project.version >= 7) {
    const byId = new Map(parsed.items.map((item) => [item.id, item]));
    if (byId.size !== project.itemOrder.length || project.itemOrder.some((id) => !byId.has(id))) {
      throw new Error('Project item order does not match its shapes.');
    }
    parsed.items = project.itemOrder.map((id) => byId.get(id));
  }
  state.svgSources = sources;
  state.collapsedSources = new Set(sources.map((source) => source.id));
  state.model = parsed;
  state.selectedShapeIds.clear();
  state.lastSelectedShapeId = null;

  $('project-title').value = project.name || 'Untitled Model';
  $('plate-width').value = s.plateWidth ?? DEFAULT_PLATE_SIZE.width;
  $('plate-height').value = s.plateHeight ?? DEFAULT_PLATE_SIZE.height;
  buildPlate.setSize(getOptions().plate);
  $('curve-segments').value = s.curveSegments;
  $('overlap-mode').value = s.overlapMode;
  $('flip-y').checked = s.flipY;
  $('include-strokes').checked = s.includeStrokes;
  showAlert([
    ...warnings,
    sources.some((source) => source.legacyClipPaths) && 'This project uses legacy SVG clipping. Re-import the SVG to apply supported clip paths.',
    ...parsed.warnings,
  ].filter(Boolean).join(' '));
  renderShapeList();
  sketchUi.renderList();
  rebuildMesh();
  resetCamera(false);
}

function canSaveProject() {
  if (!operationUis.some((ui) => ui.active)) return true;
  setProjectStatus('Finish or cancel the active operation before saving.', true);
  return false;
}

function persistLocalProject(name, id) {
  const project = collectProject(name);
  prepareProject(project);
  let preview = null;
  let previewError = null;
  try {
    preview = captureProjectPreview({ renderer, scene, camera: views.camera, doc: document });
  } catch (err) {
    previewError = err instanceof Error ? err.message : String(err);
  }
  const library = createLocalProjects(window.localStorage);
  let savedId;
  try {
    savedId = library.save(project, id, preview);
  } catch (err) {
    if (!preview || err.name !== 'QuotaExceededError') throw err;
    savedId = library.save(project, id);
    previewError = 'Browser storage has insufficient space for the preview.';
  }
  $('project-title').value = name;
  recordHistory();
  localProjectId = savedId;
  history.markSaved();
  setProjectStatus(previewError !== null
    ? `Project saved locally, but the preview could not be created: ${previewError}`
    : 'Project saved locally.', previewError !== null);
}

const localSaveDialog = createLocalSaveDialog({
  doc: document,
  findMatches: (name) => createLocalProjects(window.localStorage).list()
    .filter((entry) => entry.project.name === name),
  confirmReplace: (name) => window.confirm(`A local project named "${name}" already exists. Replace it?`),
  save: persistLocalProject,
});

function saveLocalProject() {
  if (localSaveDialog.open || !canSaveProject()) return;
  document.activeElement?.blur();
  const name = $('project-title').value.trim() || 'Untitled Model';
  if (!localProjectId) {
    localSaveDialog.show(name);
    return;
  }
  try {
    persistLocalProject(name, localProjectId);
  } catch (err) {
    setProjectStatus(`Could not save project locally: ${err.message}`, true);
  }
}

$('save-project-btn').addEventListener('click', saveLocalProject);

$('export-project-btn').addEventListener('click', () => {
  if (!canSaveProject()) return;
  document.activeElement?.blur();
  const project = collectProject();
  const blob = new Blob([JSON.stringify(project, null, 2) + '\n'], { type: 'application/json' });
  triggerDownload(blob, `${getBaseFilename()}.svg2stl.json`);
  setProjectStatus('Project download started.');
});

const localProjectDialog = $('local-project-dialog');
const localProjectList = $('local-project-list');
const localProjectMessage = $('local-project-message');
const localProjectPreview = createLocalProjectPreview(document);
let localProjectEntries = [];

localProjectList.addEventListener('change', () => {
  localProjectPreview.show(localProjectEntries.find((entry) => entry.id === localProjectList.value));
});

$('open-local-project-btn').addEventListener('click', () => {
  try {
    const entries = createLocalProjects(window.localStorage).list();
    localProjectEntries = entries;
    localProjectList.replaceChildren();
    for (const entry of entries) {
      const option = document.createElement('option');
      option.value = entry.id;
      option.textContent = entry.project.name || 'Untitled Model';
      localProjectList.appendChild(option);
    }
    localProjectList.selectedIndex = -1;
    localProjectPreview.show(null);
    $('load-local-project-btn').disabled = entries.length === 0;
    localProjectMessage.textContent = entries.length ? 'Select a project to open.' : 'No locally saved projects.';
    localProjectDialog.showModal();
  } catch (err) {
    setProjectStatus(`Could not read local projects: ${err.message}`, true);
  }
});

$('close-local-project-btn').addEventListener('click', () => localProjectDialog.close());
$('load-local-project-btn').addEventListener('click', () => {
  if (!localProjectList.value) {
    localProjectMessage.textContent = 'Select a project to open.';
    return;
  }
  if ((history.isDirty() || operationUis.some((ui) => ui.active)) &&
      !window.confirm('Open this project? Any unsaved changes will be lost.')) return;
  try {
    const entry = createLocalProjects(window.localStorage).list()
      .find((item) => item.id === localProjectList.value);
    if (!entry) throw new Error('The local project no longer exists.');
    applyLoadedProject(entry.project);
    localProjectId = entry.id;
    history.reset();
    history.markSaved();
    localProjectDialog.close();
    setProjectStatus('Local project opened.');
  } catch (err) {
    localProjectMessage.textContent = `Could not open project: ${err.message}`;
  }
});

$('project-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    if ((history.isDirty() || operationUis.some((ui) => ui.active)) &&
        !window.confirm('Open this project file? Any unsaved changes will be lost.')) return;
    const project = JSON.parse(await file.text());
    applyLoadedProject(project);
    localProjectId = null;
    history.reset();
    setProjectStatus('Project opened.');
  } catch (err) {
    setProjectStatus(`Could not open project: ${err.message}`, true);
  } finally {
    event.target.value = '';
  }
});

window.addEventListener('beforeunload', (event) => {
  if (!history.isDirty() && !operationUis.some((ui) => ui.active)) return;
  event.preventDefault();
  event.returnValue = '';
});

$('select-all-shapes-btn')?.addEventListener('click', () => {
  if (state.selectedShapeIds.size > 0) {
    clearShapeSelection();
  } else {
    selectAllShapes();
  }
});

// --- Collapsible Left Shapes Bar ---
const STORAGE_KEYS = {
  shapesCollapsed: 'svg-to-stl.shapesCollapsed',
};

function readStoredFlag(key) {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeStoredFlag(key, value) {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function setShapesCollapsed(collapsed) {
  const panel = $('shapes-panel');
  const btn = $('toggle-shapes-btn');
  if (!panel || !btn) return;
  panel.classList.toggle('collapsed', collapsed);
  btn.setAttribute('aria-expanded', String(!collapsed));
  btn.title = collapsed ? 'Expand shapes menu' : 'Collapse shapes menu';
  writeStoredFlag(STORAGE_KEYS.shapesCollapsed, collapsed);
  requestAnimationFrame(resizeRenderer);
}

$('toggle-shapes-btn')?.addEventListener('click', (e) => {
  e.stopPropagation();
  const collapsed = !$('shapes-panel').classList.contains('collapsed');
  setShapesCollapsed(collapsed);
});

$('shapes-header')?.addEventListener('click', () => {
  if ($('shapes-panel').classList.contains('collapsed')) {
    setShapesCollapsed(false);
  }
});

setShapesCollapsed(readStoredFlag(STORAGE_KEYS.shapesCollapsed));

loadSvgSource(SAMPLE_SVGS.gear.svg, SAMPLE_SVGS.gear.name);
historyReady = true;
history.reset();
