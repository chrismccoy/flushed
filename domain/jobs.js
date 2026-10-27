import { deepFreeze } from '../lib/deep-freeze.js';

export const JOB_STATUS = deepFreeze({ pending: 'pending', running: 'running', done: 'done', failed: 'failed' });

export const ACTIVE_JOB_STATUSES = deepFreeze([JOB_STATUS.pending, JOB_STATUS.running]);

export const isActiveJob = (job) => ACTIVE_JOB_STATUSES.includes(job.status);
