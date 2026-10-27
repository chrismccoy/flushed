import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ADMIN_PREFIX, ADMIN_ROUTES, PATHS, PATH_TO } from '../../config/paths.js';
import { NAV_GROUPS } from '../../config/navigation.js';
import { PROJECT_ROOT } from '../../config/root.js';
import { APP_LOCALS } from '../../routes/app-locals.js';
import { SHARED_BLOCK } from '../../domain/blocks.js';
import { insertAnalysis } from '../helpers/fixtures.js';
import { startApp } from '../helpers/http.js';

let app;
let admin;
let user;
before(async () => {
  app = await startApp({ RATE_LIMIT_PUBLIC_FORM_MAX: '100' });
  admin = await app.signedIn({ role: 'admin' });
  user = await app.signedIn({ role: 'user' });
});
after(() => app.close());

const REACH = {
  front: () => ({ as: 'user', url: PATHS.front }),
  login: () => ({ as: 'anonymous', url: PATHS.login }),
  logout: () => ({ as: 'user', method: 'POST', url: PATHS.logout }),
  account: () => ({ as: 'user', url: PATHS.account }),
  accountPassword: () => ({ as: 'user', method: 'POST', url: PATHS.accountPassword }),
  dashboard: () => ({ as: 'user', url: PATHS.dashboard }),
  analyze: () => ({ as: 'user', method: 'POST', url: PATHS.analyze }),
  queue: () => ({ as: 'user', url: PATHS.queue }),
  history: () => ({ as: 'user', url: PATHS.history }),
  trash: () => ({ as: 'user', url: PATHS.trash }),
  jobs: () => {
    const jobId = app.context.jobs.insert({ userId: user.user.id, sampleType: 'urine' });
    return { as: 'user', url: `${PATHS.jobs}/${jobId}` };
  },
  share: () => {
    const { token } = app.context.sharesService.share(user.user.id, insertAnalysis(app, user.user.id));
    return { as: 'anonymous', url: `${PATHS.share}/${token}` };
  },
  invite: () => {
    const { token } = app.context.invitesService.create({ role: 'user', createdBy: admin.user.id });
    return { as: 'anonymous', url: `${PATHS.invite}/${token}` };
  },
  reset: () => {
    const { token } = app.context.resetService.issue(user.user.id, admin.user.id);
    return { as: 'anonymous', url: `${PATHS.reset}/${token}` };
  },
  admin: () => null,
};

const REACH_ADMIN = {
  overview: () => PATHS.admin.overview,
  users: () => `${PATHS.admin.users}/${user.user.id}`,
  invites: () => PATHS.admin.invites,
  prompts: () => PATHS.admin.prompts,
  explanations: () => PATHS.admin.explanations,
  blocks: () => `${PATHS.admin.blocks}/${SHARED_BLOCK}`,
  results: () => PATHS.admin.results,
  shares: () => PATHS.admin.shares,
  evaluation: () => PATHS.admin.evaluation,
  settings: () => PATHS.admin.settings,
};

function reach({ as, method = 'GET', url }) {
  if (as === 'anonymous') return app.request(url, { method });
  const session = as === 'admin' ? admin : user;
  return app.request(url, { method, cookie: session.cookie, headers: { accept: 'text/html' } });
}

test('every PATHS entry has a reach rule, and every admin path is the prefix plus its relative route', () => {
  assert.deepEqual(Object.keys(REACH).sort(), Object.keys(PATHS).sort());
  assert.deepEqual(Object.keys(REACH_ADMIN).sort(), Object.keys(ADMIN_ROUTES).sort());
  assert.deepEqual(Object.keys(PATHS.admin).sort(), Object.keys(ADMIN_ROUTES).sort());
  assert.equal(PATHS.admin.overview, ADMIN_PREFIX);
  for (const [key, route] of Object.entries(ADMIN_ROUTES)) {
    if (route !== '/') assert.equal(PATHS.admin[key], `${ADMIN_PREFIX}${route}`, key);
  }
  assert.equal(APP_LOCALS.paths, PATHS, 'views read the same object');
});

test('PATH_TO builds each id, block and token URL from its PATHS prefix', () => {
  assert.equal(PATH_TO.historyItem(7), `${PATHS.history}/7`);
  assert.equal(PATH_TO.historyItem(7, 'share'), `${PATHS.history}/7/share`);
  assert.equal(PATH_TO.trashItem(7, 'purge'), `${PATHS.trash}/7/purge`);
  assert.equal(PATH_TO.trashEmpty(), `${PATHS.trash}/empty`);
  assert.equal(PATH_TO.job(3), `${PATHS.jobs}/3`);
  assert.equal(PATH_TO.adminUser(5), `${PATHS.admin.users}/5`);
  assert.equal(PATH_TO.adminUser(5, 'reset-link'), `${PATHS.admin.users}/5/reset-link`);
  assert.equal(PATH_TO.adminInvite(2, 'revoke'), `${PATHS.admin.invites}/2/revoke`);
  assert.equal(PATH_TO.adminResult(9, 'review'), `${PATHS.admin.results}/9/review`);
  assert.equal(PATH_TO.adminShare(4, 'revoke'), `${PATHS.admin.shares}/4/revoke`);
  assert.equal(PATH_TO.block(SHARED_BLOCK), `${PATHS.admin.blocks}/${SHARED_BLOCK}`);
  assert.equal(PATH_TO.block(SHARED_BLOCK, 'edit'), `${PATHS.admin.blocks}/${SHARED_BLOCK}/edit`);
  assert.equal(PATH_TO.blockRestore(SHARED_BLOCK, 0), `${PATHS.admin.blocks}/${SHARED_BLOCK}/restore/0`);
  assert.equal(PATH_TO.blockDiff(SHARED_BLOCK, 1, 2), `${PATHS.admin.blocks}/${SHARED_BLOCK}/diff?a=1&b=2`);
  assert.equal(PATH_TO.share('abc_-1'), `${PATHS.share}/abc_-1`);
  assert.equal(PATH_TO.invite('a/b?c'), `${PATHS.invite}/a%2Fb%3Fc`, 'a token from the URL is encoded');
  assert.equal(PATH_TO.reset('tok'), `${PATHS.reset}/tok`);
  assert.equal(APP_LOCALS.pathTo, PATH_TO, 'views read the same builders');
});

test('every PATH_TO link the pages use answers, not 404', async () => {
  const analysisId = insertAnalysis(app, user.user.id);
  const jobId = app.context.jobs.insert({ userId: user.user.id, sampleType: 'urine' });
  for (const [as, url] of [
    ['user', PATH_TO.historyItem(analysisId)],
    ['user', PATH_TO.job(jobId)],
    ['admin', PATH_TO.adminUser(user.user.id)],
    ['admin', PATH_TO.adminUser(user.user.id, 'delete')],
    ['admin', PATH_TO.adminResult(analysisId)],
    ['admin', PATH_TO.block(SHARED_BLOCK, 'edit')],
    ['admin', PATH_TO.block(SHARED_BLOCK, 'default')],
    ['admin', PATH_TO.blockDiff(SHARED_BLOCK, 0, 0)],
  ]) {
    const res = await reach({ as, url });
    await res.arrayBuffer();
    assert.equal(res.status, 200, url);
  }
});

test('every path and prefix answers, not 404, for the role that uses it', async () => {
  for (const [key, rule] of Object.entries(REACH)) {
    const target = rule();
    if (!target) continue;
    const res = await reach(target);
    await res.arrayBuffer();
    assert.notEqual(res.status, 404, `${key}: ${target.method ?? 'GET'} ${target.url}`);
    assert.ok(res.status < 500, `${key}: ${res.status}`);
  }
  for (const [key, rule] of Object.entries(REACH_ADMIN)) {
    const res = await reach({ as: 'admin', url: rule() });
    await res.arrayBuffer();
    assert.equal(res.status, 200, `admin ${key}: ${rule()}`);
  }
});

test('admin paths are 404 for a regular user', async () => {
  for (const rule of Object.values(REACH_ADMIN)) {
    const res = await reach({ as: 'user', url: rule() });
    await res.arrayBuffer();
    assert.equal(res.status, 404, rule());
  }
});

test('every sidebar link answers 200 for the role that sees it', async () => {
  for (const group of NAV_GROUPS) {
    for (const link of group.links) {
      const res = await reach({ as: group.admin ? 'admin' : 'user', url: link.href });
      await res.arrayBuffer();
      assert.equal(res.status, 200, `${link.key}: ${link.href}`);
    }
  }
});

function ejsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return ejsFiles(full);
    return entry.name.endsWith('.ejs') ? [full] : [];
  });
}

test('views take app page paths from `paths`, not from literals', () => {
  const literal = /["'`]\/(?:$|["'`?]|admin|dashboard|account|login|logout|analyze|s\/|invite|reset)/;
  const offenders = [];
  for (const file of ejsFiles(path.join(PROJECT_ROOT, 'views'))) {
    const code = fs.readFileSync(file, 'utf8').replace(/<%#[\s\S]*?%>/g, (comment) => comment.replace(/[^\n]/g, ''));
    code.split('\n').forEach((line, i) => {
      if (literal.test(line)) offenders.push(`${path.relative(PROJECT_ROOT, file)}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(offenders, []);
});
