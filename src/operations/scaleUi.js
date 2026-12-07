import { createAxisOperationUi } from './axisOperationUi.js';
import { scaleFactorsByRatio, scaleRatioFromDrag, withAxisValue } from './scale.js';

/** Scale panel (per-axis factors with a Uniform lock) plus a corner handle that scales about the selection centre. */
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
      return [{
        key: 'corner',
        round: true,
        x: corner.x,
        y: corner.y,
        color: '#fbbf24',
        label: 'Drag away from or toward the centre to scale',
      }];
    },
    beginDrag(key, layout, values, e) {
      const pivotX = layout.rect.left + layout.center.x;
      const pivotY = layout.rect.top + layout.center.y;
      const startDistance = Math.hypot(e.clientX - pivotX, e.clientY - pivotY);
      if (startDistance < 1 || !Object.values(values).every(Number.isFinite)) return null;
      return { values, pivotX, pivotY, startDistance };
    },
    dragValues(drag, e) {
      const distance = Math.hypot(e.clientX - drag.pivotX, e.clientY - drag.pivotY);
      return scaleFactorsByRatio(drag.values, scaleRatioFromDrag(drag.startDistance, distance));
    },
  });
}
