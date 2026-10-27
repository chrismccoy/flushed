import { GIF_BYTES, makeJpeg, makePng } from '../../helpers/images.js';

export { GIF_BYTES };

export async function jpegFile(name = 'sample.jpg', { width = 96, height = 72, background = '#c9a227' } = {}) {
  return { name, mimeType: 'image/jpeg', buffer: await makeJpeg({ width, height, background }) };
}

export async function pngFile(name = 'sample.png') {
  return { name, mimeType: 'image/png', buffer: await makePng({ width: 64, height: 64, background: '#5b3a1e' }) };
}

export function gifFile(name = 'animated.gif') {
  return { name, mimeType: 'image/gif', buffer: GIF_BYTES };
}

export function disguisedGifFile(name = 'not-really.png') {
  return { name, mimeType: 'image/png', buffer: GIF_BYTES };
}

export function textFile(name = 'notes.txt', text = 'this is not a photo\n') {
  return { name, mimeType: 'text/plain', buffer: Buffer.from(text) };
}
