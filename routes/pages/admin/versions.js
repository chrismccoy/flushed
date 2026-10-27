import { Router } from 'express';
import { ADMIN_ROUTES, PATH_TO } from '../../../config/paths.js';
import { noticeFor, versionNumber } from '../../../lib/params.js';
import {
  BLOCKS,
  isBlock,
  isPromptBlock,
  BLOCK_LABELS,
  EXPLANATIONS_BLOCK,
  blockSourceLabel,
} from '../../../domain/blocks.js';
import { notFound, orNotFound, renderInShell, seeOther, withFormErrors } from '../../respond.js';
import { MAX_VERSION_MESSAGE } from '../../../domain/limits.js';
import { blockCodec } from '../../../domain/block-codec.js';
import { toEditorModel, toHistoryRows, overviewHref, toDiffLines, versionLabel } from './versions-view.js';

const NOTICES = { saved: 'Changes saved.', restored: 'Version restored.' };
const PROMPT_BLOCKS = BLOCKS.filter(isPromptBlock);
const FIXED_COPY =
  'Categories, fields and the output format are fixed in code; editing this text changes only the instructions.';

export function createAdminVersionsRouter({ versionsService, effectiveConfigService }) {
  const router = Router();

  const blockOf = (req) => (isBlock(req.params.block) ? req.params.block : null);

  function overview(res, title, blocks) {
    const status = effectiveConfigService.status();
    const cards = blocks.map((block) => ({
      block,
      label: BLOCK_LABELS[block],
      sourceTone: status[block].source === 'admin' ? 'amber' : 'green',
      sourceLabel: blockSourceLabel(status[block].source),
      ref: status[block].ref,
      versions: versionsService.list(block).length - 1,
    }));
    return renderInShell(res, 'pages/admin/blocks', { title, cards });
  }

  router.get(ADMIN_ROUTES.prompts, (_req, res) => overview(res, 'Prompts', PROMPT_BLOCKS));
  router.get(ADMIN_ROUTES.explanations, (_req, res) => overview(res, 'Explanations', [EXPLANATIONS_BLOCK]));

  function currentBody(block) {
    return (versionsService.latest(block) ?? versionsService.get(block, 0)).body;
  }

  function renderEdit(_req, res, block, { status = 200, error = null, text, fields, message = '' } = {}) {
    const isPrompt = isPromptBlock(block);
    const editorFields = isPrompt ? null : (fields ?? blockCodec(block).toForm(currentBody(block)).fields);
    return renderInShell(res.status(status), 'pages/admin/block-edit', {
      title: `Edit ${BLOCK_LABELS[block].toLowerCase()}`,
      maxMessage: MAX_VERSION_MESSAGE,
      block,
      label: BLOCK_LABELS[block],
      isPrompt,
      fixedCopy: FIXED_COPY,
      body: text ?? (isPrompt ? currentBody(block) : ''),
      message,
      error,
      ...toEditorModel(block, editorFields),
    });
  }

  function renderHistory(req, res, block, { status = 200, error = null } = {}) {
    const activeRef = effectiveConfigService.status()[block].ref;
    const rows = toHistoryRows(versionsService.list(block), activeRef);
    return renderInShell(res.status(status), 'pages/admin/block', {
      title: BLOCK_LABELS[block],
      block,
      label: BLOCK_LABELS[block],
      backHref: overviewHref(block),
      rows,
      notice: noticeFor(NOTICES, req.query.notice),
      error,
    });
  }

  router.get(`${ADMIN_ROUTES.blocks}/:block`, (req, res) => {
    const block = blockOf(req);
    if (!block) return notFound(res);
    return renderHistory(req, res, block);
  });

  router.get(`${ADMIN_ROUTES.blocks}/:block/default`, (req, res) => {
    const block = blockOf(req);
    if (!block) return notFound(res);
    const codeDefault = versionsService.get(block, 0);
    return renderInShell(res, 'pages/admin/block-default', {
      title: `${BLOCK_LABELS[block]}: code default`,
      block,
      ref: codeDefault.ref,
      text: blockCodec(block).toText(codeDefault.body),
    });
  });

  router.get(`${ADMIN_ROUTES.blocks}/:block/edit`, (req, res) => {
    const block = blockOf(req);
    if (!block) return notFound(res);
    return renderEdit(req, res, block);
  });

  router.post(`${ADMIN_ROUTES.blocks}/:block`, (req, res) => {
    const block = blockOf(req);
    if (!block) return notFound(res);
    const versionMessage = String(req.body?.message ?? '');
    const { body, text, fields } = blockCodec(block).fromForm(req.body);
    return withFormErrors(
      res,
      () => {
        versionsService.save({ block, body, message: versionMessage, authorId: req.user.id });
        return seeOther(res, `${PATH_TO.block(block)}?notice=saved`);
      },
      (message) => renderEdit(req, res, block, { status: 400, error: message, text, fields, message: versionMessage }),
    );
  });

  router.get(`${ADMIN_ROUTES.blocks}/:block/diff`, (req, res) => {
    const block = blockOf(req);
    if (!block) return notFound(res);
    const a = versionNumber(req.query.a);
    const b = versionNumber(req.query.b);
    if (a === null || b === null) return notFound(res);
    return orNotFound(res, () => {
      const parts = versionsService.diff(block, a, b);
      return renderInShell(res, 'pages/admin/block-diff', {
        title: `${BLOCK_LABELS[block]}: compare`,
        block,
        label: BLOCK_LABELS[block],
        a,
        b,
        aLabel: versionLabel(a, { inSentence: true }),
        bLabel: versionLabel(b, { inSentence: true }),
        identical: parts.every((part) => !part.added && !part.removed),
        diffLines: toDiffLines(parts),
      });
    });
  });

  router.post(`${ADMIN_ROUTES.blocks}/:block/restore/:version`, (req, res) => {
    const block = blockOf(req);
    if (!block) return notFound(res);
    const version = versionNumber(req.params.version);
    if (version === null) return notFound(res);
    return withFormErrors(
      res,
      () => {
        versionsService.restore({ block, version, authorId: req.user.id });
        return seeOther(res, `${PATH_TO.block(block)}?notice=restored`);
      },
      (message) => renderHistory(req, res, block, { status: 400, error: message }),
    );
  });

  return router;
}
