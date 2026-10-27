import { FIXED_DISCLAIMER } from './explanations.js';
import { swatchClass } from './swatches.js';
import { toReferenceChart } from './reference-chart.js';
import { CLARITY_TITLES, categoryLabel } from './categories.js';
import { urgencyDisplay } from './health-tips.js';

export const LEGACY_DEFAULT_NOTE =
  "A photograph cannot determine the cause of a sample's appearance. Lighting, camera settings, containers, diet, medications, and other factors may affect what is visible. These notes are general education, not a diagnosis.";

export function visibleGeneralNote(note) {
  const text = String(note ?? '').trim();
  return text === LEGACY_DEFAULT_NOTE ? '' : text;
}

function resultTiles(row) {
  return [
    { field: 'confidence', title: 'Visual confidence', value: row.confidence },
    { field: 'image_quality', title: 'Image quality', value: row.image_quality },
    { field: 'color_intensity', title: 'Apparent color intensity', value: row.color_intensity },
    { field: 'clarity', title: CLARITY_TITLES[row.sample_type], value: row.clarity, titleField: 'clarity_title' },
  ];
}


export function toResultView(row) {
  const explanations = row.possible_explanations ?? {};
  return {
    id: row.id,
    sample_type: row.sample_type,
    classification: row.classification,
    label: categoryLabel(row.classification),
    swatch_class: swatchClass(row.sample_type, row.classification),
    confidence: row.confidence,
    color_description: row.color_description,
    color_intensity: row.color_intensity,
    clarity: row.clarity,
    image_quality: row.image_quality,
    tiles: resultTiles(row),
    limiting_factors: row.limiting_factors ?? [],
    explanations: {
      items: explanations.items ?? [],
      general_note: visibleGeneralNote(explanations.general_note),
      disclaimer: FIXED_DISCLAIMER,
    },
    chart: toReferenceChart(row),
    health: row.health_tips ? { ...row.health_tips, ...urgencyDisplay(row.health_tips.urgency) } : null,
    model_name: row.model_name,
    refs: { shared: row.shared_ref, sample: row.sample_ref, explanations: row.explanations_ref },
    created_at: row.created_at,
  };
}
