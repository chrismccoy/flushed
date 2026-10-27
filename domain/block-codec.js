import { explanationsFromFields, explanationsToFields, validateExplanationsBody } from './explanations.js';
import { EXPLANATIONS_BLOCK, isPromptBlock } from './blocks.js';
import { MAX_PROMPT_CHARS } from './limits.js';

const PROMPT_CODEC = Object.freeze({
  isText: true,
  normalize: (body) => (typeof body === 'string' ? body.replace(/\r\n?/g, '\n') : body),
  serialize: (body) => body,
  parse: (stored) => stored,
  toText: (body) => body,
  validate: (body) => {
    if (typeof body !== 'string' || body.trim() === '') return { ok: false, errors: ["Prompt text can't be empty."] };
    if (body.length > MAX_PROMPT_CHARS) {
      return {
        ok: false,
        errors: [`Prompt text is too long (max ${MAX_PROMPT_CHARS.toLocaleString('en-US')} characters).`],
      };
    }
    return { ok: true };
  },
  fromForm: (form) => {
    const text = String(form?.body ?? '');
    return { body: text, text, fields: null };
  },
  toForm: (body) => ({ text: body, fields: null }),
});

const EXPLANATIONS_CODEC = Object.freeze({
  isText: false,
  normalize: (body) => body,
  serialize: (body) => JSON.stringify(body),
  parse: (stored) => JSON.parse(stored),
  toText: (body) => JSON.stringify(body, null, 2),
  validate: (body) => validateExplanationsBody(body),
  fromForm: (form) => ({ ...explanationsFromFields(form), text: null }),
  toForm: (body) => ({ text: null, fields: explanationsToFields(body) }),
});


export function blockCodec(block) {
  if (block === EXPLANATIONS_BLOCK) return EXPLANATIONS_CODEC;
  if (isPromptBlock(block)) return PROMPT_CODEC;
  throw new Error(`Unknown block: ${block}`);
}

export const validateBlockBody = (block, body) => blockCodec(block).validate(body);
