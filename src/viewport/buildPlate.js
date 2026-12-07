import * as THREE from 'three';

export const PLATE_LIMITS = { min: 10, max: 1000 };
export const DEFAULT_PLATE_SIZE = { width: 200, height: 200 };
export const GRID_STEP_MM = 10;

export function clampPlateDimension(value, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return fallback;
  return Math.min(PLATE_LIMITS.max, Math.max(PLATE_LIMITS.min, number));
}

export function normalizePlateSize(size) {
  return {
    width: clampPlateDimension(size?.width, DEFAULT_PLATE_SIZE.width),
    height: clampPlateDimension(size?.height, DEFAULT_PLATE_SIZE.height),
  };
}

/** Grid lines at every GRID_STEP_MM across a width x height plate, centered on the origin (XZ plane). */
export function buildGridPositions({ width, height }, step = GRID_STEP_MM) {
  const positions = [];
  const halfW = width / 2;
  const halfH = height / 2;
  const addLines = (half, other, vertical) => {
    for (let at = -Math.floor(half / step) * step; at <= half + 1e-6; at += step) {
      if (vertical) positions.push(at, 0, -other, at, 0, other);
      else positions.push(-other, 0, at, other, 0, at);
    }
  };
  addLines(halfW, halfH, true);
  addLines(halfH, halfW, false);
  return positions;
}

export function createBuildPlate(scene, initialSize = DEFAULT_PLATE_SIZE) {
  const grid = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0x243042 })
  );
  grid.position.y = -0.02;
  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = -0.04;
  scene.add(grid, surface);

  let size = normalizePlateSize(initialSize);
  function setSize(next) {
    size = normalizePlateSize(next);
    grid.geometry.dispose();
    grid.geometry = new THREE.BufferGeometry();
    grid.geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(buildGridPositions(size), 3)
    );
    surface.scale.set(size.width, size.height, 1);
  }
  setSize(size);

  return { setSize, getSize: () => ({ ...size }) };
}
