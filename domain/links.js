import { ValidationError } from '../lib/errors.js';

export function linkStatus(row, nowIso) {
  if (row.revoked_at) return 'revoked';
  if (row.used_at) return 'used';
  const expires = toEpochMs(row.expires_at);
  if (Number.isNaN(expires) || expires < toEpochMs(nowIso)) return 'expired';
  return 'pending';
}

const SQLITE_DATETIME = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/;

function toEpochMs(value) {
  if (typeof value !== 'string') return Number.NaN;
  const sqlite = SQLITE_DATETIME.exec(value);
  return Date.parse(sqlite ? `${sqlite[1]}T${sqlite[2]}Z` : value);
}

const PROBLEM_TEXT = Object.freeze({
  invalid: 'is not valid.',
  revoked: 'has been revoked.',
  used: 'has already been used.',
  expired: 'has expired.',
});

export function linkProblem(kind, status) {
  return status === 'pending' ? null : `This ${kind} link ${PROBLEM_TEXT[status]}`;
}

export function createLinkLookup({ byToken, kind, nowIso, refuse = () => null }) {
  const statusOf = (row) => linkStatus(row, nowIso());
  const problemForRow = (row) =>
    row ? (refuse(row) ?? linkProblem(kind, statusOf(row))) : linkProblem(kind, 'invalid');
  return {
    statusOf,
    problemForRow,
    problemForToken: (token) => problemForRow(byToken(token)),
    requireUsable(token) {
      const row = byToken(token);
      const reason = problemForRow(row);
      if (reason) throw new ValidationError(reason);
      return row;
    },
    concurrentUseMessage: () => linkProblem(kind, 'used'),
  };
}
