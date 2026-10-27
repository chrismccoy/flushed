import { initPhotoPicker } from './photo-picker.js';

class ServerMessage extends Error {}

class SignInRequired extends ServerMessage {}

const form = document.querySelector('#analyze-form');
if (form) init(form);

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function postAnalyze(form, { sampleType, file, csrf }) {
  const body = new FormData();
  body.set('sample_type', sampleType);
  body.set('image', file);
  const response = await fetch(form.action, {
    method: 'POST',
    body,
    headers: { 'x-csrf-token': csrf, accept: 'application/json' },
  });
  return { response, data: await readJson(response) };
}

function init(form) {
  const csrf = document.querySelector('meta[name="csrf-token"]')?.content ?? '';
  const button = form.querySelector('#analyze-button');
  const buttonLabel = button.querySelector('[data-label]');
  const noCreditsNotice = form.querySelector('#no-credits');
  const slot = document.querySelector('#result-slot');
  const empty = document.querySelector('#result-empty');
  const idleLabel = buttonLabel.textContent;
  const { failedMessage, busyLabel } = form.dataset;

  let pending = false;
  let blocked = form.dataset.blocked === 'true';

  const picker = initPhotoPicker(form, { onChange: refreshButton });
  const { showError, clearError } = picker;

  function refreshButton() {
    button.disabled = pending || blocked || !picker.getFile();
    buttonLabel.textContent = pending ? busyLabel : idleLabel;
  }

  function setBlocked(value) {
    blocked = value;
    noCreditsNotice.hidden = !value;
    refreshButton();
  }

  function appendSignInLink() {
    const text = form.querySelector('[data-picker-error] [data-error-text]');
    if (!text) return;
    const link = document.createElement('a');
    link.href = form.dataset.signInPath;
    link.className = 'font-medium underline';
    link.textContent = 'Sign in';
    text.append(' ', link);
  }

  function renderResult(html) {
    const template = document.createElement('template');
    template.innerHTML = html;
    slot.replaceChildren(template.content);
    slot.hidden = false;
    empty.hidden = true;
  }

  function renderBalance({ balanceLabel, noCredits }) {
    if (!balanceLabel) return;
    const label = document.querySelector('[data-balance-label]');
    if (label) label.textContent = balanceLabel;
    document.querySelector('[data-balance-pill]')?.classList.toggle('pill-amber', Boolean(noCredits));
    if (noCredits) setBlocked(true);
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const file = picker.getFile();
    if (pending || blocked || !file) return;
    clearError();
    pending = true;
    refreshButton();
    try {
      const { response, data } = await postAnalyze(form, { sampleType: picker.getSampleType(), file, csrf });
      if (response.ok && data) renderBalance(data);
      if (!response.ok || typeof data?.html !== 'string') {
        if (response.status === 402) setBlocked(true);
        if (response.status === 401 && data?.error) throw new SignInRequired(data.error);
        throw new ServerMessage(data?.error || failedMessage);
      }
      renderResult(data.html);
    } catch (error) {
      showError(error instanceof ServerMessage ? error.message : failedMessage);
      if (error instanceof SignInRequired) appendSignInLink();
    } finally {
      pending = false;
      refreshButton();
    }
  });

  refreshButton();
}
