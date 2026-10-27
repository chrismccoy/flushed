import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { prepareImage, sniffImageType } from '../../lib/image.js';
import { ValidationError } from '../../lib/errors.js';
import { GIF_BYTES, makeJpeg, makePng, makeWebp } from '../helpers/images.js';

test('fixture really carries GPS and orientation', async () => {
  const input = await makeJpeg({ width: 400, height: 300, orientation: 6, gps: true });
  const meta = await sharp(input).metadata();
  assert.ok(meta.exif, 'input has exif');
  assert.ok(input.includes(Buffer.from('Exif')), 'input has Exif segment');
  assert.equal(meta.orientation, 6);
  assert.ok(meta.exif.includes(Buffer.from([0x25, 0x88])) || meta.exif.includes(Buffer.from([0x88, 0x25])));
});

test('rotates upright, resizes to 1600 long edge, strips all metadata', async () => {
  const input = await makeJpeg({ width: 4000, height: 3000, orientation: 6, gps: true });
  const out = await prepareImage(input);
  assert.equal(out.width, 1200);
  assert.equal(out.height, 1600);
  const meta = await sharp(out.jpeg).metadata();
  assert.equal(meta.format, 'jpeg');
  assert.equal(meta.width, 1200);
  assert.equal(meta.height, 1600);
  assert.equal(meta.exif, undefined);
  assert.equal(meta.orientation, undefined);
});

test('does not enlarge a small PNG', async () => {
  const out = await prepareImage(await makePng({ width: 800, height: 600 }));
  assert.equal(out.width, 800);
  assert.equal(out.height, 600);
  assert.equal((await sharp(out.jpeg).metadata()).format, 'jpeg');
});

test('truncated JPEG rejects with generic read error', async () => {
  const full = await makeJpeg({ width: 600, height: 400, quality: 95 });
  const cut = full.subarray(0, Math.floor(full.length / 2));
  await assert.rejects(prepareImage(cut), (err) => {
    assert.ok(err instanceof ValidationError);
    assert.equal(err.message, 'This image could not be read.');
    return true;
  });
});

test('GIF rejects as unsupported type', async () => {
  await assert.rejects(prepareImage(GIF_BYTES), (err) => {
    assert.ok(err instanceof ValidationError);
    assert.equal(err.message, 'Use a JPEG, PNG or WebP photo.');
    return true;
  });
});

test('81 MP image rejects with generic read error, no sharp text leaked', async () => {
  const big = await makeJpeg({ width: 9000, height: 9000, quality: 10 });
  await assert.rejects(prepareImage(big), (err) => {
    assert.ok(err instanceof ValidationError);
    assert.equal(err.message, 'This image could not be read.');
    assert.doesNotMatch(err.message, /pixel|limit/i);
    return true;
  });
});

test('sniffImageType detects by magic bytes', async () => {
  assert.equal(sniffImageType(await makeJpeg()), 'image/jpeg');
  assert.equal(sniffImageType(await makePng()), 'image/png');
  assert.equal(sniffImageType(await makeWebp()), 'image/webp');
  assert.equal(sniffImageType(GIF_BYTES), null);
  assert.equal(sniffImageType(Buffer.alloc(4)), null);
  assert.equal(sniffImageType('nope'), null);
});
