import { INCONCLUSIVE, categoriesFor } from './categories.js';


export function metricsFor(sampleType, rows, labels = categoriesFor(sampleType)) {
  if (labels.length === 0) throw new Error(`No labels for sample type: ${sampleType}`);
  const labeled = rows.filter((row) => row.reference_label !== null);
  const matrix = Object.fromEntries(
    labels.map((actual) => [actual, Object.fromEntries(labels.map((predicted) => [predicted, 0]))]),
  );

  let scored = 0;
  let correct = 0;
  for (const row of labeled) {
    if (!labels.includes(row.reference_label) || !labels.includes(row.classification)) continue;
    scored += 1;
    matrix[row.reference_label][row.classification] += 1;
    if (row.reference_label === row.classification) correct += 1;
  }

  const perClass = labels.map((label) => {
    const tp = matrix[label][label];
    const fp = labels.reduce((sum, actual) => sum + (actual === label ? 0 : matrix[actual][label]), 0);
    const fn = labels.reduce((sum, predicted) => sum + (predicted === label ? 0 : matrix[label][predicted]), 0);
    const precision = tp + fp ? tp / (tp + fp) : null;
    const recall = tp + fn ? tp / (tp + fn) : null;
    const f1 =
      precision !== null && recall !== null && precision + recall > 0
        ? (2 * precision * recall) / (precision + recall)
        : null;
    return { label, support: tp + fn, precision, recall, f1 };
  });
  const macroValues = perClass.map((classMetrics) => classMetrics.f1).filter((f1) => f1 !== null);
  const inconclusiveRate = rows.length
    ? rows.filter((row) => row.classification === INCONCLUSIVE).length / rows.length
    : null;
  return {
    sample_type: sampleType,
    total_predictions: rows.length,
    reference_labeled_count: labeled.length,
    accuracy: scored ? correct / scored : null,
    inconclusive_rate: inconclusiveRate,
    coverage: inconclusiveRate === null ? null : 1 - inconclusiveRate,
    macro_f1_over_classes_with_defined_f1: macroValues.length
      ? macroValues.reduce((sum, f1) => sum + f1, 0) / macroValues.length
      : null,
    per_class: perClass,
    confusion_matrix: matrix,
    note: labeled.length
      ? 'Metrics use records with human reference labels.'
      : 'No human reference labels are available; supervised accuracy metrics are unavailable.',
  };
}
