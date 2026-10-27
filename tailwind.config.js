import plugin from 'tailwindcss/plugin.js';
import { swatchRules } from './domain/swatches.js';
import { BRAND_PALETTE } from './config/brand.js';

export default {
  content: ['./views/**/*.ejs', './public/js/**/*.js'],
  safelist: Object.keys(swatchRules).map((selector) => selector.slice(1)),
  theme: {
    extend: {
      screens: { '3xl': '1600px' },
      fontSize: { meta: '11.5px', ui: '13px' },
      spacing: { 4.5: '18px' },
      colors: {
        brand: BRAND_PALETTE,
      },
    },
  },
  plugins: [plugin(({ addUtilities }) => addUtilities(swatchRules))],
};
