import { BLOCKS, EXPLANATIONS_BLOCK, SHARED_BLOCK, codeDefault, sampleBlock } from '../domain/blocks.js';
import { assertSampleType } from '../domain/categories.js';
import { DEFAULT_MODEL, OPENAI_MODELS, resolveEffort } from '../config/models.js';
import { decrypt } from '../lib/secret-box.js';
import { isBlank } from '../lib/params.js';
import { SETTING_KEYS, blockOverrideKey, storedItemsPerPage, storedModel } from '../domain/settings.js';

const DECRYPT_WARNING = 'Stored API key could not be decrypted; using .env key.';





export function createEffectiveConfigService({ settings, versionsService, config, logger }) {
  function resolveBlock(name, values) {
    const admin = values[blockOverrideKey(name)] === true ? versionsService.latest(name) : null;
    const picked = admin ?? codeDefault(name);
    return { source: admin ? 'admin' : 'code', ref: picked.ref, body: picked.body };
  }

  function resolveKey(values) {
    let warning = null;
    if (values[SETTING_KEYS.overrideApiKey] === true && values[SETTING_KEYS.openaiApiKeyEnc]) {
      const plain = decrypt(values[SETTING_KEYS.openaiApiKeyEnc], config.secretsKey);
      if (plain) return { apiKey: plain, apiKeySource: 'settings', warning };
      warning = DECRYPT_WARNING;
    }
    const envKey = config.openai.apiKey;
    return { apiKey: envKey || null, apiKeySource: envKey ? 'env' : null, warning };
  }

  function resolveModel(values) {
    const fallback = config.openai.modelFromEnv
      ? { model: config.openai.model, modelSource: 'env', warning: null }
      : { model: DEFAULT_MODEL, modelSource: 'default', warning: null };
    if (values[SETTING_KEYS.overrideModel] !== true) return fallback;
    const model = storedModel(values, OPENAI_MODELS);
    const saved = values[SETTING_KEYS.openaiModel];
    if (model) {
      const renamed = model !== saved;
      const warning = renamed ? `Saved model ${saved} was renamed to ${model}; save Settings to update it.` : null;
      return { model, modelSource: 'settings', warning };
    }
    if (isBlank(saved)) return fallback;
    return { ...fallback, warning: `Saved model is no longer available; using ${fallback.model}.` };
  }

  function resolvePageSize(values) {
    const saved = storedItemsPerPage(values);
    if (values[SETTING_KEYS.overrideItemsPerPage] === true && saved !== null) {
      return { value: saved, source: 'settings' };
    }
    return { value: config.itemsPerPage, source: 'env' };
  }

  const pageSize = () => resolvePageSize(settings.all());

  function resolveWith(values, names) {
    const blocks = Object.fromEntries(names.map((name) => [name, resolveBlock(name, values)]));
    const { warning: keyWarning, ...key } = resolveKey(values);
    const { warning: modelWarning, ...model } = resolveModel(values);
    return { blocks, ...key, ...model, warnings: [keyWarning, modelWarning].filter(Boolean) };
  }

  const refAndBody = ({ ref, body }) => ({ ref, body });

  const warnedEfforts = new Set();

  function effortFor(model) {
    const requested = config.openai.effort;
    const effort = resolveEffort(model, requested);
    const key = `${model}|${requested}`;
    if (effort !== requested && !warnedEfforts.has(key)) {
      warnedEfforts.add(key);
      logger?.warn?.('Reasoning effort not allowed for model', { model, requested, used: effort });
    }
    return effort;
  }

  function resolve(sampleType) {
    assertSampleType(sampleType);
    const sample = sampleBlock(sampleType);
    const resolved = resolveWith(settings.all(), [SHARED_BLOCK, sample, EXPLANATIONS_BLOCK]);
    return {
      shared: refAndBody(resolved.blocks[SHARED_BLOCK]),
      sample: refAndBody(resolved.blocks[sample]),
      explanations: refAndBody(resolved.blocks[EXPLANATIONS_BLOCK]),
      apiKey: resolved.apiKey,
      apiKeySource: resolved.apiKeySource,
      model: resolved.model,
      modelSource: resolved.modelSource,
      effort: effortFor(resolved.model),
      warnings: resolved.warnings,
    };
  }

  function status() {
    const values = settings.all();
    const resolved = resolveWith(values, BLOCKS);
    return {
      ...Object.fromEntries(
        BLOCKS.map((name) => [name, { source: resolved.blocks[name].source, ref: resolved.blocks[name].ref }]),
      ),
      apiKey: { source: resolved.apiKeySource, last4: resolved.apiKey ? resolved.apiKey.slice(-4) : null },
      model: { source: resolved.modelSource, value: resolved.model },
      pageSize: resolvePageSize(values),
      warnings: resolved.warnings,
    };
  }

  return { resolve, status, pageSize };
}
