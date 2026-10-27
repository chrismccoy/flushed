import { deepFreeze } from '../lib/deep-freeze.js';
import { isAdmin } from '../domain/roles.js';
import { PATHS } from './paths.js';


export const NAV_GROUPS = deepFreeze([
  {
    key: 'main',
    title: 'Main',
    links: [
      { key: 'dashboard', label: 'Dashboard', href: PATHS.dashboard, icon: 'fa-solid fa-gauge-high' },
      { key: 'analyze', label: 'Analyze', href: PATHS.front, icon: 'fa-solid fa-camera' },
      { key: 'queue', label: 'Queue upload', href: PATHS.queue, icon: 'fa-solid fa-layer-group' },
      { key: 'history', label: 'History', href: PATHS.history, icon: 'fa-solid fa-clock-rotate-left' },
      { key: 'trash', label: 'Trash', href: PATHS.trash, icon: 'fa-regular fa-trash-can', badgeKey: 'trash' },
      { key: 'account', label: 'Account', href: PATHS.account, icon: 'fa-solid fa-user' },
    ],
  },
  {
    key: 'admin',
    title: 'Admin',
    admin: true,
    links: [
      { key: 'admin', label: 'Overview', href: PATHS.admin.overview, icon: 'fa-solid fa-chart-simple' },
      { key: 'admin-users', label: 'Users', href: PATHS.admin.users, icon: 'fa-solid fa-users' },
      { key: 'admin-invites', label: 'Invites', href: PATHS.admin.invites, icon: 'fa-solid fa-user-plus' },
      { key: 'admin-prompts', label: 'Prompts', href: PATHS.admin.prompts, icon: 'fa-solid fa-file-pen' },
      {
        key: 'admin-explanations',
        label: 'Explanations',
        href: PATHS.admin.explanations,
        icon: 'fa-solid fa-book-medical',
      },
      { key: 'admin-results', label: 'Results', href: PATHS.admin.results, icon: 'fa-solid fa-list-check' },
      {
        key: 'admin-shares',
        label: 'Shared links',
        href: PATHS.admin.shares,
        icon: 'fa-solid fa-link',
        badgeKey: 'shares',
      },
      { key: 'admin-evaluation', label: 'Evaluation', href: PATHS.admin.evaluation, icon: 'fa-solid fa-microscope' },
      { key: 'admin-settings', label: 'Settings', href: PATHS.admin.settings, icon: 'fa-solid fa-gear' },
    ],
  },
]);

export function navFor(user) {
  if (!user) return [];
  return NAV_GROUPS.filter((group) => !group.admin || isAdmin(user));
}
