import sharp from 'sharp';
import { UnreadableImageError } from './errors.js';
import { UNSUPPORTED_MESSAGE } from './image-types.js';

const MAX_INPUT_PIXELS = 40_000_000;
const MAX_EDGE = 1600;
const JPEG_QUALITY = 85;

export function sniffImageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

export async function prepareImage(buf) {
  if (!sniffImageType(buf)) throw new UnreadableImageError(UNSUPPORTED_MESSAGE);
  try {
    const { data, info } = await sharp(buf, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
      .rotate()
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: JPEG_QUALITY })
      .toBuffer({ resolveWithObject: true });
    return { jpeg: data, width: info.width, height: info.height };
  } catch (cause) {
    throw new UnreadableImageError('This image could not be read.', { cause });
  }
}
