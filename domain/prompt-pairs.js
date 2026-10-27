export const PROMPT_PAIR_SEPARATOR = '|';

export const promptPairLabel = (pair) => pair.split(PROMPT_PAIR_SEPARATOR).join(' + ');
