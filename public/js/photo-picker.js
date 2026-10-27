const DRAG_OVER_CLASSES = ['border-brand-600', 'bg-slate-100'];

export function initPhotoPicker(container, { onChange = () => {}, requireInput = false } = {}) {
  const root = container.matches('[data-photo-picker]') ? container : container.querySelector('[data-photo-picker]');
  const input = root.querySelector('[data-picker-input]');
  const dropZone = root.querySelector('[data-picker-drop]');
  const previewWrap = root.querySelector('[data-picker-preview-wrap]');
  const preview = root.querySelector('[data-picker-preview]');
  const fileName = root.querySelector('[data-picker-name]');
  const errorBox = root.querySelector('[data-picker-error]');
  const sampleInput = root.querySelector('[data-sample-input]');
  const sampleButtons = [...root.querySelectorAll('[data-sample-type]')];
  const maxBytes = Number(root.dataset.maxBytes);
  const { unsupportedMessage, tooLargeMessage, noPhotoMessage } = root.dataset;
  const acceptedTypes = (root.dataset.acceptTypes ?? '')
    .split(',')
    .map((type) => type.trim())
    .filter(Boolean);

  let sampleType = sampleInput?.value || sampleButtons[0]?.dataset.sampleType;
  let file = null;
  let previewUrl = null;

  function showError(message) {
    errorBox.querySelector('[data-error-text]').textContent = message;
    errorBox.hidden = false;
  }

  function clearError() {
    errorBox.hidden = true;
  }

  function clearFile() {
    file = null;
    input.value = '';
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    preview.removeAttribute('src');
    fileName.textContent = '';
    previewWrap.hidden = true;
    onChange(file);
  }

  function setFile(next, { fromDrop = false } = {}) {
    clearError();
    if (!next) return;
    if (!acceptedTypes.includes(next.type)) {
      clearFile();
      showError(unsupportedMessage);
      return;
    }
    if (next.size > maxBytes) {
      clearFile();
      showError(tooLargeMessage);
      return;
    }
    if (fromDrop) {
      let copied = false;
      try {
        const transfer = new DataTransfer();
        transfer.items.add(next);
        input.files = transfer.files;
        copied = input.files?.length === 1;
      } catch {
      }
      if (requireInput && !copied) {
        clearFile();
        showError(noPhotoMessage);
        return;
      }
    }
    file = next;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(next);
    preview.src = previewUrl;
    fileName.textContent = next.name;
    previewWrap.hidden = false;
    onChange(file);
  }

  sampleButtons.forEach((choice) => {
    choice.addEventListener('click', () => {
      sampleType = choice.dataset.sampleType;
      if (sampleInput) sampleInput.value = sampleType;
      sampleButtons.forEach((other) => {
        const on = other === choice;
        other.setAttribute('aria-pressed', String(on));
      });
    });
  });

  input.addEventListener('change', () => {
    const next = input.files?.[0];
    if (next) {
      setFile(next);
      return;
    }
    clearError();
    clearFile();
  });

  let dragDepth = 0;
  dropZone.addEventListener('dragenter', (event) => {
    event.preventDefault();
    dragDepth += 1;
    dropZone.classList.add(...DRAG_OVER_CLASSES);
  });
  dropZone.addEventListener('dragover', (event) => {
    event.preventDefault();
    dropZone.classList.add(...DRAG_OVER_CLASSES);
  });
  dropZone.addEventListener('dragleave', (event) => {
    event.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropZone.classList.remove(...DRAG_OVER_CLASSES);
  });
  dropZone.addEventListener('drop', (event) => {
    event.preventDefault();
    dragDepth = 0;
    dropZone.classList.remove(...DRAG_OVER_CLASSES);
  });
  dropZone.addEventListener('drop', (event) => setFile(event.dataTransfer?.files?.[0], { fromDrop: true }));

  return {
    getFile: () => file,
    getSampleType: () => sampleType,
    showError,
    clearError,
    noPhotoMessage,
  };
}
