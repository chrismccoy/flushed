import { deepFreeze } from '../lib/deep-freeze.js';

export const SAMPLE_TYPES = deepFreeze(['urine', 'stool']);

export const DEFAULT_SAMPLE_TYPE = SAMPLE_TYPES[0];

export const SAMPLE_TYPES_TEXT =
  SAMPLE_TYPES.length > 2
    ? `${SAMPLE_TYPES.slice(0, -1).join(', ')} or ${SAMPLE_TYPES.at(-1)}`
    : SAMPLE_TYPES.join(' or ');

export const CATEGORIES = deepFreeze({
  urine: [
    'nearly_colorless',
    'pale_yellow',
    'straw_yellow',
    'yellow',
    'dark_yellow',
    'amber',
    'orange',
    'pink_red',
    'brown',
    'green_blue',
    'other',
    'inconclusive',
  ],
  stool: [
    'brown',
    'light_brown',
    'dark_brown',
    'yellow',
    'green',
    'red_or_reddish',
    'black_or_very_dark',
    'pale_or_clay_colored',
    'orange',
    'other',
    'inconclusive',
  ],
});

export const COLOR_INTENSITIES = deepFreeze([
  'very_faint',
  'mild',
  'moderate',
  'strong',
  'very_strong',
  'unable_to_assess',
]);

export const CLARITY_OPTIONS = deepFreeze({
  urine: ['transparent', 'slightly_hazy', 'cloudy', 'opaque', 'unable_to_assess'],
  stool: ['surface_uniform', 'mixed_visible_colors', 'partly_obscured', 'unable_to_assess'],
});

export const LOW_CONFIDENCE = 'low';

export const CONFIDENCE_LEVELS = deepFreeze(['high', 'moderate', LOW_CONFIDENCE]);

export const INCONCLUSIVE = 'inconclusive';

export const IMAGE_QUALITIES = deepFreeze(['good', 'limited', INCONCLUSIVE]);

export const OTHER = 'other';

export const CLARITY_TITLES = deepFreeze({
  urine: 'Liquid clarity',
  stool: 'Surface appearance',
});

export const isSampleType = (value) => SAMPLE_TYPES.includes(value);

export const sampleTypeOr = (value, fallback = null) => (isSampleType(value) ? value : fallback);

export function assertSampleType(value) {
  if (!isSampleType(value)) throw new Error(`Unsupported sample type: ${value}`);
  return value;
}

export const categoriesFor = (sampleType) => (isSampleType(sampleType) ? CATEGORIES[sampleType] : []);

export const CLASSIFICATION_VERSION = '2.0';

const LABEL_OVERRIDES = deepFreeze({
  pink_red: 'Pink/red',
  green_blue: 'Green/blue',
});

export function categoryLabel(category) {
  if (Object.hasOwn(LABEL_OVERRIDES, category)) return LABEL_OVERRIDES[category];
  const text = String(category).replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
