import { Router } from 'express';
import { ADMIN_ROUTES, PATHS } from '../../../config/paths.js';
import { OPENAI_MODELS } from '../../../config/models.js';
import { OVERRIDE_SWITCHES } from '../../../domain/settings.js';
import { MAX_PAGE_SIZE, MIN_PAGE_SIZE } from '../../../lib/paging.js';
import { noticeFor } from '../../../lib/params.js';
import { noStore, renderInShell, seeOther, withFormErrors } from '../../respond.js';
import { BLOCKS, BLOCK_LABELS, blockSourceLabel } from '../../../domain/blocks.js';

const NOTICES = { saved: 'Settings saved.' };
const KEY_SOURCE_LABELS = Object.freeze({ settings: 'Stored key', env: '.env key' });
const MODEL_SOURCE_LABELS = Object.freeze({ settings: 'settings', env: 'env', default: 'default' });
const PAGE_SIZE_SOURCE_LABELS = Object.freeze({ settings: 'Settings', env: '.env' });

function statusRows(state) {
  return [
    ...BLOCKS.map((block) => ({
      label: BLOCK_LABELS[block],
      value: blockSourceLabel(state[block].source),
      ref: state[block].ref,
    })),
    { label: 'API key', value: KEY_SOURCE_LABELS[state.apiKey.source] ?? 'None set', ref: null },
  ];
}

export function createAdminSettingsRouter({ settingsService, effectiveConfigService }) {
  const router = Router();

  function render(_req, res, { status = 200, error = null, notice = null, form } = {}) {
    const state = effectiveConfigService.status();
    const stored = settingsService.current();
    const values = form ?? {
      switches: stored.switches,
      model: stored.model ?? state.model.value,
      publicSharing: stored.publicSharing,
      itemsPerPage: stored.itemsPerPage === null ? '' : String(stored.itemsPerPage),
    };
    noStore(res);
    return renderInShell(res.status(status), 'pages/admin/settings', {
      title: 'Settings',
      error,
      notice,
      switches: OVERRIDE_SWITCHES.map((switchDef) => ({
        ...switchDef,
        checked: values.switches[switchDef.name] === true,
      })),
      publicSharing: values.publicSharing === true,
      itemsPerPage: values.itemsPerPage,
      pageRange: { min: MIN_PAGE_SIZE, max: MAX_PAGE_SIZE },
      models: OPENAI_MODELS,
      selectedModel: OPENAI_MODELS.includes(values.model) ? values.model : state.model.value,
      keyHint: state.apiKey.source === 'settings' && state.apiKey.last4 ? `••••${state.apiKey.last4}` : null,
      hasStoredKey: stored.hasStoredKey,
      statusRows: statusRows(state),
      model: { value: state.model.value, sourceLabel: MODEL_SOURCE_LABELS[state.model.source] },
      pageSize: { value: state.pageSize.value, sourceLabel: PAGE_SIZE_SOURCE_LABELS[state.pageSize.source] },
      state,
    });
  }

  router.get(ADMIN_ROUTES.settings, (req, res) => render(req, res, { notice: noticeFor(NOTICES, req.query.notice) }));

  router.post(ADMIN_ROUTES.settings, (req, res) => {
    const body = req.body ?? {};
    const form = {
      switches: Object.fromEntries(
        OVERRIDE_SWITCHES.map((switchDef) => [switchDef.name, body[switchDef.name] !== undefined]),
      ),
      publicSharing: body.public_sharing !== undefined,
      model: typeof body.openai_model === 'string' ? body.openai_model : '',
      itemsPerPage: typeof body.items_per_page === 'string' ? body.items_per_page.trim() : '',
    };
    return withFormErrors(
      res,
      () => {
        settingsService.save(
          {
            switches: form.switches,
            model: form.model,
            publicSharing: form.publicSharing,
            itemsPerPage: form.itemsPerPage,
            apiKey: typeof body.api_key === 'string' ? body.api_key.trim() : '',
            removeKey: body.remove_api_key !== undefined,
          },
          req.user.id,
        );
        noStore(res);
        return seeOther(res, `${PATHS.admin.settings}?notice=saved`);
      },
      (message) => render(req, res, { status: 400, error: message, form }),
    );
  });

  return router;
}
