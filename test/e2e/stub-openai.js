import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, responsesEnvelope, sampleTypeOf, send } from '../helpers/openai-stub-core.js';
import { STUB_PORT } from '../../scripts/shared/e2e-env.js';

export const FIXTURES = Object.freeze({
  urine: {
    sample_detected: true,
    classification: 'straw_yellow',
    confidence: 'high',
    color_description: 'A clear straw yellow liquid in a plain cup.',
    color_intensity: 'mild',
    clarity: 'transparent',
    image_quality: 'good',
    limiting_factors: [],
  },
  stool: {
    sample_detected: true,
    classification: 'dark_brown',
    confidence: 'moderate',
    color_description: 'An even dark brown surface.',
    color_intensity: 'strong',
    clarity: 'surface_uniform',
    image_quality: 'limited',
    limiting_factors: ['Warm indoor lighting may shift the visible color.'],
  },
});

const isPlainObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createStub() {
  let requests = [];
  let next = null;

  async function respond(req, res) {
    let body;
    try {
      body = await readJson(req);
    } catch {
      return send(res, 400, { error: { message: 'bad json', type: 'invalid_request_error' } });
    }
    const format = body?.text?.format?.name ?? '';
    requests.push({ format, model: body.model ?? null, instructions: body.instructions ?? '' });

    const plan = next;
    next = null;
    if (plan?.delayMs) await sleep(plan.delayMs);
    if (plan?.failStatus) {
      return send(res, plan.failStatus, { error: { message: 'stubbed failure', type: 'server_error' } });
    }

    const sampleType = sampleTypeOf(body);
    if (!sampleType)
      return send(res, 400, { error: { message: `unknown format ${format}`, type: 'invalid_request_error' } });

    const text = JSON.stringify({ ...FIXTURES[sampleType], ...(plan?.result ?? {}) });
    return send(res, 200, responsesEnvelope(text, body.model));
  }

  return async function handler(req, res) {
    const url = new URL(req.url, 'http://stub');
    try {
      if (req.method === 'POST' && url.pathname === '/v1/responses') return await respond(req, res);
      if (req.method === 'GET' && url.pathname === '/__stub/health') return send(res, 200, { ok: true });
      if (req.method === 'GET' && url.pathname === '/__stub/requests') return send(res, 200, requests);
      if (req.method === 'POST' && url.pathname === '/__stub/reset') {
        requests = [];
        next = null;
        return send(res, 200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/__stub/next') {
        const plan = await readJson(req);
        next = {
          delayMs: Number.isInteger(plan.delayMs) && plan.delayMs > 0 ? plan.delayMs : 0,
          failStatus: Number.isInteger(plan.failStatus) ? plan.failStatus : 0,
          result: isPlainObject(plan.result) ? plan.result : null,
        };
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: { message: 'no route', type: 'invalid_request_error' } });
    } catch (error) {
      return send(res, 500, { error: { message: String(error?.message ?? error), type: 'server_error' } });
    }
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  http.createServer(createStub()).listen(STUB_PORT, '127.0.0.1', () => {
    console.log(`Stub OpenAI on http://127.0.0.1:${STUB_PORT}`);
  });
}
