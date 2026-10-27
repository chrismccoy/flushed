import { delegateMethods } from '../lib/delegate.js';


export function createResultsService({ analyses }) {
  return {
    ...delegateMethods(analyses, [
      'forUser',
      'byId',
      'byIdIncludingTrashed',
      'all',
      'countBySampleType',
      'trashedForUser',
      'countTrashed',
      'trashOwned',
      'restoreOwned',
      'purgeOwned',
      'emptyTrash',
    ]),
    trashAsAdmin: (id) => analyses.trashById(id),
  };
}
