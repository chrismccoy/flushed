export const OPENAI_MODELS = Object.freeze(['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6.2-astra']);

export const DEFAULT_MODEL = 'gpt-6-luna';

export const RENAMED_MODELS = Object.freeze({
  'gpt-6.1-sol': 'gpt-6.2-sol',
  'gpt-6-astra': 'gpt-6.2-astra',
});

export function currentModel(name) {
  return typeof name === 'string' && Object.hasOwn(RENAMED_MODELS, name) ? RENAMED_MODELS[name] : name;
}

const EFFORTS_WITH_NONE = Object.freeze(['none', 'low', 'medium', 'high', 'xhigh', 'max']);
const EFFORTS_FROM_LOW = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max']);

export const REASONING_EFFORTS = Object.freeze({
  'gpt-6-luna': EFFORTS_WITH_NONE,
  'gpt-6.1-terra': EFFORTS_WITH_NONE,
  'gpt-6.2-sol': EFFORTS_FROM_LOW,
  'gpt-6.2-astra': EFFORTS_FROM_LOW,
});

export const ALL_EFFORTS = Object.freeze([...new Set(Object.values(REASONING_EFFORTS).flat())]);

export const DEFAULT_EFFORT = 'medium';
export function resolveEffort(model, requested) {
  const allowed = Object.hasOwn(REASONING_EFFORTS, model) ? REASONING_EFFORTS[model] : [];
  return allowed.includes(requested) ? requested : DEFAULT_EFFORT;
}
