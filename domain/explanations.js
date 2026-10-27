import { SAMPLE_TYPES, CATEGORIES } from './categories.js';

export const FIXED_DISCLAIMER =
  "An image cannot determine the cause of a sample's appearance. Lighting, camera settings, containers, and other factors can change what is visible. This is general information, not a diagnosis. If you are concerned about a change, seek advice from a healthcare professional.";



export function pickExplanations(body, sampleType, classification) {
  return {
    source: 'static_general_education',
    items: body?.[sampleType]?.[classification] ?? [],
    general_note: body?.general_note ?? '',
    disclaimer: FIXED_DISCLAIMER,
  };
}

export function validateExplanationsBody(body) {
  const errors = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, errors: ['Body must be an object.'] };
  }
  for (const type of SAMPLE_TYPES) {
    const group = body[type];
    if (!group || typeof group !== 'object' || Array.isArray(group)) {
      errors.push(`${type} must be an object.`);
      continue;
    }
    for (const category of CATEGORIES[type]) {
      const items = group[category];
      const path = `${type}.${category}`;
      if (items === undefined) {
        errors.push(`${path} is missing.`);
      } else if (
        !Array.isArray(items) ||
        items.length === 0 ||
        items.some((item) => typeof item !== 'string' || item.trim() === '')
      ) {
        errors.push(`${path} must be a non-empty array of non-empty strings.`);
      }
    }
    for (const key of Object.keys(group)) {
      if (!CATEGORIES[type].includes(key)) errors.push(`${type}.${key} is not a known category.`);
    }
  }
  if (typeof body.general_note !== 'string') errors.push('general_note must be a string.');
  for (const key of Object.keys(body)) {
    if (!SAMPLE_TYPES.includes(key) && key !== 'general_note') errors.push(`${key} is not a known key.`);
  }
  return errors.length ? { ok: false, errors } : { ok: true };
}

export const nonBlankLines = (text) =>
  String(text ?? '')
    .split(/\r\n?|\n/)
    .map((line) => line.trim())
    .filter(Boolean);

export function explanationsToFields(body) {
  const fields = { general_note: body.general_note ?? '' };
  for (const type of SAMPLE_TYPES) {
    for (const category of CATEGORIES[type]) fields[`${type}__${category}`] = (body[type]?.[category] ?? []).join('\n');
  }
  return fields;
}

export function explanationsFromFields(form) {
  const fields = { general_note: String(form?.general_note ?? '') };
  const body = {};
  for (const type of SAMPLE_TYPES) {
    body[type] = {};
    for (const category of CATEGORIES[type]) {
      const raw = String(form?.[`${type}__${category}`] ?? '');
      fields[`${type}__${category}`] = raw;
      body[type][category] = nonBlankLines(raw);
    }
  }
  body.general_note = fields.general_note;
  return { body, fields };
}
