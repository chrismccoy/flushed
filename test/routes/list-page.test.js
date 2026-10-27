import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listPage, toListRow } from '../../routes/list-page.js';
import { formatUtc } from '../../routes/format.js';
import { toResultView } from '../../domain/result-view.js';
import { buildContext, insertUser } from '../helpers/context.js';
import { insertAnalysis } from '../helpers/fixtures.js';

const rowsOf = (count) => Array.from({ length: count }, (_, i) => ({ id: count - i }));

const pageSizeOf = (value) => ({ pageSize: () => ({ value }) });

test('listPage reads before_id, asks for one row more than the page size in effect and keeps the filters', () => {
  const calls = [];
  const page = listPage({ query: { before_id: '40' } }, pageSizeOf(5), {
    path: '/dashboard/history',
    params: { sample_type: 'stool' },
    fetch: (args) => {
      calls.push(args);
      return rowsOf(6);
    },
  });
  assert.deepEqual(calls, [{ beforeId: 40, limit: 6 }]);
  assert.equal(page.rows.length, 5);
  assert.equal(page.olderUrl, '/dashboard/history?sample_type=stool&before_id=2');
});

test('listPage passes beforeId undefined for a missing or malformed before_id', () => {
  for (const query of [{}, { before_id: 'abc' }, { before_id: '012' }, { before_id: '-1' }]) {
    let seen = null;
    const page = listPage({ query }, pageSizeOf(5), {
      path: '/dashboard/trash',
      fetch: (args) => {
        seen = args;
        return rowsOf(2);
      },
    });
    assert.ok(Object.hasOwn(seen, 'beforeId'));
    assert.equal(seen.beforeId, undefined);
    assert.equal(page.olderUrl, null);
  }
});

test('toListRow is the result view plus the formatted creation time', async () => {
  const { context } = buildContext();
  const user = await insertUser(context);
  const row = context.analyses.byId(insertAnalysis(context, user.id));
  const listed = toListRow(row);
  assert.deepEqual(listed, { ...toResultView(row), when: formatUtc(row.created_at) });
  assert.match(listed.when, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
  assert.equal('shared' in listed, false, 'no shared flag without sharedIds');
});

test('toListRow with sharedIds adds whether the result has a live share link', async () => {
  const { context } = buildContext();
  const user = await insertUser(context);
  const row = context.analyses.byId(insertAnalysis(context, user.id));
  assert.equal(toListRow(row, { sharedIds: new Set([row.id]) }).shared, true);
  assert.equal(toListRow(row, { sharedIds: new Set() }).shared, false);
});
