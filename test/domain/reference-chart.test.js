import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toReferenceChart, NO_SELECTION_TEXT } from '../../domain/reference-chart.js';
import { categoryLabel } from '../../domain/categories.js';
import { CATEGORIES } from '../../domain/categories.js';
import { toResultView } from '../../domain/result-view.js';

const result = (over = {}) => ({
  sample_type: 'urine',
  classification: 'amber',
  sample_detected: true,
  image_quality: 'good',
  ...over,
});

test('urine has 10 tiles and stool 9, in CATEGORIES order, without other or inconclusive', () => {
  const urine = toReferenceChart(result());
  assert.equal(urine.items.length, 10);
  assert.deepEqual(
    urine.items.map((i) => i.category),
    [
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
    ],
  );
  const stool = toReferenceChart(result({ sample_type: 'stool', classification: 'brown' }));
  assert.equal(stool.items.length, 9);
  assert.deepEqual(
    stool.items.map((i) => i.category),
    CATEGORIES.stool.filter((c) => c !== 'other' && c !== 'inconclusive'),
  );
  for (const chart of [urine, stool]) {
    assert.ok(!chart.items.some((i) => i.category === 'other' || i.category === 'inconclusive'));
  }
});

test('each tile carries the existing swatch class of its sample type', () => {
  const urine = toReferenceChart(result());
  assert.equal(urine.items[0].swatchClass, 'swatch-urine-nearly_colorless');
  const stool = toReferenceChart(result({ sample_type: 'stool', classification: 'green' }));
  for (const item of stool.items) assert.equal(item.swatchClass, `swatch-stool-${item.category}`);
});

test('a normal result selects exactly its category', () => {
  const chart = toReferenceChart(result());
  const selected = chart.items.filter((i) => i.selected);
  assert.equal(selected.length, 1);
  assert.equal(selected[0].category, 'amber');
  assert.equal(chart.selectedLabel, 'Amber');
  assert.equal(chart.status, 'Selected: Amber');

  const limited = toReferenceChart(
    result({ sample_type: 'stool', classification: 'black_or_very_dark', image_quality: 'limited' }),
  );
  assert.equal(limited.selectedLabel, 'Black or very dark');
  assert.equal(limited.items.filter((i) => i.selected).length, 1);
});

test('nothing is selected for inconclusive, other, no sample, or inconclusive image quality', () => {
  const cases = [
    result({ classification: 'inconclusive' }),
    result({ classification: 'other' }),
    result({ sample_type: 'stool', classification: 'other' }),
    result({ sample_detected: false }),
    result({ image_quality: 'inconclusive' }),
  ];
  for (const r of cases) {
    const chart = toReferenceChart(r);
    assert.equal(chart.items.filter((i) => i.selected).length, 0, JSON.stringify(r));
    assert.equal(chart.selectedLabel, null);
    assert.equal(chart.status, NO_SELECTION_TEXT);
    assert.equal(chart.items.length, r.sample_type === 'stool' ? 9 : 10);
  }
  assert.equal(NO_SELECTION_TEXT, 'No reliable color selected');
});

test('an unknown sample type gives an empty chart', () => {
  const chart = toReferenceChart(result({ sample_type: 'blood' }));
  assert.deepEqual(chart.items, []);
  assert.equal(chart.selectedLabel, null);
});

test('labels are sentence case with spaces; pink_red and green_blue use a slash', () => {
  assert.equal(categoryLabel('pale_yellow'), 'Pale yellow');
  assert.equal(categoryLabel('nearly_colorless'), 'Nearly colorless');
  assert.equal(categoryLabel('pink_red'), 'Pink/red');
  assert.equal(categoryLabel('green_blue'), 'Green/blue');
  assert.equal(categoryLabel('pale_or_clay_colored'), 'Pale or clay colored');
  assert.equal(categoryLabel('amber'), 'Amber');
  const labels = toReferenceChart(result()).items.map((i) => i.label);
  assert.equal(labels[7], 'Pink/red');
});

test('the input is not changed and repeat calls give equal charts', () => {
  const r = result();
  const copy = structuredClone(r);
  assert.deepEqual(toReferenceChart(r), toReferenceChart(r));
  assert.deepEqual(r, copy);
});

test('toResultView adds the chart for the stored row', () => {
  const view = toResultView({
    id: 1,
    sample_type: 'urine',
    classification: 'pale_yellow',
    sample_detected: true,
    image_quality: 'good',
    possible_explanations: { items: [] },
  });
  assert.equal(view.chart.items.length, 10);
  assert.equal(view.chart.selectedLabel, 'Pale yellow');
  assert.equal(view.chart.items.find((i) => i.selected).category, 'pale_yellow');
  const none = toResultView({
    id: 2,
    sample_type: 'stool',
    classification: 'inconclusive',
    sample_detected: false,
    image_quality: 'inconclusive',
  });
  assert.equal(none.chart.selectedLabel, null);
  assert.equal(none.chart.items.length, 9);
});
