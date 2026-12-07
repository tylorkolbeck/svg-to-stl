import { createAxisOperationUi } from './axisOperationUi.js';
import { scaleFactorsByRatio, scaleRatioFromDrag, withAxisValue } from './scale.js';

const AXIS_COLORS = { x: '#f87171', y: '#4ade80', z: '#60a5fa' };
const HANDLE_DISTANCE_PX = 70;
const MIN_AXIS_PX_PER_MM = 0.4;

/** Scale panel with per-axis handles and a uniform corner handle. */
export function createScaleUi(deps) {
  return createAxisOperationUi(deps, {
    id: 'scale',
    title: 'Scale (factor)',
    buttonId: 'scale-btn',
    unit: '×',
    step: 0.01,
    min: 0.01,
    uniform: true,
    editAxis: withAxisValue,
    buildHandles(layout) {
      const corner = layout.box ? layout.project(layout.box.max) : layout.center;
      const clamp = (point) => ({
        x: Math.max(16, Math.min(layout.rect.width - 16, point.x)),
        y: Math.max(72, Math.min(layout.rect.height - 16, point.y)),
      });
      const occupied = [clamp(corner)];
      const handles = ['x', 'y', 'z'].map((axis) => {
        const v = layout.axisPxPerMm(axis);
        const length = Math.hypot(v.x, v.y);
        const dir = length > 0 ? { x: v.x / length, y: v.y / length } : { x: 1, y: 0 };
        const base = {
          x: layout.center.x + dir.x * HANDLE_DISTANCE_PX,
          y: layout.center.y + dir.y * HANDLE_DISTANCE_PX,
        };
        const candidates = [0, 56, -56, 112, -112, 168, -168].map((offset) => clamp({
          x: base.x - dir.y * offset,
          y: base.y + dir.x * offset,
        }));
        const position = candidates.find((candidate) => occupied.every((other) =>
          Math.hypot(candidate.x - other.x, candidate.y - other.y) >= 50)) ?? candidates[0];
        if (length >= MIN_AXIS_PX_PER_MM) occupied.push(position);
        return {
          key: axis,
          hidden: length < MIN_AXIS_PX_PER_MM,
          x: position.x,
          y: position.y,
          angle: Math.atan2(dir.y, dir.x),
          color: AXIS_COLORS[axis],
          label: `Drag to scale along ${axis.toUpperCase()}`,
        };
      });
      return [...handles, {
        key: 'corner',
        round: true,
        x: corner.x,
        y: corner.y,
        color: '#fbbf24',
        label: 'Drag away from or toward the centre to scale',
      }];
    },
    beginDrag(key, layout, values, e, uniform) {
      if (!Object.values(values).every(Number.isFinite)) return null;
      if (key !== 'corner') {
        const v = layout.axisPxPerMm(key);
        const length = Math.hypot(v.x, v.y);
        if (length < MIN_AXIS_PX_PER_MM) return null;
        return {
          axis: key, values, uniform, startX: e.clientX, startY: e.clientY,
          direction: { x: v.x / length, y: v.y / length },
        };
      }
      const pivotX = layout.rect.left + layout.center.x;
      const pivotY = layout.rect.top + layout.center.y;
      const startDistance = Math.hypot(e.clientX - pivotX, e.clientY - pivotY);
      if (startDistance < 1) return null;
      return { values, pivotX, pivotY, startDistance };
    },
    dragValues(drag, e) {
      if (drag.axis) {
        const delta = (e.clientX - drag.startX) * drag.direction.x +
          (e.clientY - drag.startY) * drag.direction.y;
        const ratio = scaleRatioFromDrag(HANDLE_DISTANCE_PX, HANDLE_DISTANCE_PX + delta);
        const scaled = scaleFactorsByRatio(drag.values, ratio);
        return drag.uniform ? scaled : { ...drag.values, [drag.axis]: scaled[drag.axis] };
      }
      const distance = Math.hypot(e.clientX - drag.pivotX, e.clientY - drag.pivotY);
      return scaleFactorsByRatio(drag.values, scaleRatioFromDrag(drag.startDistance, distance));
    },
  });
}
