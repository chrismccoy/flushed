import sharp from 'sharp';

export const GIF_BYTES = Buffer.from('R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64');

function solid(width, height, background) {
  return sharp({ create: { width, height, channels: 3, background } });
}

export async function makeJpeg({
  width = 64,
  height = 48,
  background = '#888888',
  orientation,
  gps = false,
  quality = 80,
} = {}) {
  let img = solid(width, height, background);
  if (gps) {
    img = img.withExif({
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '51/1 30/1 0/1',
        GPSLongitudeRef: 'W',
        GPSLongitude: '0/1 7/1 0/1',
      },
    });
  }
  if (orientation) img = img.withMetadata({ orientation });
  return img.jpeg({ quality }).toBuffer();
}

export async function makePng({ width = 800, height = 600, background = '#336699' } = {}) {
  return solid(width, height, background).png().toBuffer();
}

export async function makeWebp({ width = 8, height = 8, background = '#ffffff' } = {}) {
  return solid(width, height, background).webp().toBuffer();
}
