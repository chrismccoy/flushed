import { OPENAI_MODELS } from '../config/models.js';
import {
  ITEMS_PER_PAGE_MESSAGE,
  OVERRIDE_SWITCHES,
  SETTING_KEYS,
  isItemsPerPage,
  publicSharingOn as sharingOnIn,
  storedItemsPerPage,
  storedModel,
} from '../domain/settings.js';
import { ValidationError } from '../lib/errors.js';
import { encrypt } from '../lib/secret-box.js';
import { wholeNumberOrBlank } from '../lib/params.js';
import { MAX_API_KEY_LENGTH } from '../domain/limits.js';



export function createSettingsService({ db, settings, encKey }) {
  function current() {
    const stored = settings.all();
    return {
      switches: Object.fromEntries(OVERRIDE_SWITCHES.map((s) => [s.name, stored[s.name] === true])),
      model: storedModel(stored, OPENAI_MODELS),
      hasStoredKey: Boolean(stored[SETTING_KEYS.openaiApiKeyEnc]),
      publicSharing: sharingOnIn(stored),
      itemsPerPage: storedItemsPerPage(stored),
    };
  }

  function save(
    { switches, model, publicSharing = publicSharingOn(), itemsPerPage = '', apiKey = '', removeKey = false },
    actorId,
  ) {
    if (!OPENAI_MODELS.includes(model)) throw new ValidationError('Choose a model from the list.');
    const pageSize = wholeNumberOrBlank(itemsPerPage, ITEMS_PER_PAGE_MESSAGE);
    if (pageSize !== null && !isItemsPerPage(pageSize)) throw new ValidationError(ITEMS_PER_PAGE_MESSAGE);
    if (switches[SETTING_KEYS.overrideItemsPerPage] === true && pageSize === null && current().itemsPerPage === null) {
      throw new ValidationError(ITEMS_PER_PAGE_MESSAGE);
    }
    if (apiKey && removeKey) throw new ValidationError('Enter a new key or remove the stored one, not both.');
    if (apiKey.length > MAX_API_KEY_LENGTH) throw new ValidationError('That API key is too long.');
    if (apiKey && !encKey) throw new ValidationError('Set SETTINGS_ENC_KEY in .env before saving an API key.');
    const encrypted = apiKey ? encrypt(apiKey, encKey) : null;

    db.transaction(() => {
      for (const s of OVERRIDE_SWITCHES) settings.set(s.name, switches[s.name] === true, actorId);
      settings.set(SETTING_KEYS.publicSharing, publicSharing === true, actorId);
      settings.set(SETTING_KEYS.openaiModel, model, actorId);
      if (pageSize !== null) settings.set(SETTING_KEYS.itemsPerPage, pageSize, actorId);
      if (encrypted) settings.set(SETTING_KEYS.openaiApiKeyEnc, encrypted, actorId);
      else if (removeKey) settings.set(SETTING_KEYS.openaiApiKeyEnc, '', actorId);
    })();
  }

  function publicSharingOn() {
    return sharingOnIn(settings.all());
  }

  return { current, save, publicSharingOn };
}
