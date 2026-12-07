import * as THREE from 'three';

export const FACE_NAMES = {
  '1,0,0': 'Right', '-1,0,0': 'Left',
  '0,1,0': 'Top', '0,-1,0': 'Bottom',
  '0,0,1': 'Front', '0,0,-1': 'Back',
};

export function cubeDirection(point, normal, threshold = 0.32) {
  const direction = new THREE.Vector3();
  for (const axis of ['x', 'y', 'z']) {
    direction[axis] = Math.abs(normal[axis]) > 0.5
      ? Math.sign(normal[axis])
      : Math.abs(point[axis]) > threshold ? Math.sign(point[axis]) : 0;
  }
  return direction;
}

export function createCameraViews(initialCamera, controls) {
  let camera = initialCamera;
  let mode = 'perspective';
  let width = 1;
  let height = 1;

  function resize(w, h) {
    width = Math.max(1, w);
    height = Math.max(1, h);
    if (camera.isPerspectiveCamera) {
      camera.aspect = width / height;
    } else {
      const halfHeight = (camera.top - camera.bottom) / 2;
      camera.left = -halfHeight * width / height;
      camera.right = halfHeight * width / height;
    }
    camera.updateProjectionMatrix();
  }

  function setProjection(projection) {
    if ((projection === 'orthographic') === Boolean(camera.isOrthographicCamera)) return;
    const distance = camera.position.distanceTo(controls.target);
    let next;
    if (projection === 'orthographic') {
      const halfHeight = distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / camera.zoom;
      next = new THREE.OrthographicCamera(-halfHeight, halfHeight, halfHeight, -halfHeight, camera.near, camera.far);
    } else {
      const halfHeight = (camera.top - camera.bottom) / (2 * camera.zoom);
      next = new THREE.PerspectiveCamera(42, width / height, camera.near, camera.far);
      const nextDistance = halfHeight / Math.tan(THREE.MathUtils.degToRad(next.fov / 2));
      next.position.copy(camera.position).sub(controls.target).normalize().multiplyScalar(nextDistance).add(controls.target);
    }
    if (projection === 'orthographic') next.position.copy(camera.position);
    next.up.copy(camera.up);
    next.quaternion.copy(camera.quaternion);
    camera = next;
    controls.object = camera;
    resize(width, height);
    controls.update();
    controls.dispatchEvent({ type: 'change' });
  }

  function setMode(nextMode) {
    if (!['perspective', 'orthographic', 'hybrid'].includes(nextMode)) throw new Error(`Unknown camera mode: ${nextMode}`);
    mode = nextMode;
    setProjection(mode === 'orthographic' ? 'orthographic' : 'perspective');
  }

  function orient(direction) {
    if (direction.lengthSq() === 0) throw new Error('View direction must not be zero');
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = damping;
    const isFace = ['x', 'y', 'z'].filter((axis) => direction[axis] !== 0).length === 1;
    setProjection(mode === 'orthographic' || (mode === 'hybrid' && isFace) ? 'orthographic' : 'perspective');
    const distance = camera.position.distanceTo(controls.target);
    camera.position.copy(direction).normalize().multiplyScalar(distance).add(controls.target);
    controls.update();
    controls.dispatchEvent({ type: 'change' });
  }

  function beginOrbit() {
    if (mode === 'hybrid') setProjection('perspective');
  }

  function frameAtDistance() {
    if (!camera.isOrthographicCamera) return;
    const halfHeight = camera.position.distanceTo(controls.target) * Math.tan(THREE.MathUtils.degToRad(21));
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.zoom = 1;
    resize(width, height);
  }

  return { get camera() { return camera; }, get mode() { return mode; }, resize, setMode, orient, beginOrbit, frameAtDistance };
}
