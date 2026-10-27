import { deepFreeze } from '../lib/deep-freeze.js';

export const DEFAULT_EXPLANATIONS = deepFreeze({
  urine: {
    nearly_colorless: [
      'Very pale urine can occur for many ordinary reasons, including recent fluid intake; an image cannot establish hydration or health status.',
    ],
    pale_yellow: [
      'Pale yellow is a common visible urine appearance. Image lighting and camera white balance can change how pale it looks.',
    ],
    straw_yellow: [
      'Straw-like yellow is a common visual description. An image cannot measure urine concentration or hydration.',
    ],
    yellow: ['Yellow is a common visible urine color. The image alone does not establish why it has this appearance.'],
    dark_yellow: [
      'Darker yellow can be affected by concentration and other factors, but an image cannot determine hydration or identify a cause.',
    ],
    amber: [
      'Amber appearance can be influenced by concentration, diet, medicines, lighting, and other factors; the image cannot distinguish among causes.',
    ],
    orange: [
      'Orange appearance can have several possible influences, including foods, medicines, and lighting. An image cannot identify the cause.',
    ],
    pink_red: [
      'Pink or red appearance can have multiple explanations, including foods, medicines, or blood. An image cannot distinguish these; if this is new, persistent, unexplained, or accompanied by symptoms, seek advice from a healthcare professional.',
    ],
    brown: [
      'Brown appearance can have multiple explanations and may also be affected by lighting or the container. An image cannot establish a medical cause; new or persistent unexplained changes warrant professional advice.',
    ],
    green_blue: [
      'Greenish or bluish appearance can have multiple influences, including dyes, medicines, lighting, or image processing. An image cannot determine the cause.',
    ],
    other: [
      'The visible appearance does not fit the available categories. Consider image conditions and do not infer a cause from the image.',
    ],
    inconclusive: [
      'The image does not support a reliable color classification. A clearer image under neutral lighting may improve visual assessment, but cannot establish a medical cause.',
    ],
  },
  stool: {
    brown: [
      'Brown is a common visible stool color. An image cannot establish digestive health or the cause of an appearance.',
    ],
    light_brown: [
      'Light brown appearance can vary for many reasons and can be affected by lighting and camera processing. An image cannot determine a cause.',
    ],
    dark_brown: [
      'Dark brown appearance can vary and may be affected by lighting or shadows. Do not equate dark brown with black based on an uncertain image.',
    ],
    yellow: [
      'Yellow appearance can have multiple explanations. An image alone cannot determine diet-related or medical causes.',
    ],
    green: [
      'Green appearance can have multiple influences, including foods, transit time, lighting, and camera processing. An image cannot identify the cause.',
    ],
    red_or_reddish: [
      'Red or reddish appearance can have multiple explanations, including foods or blood. An image cannot distinguish these; unexplained red appearance, especially if recurrent or accompanied by symptoms, warrants advice from a healthcare professional.',
    ],
    black_or_very_dark: [
      'Very dark stool can be affected by lighting, but black, tarry-looking stool can sometimes be associated with bleeding. An image cannot establish the cause; seek prompt medical advice for black/tarry stool, especially with weakness, dizziness, pain, or other symptoms.',
    ],
    pale_or_clay_colored: [
      'Unusually pale or clay-colored stool can have several explanations. An image cannot determine the cause; if it persists or occurs with jaundice, dark urine, or other symptoms, seek medical advice.',
    ],
    orange: [
      'Orange appearance can have multiple influences, including foods, lighting, and camera processing. An image cannot determine the cause.',
    ],
    other: ['The visible appearance does not fit the available categories. Do not infer a cause from the image.'],
    inconclusive: [
      'The image does not support a reliable color classification. A clearer image may help visual review but cannot establish a medical cause.',
    ],
  },
  general_note: '',
});
