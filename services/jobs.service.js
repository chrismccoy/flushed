import { delegateMethods } from '../lib/delegate.js';


export function createJobsService({ jobs }) {
  return delegateMethods(jobs, ['byIdForUser', 'activeForUser', 'countActive', 'countFailed']);
}
