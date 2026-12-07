export function createLocalSaveDialog({ doc, findMatches, confirmReplace, save }) {
  const dialog = doc.getElementById('save-local-project-dialog');
  const form = doc.getElementById('save-local-project-form');
  const nameInput = doc.getElementById('save-local-project-name');
  const error = doc.getElementById('save-local-project-error');

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (!name) {
      error.textContent = 'Enter a project name.';
      nameInput.focus();
      return;
    }
    try {
      const matches = findMatches(name);
      if (matches.length > 1) {
        error.textContent = 'Multiple local projects have this name. Choose a different name, or open the project you want to update.';
        return;
      }
      if (matches.length === 1 && !confirmReplace(name)) return;
      save(name, matches[0]?.id ?? null);
      dialog.close();
    } catch (err) {
      error.textContent = `Could not save project locally: ${err.message}`;
    }
  });
  doc.getElementById('cancel-save-local-project-btn').addEventListener('click', () => dialog.close());
  nameInput.addEventListener('input', () => { error.textContent = ''; });

  return {
    get open() { return dialog.open; },
    show(name) {
      if (dialog.open) return;
      nameInput.value = name;
      error.textContent = '';
      dialog.showModal();
      nameInput.focus();
      nameInput.select();
    },
  };
}
