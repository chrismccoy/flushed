import { currentModel } from '../config/models.js';
import { deepFreeze } from '../lib/deep-freeze.js';
import { MAX_PAGE_SIZE, MIN_PAGE_SIZE } from '../lib/paging.js';
import { BLOCKS, BLOCK_LABELS } from './blocks.js';

export const SETTING_KEYS = deepFreeze({
  openaiModel: 'openai_model',
  openaiApiKeyEnc: 'openai_api_key_enc',
  overrideApiKey: 'override_api_key',
  overrideModel: 'override_model',
  publicSharing: 'public_sharing',
  itemsPerPage: 'items_per_page',
  overrideItemsPerPage: 'override_items_per_page',
});

export const ITEMS_PER_PAGE_MESSAGE = `Enter a number from ${MIN_PAGE_SIZE} to ${MAX_PAGE_SIZE}.`;

export const isItemsPerPage = (value) => Number.isInteger(value) && value >= MIN_PAGE_SIZE && value <= MAX_PAGE_SIZE;

export function storedModel(values, models) {
  const model = currentModel(values[SETTING_KEYS.openaiModel]);
  return models.includes(model) ? model : null;
}

export function storedItemsPerPage(values) {
  const saved = values[SETTING_KEYS.itemsPerPage];
  return isItemsPerPage(saved) ? saved : null;
}

export function publicSharingOn(values) {
  return values[SETTING_KEYS.publicSharing] !== false;
}

const BLOCK_HELP = 'Use the latest admin version instead of the code default.';

export function blockOverrideKey(block) {
  return `override_${block}`;
}

function blockSwitchTitle(block) {
  return `Use edited ${BLOCK_LABELS[block].toLowerCase()}`;
}

export const OVERRIDE_SWITCHES = deepFreeze([
  ...BLOCKS.map((block) => ({ name: blockOverrideKey(block), title: blockSwitchTitle(block), help: BLOCK_HELP })),
  {
    name: SETTING_KEYS.overrideApiKey,
    title: 'Use stored API key',
    help: 'Use the key saved below instead of the .env key.',
  },
  {
    name: SETTING_KEYS.overrideModel,
    title: 'Use selected model',
    help: 'Use the model chosen below instead of the .env or default model.',
  },
  {
    name: SETTING_KEYS.overrideItemsPerPage,
    title: 'Use custom items per page',
    help: 'Use the number saved below instead of ITEMS_PER_PAGE from .env.',
  },
]);
