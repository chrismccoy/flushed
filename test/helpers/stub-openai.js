import http from 'node:http';
import { readJson, responsesEnvelope, sampleTypeOf, send } from './openai-stub-core.js';
import { validResult } from './fixtures.js';

export function defaultReply(body) {
  return JSON.stringify(validResult(sampleTypeOf(body) === 'stool' ? 'stool' : 'urine'));
}

export async function startStubOpenAI() {
  const requests = [];
  const errors = [];
  let responder = defaultReply;

  const server = http.createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/responses') {
      return send(res, 404, { error: { message: 'no route', type: 'stub_error' } });
    }
    let body = {};
    try {
      body = await readJson(req);
    } catch {
      return send(res, 400, { error: { message: 'bad json', type: 'stub_error' } });
    }
    requests.push(body);
    try {
      const reply = await responder(body);
      if (typeof reply === 'string') return send(res, 200, responsesEnvelope(reply, body.model));
      return send(res, reply.status, reply.json);
    } catch (error) {
      errors.push(error);
      return send(res, 500, { error: { message: String(error?.message ?? error), type: 'stub_error' } });
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    errors,
    respondWith(fn) {
      responder = fn;
    },
    reset() {
      responder = defaultReply;
      requests.length = 0;
      errors.length = 0;
    },
    close() {
      server.closeAllConnections?.();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
