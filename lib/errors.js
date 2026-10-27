export const ANALYSIS_FAILED_MESSAGE = 'Something went wrong while analyzing your photo. Please try again.';
export const NO_CREDITS_MESSAGE = 'You have no credits left. Ask the admin for more.';
export const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.';

export class AppError extends Error {
  constructor(message, { cause, publicStatus = 500, publicMessage = GENERIC_ERROR_MESSAGE } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = new.target.name;
    this.publicStatus = publicStatus;
    this.publicMessage = publicMessage;
  }
}

export class ValidationError extends AppError {
  constructor(message, options = {}) {
    super(message, { ...options, publicStatus: 400, publicMessage: message });
  }
}

export class UnreadableImageError extends ValidationError {
  constructor(message, options = {}) {
    super(message, options);
    this.publicStatus = 415;
  }
}

export class UploadTooLargeError extends ValidationError {
  constructor(message, options = {}) {
    super(message, options);
    this.publicStatus = 413;
  }
}

export class InvalidCredentialsError extends AppError {
  constructor(message = 'Invalid credentials', options = {}) {
    super(message, {
      ...options,
      publicStatus: 401,
      publicMessage: 'Incorrect email or password.',
    });
  }
}

export class NoCreditsError extends AppError {
  constructor(message = 'No credits', options = {}) {
    super(message, {
      ...options,
      publicStatus: 402,
      publicMessage: NO_CREDITS_MESSAGE,
    });
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Not found', options = {}) {
    super(message, { ...options, publicStatus: 404, publicMessage: 'Not found.' });
  }
}

export class SharingOffError extends AppError {
  constructor(message = 'Public sharing is off', options = {}) {
    super(message, { ...options, publicStatus: 403, publicMessage: 'Sharing is turned off.' });
  }
}

export class QueueFullError extends AppError {
  constructor(message = 'Queue full', options = {}) {
    super(message, {
      ...options,
      publicStatus: 429,
      publicMessage: 'The queue is full. Try again in a minute.',
    });
  }
}

export class NotConfiguredError extends AppError {
  constructor(message = 'Not configured', options = {}) {
    super(message, {
      ...options,
      publicStatus: 503,
      publicMessage: 'Analysis is not set up yet. Ask the admin.',
    });
  }
}

export class ProviderError extends AppError {
  constructor(message, { status, cause } = {}) {
    super(message, { cause, publicStatus: 502, publicMessage: ANALYSIS_FAILED_MESSAGE });
    this.status = status;
  }
}

export function toPublicError(error, fallback = GENERIC_ERROR_MESSAGE) {
  if (error instanceof AppError) {
    return { status: error.publicStatus, message: error.publicMessage };
  }
  return { status: 500, message: fallback };
}
