export const SWATCH_OTHER = '#9CA3AF';

export const SWATCHES = Object.freeze({
  urine: Object.freeze({
    nearly_colorless: '#F6F3E3',
    pale_yellow: '#F7EBA6',
    straw_yellow: '#EFD45A',
    yellow: '#E8B625',
    dark_yellow: '#C68A1C',
    amber: '#A65C12',
    orange: '#D67920',
    pink_red: '#C87582',
    brown: '#75442B',
    green_blue: '#6D9881',
    other: SWATCH_OTHER,
    inconclusive: '#E5E7EB',
  }),
  stool: Object.freeze({
    brown: '#75442B',
    light_brown: '#B58B61',
    dark_brown: '#5B3928',
    yellow: '#E8B625',
    green: '#65966B',
    red_or_reddish: '#B94B48',
    black_or_very_dark: '#302D2C',
    pale_or_clay_colored: '#D8C6A1',
    orange: '#D67920',
    other: SWATCH_OTHER,
    inconclusive: '#E5E7EB',
  }),
});

export const SWATCH_CAPTION = 'The swatch is a key for the category, not a color measured from your image.';

export function swatchClass(sampleType, category) {
  return SWATCHES[sampleType]?.[category] ? `swatch-${sampleType}-${category}` : 'swatch-other';
}

export const swatchRules = Object.freeze({
  '.swatch-other': { backgroundColor: SWATCH_OTHER },
  ...Object.fromEntries(
    Object.entries(SWATCHES).flatMap(([sampleType, colours]) =>
      Object.entries(colours).map(([category, hex]) => [`.swatch-${sampleType}-${category}`, { backgroundColor: hex }]),
    ),
  ),
});
