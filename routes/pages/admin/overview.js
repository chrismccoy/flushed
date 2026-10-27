import { Router } from 'express';
import { ADMIN_ROUTES } from '../../../config/paths.js';
import { ADMIN, ROLE_LABELS, USER } from '../../../domain/roles.js';
import { renderInShell } from '../../respond.js';
import { plural } from '../../../lib/plural.js';

export const USERS_LINE_ROLES = Object.freeze([ADMIN, USER]);

function usersLine(stats) {
  const roles = USERS_LINE_ROLES.map((role) => plural(stats.byRole[role] ?? 0, ROLE_LABELS[role].toLowerCase()));
  return [...roles, `${stats.disabled} disabled`].join(', ');
}

export function toKpiTiles({ userStats, queueDepth, failedJobs }) {
  return [
    {
      stat: 'users',
      label: 'Users',
      value: userStats.total,
      help: usersLine(userStats),
      icon: 'fa-solid fa-users',
      tone: 'bg-brand-500/10 text-brand-600',
    },
    {
      stat: 'queue_depth',
      label: 'Queue depth',
      value: queueDepth,
      help: 'queued or running',
      icon: 'fa-solid fa-hourglass-half',
      tone: 'bg-amber-50 text-amber-500',
    },
    {
      stat: 'failed_jobs',
      label: 'Failed jobs',
      value: failedJobs,
      help: 'all time',
      icon: 'fa-solid fa-triangle-exclamation',
      tone: 'bg-red-50 text-red-500',
    },
  ];
}

export function toCreditTiles(totals) {
  return [
    {
      label: 'Granted',
      value: totals.granted,
      icon: 'fa-solid fa-circle-plus',
      tone: 'bg-emerald-50 text-emerald-600',
    },
    { label: 'Removed', value: totals.removed, icon: 'fa-solid fa-circle-minus', tone: 'bg-slate-100 text-slate-500' },
    { label: 'Spent', value: totals.spent, icon: 'fa-solid fa-coins', tone: 'bg-brand-500/10 text-brand-600' },
    { label: 'Refunded', value: totals.refunded, icon: 'fa-solid fa-rotate-left', tone: 'bg-amber-50 text-amber-500' },
  ];
}

export function createAdminOverviewRouter({ usersService, creditsService, resultsService, jobsService }) {
  const router = Router();

  router.get(ADMIN_ROUTES.overview, (_req, res) => {
    renderInShell(res, 'pages/admin/overview', {
      title: 'Overview',
      tiles: toKpiTiles({
        userStats: usersService.stats(),
        queueDepth: jobsService.countActive(),
        failedJobs: jobsService.countFailed(),
      }),
      creditTiles: toCreditTiles(creditsService.totals()),
      analysesByType: resultsService.countBySampleType(),
    });
  });

  return router;
}
