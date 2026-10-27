import { COLOR_INTENSITIES, assertSampleType } from './categories.js';

export function buildInstructions({ shared, sample, sampleType }) {
  assertSampleType(sampleType);
  return `${shared}\n${sample}\nThe requested sample type is "${sampleType}". Do not switch modes.
Color intensity options: ${COLOR_INTENSITIES.join(', ')}.`;
}

export const userMessage = (sampleType) =>
  `Classify the apparent visible color of the ${sampleType} sample in this image.`;
