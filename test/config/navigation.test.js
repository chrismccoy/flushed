import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NAV_GROUPS, navFor } from '../../config/navigation.js';

test('the sidebar lists Dashboard first, then Analyze, then Queue upload', () => {
  const main = NAV_GROUPS.find((group) => !group.admin);
  assert.deepEqual(
    main.links.slice(0, 3).map((link) => link.label),
    ['Dashboard', 'Analyze', 'Queue upload'],
  );
});

test('Trash sits in the main navigation right under History, for users and admins', () => {
  const main = NAV_GROUPS.find((g) => g.key === 'main');
  const keys = main.links.map((l) => l.key);
  assert.equal(keys[keys.indexOf('history') + 1], 'trash');
  const trash = main.links.find((l) => l.key === 'trash');
  assert.deepEqual(
    { label: trash.label, href: trash.href, badgeKey: trash.badgeKey },
    { label: 'Trash', href: '/dashboard/trash', badgeKey: 'trash' },
  );
  for (const role of ['user', 'admin']) {
    assert.ok(
      navFor({ role }).some((g) => g.links.some((l) => l.key === 'trash')),
      role,
    );
  }
});
