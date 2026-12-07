import { createOperationManager } from './manager.js';
import { extrudeOperation } from './extrude.js';
import { moveOperation } from './move.js';
import { scaleOperation } from './scale.js';

export { createExtrudeUi } from './extrudeUi.js';
export { createMoveUi } from './moveUi.js';
export { createScaleUi } from './scaleUi.js';
export { MIN_EXTRUDE_DEPTH, depthFromDrag, mmPerPixel } from './extrude.js';

// Register new operations here.
export function createOperations() {
  return createOperationManager([extrudeOperation, moveOperation, scaleOperation]);
}
