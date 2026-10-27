import OpenAI from 'openai';
import { NotConfiguredError, ProviderError } from '../lib/errors.js';
import { buildJsonSchema, buildResultSchema, normalizeResult, truncateResultText } from '../domain/result-schema.js';
import { userMessage } from '../domain/instructions.js';

const IMAGE_DETAIL = 'high';


export function createVisionService({ config, makeClient } = {}) {
  const openai = config?.openai ?? {};
  const build =
    makeClient ??
    ((apiKey) =>
      new OpenAI({
        apiKey,
        baseURL: openai.baseUrl || undefined,
        timeout: openai.timeoutMs,
        maxRetries: openai.maxRetries,
      }));
  let cached = { apiKey: null, client: null };

  function clientFor(apiKey) {
    if (cached.apiKey !== apiKey) cached = { apiKey, client: build(apiKey) };
    return cached.client;
  }

  async function classify({ apiKey, model, effort, instructions, jpeg, sampleType }) {
    if (!apiKey) throw new NotConfiguredError('No OpenAI API key is configured');
    const request = buildRequest({ model, effort, instructions, jpeg, sampleType });
    const client = clientFor(apiKey);

    let response;
    try {
      response = await client.responses.create(request);
    } catch (error) {
      throw new ProviderError(`OpenAI request failed (status ${error?.status ?? 'none'})`, {
        status: error?.status,
        cause: scrub(error, apiKey),
      });
    }

    return { result: parseResponse(response, sampleType), model };
  }

  return { classify };
}

function buildRequest({ model, effort, instructions, jpeg, sampleType }) {
  return {
    model,
    store: false,
    instructions,
    reasoning: { effort },
    input: [
      {
        role: 'user',
        content: [
          {
            type: 'input_text',
            text: userMessage(sampleType),
          },
          {
            type: 'input_image',
            image_url: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
            detail: IMAGE_DETAIL,
          },
        ],
      },
    ],
    text: {
      format: {
        type: 'json_schema',
        name: `${sampleType}_color_classification`,
        strict: true,
        schema: buildJsonSchema(sampleType),
      },
    },
  };
}

function parseResponse(response, sampleType) {
  if (response.status === 'incomplete') {
    throw new ProviderError(`OpenAI response incomplete: ${response.incomplete_details?.reason ?? 'unknown reason'}`);
  }
  const refused = response.output?.flatMap((item) => item.content ?? []).some((part) => part.type === 'refusal');
  if (refused) throw new ProviderError('OpenAI refused the request');

  const text = response.output_text;
  if (!text) throw new ProviderError('OpenAI returned no output');

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ProviderError('Model returned invalid JSON');
  }
  const checked = buildResultSchema(sampleType).safeParse(truncateResultText(parsed));
  if (!checked.success) throw new ProviderError('Model result failed schema validation');

  return normalizeResult(checked.data);
}

function scrub(error, apiKey) {
  const message = String(error?.message ?? 'unknown error')
    .split(apiKey)
    .join('[redacted]');
  return new Error(message.replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]'));
}
