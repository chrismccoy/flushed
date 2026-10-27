import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockCodec, validateBlockBody } from '../../domain/block-codec.js';
import { codeDefault } from '../../domain/blocks.js';
import { explanationsFromFields, explanationsToFields, nonBlankLines } from '../../domain/explanations.js';

test('prompt blocks are text: CRLF normalized, stored and read as is, form is the textarea', () => {
  const codec = blockCodec('prompt_urine');
  assert.equal(codec.isText, true);
  assert.equal(codec.normalize('a\r\nb\rc'), 'a\nb\nc');
  assert.equal(codec.parse(codec.serialize('x')), 'x');
  assert.deepEqual(codec.fromForm({ body: 'hello' }), { body: 'hello', text: 'hello', fields: null });
  assert.deepEqual(codec.toForm('hello'), { text: 'hello', fields: null });
});

test('the explanations block round-trips through storage and through the per-category form', () => {
  const codec = blockCodec('explanations');
  const body = codeDefault('explanations').body;
  assert.equal(codec.isText, false);
  assert.deepEqual(codec.parse(codec.serialize(body)), body);
  const { fields } = codec.toForm(body);
  assert.equal(fields.general_note, body.general_note);
  assert.equal(fields.urine__amber, body.urine.amber.join('\n'));
  const back = codec.fromForm(fields);
  assert.deepEqual(back.body, JSON.parse(JSON.stringify(body)));
  assert.deepEqual(back.fields, explanationsToFields(body));
  assert.equal(back.text, null, 'the explanations block has no single text');
  assert.equal(codec.toForm(body).text, null);
  assert.equal(codec.toText(body), JSON.stringify(body, null, 2));
});

test('explanation fields keep only non-blank lines and tolerate missing fields', () => {
  assert.deepEqual(nonBlankLines(' a \r\n\r\n b \n'), ['a', 'b']);
  const { body } = explanationsFromFields({ urine__amber: 'one\n\n two ', general_note: 'n' });
  assert.deepEqual(body.urine.amber, ['one', 'two']);
  assert.deepEqual(body.stool.brown, []);
  assert.equal(body.general_note, 'n');
});

test('each codec validates its own body, and validateBlockBody asks the block codec', () => {
  const prompt = blockCodec('prompt_urine');
  assert.deepEqual(prompt.validate('x'), { ok: true });
  assert.deepEqual(prompt.validate('  '), { ok: false, errors: ["Prompt text can't be empty."] });
  assert.equal(prompt.validate(42).ok, false);
  const explanations = blockCodec('explanations');
  assert.deepEqual(explanations.validate(codeDefault('explanations').body), { ok: true });
  assert.equal(explanations.validate({}).ok, false);
  assert.equal(validateBlockBody('prompt_shared', '').ok, false);
  assert.equal(validateBlockBody('explanations', {}).ok, false);
});
