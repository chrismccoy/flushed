import { keysetPage } from '../lib/paging.js';
import { positiveInt } from '../lib/params.js';
import { toResultView } from '../domain/result-view.js';
import { formatUtc } from './format.js';

export function listPage(req, effectiveConfigService, { path, params, fetch }) {
  const beforeId = positiveInt(req.query.before_id) ?? undefined;
  return keysetPage((limit) => fetch({ beforeId, limit }), {
    path,
    params,
    pageSize: effectiveConfigService.pageSize().value,
  });
}


export function toListRow(row, { sharedIds } = {}) {
  const listed = { ...toResultView(row), when: formatUtc(row.created_at) };
  return sharedIds ? { ...listed, shared: sharedIds.has(row.id) } : listed;
}
