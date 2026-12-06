import { createOperationManager } from './manager.js';
import { extrudeOperation } from './extrude.js';

export { createExtrudeUi } from './extrudeUi.js';
export { MIN_EXTRUDE_DEPTH, depthFromDrag, mmPerPixel } from './extrude.js';

// Register new operations (move, scale, ...) here.
export function createOperations() {
  return createOperationManager([extrudeOperation]);
}
