import { initPhotoPicker } from './photo-picker.js';

const form = document.querySelector('#queue-form');
if (form) {
  const button = form.querySelector('#queue-button');
  const input = form.querySelector('[data-picker-input]');
  let submitting = false;
  const picker = initPhotoPicker(form, {
    requireInput: true,
    onChange: (file) => {
      button.disabled = submitting || !file;
    },
  });

  const hasPhoto = () => Boolean(picker.getFile() && input.files?.length);
  button.disabled = true;

  form.addEventListener('submit', (event) => {
    if (submitting || !hasPhoto()) {
      event.preventDefault();
      if (!hasPhoto()) picker.showError(picker.noPhotoMessage);
      return;
    }
    submitting = true;
    button.disabled = true;
  });

  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    submitting = false;
    button.disabled = !hasPhoto();
  });
}
