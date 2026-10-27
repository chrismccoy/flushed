import { PATH_TO } from '../config/paths.js';

export function linkOrigin({ publicUrl, host, port }) {
  if (publicUrl) return publicUrl;
  const shownHost = host.includes(':') ? `[${host}]` : host;
  return `http://${shownHost}:${port}`;
}

export function baseUrl(origin) {
  if (!origin) throw new Error('The link origin is not configured.');
  return origin;
}

export const shareUrl = (publicUrl, _req, token) => `${baseUrl(publicUrl)}${PATH_TO.share(token)}`;

export const inviteUrl = (publicUrl, _req, token) => `${baseUrl(publicUrl)}${PATH_TO.invite(token)}`;

export const resetUrl = (publicUrl, _req, token) => `${baseUrl(publicUrl)}${PATH_TO.reset(token)}`;
