import { SAMPLE_TYPES, SAMPLE_TYPES_TEXT, categoryLabel } from '../domain/categories.js';
import { deepFreeze } from '../lib/deep-freeze.js';
import { SWATCH_CAPTION } from '../domain/swatches.js';
import { MIN_PASSWORD_LENGTH } from '../domain/limits.js';
import { CREDITS_PER_ANALYSIS, canAfford } from '../domain/credits.js';
import { ROLES, ROLE_LABELS, isAdmin } from '../domain/roles.js';
import {
  ANALYZING_LABEL,
  IMAGE_TYPES,
  IMAGE_TYPES_TEXT,
  NO_PHOTO_HINT,
  UNSUPPORTED_MESSAGE,
  tooLargeMessage,
} from '../domain/upload-copy.js';
import { ANALYSIS_FAILED_MESSAGE } from '../lib/errors.js';
import { plural } from '../lib/plural.js';
import { PATHS, PATH_TO } from '../config/paths.js';
import { pct } from './format.js';

export function humanize(value) {
  return String(value ?? '').replaceAll('_', ' ');
}

export function backLink(user) {
  return user ? { href: PATHS.front, label: 'Back to Analyze' } : { href: PATHS.login, label: 'Back to sign in' };
}

const SAMPLE_ICONS = Object.freeze({ urine: 'fa-solid fa-droplet', stool: 'fa-solid fa-circle' });

export const APP_LOCALS = Object.freeze({
  swatchCaption: SWATCH_CAPTION,
  sampleDisplay: deepFreeze(Object.fromEntries(SAMPLE_TYPES.map((type) => [type, { icon: SAMPLE_ICONS[type] }]))),
  sampleTypes: SAMPLE_TYPES,
  sampleTypesText: SAMPLE_TYPES_TEXT,
  costNote: `${plural(CREDITS_PER_ANALYSIS, 'credit')} per analysis`,
  canAfford,
  roles: ROLES,
  roleLabels: ROLE_LABELS,
  paths: PATHS,
  pathTo: PATH_TO,
  uploadMessages: deepFreeze({
    accept: IMAGE_TYPES.join(','),
    typesText: IMAGE_TYPES_TEXT,
    unsupported: UNSUPPORTED_MESSAGE,
    tooLarge: tooLargeMessage,
    noPhoto: NO_PHOTO_HINT,
    analyzeFailed: ANALYSIS_FAILED_MESSAGE,
    analyzing: ANALYZING_LABEL,
  }),
  isAdminUser: isAdmin,
  minPassword: MIN_PASSWORD_LENGTH,
  backLink,
  humanize,
  plural,
  categoryLabel,
  pct,
});
