import { diffLines } from 'diff';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import { boundedText } from '../lib/params.js';
import { codeDefault, isBlock } from '../domain/blocks.js';
import { blockCodec, validateBlockBody } from '../domain/block-codec.js';
import { MAX_VERSION_MESSAGE } from '../domain/limits.js';



export function createVersionsService({ versions }) {
  function requireBlock(block) {
    if (!isBlock(block)) throw new NotFoundError('Unknown block.');
  }

  function hydrate(block, row) {
    return {
      ...row,
      ref: `admin:v${row.version}`,
      body: blockCodec(block).parse(row.body),
      isCodeDefault: false,
    };
  }

  function latest(block) {
    requireBlock(block);
    const row = versions.latest(block);
    return row ? hydrate(block, row) : null;
  }

  function get(block, version) {
    requireBlock(block);
    if (version === 0) {
      return {
        ...codeDefault(block),
        message: 'Code default',
        author_id: null,
        author_name: null,
        created_at: null,
        restored_from: null,
        isCodeDefault: true,
      };
    }
    const row = versions.byVersion(block, version);
    return row ? hydrate(block, row) : null;
  }

  function insert({ block, body, message, authorId, restoredFrom }) {
    return versions.insert({
      block,
      body: blockCodec(block).serialize(body),
      message,
      authorId,
      restoredFrom,
    });
  }

  function saveVersion({ block, body, message, authorId = null, restoredFrom = null }) {
    requireBlock(block);
    const msg = boundedText(message, MAX_VERSION_MESSAGE, 'Enter a short message describing this change.', {
      required: true,
    });
    const checked = validateBlockBody(block, body);
    if (!checked.ok) throw new ValidationError(checked.errors.join(' '));
    const codec = blockCodec(block);
    const next = codec.normalize(body);
    const current = latest(block)?.body ?? codeDefault(block).body;
    if (codec.toText(next) === codec.toText(codec.normalize(current))) {
      throw new ValidationError('Nothing changed since the current version.');
    }
    return insert({ block, body: next, message: msg, authorId, restoredFrom });
  }

  const save = ({ block, body, message, authorId }) => saveVersion({ block, body, message, authorId });

  function restore({ block, version, authorId }) {
    requireBlock(block);
    const target = get(block, version);
    if (!target) throw new NotFoundError('That version does not exist.');
    const message = version === 0 ? 'Restore code default' : `Restore v${version}`;
    return saveVersion({ block, body: target.body, message, authorId, restoredFrom: version });
  }

  function list(block) {
    requireBlock(block);
    const rows = versions.forBlock(block).map((row) => {
      const { body: _body, ...rest } = hydrate(block, row);
      return rest;
    });
    const { body: _body, ...def } = get(block, 0);
    return [...rows, def];
  }

  function diff(block, a, b) {
    requireBlock(block);
    const from = get(block, a);
    const to = get(block, b);
    if (!from || !to) throw new NotFoundError('That version does not exist.');
    return diffLines(blockCodec(block).toText(from.body), blockCodec(block).toText(to.body));
  }

  return { latest, list, get, save, restore, diff };
}
