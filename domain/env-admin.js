import { ValidationError } from '../lib/errors.js';

export const ENV_ADMIN_MESSAGE = "This admin is set in .env and can't be changed here.";
export const ENV_ADMIN_DELETE_MESSAGE = "Managed in .env. This admin can't be deleted here.";

export function isEnvAdmin(envAdminEmail, user) {
  return Boolean(envAdminEmail && user && user.email === envAdminEmail);
}

export function assertNotEnvAdmin(envAdminEmail, user) {
  if (isEnvAdmin(envAdminEmail, user)) throw new ValidationError(ENV_ADMIN_MESSAGE);
}
