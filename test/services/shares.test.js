import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildContext } from '../helpers/context.js';
import { insertAnalysis, insertBareUser } from '../helpers/fixtures.js';
import { SETTING_KEYS } from '../../domain/settings.js';
import { hashToken } from '../../lib/tokens.js';
import { NotFoundError, SharingOffError } from '../../lib/errors.js';

const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

function setup() {
  const { db, context } = buildContext();
  const owner = context.users.byId(insertBareUser(db, { email: 'owner@example.com' }));
  const other = context.users.byId(insertBareUser(db, { email: 'other@example.com' }));
  const admin = context.users.byId(insertBareUser(db, { email: 'admin@example.com', role: 'admin' }));
  const analysisId = insertAnalysis(context, owner.id);
  return { db, context, service: context.sharesService, owner, other, admin, analysisId };
}

function rotatedService(db) {
  return buildContext({ db, secret: 'a different secret' }).context.sharesService;
}

function setSharing(context, on) {
  context.settings.set(SETTING_KEYS.publicSharing, on, null);
}

test('share creates once and reuses the live link', () => {
  const { context, service, owner, analysisId } = setup();
  const first = service.share(owner.id, analysisId);
  assert.match(first.token, /^[A-Za-z0-9_-]{32}$/);
  assert.ok(first.createdAt);
  const again = service.share(owner.id, analysisId);
  assert.deepEqual(again, first, 'same token and date');
  assert.equal(context.shares.countLive(), 1);
  assert.deepEqual(service.linkFor(owner.id, analysisId), first);
  assert.deepEqual(service.liveAnalysisIds(owner.id), new Set([analysisId]));
  assert.equal(service.open(first.token, { ip: '1.2.3.4', userAgent: CHROME }).id, analysisId);

  assert.equal(service.revokeOwn(owner.id, analysisId), true);
  assert.equal(service.revokeOwn(owner.id, analysisId), false, 'nothing left to revoke');
  assert.equal(service.linkFor(owner.id, analysisId), null);
  assert.equal(service.open(first.token, { ip: '1.2.3.4', userAgent: CHROME }), null, 'old link is dead');

  const next = service.share(owner.id, analysisId);
  assert.notEqual(next.token, first.token);
  assert.equal(service.open(first.token, { userAgent: CHROME }), null, 'old link stays dead');
  assert.equal(service.open(next.token, { userAgent: CHROME }).id, analysisId);
});

test("cannot share a trashed or another user's result", () => {
  const { context, service, owner, other, analysisId } = setup();
  assert.throws(() => service.share(other.id, analysisId), NotFoundError);
  assert.throws(() => service.share(owner.id, 999999), NotFoundError);
  context.analyses.trashOwned(analysisId, owner.id);
  assert.throws(() => service.share(owner.id, analysisId), NotFoundError);
  assert.equal(context.shares.countLive(), 0);
});

test("another user can neither see nor revoke the owner's link", () => {
  const { service, owner, other, analysisId } = setup();
  const { token } = service.share(owner.id, analysisId);
  assert.equal(service.linkFor(other.id, analysisId), null);
  assert.equal(service.revokeOwn(other.id, analysisId), false);
  assert.equal(service.open(token, { userAgent: CHROME }).id, analysisId, 'still live');
});

test('share refuses with SharingOffError (403) while the master switch is off', () => {
  const { context, service, owner, analysisId } = setup();
  setSharing(context, false);
  assert.throws(
    () => service.share(owner.id, analysisId),
    (error) =>
      error instanceof SharingOffError &&
      error.publicStatus === 403 &&
      error.publicMessage === 'Sharing is turned off.',
  );
  assert.equal(context.shares.countLive(), 0);
});

test('pause rules', () => {
  const { context, service, owner, analysisId } = setup();
  const { token } = service.share(owner.id, analysisId);
  const visit = { ip: '9.9.9.9', userAgent: CHROME };
  assert.equal(service.open(token, visit).id, analysisId);

  context.analyses.trashOwned(analysisId, owner.id);
  assert.equal(service.open(token, visit), null, 'trashed');
  context.analyses.restoreOwned(analysisId, owner.id);
  assert.equal(service.open(token, visit).id, analysisId, 'restored: same token works');

  context.users.setDisabled(owner.id, true);
  assert.equal(service.open(token, visit), null, 'owner disabled');
  context.users.setDisabled(owner.id, false);
  assert.equal(service.open(token, visit).id, analysisId, 'owner enabled');

  setSharing(context, false);
  assert.equal(service.open(token, visit), null, 'switch off');
  setSharing(context, true);
  assert.equal(service.open(token, visit).id, analysisId, 'switch on');

  assert.equal(service.open('nope', visit), null, 'unknown token');
  assert.equal(service.open(undefined, visit), null, 'no token');
  assert.equal(context.shares.liveForAnalysis(analysisId).view_count, 4, 'only successful opens are counted');
});

test('views are not recorded for insiders or bots', () => {
  const { context, service, owner, other, admin, analysisId } = setup();
  const { token } = service.share(owner.id, analysisId);
  const share = () => context.shares.liveForAnalysis(analysisId);

  assert.ok(service.open(token, { ip: '1.1.1.1', userAgent: CHROME, viewer: owner }));
  assert.ok(service.open(token, { ip: '1.1.1.1', userAgent: CHROME, viewer: admin }));
  assert.ok(
    service.open(token, { ip: '1.1.1.1', userAgent: 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)' }),
  );
  assert.equal(share().view_count, 0);
  assert.deepEqual(context.shares.views(share().id), []);

  assert.ok(service.open(token, { ip: '203.0.113.7', userAgent: CHROME }));
  assert.equal(share().view_count, 1);
  const [view] = context.shares.views(share().id);
  assert.equal(view.ip, '203.0.113.0');
  assert.equal(view.user_agent, CHROME);
  assert.equal('country' in view, false, 'the unused country column is dropped');

  assert.ok(service.open(token, { ip: '203.0.113.8', userAgent: CHROME, viewer: other }));
  assert.equal(share().view_count, 2, 'another signed-in user is a normal visitor');

  assert.ok(service.open(token, { ip: '203.0.113.9', userAgent: CHROME, record: false }), 'opens unrecorded');
  assert.equal(share().view_count, 2, 'record: false is not counted');
});

test('rotated secret keeps links working and refuses to re-show; sharing again replaces the link', () => {
  const { db, context, service, owner, analysisId } = setup();
  const { token, createdAt } = service.share(owner.id, analysisId);
  const rotated = rotatedService(db);
  assert.equal(rotated.open(token, { userAgent: CHROME }).id, analysisId);
  assert.deepEqual(rotated.linkFor(owner.id, analysisId), { token: null, createdAt });
  assert.equal(context.shares.liveForAnalysis(analysisId).token_hash, hashToken(token));
  const fresh = rotated.share(owner.id, analysisId);
  assert.match(fresh.token, /^[A-Za-z0-9_-]{32}$/, 'never hands out a dead link');
  assert.equal(context.shares.liveForAnalysis(analysisId).token_hash, hashToken(fresh.token));
  assert.equal(rotated.open(token, { userAgent: CHROME }), null, 'the replaced link stops working');
});

test('admin revoke, list, detail and count', () => {
  const { context, service, owner, admin, analysisId } = setup();
  const { token } = service.share(owner.id, analysisId);
  service.open(token, { ip: '5.5.5.5', userAgent: CHROME });
  const shareId = context.shares.liveForAnalysis(analysisId).id;

  assert.equal(service.countLive(), 1);
  const [row] = service.listLive({ limit: 10 });
  assert.equal(row.id, shareId);
  assert.equal(row.owner_email, 'owner@example.com');
  const detail = service.detail(shareId);
  assert.equal(detail.share.id, shareId);
  assert.equal(detail.share.owner_email, 'owner@example.com', 'owner details joined');
  assert.equal(detail.views.length, 1);
  assert.equal(detail.views[0].ip, '5.5.5.0');
  assert.equal(service.detail(999999), null);

  assert.equal(service.revoke(shareId, admin.id), true);
  assert.equal(service.revoke(shareId, admin.id), false);
  assert.equal(context.shares.byId(shareId).revoked_by, admin.id);
  assert.equal(service.countLive(), 0);
  assert.equal(service.open(token, { userAgent: CHROME }), null);
  assert.equal(service.detail(shareId), null, 'no detail for a revoked link');
});

test('tokenForShare gives an admin the public token of a live link only', () => {
  const { db, context, service, owner, admin, analysisId } = setup();
  const { token } = service.share(owner.id, analysisId);
  const shareId = context.shares.liveForAnalysis(analysisId).id;
  assert.equal(service.tokenForShare(shareId), token);
  assert.equal(service.tokenForShare(999999), null);
  const rotated = rotatedService(db);
  assert.equal(rotated.tokenForShare(shareId), null, 'a link that cannot be derived has no token');
  service.revoke(shareId, admin.id);
  assert.equal(service.tokenForShare(shareId), null);
});
