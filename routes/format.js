import { MS_PER_DAY } from '../lib/time.js';

export const DELETED_USER = 'Deleted user';

function toDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatUtc(value) {
  const date = toDate(value);
  if (!date) return '';
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export function formatUtcDate(value) {
  const date = toDate(value);
  if (!date) return '';
  return date.toISOString().slice(0, 10);
}

export function purgeDate(trashedAt, retentionDays) {
  const date = toDate(trashedAt);
  return date ? formatUtcDate(date.getTime() + retentionDays * MS_PER_DAY) : '';
}

export const pct = (value) => (Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : '—');
