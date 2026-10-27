import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from '../helpers/db.js';
import { insertBareUser } from '../helpers/fixtures.js';
import { createVersionsRepository } from '../../db/versions.repository.js';
import { createVersionsService } from '../../services/versions.service.js';
import { codeDefault } from '../../domain/blocks.js';
import { validateBlockBody } from '../../domain/block-codec.js';
import { DEFAULT_SHARED_RULES } from '../../domain/prompt-defaults.js';
import { DEFAULT_EXPLANATIONS } from '../../domain/explanation-defaults.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';

function setup() {
  const db = freshDb();
  const versions = createVersionsRepository(db);
  const svc = createVersionsService({ versions });
  return { db, versions, svc };
}

test('codeDefault gives version 0 with the code ref and body', () => {
  assert.deepEqual(codeDefault('prompt_shared'), {
    version: 0,
    ref: 'code:shared_rules_v2',
    body: DEFAULT_SHARED_RULES,
  });
  assert.equal(codeDefault('explanations').ref, 'code:explanations_v3');
  assert.equal(typeof codeDefault('explanations').body, 'object');
});

test('validateBlockBody', () => {
  assert.equal(validateBlockBody('prompt_urine', '  ').ok, false);
  assert.equal(validateBlockBody('prompt_urine', 'x'.repeat(50001)).ok, false);
  assert.equal(validateBlockBody('prompt_urine', 'x'.repeat(50000)).ok, true);
  assert.equal(validateBlockBody('explanations', DEFAULT_EXPLANATIONS).ok, true);
});

test('save assigns increasing versions with admin refs', () => {
  const { svc } = setup();
  assert.equal(svc.latest('prompt_shared'), null);
  assert.equal(svc.save({ block: 'prompt_shared', body: 'one', message: ' first ' }), 1);
  assert.equal(svc.save({ block: 'prompt_shared', body: 'two', message: 'second' }), 2);
  const l = svc.latest('prompt_shared');
  assert.equal(l.version, 2);
  assert.equal(l.ref, 'admin:v2');
  assert.equal(l.body, 'two');
  assert.equal(svc.get('prompt_shared', 1).message, 'first');
  assert.equal(svc.save({ block: 'prompt_urine', body: 'u', message: 'm' }), 1);
});

test('restore creates new version with old body and restored_from', () => {
  const { svc } = setup();
  svc.save({ block: 'prompt_shared', body: 'one', message: 'a' });
  svc.save({ block: 'prompt_shared', body: 'two', message: 'b' });
  assert.equal(svc.restore({ block: 'prompt_shared', version: 1, authorId: null }), 3);
  const v = svc.get('prompt_shared', 3);
  assert.equal(v.body, 'one');
  assert.equal(v.restored_from, 1);
  assert.equal(v.message, 'Restore v1');
});

test('restore(0) uses code default', () => {
  const { svc } = setup();
  svc.save({ block: 'prompt_shared', body: 'edited', message: 'a' });
  assert.equal(svc.restore({ block: 'prompt_shared', version: 0, authorId: null }), 2);
  const v = svc.get('prompt_shared', 2);
  assert.equal(v.body, DEFAULT_SHARED_RULES);
  assert.equal(v.restored_from, 0);
  assert.equal(v.message, 'Restore code default');
});

test('restore of missing version throws', () => {
  const { svc } = setup();
  assert.throws(() => svc.restore({ block: 'prompt_shared', version: 9, authorId: null }), NotFoundError);
});

test('diff of a missing version and any call on an unknown block throw NotFoundError', () => {
  const { svc } = setup();
  assert.throws(() => svc.diff('prompt_shared', 0, 9), NotFoundError);
  assert.throws(() => svc.diff('nope', 0, 0), NotFoundError);
  assert.throws(() => svc.restore({ block: 'nope', version: 0, authorId: null }), NotFoundError);
});

test('unchanged body throws, including vs code default and line endings', () => {
  const { svc } = setup();
  assert.throws(() => svc.save({ block: 'prompt_shared', body: DEFAULT_SHARED_RULES, message: 'm' }), {
    message: 'Nothing changed since the current version.',
  });
  svc.save({ block: 'prompt_shared', body: 'a\nb', message: 'm' });
  assert.throws(() => svc.save({ block: 'prompt_shared', body: 'a\r\nb', message: 'm' }), ValidationError);
  assert.equal(svc.get('prompt_shared', 1).body, 'a\nb');
});

test('message and body validation errors', () => {
  const { svc } = setup();
  const msg = 'Enter a short message describing this change.';
  assert.throws(() => svc.save({ block: 'prompt_shared', body: 'x', message: '  ' }), { message: msg });
  assert.throws(() => svc.save({ block: 'prompt_shared', body: 'x', message: 'm'.repeat(201) }), { message: msg });
  assert.throws(() => svc.save({ block: 'prompt_shared', body: ' ', message: 'm' }), {
    message: "Prompt text can't be empty.",
  });
  assert.throws(() => svc.save({ block: 'prompt_shared', body: 'x'.repeat(50001), message: 'm' }), {
    message: 'Prompt text is too long (max 50,000 characters).',
  });
  assert.throws(() => svc.save({ block: 'nope', body: 'x', message: 'm' }), {
    name: 'NotFoundError',
    message: 'Unknown block.',
  });
});

test('list: code default last, newest first, author name join', () => {
  const { db, svc } = setup();
  const uid = insertBareUser(db, { email: 'a@b.co', displayName: 'Ann', role: 'admin' });
  svc.save({ block: 'prompt_shared', body: 'one', message: 'a', authorId: uid });
  svc.save({ block: 'prompt_shared', body: 'two', message: 'b' });
  const rows = svc.list('prompt_shared');
  assert.deepEqual(
    rows.map((r) => r.version),
    [2, 1, 0],
  );
  assert.equal(rows[2].isCodeDefault, true);
  assert.equal(rows[2].message, 'Code default');
  assert.equal(rows[2].author_name, null);
  assert.equal(rows[2].ref, 'code:shared_rules_v2');
  assert.equal(rows[1].author_name, 'Ann');
  assert.equal(rows[0].author_name, null);
  db.prepare('DELETE FROM users').run();
  assert.equal(svc.list('prompt_shared')[1].author_name, null);
  assert.equal(svc.list('prompt_shared')[1].author_id, null);
});

test('get: 0 is code default, missing is null', () => {
  const { svc } = setup();
  assert.equal(svc.get('prompt_stool', 0).body.length > 0, true);
  assert.equal(svc.get('prompt_stool', 5), null);
});

test('diff 0 -> 1 shows edited line removed and added', () => {
  const { svc } = setup();
  svc.save({ block: 'prompt_shared', body: DEFAULT_SHARED_RULES + '\nEXTRA LINE', message: 'm' });
  const d = svc.diff('prompt_shared', 0, 1);
  assert.ok(d.some((c) => c.added && c.value.includes('EXTRA LINE')));
  const edited = DEFAULT_SHARED_RULES.split('\n');
  edited[0] = 'CHANGED FIRST';
  svc.save({ block: 'prompt_shared', body: edited.join('\n'), message: 'm2' });
  const d2 = svc.diff('prompt_shared', 0, 2);
  assert.ok(d2.some((c) => c.removed && c.value.includes(DEFAULT_SHARED_RULES.split('\n')[0])));
  assert.ok(d2.some((c) => c.added && c.value.includes('CHANGED FIRST')));
});

test('explanations: stored as JSON, returned parsed; empty category throws; diff as JSON', () => {
  const { svc } = setup();
  const bad = structuredClone(DEFAULT_EXPLANATIONS);
  const cat = Object.keys(bad.urine)[0];
  bad.urine[cat] = [];
  assert.throws(() => svc.save({ block: 'explanations', body: bad, message: 'm' }), ValidationError);
  const good = structuredClone(DEFAULT_EXPLANATIONS);
  good.general_note = 'changed note';
  assert.equal(svc.save({ block: 'explanations', body: good, message: 'm' }), 1);
  assert.deepEqual(svc.latest('explanations').body, good);
  assert.throws(() => svc.save({ block: 'explanations', body: structuredClone(good), message: 'm' }), ValidationError);
  const d = svc.diff('explanations', 0, 1);
  assert.ok(d.some((c) => c.added && c.value.includes('changed note')));
});

test('repository has no update or delete', () => {
  const { versions } = setup();
  assert.deepEqual(
    Object.keys(versions).filter((k) => /update|delete|remove/i.test(k)),
    [],
  );
});

test('codeDefault refuses an unknown block instead of returning the explanations default', () => {
  assert.throws(() => codeDefault('prompt_typo'), /Unknown block: prompt_typo/);
});
