export const DEMO_USERS = [
  { name: 'Maya Chen', grants: [30, 10] },
  { name: 'Jordan Patel', grants: [25] },
  { name: 'Sam Rivera', grants: [20, 15] },
  { name: 'Priya Nair', grants: [40] },
  { name: 'Alex Novak', grants: [15], remove: 3 },
  { name: 'Lena Fischer', grants: [20] },
  { name: 'Omar Haddad', grants: [10], disabled: true },
  { name: 'Grace Kim', grants: [5] },
];

export const DESCRIPTIONS = {
  urine: {
    nearly_colorless: 'Almost clear liquid with only a faint tint.',
    pale_yellow: 'Light, pale yellow liquid.',
    straw_yellow: 'Straw-colored, light yellow liquid.',
    yellow: 'Clear medium yellow liquid.',
    dark_yellow: 'Deep yellow liquid, darker than typical.',
    amber: 'Amber, honey-like color.',
    orange: 'Distinctly orange liquid.',
    pink_red: 'Liquid with a pink to reddish tint.',
    brown: 'Brownish liquid, similar to tea.',
    green_blue: 'Unusual green-blue tint.',
    other: 'A color that does not match the listed categories.',
    inconclusive: 'The sample is not clearly visible in the photo.',
  },
  stool: {
    brown: 'Medium brown sample.',
    light_brown: 'Light brown sample.',
    dark_brown: 'Dark brown sample.',
    yellow: 'Yellowish sample.',
    green: 'Greenish sample.',
    red_or_reddish: 'Sample with visible red or reddish areas.',
    black_or_very_dark: 'Very dark, almost black sample.',
    pale_or_clay_colored: 'Pale, clay-colored sample.',
    orange: 'Orange-tinted sample.',
    other: 'A color that does not match the listed categories.',
    inconclusive: 'The sample is not clearly visible in the photo.',
  },
};

export const LIMITING_FACTORS = [
  'Warm indoor lighting may shift colors.',
  'Container reflections partly cover the sample.',
  'Image is slightly blurred.',
  'Shadow over part of the sample.',
];

export const REVIEW_NOTES_CORRECT = ['Matches what I see.', 'Agree.', 'Correct under daylight.', null, null];
export const REVIEW_NOTES_WRONG = [
  'Lighting made it look lighter.',
  'Closer to the neighbouring shade.',
  'Model read the container color.',
];


export const PROMPT_STEPS = {
  prompt_shared: [
    {
      add: 'If glare covers more than half of the sample, use image_quality "limited".',
      message: 'Clarify glare rule',
    },
    {
      add: 'Name every limiting factor you rely on; keep each under 120 characters.',
      message: 'Ask for named limiting factors',
    },
    {
      edit: [0, 'If glare covers more than a third of the sample, use image_quality "limited".'],
      message: 'Stricter glare threshold',
    },
    { add: 'Never guess a cause; describe only what is visible.', message: 'Reinforce no-cause rule' },
    {
      add: 'Treat a blurred photo as image_quality "limited", not "inconclusive", when the color is still readable.',
      message: 'Blur vs inconclusive',
    },
    { drop: 1, message: 'Remove limiting-factor length rule (schema handles it)' },
    {
      add: 'Use confidence "high" only when lighting is neutral and the sample fills a clear area.',
      message: 'Tighten high confidence',
    },
    {
      add: 'Experiment: answer inconclusive when the sample covers less than 10% of the photo.',
      message: 'Experiment: small-sample rule',
    },
    { restore: 7 },
    {
      add: 'Colored containers: judge the sample where it is thickest, away from the container wall.',
      message: 'Colored container guidance',
    },
    {
      edit: [1, 'Never guess a cause or condition; describe only the visible color.'],
      message: 'Reword no-cause rule',
    },
    {
      add: 'If two categories fit equally, choose the lighter one and lower confidence to "moderate".',
      message: 'Tie-break rule',
    },
    { add: 'Flash photos: mention the flash in limiting_factors.', message: 'Flash note' },
    { drop: 5, message: 'Drop tie-break rule after evaluation dip' },
    { add: 'Night-mode or filtered photos are image_quality "limited" at best.', message: 'Filtered photo rule' },
    {
      edit: [0, 'If glare covers more than a third of the sample, use image_quality "limited" and name the glare.'],
      message: 'Glare wording',
    },
    { restore: 15 },
    { add: 'Keep color_description to one plain sentence.', message: 'Shorter color descriptions' },
  ],
  prompt_urine: [
    {
      add: 'Judge the color at the center of the liquid, not at the edges of the container.',
      message: 'Read color at the center',
    },
    { add: 'Pale and straw yellow differ by saturation, not brightness.', message: 'Separate pale and straw yellow' },
    { add: 'Foam on the surface does not change clarity; judge below it.', message: 'Foam guidance' },
    {
      add: 'A reddish tint only under warm light is "limited" quality, not pink_red.',
      message: 'Warm light vs pink_red',
    },
    {
      edit: [1, 'Pale and straw yellow differ by saturation; straw has a visible warm tone.'],
      message: 'Clarify straw yellow',
    },
    { add: 'Dark yellow vs amber: amber has an orange-brown cast.', message: 'Dark yellow vs amber' },
    { add: 'Cloudy only when you cannot see through the liquid at all.', message: 'Define cloudy' },
    { drop: 2, message: 'Remove foam rule (rarely relevant)' },
    {
      add: 'Green-blue needs a clear tint across the sample, not just a reflection.',
      message: 'Green-blue needs clear tint',
    },
    {
      edit: [4, 'Cloudy only when you cannot see through the liquid; hazy when outlines are soft.'],
      message: 'Hazy vs cloudy',
    },
    { add: 'Brown urine: compare to weak tea; darker than amber with no orange.', message: 'Brown reference' },
    { restore: 9 },
    {
      add: 'Nearly colorless when the liquid looks like water against a white background.',
      message: 'Nearly colorless reference',
    },
    { add: 'Orange: clearly orange, not dark yellow under warm light.', message: 'Orange vs dark yellow' },
    {
      edit: [0, 'Judge the color at the center of the liquid against a white background where possible.'],
      message: 'Center + white background',
    },
    { add: 'If the cup is colored, mention it and lower confidence.', message: 'Colored cup rule' },
    { restore: 14 },
  ],
  prompt_stool: [
    { add: 'Ignore toilet paper and water tint when choosing the color.', message: 'Ignore paper and water tint' },
    { add: 'Light brown vs brown: light brown is close to tan.', message: 'Light brown reference' },
    { add: 'Very dark green counts as green, not black.', message: 'Dark green vs black' },
    {
      add: 'Use mixed_visible_colors only when two colors each cover a clear area.',
      message: 'Mixed colors threshold',
    },
    { add: 'Red streaks on paper do not count; judge the sample itself.', message: 'Ignore red on paper' },
    {
      edit: [1, 'Light brown is close to tan or caramel; brown is milk-chocolate.'],
      message: 'Brown shade references',
    },
    { add: 'Pale or clay colored: gray-beige with little brown.', message: 'Clay color reference' },
    { drop: 3, message: 'Drop mixed colors rule (caused overuse of other)' },
    {
      add: 'Partly obscured when water or paper covers more than half the sample.',
      message: 'Partly obscured threshold',
    },
    { add: 'Orange: bright orange, not light brown under warm light.', message: 'Orange vs light brown' },
    {
      edit: [0, 'Ignore toilet paper, water tint and bowl stains when choosing the color.'],
      message: 'Add bowl stains',
    },
    { restore: 8 },
    { add: 'Black or very dark: almost no brown visible even in highlights.', message: 'Black reference' },
    { add: 'Yellow stool: clearly yellow, not light brown.', message: 'Yellow reference' },
    {
      edit: [2, 'Very dark green counts as green; check highlights for a green cast.'],
      message: 'Green highlight check',
    },
    { add: 'Mention blue-tinted toilet water in limiting_factors.', message: 'Blue water note' },
    {
      add: 'Reddish areas inside the sample count; surface reflections do not.',
      message: 'Reddish inside vs reflection',
    },
    { restore: 16 },
    { add: 'Keep color_description to one plain sentence.', message: 'Shorter color descriptions' },
  ],
};


export const EXPLANATION_STEPS = [
  { note: 'Photos taken in daylight are easiest to compare.', message: 'Add daylight tip to the general note' },
  {
    item: ['urine', 'dark_yellow', 'Darker urine is common first thing in the morning.'],
    message: 'Morning note for dark yellow',
  },
  { item: ['stool', 'green', 'Leafy greens and some drinks can give a green tint.'], message: 'Diet note for green' },
  { note: 'Compare photos taken in the same place and light.', message: 'Same-place tip' },
  {
    item: ['urine', 'orange', 'Some vitamins and foods can make urine look orange.'],
    message: 'Vitamins note for orange',
  },
  { item: ['stool', 'black_or_very_dark', 'Iron supplements can darken stool.'], message: 'Iron note for dark stool' },
  { item: ['urine', 'pink_red', 'Beets and berries can tint urine pink or red.'], message: 'Beets note for pink/red' },
  { restore: 4 },
  { item: ['stool', 'yellow', 'A yellow tint can follow a high-fat meal.'], message: 'Yellow stool note' },
  { item: ['urine', 'pale_yellow', 'Pale yellow is the most common appearance.'], message: 'Pale yellow note' },
  { note: 'A single photo shows one moment; changes over days say more.', message: 'Trend over time tip' },
  {
    item: ['stool', 'pale_or_clay_colored', 'A single pale sample is less telling than a repeated one.'],
    message: 'Pale stool note',
  },
  {
    item: ['urine', 'green_blue', 'Some medicines and food dyes can give a green or blue tint.'],
    message: 'Dyes note for green-blue',
  },
  { restore: 11 },
  { item: ['stool', 'red_or_reddish', 'Red foods such as beets can tint stool.'], message: 'Red foods note' },
  { note: 'Lighting changes colors more than most people expect.', message: 'Lighting reminder' },
];

export const GENERIC_DESCRIPTION = 'A color the model described in its own words.';

export function describeColor(sampleType, category) {
  return DESCRIPTIONS[sampleType]?.[category] ?? GENERIC_DESCRIPTION;
}
