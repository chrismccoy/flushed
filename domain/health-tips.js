import { deepFreeze } from '../lib/deep-freeze.js';

export const HEALTH_TIPS_VERSION = 'health_tips_v1';

const SOURCES = deepFreeze({
  urineMayo: {
    label: 'Mayo Clinic: Urine color',
    url: 'https://www.mayoclinic.org/diseases-conditions/urine-color/symptoms-causes/syc-20367333',
  },
  urineMedline: { label: 'MedlinePlus: Abnormal urine color', url: 'https://medlineplus.gov/ency/article/003139.htm' },
  stoolMayo: {
    label: 'Mayo Clinic: Stool color',
    url: 'https://www.mayoclinic.org/diseases-conditions/diarrhea/expert-answers/stool-color/faq-20058080',
  },
  blackStool: { label: 'MedlinePlus: Black or tarry stools', url: 'https://medlineplus.gov/ency/article/003130.htm' },
  rectalBleeding: { label: 'MedlinePlus: Rectal bleeding', url: 'https://medlineplus.gov/ency/article/007741.htm' },
});

const URINE = deepFreeze({
  nearly_colorless: {
    urgency: 'routine',
    title: 'General wellness tip',
    tips: [
      'Very pale urine can occur after drinking fluids; color alone cannot measure hydration or health.',
      'Drink according to thirst and your usual needs. Do not force extra fluids, and follow any fluid limits given by your clinician.',
    ],
    seekCare:
      'Ask a clinician if unusually frequent, nearly colorless urine persists or comes with excessive thirst or other new symptoms.',
    sources: [SOURCES.urineMayo],
  },
  pale_yellow: {
    urgency: 'routine',
    title: 'General wellness tip',
    tips: [
      'Pale yellow is a common urine appearance, but color varies with fluid intake and lighting.',
      'Continue your usual fluid routine; an image is not a hydration test.',
    ],
    seekCare:
      'No action is usually needed for color alone if it is typical for you and you feel well. Seek advice for persistent unexplained changes or other symptoms.',
    sources: [SOURCES.urineMayo],
  },
  straw_yellow: {
    urgency: 'routine',
    title: 'General wellness tip',
    tips: [
      'Straw-yellow is a common urine appearance.',
      'Use how you feel and your normal routine rather than this image alone to judge fluid needs.',
    ],
    seekCare:
      'Seek advice if the color change is persistent, unexplained, or accompanied by pain, fever, or urinary symptoms.',
    sources: [SOURCES.urineMayo],
  },
  yellow: {
    urgency: 'routine',
    title: 'General wellness tip',
    tips: [
      'Yellow is a common urine color and can vary throughout the day.',
      'Maintain your usual fluid intake; do not use a single image as a medical measurement.',
    ],
    seekCare:
      'Ask a clinician about persistent unexplained changes or symptoms such as painful urination, fever, or back/side pain.',
    sources: [SOURCES.urineMayo],
  },
  dark_yellow: {
    urgency: 'routine',
    title: 'What you can do',
    tips: [
      'Darker yellow can occur when urine is more concentrated, but foods, vitamins, medicines, and lighting can also affect appearance.',
      'If you may simply have had less to drink and you have no clinician-imposed fluid restriction, drink fluids normally and observe whether the color returns to usual.',
    ],
    seekCare:
      'Get medical advice if the change persists, you feel unwell, or you have reduced urination, dizziness, fever, or pain. Do not assume an image proves dehydration.',
    sources: [SOURCES.urineMayo, SOURCES.urineMedline],
  },
  amber: {
    urgency: 'routine',
    title: 'What you can do',
    tips: [
      'Amber urine may be influenced by fluid intake, foods, vitamins, medicines, and lighting; an image cannot identify the cause.',
      'If you may have had less to drink and you have no fluid restriction, return to your usual fluid intake rather than forcing large amounts.',
    ],
    seekCare:
      'Seek prompt medical advice if amber/dark urine persists or occurs with pale stool, yellow skin or eyes, or feeling unwell.',
    sources: [SOURCES.urineMayo, SOURCES.urineMedline],
  },
  orange: {
    urgency: 'soon',
    title: 'Monitor and consider medical advice',
    tips: [
      'Orange urine can be related to foods, vitamins, or medicines, but appearance alone cannot establish the cause.',
      'Review whether there has been a recent food, supplement, or medication change; do not stop prescribed medicine without professional advice.',
    ],
    seekCare:
      'Contact a healthcare professional if orange urine is unexplained or persists. Seek prompt assessment if it occurs with pale stools or yellow skin/eyes.',
    sources: [SOURCES.urineMayo, SOURCES.urineMedline],
  },
  pink_red: {
    urgency: 'urgent',
    title: 'Do not dismiss unexplained red or pink urine',
    tips: [
      'Some foods and medicines can change urine color, but an image cannot tell whether blood is present.',
      'If this color is not clearly explained by a known food or medicine, arrange prompt medical assessment. Do not rely on the image to rule out blood.',
    ],
    seekCare:
      'Contact a healthcare professional promptly for visible blood or unexplained pink/red urine, even if it happens once. Seek emergency care for heavy bleeding, clots with inability to urinate, fainting, or severe pain.',
    sources: [SOURCES.urineMayo, SOURCES.urineMedline],
  },
  brown: {
    urgency: 'urgent',
    title: 'Dark brown urine needs attention if unexplained',
    tips: [
      'Dark brown or tea/cola-colored urine can have several causes and cannot be safely explained by an image.',
      'Do not assume this is simply dehydration, especially if the urine is clearly brown or the change is new.',
    ],
    seekCare:
      'Seek prompt same-day medical advice for new, unexplained dark-brown urine. Seek emergency care if accompanied by severe muscle pain/weakness, very low urine output, fainting, or severe illness.',
    sources: [SOURCES.urineMayo, SOURCES.urineMedline],
  },
  green_blue: {
    urgency: 'soon',
    title: 'Check for possible non-medical influences',
    tips: [
      'Food dyes, medicines, and some medical dyes can affect urine color; lighting and image processing can also mislead.',
      'Consider recent foods or medicines, but do not stop a prescribed medication on your own.',
    ],
    seekCare:
      'Contact a healthcare professional if the color is unexplained, persists, or comes with fever, pain, or urinary symptoms.',
    sources: [SOURCES.urineMayo, SOURCES.urineMedline],
  },
  other: {
    urgency: 'not_applicable',
    title: 'Unable to give category-specific guidance',
    tips: [
      'This appearance does not match a defined color category. Image color can be affected by lighting, container tint, and camera settings.',
    ],
    seekCare:
      'If the change is new, persistent, unexplained, or accompanied by symptoms, ask a healthcare professional.',
    sources: [SOURCES.urineMayo],
  },
  inconclusive: {
    urgency: 'not_applicable',
    title: 'Image is not reliable enough for color guidance',
    tips: [
      'No health conclusion should be drawn from this image. If you want a visual recheck, take a new image in neutral daylight without filters or colored containers.',
    ],
    seekCare:
      'Base care decisions on symptoms and professional advice, not an inconclusive image. Seek urgent care for severe symptoms regardless of the image.',
    sources: [SOURCES.urineMayo],
  },
});

const STOOL = deepFreeze({
  brown: {
    urgency: 'routine',
    title: 'General wellness tip',
    tips: [
      'Brown is a common stool color; food and bile contribute to normal color variation.',
      'Continue your usual balanced diet and routine. Color alone does not assess overall digestive health.',
    ],
    seekCare:
      'Seek advice for persistent changes in bowel habits, ongoing pain, unexplained weight loss, or other concerning symptoms.',
    sources: [SOURCES.stoolMayo],
  },
  light_brown: {
    urgency: 'routine',
    title: 'Monitor changes',
    tips: [
      'Light-brown stool can fall within normal variation; image lighting can make stool appear lighter than it is.',
      'Compare with your usual appearance rather than relying on a single image.',
    ],
    seekCare:
      'Seek medical advice if stools become persistently very pale/clay-colored, or if the change occurs with dark urine or yellow skin/eyes.',
    sources: [SOURCES.stoolMayo],
  },
  dark_brown: {
    urgency: 'routine',
    title: 'Monitor changes',
    tips: [
      'Dark brown is not the same as black, tarry stool; shadows and camera exposure can make colors difficult to distinguish.',
      'If you are unsure whether it is brown or black/tarry, do not rely on this image to decide.',
    ],
    seekCare:
      'Seek urgent medical advice for black, tarry, sticky stool or if you notice blood. Seek emergency care if this occurs with dizziness, fainting, weakness, vomiting blood, or severe pain.',
    sources: [SOURCES.stoolMayo, SOURCES.blackStool],
  },
  yellow: {
    urgency: 'routine',
    title: 'Monitor accompanying changes',
    tips: [
      'Stool color can be affected by food and digestion. An image cannot identify a dietary or medical cause.',
      'Notice whether the change is brief or persistent and whether there are other symptoms.',
    ],
    seekCare:
      'Contact a healthcare professional if yellow stool persists, is greasy/foul-smelling, or occurs with diarrhea, weight loss, or other symptoms.',
    sources: [SOURCES.stoolMayo],
  },
  green: {
    urgency: 'routine',
    title: 'General wellness tip',
    tips: [
      'Green stool can occur after green foods or food coloring; faster intestinal transit can also affect color.',
      'If you otherwise feel well and it is a brief change, observe whether it returns to your usual color.',
    ],
    seekCare:
      'Seek advice if the change persists or comes with ongoing diarrhea, fever, abdominal pain, dehydration symptoms, or feeling very unwell.',
    sources: [SOURCES.stoolMayo],
  },
  red_or_reddish: {
    urgency: 'urgent',
    title: 'Do not dismiss unexplained red stool',
    tips: [
      'Red foods and dyes can change stool color, but an image cannot distinguish food pigment from blood.',
      'Do not assume red stool is harmless based on the image, even if there is a possible food explanation.',
    ],
    seekCare:
      'Seek urgent medical advice for unexplained red stool or visible blood. Seek emergency care for heavy bleeding, black/tarry stool, fainting/dizziness, severe abdominal pain, or vomiting blood.',
    sources: [SOURCES.stoolMayo, SOURCES.rectalBleeding],
  },
  black_or_very_dark: {
    urgency: 'urgent',
    title: 'Black or tarry stool needs prompt attention',
    tips: [
      'Iron, bismuth-containing medicines, and some foods can darken stool, but black, tarry or sticky stool can indicate bleeding.',
      'Do not use an image to rule out bleeding or delay care while trying to identify a food cause.',
    ],
    seekCare:
      'Seek urgent medical assessment now for black/tarry stool, particularly if new or unexplained. Call emergency services for dizziness, fainting, marked weakness, vomiting blood, or severe pain.',
    sources: [SOURCES.stoolMayo, SOURCES.blackStool],
  },
  pale_or_clay_colored: {
    urgency: 'soon',
    title: 'Persistent pale stool should be assessed',
    tips: [
      'Very pale, gray, or clay-colored stool can have several explanations; an image cannot determine the cause.',
      'Notice whether it recurs and whether urine is unusually dark or skin/eyes look yellow.',
    ],
    seekCare:
      'Contact a healthcare professional promptly if pale/clay-colored stool persists. Seek urgent assessment if accompanied by yellow skin/eyes, dark urine, fever, or abdominal pain.',
    sources: [SOURCES.stoolMayo],
  },
  orange: {
    urgency: 'routine',
    title: 'Monitor changes',
    tips: [
      'Orange stool can be influenced by food pigments and other factors; an image cannot establish the cause.',
      'Consider recent dietary changes, but do not infer a medical condition from color alone.',
    ],
    seekCare:
      'Ask a healthcare professional if the change persists or occurs with pale stool, dark urine, yellow skin/eyes, pain, or other symptoms.',
    sources: [SOURCES.stoolMayo],
  },
  other: {
    urgency: 'not_applicable',
    title: 'Unable to give category-specific guidance',
    tips: [
      'This appearance does not fit the defined categories. Lighting, shadows, and camera processing can alter the apparent color.',
    ],
    seekCare:
      'Seek advice for persistent unexplained changes or symptoms such as pain, fever, blood, or unexplained weight loss.',
    sources: [SOURCES.stoolMayo],
  },
  inconclusive: {
    urgency: 'not_applicable',
    title: 'Image is not reliable enough for color guidance',
    tips: [
      'No health conclusion should be drawn from this image. A clearer image may help visual review but cannot diagnose a cause.',
    ],
    seekCare:
      'Base decisions on symptoms and professional advice, not an inconclusive image. Seek urgent care for severe symptoms regardless of the image.',
    sources: [SOURCES.stoolMayo],
  },
});

const BANKS = deepFreeze({ urine: URINE, stool: STOOL });


export function getHealthTips(sampleType, classification) {
  const bank = Object.hasOwn(BANKS, sampleType) ? BANKS[sampleType] : null;
  if (!bank) throw new Error('Unsupported sample type for health tips.');
  if (!Object.hasOwn(bank, classification)) throw new Error('Unknown category for health tips.');
  const entry = bank[classification];
  return {
    version: HEALTH_TIPS_VERSION,
    urgency: entry.urgency,
    title: entry.title,
    tips: [...entry.tips],
    when_to_seek_care: entry.seekCare,
    sources: entry.sources.map((source) => ({ ...source })),
  };
}

const URGENCY_DISPLAY = deepFreeze({
  routine: { pill: { text: 'General guidance', cls: 'urgency-pill-routine' }, careClass: 'notice-ok' },
  soon: { pill: { text: 'Follow up if persistent', cls: 'urgency-pill-soon' }, careClass: 'notice-warn' },
  urgent: {
    pill: { text: 'Prompt medical attention may be needed', cls: 'urgency-pill-urgent' },
    careClass: 'notice-error',
  },
});

export function urgencyDisplay(urgency) {
  const display = Object.hasOwn(URGENCY_DISPLAY, urgency) ? URGENCY_DISPLAY[urgency] : null;
  return display
    ? { pill: { ...display.pill }, careClass: display.careClass }
    : { pill: null, careClass: 'notice-neutral' };
}
