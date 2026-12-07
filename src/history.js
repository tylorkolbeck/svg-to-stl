export function createHistory({ capture, restore, onChange = () => {}, limit = 50 }) {
  let current;
  let undoStack = [];
  let redoStack = [];
  let savedKey = null;

  function snapshot() {
    const value = capture();
    return { value, key: JSON.stringify(value) };
  }

  function notify() {
    onChange({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 });
  }

  return {
    reset() {
      current = snapshot();
      savedKey = null;
      undoStack = [];
      redoStack = [];
      notify();
    },
    markSaved() {
      if (!current) throw new Error('History has not been initialized.');
      savedKey = current.key;
      notify();
    },
    isDirty() {
      return savedKey === null || snapshot().key !== savedKey;
    },
    record() {
      const next = snapshot();
      if (!current) throw new Error('History has not been initialized.');
      if (next.key === current.key) return false;
      undoStack.push(current);
      if (undoStack.length > limit) undoStack.shift();
      current = next;
      redoStack = [];
      notify();
      return true;
    },
    undo() {
      if (!undoStack.length) return false;
      const next = undoStack[undoStack.length - 1];
      restore(structuredClone(next.value));
      undoStack.pop();
      redoStack.push(current);
      current = next;
      notify();
      return true;
    },
    redo() {
      if (!redoStack.length) return false;
      const next = redoStack[redoStack.length - 1];
      restore(structuredClone(next.value));
      redoStack.pop();
      undoStack.push(current);
      current = next;
      notify();
      return true;
    },
  };
}
