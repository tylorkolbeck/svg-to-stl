import { createAxisOperationUi } from './axisOperationUi.js';
import { axisDragDelta } from './move.js';

const AXIS_COLORS = { x: '#f87171', y: '#4ade80', z: '#60a5fa' };
const ARROW_DISTANCE_PX = 70;
const MIN_AXIS_PX_PER_MM = 0.4;

const round2 = (value) => Math.round(value * 100) / 100;

/** Move panel plus one draggable arrow per axis, pointing the way that axis runs on screen. */
export function createMoveUi(deps) {
  return createAxisOperationUi(deps, {
    id: 'move',
    title: 'Move (mm)',
    buttonId: 'move-btn',
    unit: 'mm',
    step: 'any',
    describe: (items) => items.length === 1
      ? 'Offset from imported origin'
      : 'Relative offset for selected parts',
    buildHandles(layout) {
      return ['x', 'y', 'z'].map((axis) => {
        const v = layout.axisPxPerMm(axis);
        const length = Math.hypot(v.x, v.y);
        const dir = length > 0 ? { x: v.x / length, y: v.y / length } : { x: 1, y: 0 };
        return {
          key: axis,
          hidden: length < MIN_AXIS_PX_PER_MM,
          x: layout.center.x + dir.x * ARROW_DISTANCE_PX,
          y: layout.center.y + dir.y * ARROW_DISTANCE_PX,
          angle: Math.atan2(dir.y, dir.x),
          color: AXIS_COLORS[axis],
          label: `Drag to move along ${axis.toUpperCase()}`,
        };
      });
    },
    beginDrag(axis, layout, values, e) {
      if (!Number.isFinite(values[axis])) return null;
      return {
        axis,
        values,
        startX: e.clientX,
        startY: e.clientY,
        startValue: values[axis],
        pxPerMm: layout.axisPxPerMm(axis),
      };
    },
    dragValues(drag, e) {
      const delta = axisDragDelta(e.clientX - drag.startX, e.clientY - drag.startY, drag.pxPerMm);
      return { ...drag.values, [drag.axis]: round2(drag.startValue + delta) };
    },
  });
}
