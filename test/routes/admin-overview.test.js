import { test } from 'node:test';
import assert from 'node:assert/strict';
import { USERS_LINE_ROLES, toCreditTiles, toKpiTiles } from '../../routes/pages/admin/overview.js';
import { ROLES } from '../../domain/roles.js';

test('toKpiTiles: Users, Queue depth and Failed jobs with the users line and stable data-stat keys', () => {
  const tiles = toKpiTiles({
    userStats: { total: 5, byRole: { admin: 1, user: 4 }, disabled: 2 },
    queueDepth: 3,
    failedJobs: 7,
  });
  assert.deepEqual(tiles, [
    {
      stat: 'users',
      label: 'Users',
      value: 5,
      help: '1 admin, 4 users, 2 disabled',
      icon: 'fa-solid fa-users',
      tone: 'bg-brand-500/10 text-brand-600',
    },
    {
      stat: 'queue_depth',
      label: 'Queue depth',
      value: 3,
      help: 'queued or running',
      icon: 'fa-solid fa-hourglass-half',
      tone: 'bg-amber-50 text-amber-500',
    },
    {
      stat: 'failed_jobs',
      label: 'Failed jobs',
      value: 7,
      help: 'all time',
      icon: 'fa-solid fa-triangle-exclamation',
      tone: 'bg-red-50 text-red-500',
    },
  ]);
});

test('toKpiTiles: a role with no users counts 0', () => {
  const [users] = toKpiTiles({ userStats: { total: 0, byRole: {}, disabled: 0 }, queueDepth: 0, failedJobs: 0 });
  assert.equal(users.help, '0 admins, 0 users, 0 disabled');
});

test('USERS_LINE_ROLES names every role exactly once', () => {
  assert.deepEqual([...USERS_LINE_ROLES].sort(), [...ROLES].sort());
});

test('toCreditTiles: Granted, Removed, Spent and Refunded with their totals', () => {
  assert.deepEqual(toCreditTiles({ granted: 10, removed: 2, spent: 6, refunded: 1 }), [
    { label: 'Granted', value: 10, icon: 'fa-solid fa-circle-plus', tone: 'bg-emerald-50 text-emerald-600' },
    { label: 'Removed', value: 2, icon: 'fa-solid fa-circle-minus', tone: 'bg-slate-100 text-slate-500' },
    { label: 'Spent', value: 6, icon: 'fa-solid fa-coins', tone: 'bg-brand-500/10 text-brand-600' },
    { label: 'Refunded', value: 1, icon: 'fa-solid fa-rotate-left', tone: 'bg-amber-50 text-amber-500' },
  ]);
});
