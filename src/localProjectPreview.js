const PREVIEW_DATA = /^data:image\/(?:webp|png|jpeg);base64,[a-z0-9+/]+={0,2}$/i;

export function captureProjectPreview({ renderer, scene, camera, doc }) {
  const source = renderer.domElement;
  if (!source.width || !source.height || renderer.getContext().isContextLost()) {
    throw new Error('The viewport is unavailable for the project preview.');
  }
  const scale = Math.min(1, 320 / source.width, 200 / source.height);
  const canvas = doc.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create the project preview.');
  renderer.render(scene, camera);
  context.fillStyle = '#10141c';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const data = canvas.toDataURL('image/webp', 0.75);
  if (!PREVIEW_DATA.test(data)) throw new Error('Could not encode the project preview.');
  return data;
}

export function createLocalProjectPreview(doc) {
  const image = doc.getElementById('local-project-preview-image');
  const message = doc.getElementById('local-project-preview-message');

  function showMessage(text) {
    image.hidden = true;
    image.removeAttribute('src');
    message.textContent = text;
    message.hidden = false;
  }

  image.addEventListener('error', () => showMessage('Preview unavailable. Open and save this project to create one.'));

  return {
    show(entry) {
      if (!entry) {
        showMessage('Select a project to see its preview.');
      } else if (typeof entry.preview !== 'string' || !PREVIEW_DATA.test(entry.preview)) {
        showMessage('Preview unavailable. Open and save this project to create one.');
      } else {
        image.alt = `Saved viewport preview of ${entry.project.name || 'Untitled Model'}`;
        image.src = entry.preview;
        image.hidden = false;
        message.hidden = true;
      }
    },
  };
}
