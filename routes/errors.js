import { AppError, GENERIC_ERROR_MESSAGE, toPublicError } from '../lib/errors.js';
import { jsonError, notFound, renderPublic, wantsJson } from './respond.js';

const BODY_ERRORS = {
  'entity.too.large': { status: 413, message: 'That request is too large.' },
  'entity.parse.failed': { status: 400, message: 'That request could not be read.' },
  'parameters.too.many': { status: 413, message: 'That request is too large.' },
};

export function notFoundHandler(req, res) {
  return notFound(res, { api: wantsJson(req) });
}

export function errorHandler(logger) {
  return (error, req, res, _next) => {
    const known = BODY_ERRORS[error?.type];
    const { status, message } = known ?? toPublicError(error, GENERIC_ERROR_MESSAGE);
    if (status >= 500) {
      logger.error('request failed', {
        method: req.method,
        path: req.path,
        error: error?.name,
        detail: error instanceof AppError ? undefined : error?.message,
      });
    }
    if (res.headersSent) return res.end();
    if (wantsJson(req)) return jsonError(res, status, message);
    return renderPublic(res.status(status), 'pages/error', { title: 'Something went wrong', message });
  };
}
