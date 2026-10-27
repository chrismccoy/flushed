import { categoriesFor, categoryLabel, OTHER, INCONCLUSIVE } from './categories.js';
import { swatchClass } from './swatches.js';

const NOT_A_COLOR = new Set([OTHER, INCONCLUSIVE]);

export const NO_SELECTION_TEXT = 'No reliable color selected';


function hasReliableColor(result) {
  return (
    !NOT_A_COLOR.has(result.classification) && result.sample_detected !== false && result.image_quality !== INCONCLUSIVE
  );
}

export function toReferenceChart(result) {
  const categories = categoriesFor(result.sample_type);
  const reliable = hasReliableColor(result);
  const items = categories
    .filter((category) => !NOT_A_COLOR.has(category))
    .map((category) => ({
      category,
      label: categoryLabel(category),
      swatchClass: swatchClass(result.sample_type, category),
      selected: reliable && category === result.classification,
    }));
  const selectedLabel = items.find((item) => item.selected)?.label ?? null;
  return {
    items,
    selectedLabel,
    status: selectedLabel ? `Selected: ${selectedLabel}` : NO_SELECTION_TEXT,
  };
}
