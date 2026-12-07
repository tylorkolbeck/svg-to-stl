import * as THREE from 'three';
import { cubeDirection, FACE_NAMES } from './cameraViews.js';

const SIZE = 144;

export function createViewCube({ host, views, controls, goHome }) {
  const root = document.createElement('div');
  root.className = 'view-cube';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'View cube');
  root.innerHTML = `
    <button type="button" class="view-cube-home" title="Home view" aria-label="Home view">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 11 9-7 9 7M5.5 9.5V20h13V9.5M9.5 20v-6h5v6"/></svg>
    </button>
    <div class="view-cube-canvas"></div>
    <label class="view-cube-label">Camera
      <select aria-label="Camera projection">
        <option value="perspective">Perspective</option>
        <option value="orthographic">Orthographic</option>
        <option value="hybrid">Perspective with ortho faces</option>
      </select>
    </label>`;
  host.appendChild(root);
  const projection = root.querySelector('[aria-label="Camera projection"]');
  projection.addEventListener('change', () => views.setMode(projection.value));
  root.querySelector('button').addEventListener('click', goHome);

  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(SIZE, SIZE, false);
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.title = 'Click a face, edge, or corner; drag to orbit';
  root.querySelector('.view-cube-canvas').appendChild(canvas);
  const scene = new THREE.Scene();
  const cube = new THREE.Group();
  scene.add(cube);
  const camera = new THREE.OrthographicCamera(-1.1, 1.1, 1.1, -1.1, 0.1, 10);
  camera.position.z = 5;

  const faces = [
    ['1,0,0', [0, Math.PI / 2, 0], [0.5, 0, 0]],
    ['-1,0,0', [0, -Math.PI / 2, 0], [-0.5, 0, 0]],
    ['0,1,0', [-Math.PI / 2, 0, 0], [0, 0.5, 0]],
    ['0,-1,0', [Math.PI / 2, 0, 0], [0, -0.5, 0]],
    ['0,0,1', [0, 0, 0], [0, 0, 0.5]],
    ['0,0,-1', [0, Math.PI, 0], [0, 0, -0.5]],
  ];
  for (const [key, rotation, position] of faces) {
    const textureCanvas = document.createElement('canvas');
    textureCanvas.width = textureCanvas.height = 256;
    const ctx = textureCanvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 256, 256);
    gradient.addColorStop(0, key === '0,1,0' ? '#3d5874' : '#30465d');
    gradient.addColorStop(1, key === '0,-1,0' ? '#172433' : '#1c2d40');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.roundRect(4, 4, 248, 248, 14);
    ctx.fill();
    ctx.strokeStyle = '#7890a8';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#d7e5f3';
    ctx.font = '600 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(FACE_NAMES[key].toUpperCase(), 128, 128);
    ctx.fillStyle = '#5cc5d6';
    ctx.fillRect(105, 155, 46, 4);
    const texture = new THREE.CanvasTexture(textureCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: texture, transparent: true }));
    mesh.rotation.set(...rotation);
    mesh.position.set(...position);
    mesh.userData.normal = new THREE.Vector3(...key.split(',').map(Number));
    cube.add(mesh);
  }
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const highlight = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: 0x61d5e5, transparent: true, opacity: 0.35, depthTest: false })
  );
  highlight.visible = false;
  function hitAt(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
    raycaster.setFromCamera(pointer, camera);
    return raycaster.intersectObjects(cube.children, false)[0];
  }
  function showHighlight(hit) {
    highlight.visible = Boolean(hit);
    if (!hit) return;
    const point = hit.object.worldToLocal(hit.point.clone());
    const x = Math.abs(point.x) > 0.32 ? Math.sign(point.x) : 0;
    const y = Math.abs(point.y) > 0.32 ? Math.sign(point.y) : 0;
    highlight.scale.set(x ? 0.18 : 0.64, y ? 0.18 : 0.64, 1);
    highlight.position.set(x * 0.41, y * 0.41, 0.001);
    hit.object.add(highlight);
  }
  let drag = null;
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    drag = { x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY, moved: false };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!drag) {
      showHighlight(hitAt(event));
      return;
    }
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 4) drag.moved = true;
    if (drag.moved) {
      highlight.visible = false;
      views.beginOrbit();
      const active = views.camera;
      const spherical = new THREE.Spherical().setFromVector3(active.position.clone().sub(controls.target));
      spherical.theta -= (event.clientX - drag.lastX) * 0.012;
      spherical.phi -= (event.clientY - drag.lastY) * 0.012;
      spherical.makeSafe();
      active.position.setFromSpherical(spherical).add(controls.target);
      controls.update();
    }
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
  });
  canvas.addEventListener('pointerup', (event) => {
    if (!drag) return;
    if (!drag.moved) {
      const hit = hitAt(event);
      if (hit) views.orient(cubeDirection(cube.worldToLocal(hit.point.clone()), hit.object.userData.normal));
    }
    drag = null;
  });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('pointerleave', () => { highlight.visible = false; });

  function render() {
    cube.quaternion.copy(views.camera.quaternion).invert();
    cube.updateMatrixWorld(true);
    renderer.render(scene, camera);
  }
  return { render };
}
