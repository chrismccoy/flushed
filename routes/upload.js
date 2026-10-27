import multer from 'multer';
import { SAMPLE_TYPES_TEXT, sampleTypeOr } from '../domain/categories.js';
import {
  ANALYSIS_FAILED_MESSAGE,
  AppError,
  UnreadableImageError,
  UploadTooLargeError,
  ValidationError,
  toPublicError,
} from '../lib/errors.js';
import { rateLimit } from './rate-limit.js';
import { prepareImage, sniffImageType } from '../lib/image.js';
import { requireCsrf } from './csrf.js';
import { toMb } from '../lib/size.js';
import { NO_PHOTO_MESSAGE, UNSUPPORTED_MESSAGE, tooLargeMessage } from '../domain/upload-copy.js';

const ANALYZE_LIMIT_MESSAGE = 'Too many requests. Try again in a few minutes.';

const UPLOAD_FAILURE = Symbol('uploadFailure');

function reasonFor(error, maxBytes) {
  if (error.code === 'LIMIT_FILE_SIZE') {
    return new UploadTooLargeError(tooLargeMessage(toMb(maxBytes)), { cause: error });
  }
  return new ValidationError('The upload could not be read. Choose one photo and try again.', { cause: error });
}

export function analyzeLimit(limiter, onRefused) {
  return rateLimit({
    limiter,
    key: (req) => `analyze:${req.user.id}`,
    message: ANALYZE_LIMIT_MESSAGE,
    ...(onRefused && { onRefused }),
  });
}

export function uploadSingle(maxUploadBytes) {
  const parser = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxUploadBytes, files: 1, fields: 4 },
  }).single('image');

  return [
    (req, res, next) => {
      parser(req, res, (error) => {
        if (error) req[UPLOAD_FAILURE] = reasonFor(error, maxUploadBytes);
        next();
      });
    },
    requireCsrf,
  ];
}

export function publicUploadError(error, logger, label) {
  const { status, message } = toPublicError(error, ANALYSIS_FAILED_MESSAGE);
  if (!(error instanceof AppError) || status >= 500) {
    logger.error(label, { name: error?.name, status: error?.status });
  }
  return { status, message };
}

export async function prepareUpload(req) {
  if (req[UPLOAD_FAILURE]) throw req[UPLOAD_FAILURE];
  const sampleType = String(req.body?.sample_type ?? '');
  if (!sampleTypeOr(sampleType)) throw new ValidationError(`Choose ${SAMPLE_TYPES_TEXT}.`);
  const upload = req.file?.buffer;
  if (!upload?.length) throw new ValidationError(NO_PHOTO_MESSAGE);
  if (!sniffImageType(upload)) throw new UnreadableImageError(UNSUPPORTED_MESSAGE);
  const { jpeg } = await prepareImage(upload);
  return { sampleType, jpeg };
}
