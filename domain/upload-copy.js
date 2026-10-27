import { IMAGE_TYPES, IMAGE_TYPES_TEXT, UNSUPPORTED_MESSAGE } from '../lib/image-types.js';

export { IMAGE_TYPES, IMAGE_TYPES_TEXT, UNSUPPORTED_MESSAGE };

export const tooLargeMessage = (maxMb) => `That photo is larger than ${maxMb} MB.`;

export const NO_PHOTO_MESSAGE = 'Choose a photo to analyze.';

export const NO_PHOTO_HINT = 'Choose a photo first.';

export const ANALYZING_LABEL = 'Analyzing…';
