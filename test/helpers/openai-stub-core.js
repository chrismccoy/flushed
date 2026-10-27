export function send(res, status, payload) {
  const text = JSON.stringify(payload);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

export async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

export function sampleTypeOf(body) {
  const name = body?.text?.format?.name ?? '';
  if (name === 'stool_color_classification') return 'stool';
  if (name === 'urine_color_classification') return 'urine';
  return null;
}

export function envelope({ status = 'completed', content = [], model, incompleteReason } = {}) {
  return {
    id: 'resp_stub',
    object: 'response',
    status,
    model,
    ...(incompleteReason ? { incomplete_details: { reason: incompleteReason } } : {}),
    output: content.length
      ? [{ type: 'message', id: 'msg_stub', role: 'assistant', status: 'completed', content }]
      : [],
  };
}

export function responsesEnvelope(text, model) {
  return {
    ...envelope({ model, content: [{ type: 'output_text', text, annotations: [] }] }),
    output_text: text,
  };
}
