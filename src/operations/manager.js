/**
 * Runs one operation at a time on the selected items.
 *
 * An operation is `{ id, label, start(items, context) }` where `start` returns a session:
 * `{ initialValue, preview(value), commit(value), cancel() }`. `preview` and `commit` return
 * `{ ok: true, ... }` or `{ ok: false, error }`; a failed `commit` leaves the session active.
 */
export function createOperationManager(operations) {
  const registry = new Map(operations.map((operation) => [operation.id, operation]));
  let active = null;

  return {
    get active() {
      return active;
    },

    start(id, items, context = {}) {
      const operation = registry.get(id);
      if (!operation) throw new Error(`Unknown operation: ${id}`);
      if (active || !items.length) return null;
      active = { id, session: operation.start(items, context) };
      return active.session;
    },

    preview(value) {
      return active ? active.session.preview(value) : { ok: false, error: 'No active operation.' };
    },

    commit(value) {
      if (!active) return { ok: false, error: 'No active operation.' };
      const result = active.session.commit(value);
      if (result.ok) active = null;
      return result;
    },

    cancel() {
      if (!active) return false;
      active.session.cancel();
      active = null;
      return true;
    },
  };
}
