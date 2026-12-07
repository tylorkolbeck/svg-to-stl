const STORAGE_KEY = 'svg-to-stl.projects';

export function createLocalProjects(storage, createId = () => crypto.randomUUID()) {
  function list() {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return [];
    const entries = JSON.parse(raw);
    if (!Array.isArray(entries) || entries.some((entry) =>
      !entry || typeof entry.id !== 'string' || !entry.id ||
      !entry.project || typeof entry.project.name !== 'string') ||
      new Set(entries.map((entry) => entry.id)).size !== entries.length) {
      throw new Error('The local project library is invalid.');
    }
    return entries;
  }

  return {
    list,
    save(project, id = null, preview = null) {
      const entries = list();
      const index = entries.findIndex((entry) => entry.id === id);
      if (id && index === -1) throw new Error('The local project no longer exists. Reopen or start a new project.');
      const savedId = id || createId();
      if (entries.some((entry, i) => entry.id === savedId && i !== index)) {
        throw new Error('Could not create a unique local project ID.');
      }
      const entry = { id: savedId, project };
      if (preview !== null) entry.preview = preview;
      if (index === -1) entries.push(entry);
      else entries[index] = entry;
      storage.setItem(STORAGE_KEY, JSON.stringify(entries));
      return savedId;
    },
  };
}
