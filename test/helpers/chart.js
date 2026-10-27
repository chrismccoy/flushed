import assert from 'node:assert/strict';
import { CATEGORIES } from '../../domain/categories.js';

function parseTiles(html) {
  const tiles = [];
  const tilePattern = /<li class="([^"]*)" data-chart-tile data-category="([^"]*)"([^>]*)>([\s\S]*?)<\/li>/g;
  for (const [, classAttr, category, rest, body] of html.matchAll(tilePattern)) {
    tiles.push({
      category,
      classes: classAttr.split(/\s+/),
      selected: /\sdata-selected="true"/.test(rest),
      ariaLabel: /aria-label="([^"]*)"/.exec(rest)?.[1] ?? '',
      body,
    });
  }
  return tiles;
}

export function assertChart(html, { sampleType, tiles, selected }) {
  assert.match(html, /Reference color chart/);
  assert.match(html, /The selected category is outlined and marked with a check\./);
  assert.match(html, /Colors are illustrative reference swatches, not calibrated medical standards\./);
  assert.equal((html.match(/data-chart-tile/g) ?? []).length, tiles, 'tile count');

  const parsed = parseTiles(html);
  const order = CATEGORIES[sampleType].filter((c) => c !== 'other' && c !== 'inconclusive');
  assert.deepEqual(
    parsed.map((t) => t.category),
    order,
    'tile order',
  );
  for (const tile of parsed) {
    assert.match(
      tile.body,
      new RegExp(`class="chart-swatch swatch-${sampleType}-${tile.category}"`),
      `swatch class of ${tile.category}`,
    );
  }

  const marked = parsed.filter((t) => t.selected);
  const aria = html.match(/aria-label="[^"]*, predicted category"/g) ?? [];
  if (selected === null) {
    assert.equal(marked.length, 0, 'no selected tile');
    assert.equal(aria.length, 0, 'no predicted-category label');
    assert.ok(
      parsed.every((t) => !t.classes.includes('chart-tile-selected') && !t.body.includes('✓')),
      'no outline or check',
    );
    assert.match(html, /No reliable color selected/);
  } else {
    assert.equal(marked.length, 1, 'one selected tile');
    assert.deepEqual(aria, [`aria-label="${selected}, predicted category"`]);
    const [tile] = marked;
    assert.equal(tile.ariaLabel, `${selected}, predicted category`);
    assert.ok(tile.classes.includes('chart-tile-selected'), 'selected tile is outlined');
    assert.ok(tile.body.includes('✓'), 'selected tile has a check');
    assert.equal(
      parsed.filter((t) => t.classes.includes('chart-tile-selected') || t.body.includes('✓')).length,
      1,
      'only one outlined tile',
    );
    assert.ok(html.includes(`Selected: ${selected}`), 'status line');
  }
}
