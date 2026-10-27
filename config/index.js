import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { ALL_EFFORTS, DEFAULT_EFFORT, OPENAI_MODELS, DEFAULT_MODEL, currentModel } from './models.js';
import { BYTES_PER_MB } from '../lib/size.js';
import { MIN_PASSWORD_LENGTH } from '../domain/limits.js';
import { deepFreeze } from '../lib/deep-freeze.js';
import { PROJECT_ROOT } from './root.js';
import { parseKey } from '../lib/secret-box.js';
import { EMAIL_PATTERN, normalizeEmail } from '../lib/email.js';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, MIN_PAGE_SIZE } from '../lib/paging.js';
import { digitsInt } from '../lib/params.js';

const MAX_PORT = 65535;
const MAX_OPENAI_RETRIES = 10;

const MAX_DAYS = 3650;
const MAX_UPLOAD_MB_LIMIT = 50;
const MAX_RATE_LIMIT_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_QUEUE_CONCURRENCY = 16;

function envInt(value, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const parsed = digitsInt(String(value ?? '').trim());
  return parsed !== null && parsed >= min && parsed <= max ? parsed : fallback;
}

function firstSet(...values) {
  return values.find((value) => String(value ?? '').trim() !== '');
}

function envOneOf(value, allowed, fallback) {
  const trimmed = value?.trim();
  return allowed.includes(trimmed) ? trimmed : fallback;
}

function trustSetting(value) {
  const trimmed = (value ?? '').trim();
  if (trimmed === '' || trimmed === '0' || trimmed === 'false') return false;
  if (trimmed === 'true') return true;
  return digitsInt(trimmed) ?? trimmed;
}

function resolveDatabasePath(value) {
  const raw = (value ?? '').trim();
  if (!raw) return path.join(PROJECT_ROOT, 'data', 'flushed.sqlite');
  if (raw === ':memory:') return raw;
  return path.resolve(PROJECT_ROOT, raw);
}

export function readEnvFile(file = path.join(PROJECT_ROOT, '.env')) {
  try {
    return parseEnv(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

const MALFORMED_SECRETS_KEY = 'SETTINGS_ENC_KEY must be 32 bytes, given as 64 hex chars or base64.';

const LOAD_PROBLEMS = 'loadProblems';


export function loadConfig(source, { envFile = source === undefined } = {}) {
  const base = source ?? process.env;
  const withFile = envFile && base.FLUSHED_SKIP_ENV_FILE !== '1';
  const env = withFile ? { ...readEnvFile(), ...base } : base;

  const isProduction = env.NODE_ENV === 'production';
  const trustProxy = trustSetting(env.TRUST_PROXY);
  const rawEnvModel = env.OPENAI_MODEL?.trim();
  const envModel = currentModel(rawEnvModel);
  const publicFormMax = envInt(firstSet(env.RATE_LIMIT_PUBLIC_FORM_MAX, env.RATE_LIMIT_LOGIN_MAX), 10);
  const secretsKey = parseKey(env.SETTINGS_ENC_KEY);

  const config = {
    env: env.NODE_ENV ?? 'development',
    isProduction,
    port: envInt(env.PORT, 3000, { max: MAX_PORT }),
    host: env.HOST || '127.0.0.1',
    trustProxy,
    publicUrl: (env.PUBLIC_URL ?? '').replace(/\/+$/, '') || null,
    session: {
      secret: env.SESSION_SECRET ?? '',
      days: envInt(env.SESSION_DAYS, 30, { max: MAX_DAYS }),
      cookieSecure: isProduction || trustProxy !== false || env.COOKIE_SECURE === 'true',
    },
    openai: {
      apiKey: env.OPENAI_API_KEY ?? '',
      model: envOneOf(envModel, OPENAI_MODELS, DEFAULT_MODEL),
      modelFromEnv: OPENAI_MODELS.includes(envModel),
      modelRenamedFrom: OPENAI_MODELS.includes(envModel) && envModel !== rawEnvModel ? rawEnvModel : null,
      effort: envOneOf(env.OPENAI_REASONING_EFFORT, ALL_EFFORTS, DEFAULT_EFFORT),
      baseUrl: env.OPENAI_BASE_URL || undefined,
      timeoutMs: envInt(env.OPENAI_TIMEOUT_MS, 120_000),
      maxRetries: envInt(env.OPENAI_MAX_RETRIES, 1, { min: 0, max: MAX_OPENAI_RETRIES }),
    },
    admin: {
      email: normalizeEmail(env.ADMIN_EMAIL) || null,
      password: env.ADMIN_PASSWORD || null,
      name: (env.ADMIN_NAME ?? '').trim() || 'Admin',
    },
    secretsKey,
    databasePath: resolveDatabasePath(env.DATABASE_PATH),
    maxUploadBytes: envInt(env.MAX_UPLOAD_MB, 10, { max: MAX_UPLOAD_MB_LIMIT }) * BYTES_PER_MB,
    rateLimit: {
      publicFormMax,
      shareMax: envInt(env.RATE_LIMIT_SHARE_MAX, publicFormMax),
      analyzeMax: envInt(env.RATE_LIMIT_ANALYZE_MAX, 20),
      windowMs: envInt(env.RATE_LIMIT_WINDOW_MS, 900_000, { max: MAX_RATE_LIMIT_WINDOW_MS }),
    },
    queue: {
      maxTotal: envInt(env.QUEUE_MAX_TOTAL, 20),
      maxPerUser: envInt(env.QUEUE_MAX_PER_USER, 3),
      concurrency: envInt(env.QUEUE_CONCURRENCY, 2, { max: MAX_QUEUE_CONCURRENCY }),
    },
    itemsPerPage: envInt(env.ITEMS_PER_PAGE, DEFAULT_PAGE_SIZE, { min: MIN_PAGE_SIZE, max: MAX_PAGE_SIZE }),
    trash: {
      retentionDays: envInt(env.TRASH_RETENTION_DAYS, 30, { max: MAX_DAYS }),
    },
  };
  const loadProblems = String(env.SETTINGS_ENC_KEY ?? '').trim() && !secretsKey ? [MALFORMED_SECRETS_KEY] : [];
  Object.defineProperty(config, LOAD_PROBLEMS, { value: Object.freeze(loadProblems), enumerable: false });
  return deepFreeze(config);
}

export function assertConfig(config) {
  const problems = [...(config[LOAD_PROBLEMS] ?? [])];

  const { email, password } = config.admin ?? {};
  if (Boolean(email) !== Boolean(password)) {
    problems.push('ADMIN_EMAIL and ADMIN_PASSWORD must be set together.');
  } else if (email) {
    if (!EMAIL_PATTERN.test(email)) problems.push('ADMIN_EMAIL must be a valid email address.');
    if (!password.trim()) {
      problems.push('ADMIN_PASSWORD must not be only spaces.');
    } else if (password.length < MIN_PASSWORD_LENGTH) {
      problems.push(`ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters.`);
    }
  }

  if (config.isProduction) {
    if (!config.session.secret) {
      problems.push('SESSION_SECRET must be set to a unique random value in production.');
    }
    if (!email && !password) {
      problems.push('ADMIN_EMAIL and ADMIN_PASSWORD must be set in production.');
    }
    if (!config.publicUrl) {
      problems.push('PUBLIC_URL must be set in production (the base of invite and reset links).');
    }
  }

  if (problems.length) {
    throw new Error(`Invalid configuration:\n- ${problems.join('\n- ')}`);
  }
}
