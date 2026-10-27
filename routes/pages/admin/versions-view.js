import { PATHS } from '../../../config/paths.js';
import { DELETED_USER, formatUtc } from '../../format.js';
import { SAMPLE_TYPES, CATEGORIES } from '../../../domain/categories.js';
import { EXPLANATIONS_BLOCK, isPromptBlock } from '../../../domain/blocks.js';
import { FIXED_DISCLAIMER } from '../../../domain/explanations.js';

const DIFF_PREFIX = Object.freeze({ added: '+ ', removed: '- ', same: '  ' });

export function toDiffLines(parts) {
  return parts.flatMap((part) => {
    let kind = 'same';
    if (part.added) kind = 'added';
    else if (part.removed) kind = 'removed';
    const rows = part.value.replace(/\n$/, '').split('\n');
    return rows.map((text) => ({ kind, text, prefix: DIFF_PREFIX[kind] }));
  });
}

export function versionLabel(version, { inSentence = false } = {}) {
  if (version !== 0) return `v${version}`;
  return inSentence ? 'code default' : 'Code default';
}

export const overviewHref = (block) => (isPromptBlock(block) ? PATHS.admin.prompts : PATHS.admin.explanations);

export function toHistoryRows(versions, activeRef) {
  return versions.map((row, index) => ({
    version: row.version,
    ref: row.ref,
    message: row.message,
    author: row.author_name ?? (row.isCodeDefault ? '' : DELETED_USER),
    when: formatUtc(row.created_at),
    restoredFrom: row.restored_from,
    restoredFromLabel:
      row.restored_from === null || row.restored_from === undefined
        ? null
        : versionLabel(row.restored_from, { inSentence: true }),
    isCodeDefault: row.isCodeDefault,
    label: versionLabel(row.version),
    current: index === 0,
    active: row.ref === activeRef,
  }));
}

export function toEditorModel(block, fields) {
  if (block === EXPLANATIONS_BLOCK) {
    return {
      explanations: SAMPLE_TYPES.map((type) => ({
        type,
        categories: CATEGORIES[type].map((category) => ({ category, name: `${type}__${category}` })),
      })),
      fields,
      disclaimer: FIXED_DISCLAIMER,
    };
  }
  if (!isPromptBlock(block)) throw new Error(`Unknown block: ${block}`);
  return { explanations: null, fields: null, disclaimer: null };
}
