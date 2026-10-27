import { deepFreeze } from '../lib/deep-freeze.js';

export const ADMIN_PREFIX = '/admin';

export const ADMIN_ROUTES = deepFreeze({
  overview: '/',
  users: '/users',
  invites: '/invites',
  prompts: '/prompts',
  explanations: '/explanations',
  blocks: '/blocks',
  results: '/results',
  shares: '/shares',
  evaluation: '/evaluation',
  settings: '/settings',
});

const ADMIN_PATHS = Object.fromEntries(
  Object.entries(ADMIN_ROUTES).map(([key, route]) => [key, route === '/' ? ADMIN_PREFIX : `${ADMIN_PREFIX}${route}`]),
);

export const PATHS = deepFreeze({
  front: '/',
  login: '/login',
  logout: '/logout',
  account: '/account',
  accountPassword: '/account/password',
  dashboard: '/dashboard',
  analyze: '/analyze',
  queue: '/dashboard/analyze',
  history: '/dashboard/history',
  trash: '/dashboard/trash',
  jobs: '/dashboard/jobs',
  share: '/s',
  invite: '/invite',
  reset: '/reset',
  admin: ADMIN_PATHS,
});

function segment(value) {
  const text = String(value);
  return /^:\w+$/.test(text) ? text : encodeURIComponent(text);
}

function itemPath(prefix) {
  return (id, action) => (action ? `${prefix}/${segment(id)}/${segment(action)}` : `${prefix}/${segment(id)}`);
}

export const PATH_TO = Object.freeze({
  historyItem: itemPath(PATHS.history),
  trashItem: itemPath(PATHS.trash),
  trashEmpty: () => `${PATHS.trash}/empty`,
  job: itemPath(PATHS.jobs),
  share: (token) => `${PATHS.share}/${encodeURIComponent(token)}`,
  invite: (token) => `${PATHS.invite}/${encodeURIComponent(token)}`,
  reset: (token) => `${PATHS.reset}/${encodeURIComponent(token)}`,
  adminUser: itemPath(ADMIN_PATHS.users),
  adminInvite: itemPath(ADMIN_PATHS.invites),
  adminResult: itemPath(ADMIN_PATHS.results),
  adminShare: itemPath(ADMIN_PATHS.shares),
  block: itemPath(ADMIN_PATHS.blocks),
  blockRestore: (block, version) => `${ADMIN_PATHS.blocks}/${segment(block)}/restore/${segment(version)}`,
  blockDiff: (block, a, b) =>
    `${ADMIN_PATHS.blocks}/${segment(block)}/diff?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`,
});
