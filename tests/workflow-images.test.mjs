import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { prepareWorkflowImages } from '../apps/server/workflow-images.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const remote = 'https://cbu01.alicdn.com/img/product.png';
const filepath = (root, url) => path.join(root, url.slice(1));
async function fixture(t) {
  await mkdir(path.join(ROOT, 'tmp'), { recursive: true });
  const root = await mkdtemp(path.join(ROOT, 'tmp', 'test-workflow-images-'));
  t.after(() => {
    assert.ok(path.resolve(root).startsWith(path.resolve(ROOT, 'tmp') + path.sep));
    return rm(root, { recursive: true, force: true });
  });
  return root;
}
const png = (width = 120, height = 60) => sharp({ create: { width, height, channels: 4, background: { r: 20, g: 80, b: 130, alpha: 0 } } }).png().toBuffer();
const virtualFetch = (bytes) => async (url, options) => {
  assert.equal(url, remote);
  assert.equal(options.redirect, 'error');
  assert.ok(options.signal instanceof AbortSignal);
  return new Response(bytes);
};
const prepare = (root, images, fetchImpl, workflowId = 'workflow-test') => prepareWorkflowImages({ root, workflowId, images, fetchImpl });

test('remote PNG is normalized within 1600px and exact original bytes are retained', async (t) => {
  const root = await fixture(t);
  const bytes = await png(3200, 1600);
  const result = await prepare(root, [remote], virtualFetch(bytes));
  assert.equal(result.processed, true);
  assert.equal(result.results[0].status, 'processed');
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(await readFile(filepath(root, result.results[0].originalLocalUrl)), bytes);
  assert.match(result.results[0].originalLocalUrl, /\.png$/);
  assert.match(result.images[0], /\.jpg$/);
  const meta = await sharp(await readFile(filepath(root, result.images[0]))).metadata();
  assert.deepEqual([meta.width, meta.height, meta.format], [1600, 800, 'jpeg']);
});

test('small transparent images are not enlarged and are flattened on white', async (t) => {
  const root = await fixture(t);
  const result = await prepare(root, [remote], virtualFetch(await png()));
  const { data, info } = await sharp(await readFile(filepath(root, result.images[0]))).raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height, info.channels], [120, 60, 3]);
  assert.deepEqual([...data.subarray(0, 3)], [255, 255, 255]);
});

test('JPEG orientation is applied and metadata removed without overwriting JPEG original', async (t) => {
  const root = await fixture(t);
  const bytes = await sharp({ create: { width: 100, height: 40, channels: 3, background: '#f00' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const result = await prepare(root, [remote], virtualFetch(bytes));
  const record = result.results[0];
  assert.notEqual(record.originalLocalUrl, record.processedUrl);
  assert.deepEqual(await readFile(filepath(root, record.originalLocalUrl)), bytes);
  const meta = await sharp(await readFile(filepath(root, record.processedUrl))).metadata();
  assert.deepEqual([meta.width, meta.height], [40, 100]);
  assert.equal(meta.orientation, undefined);
  assert.equal(meta.exif, undefined);
});

test('local safe UUID WebP input is normalized and original file remains intact', async (t) => {
  const root = await fixture(t);
  await mkdir(path.join(root, 'media'));
  const local = `/media/${randomUUID()}.webp`;
  const bytes = await sharp(await png()).webp().toBuffer();
  await writeFile(filepath(root, local), bytes);
  const result = await prepare(root, [local], () => { throw new Error('network must not be used'); });
  assert.equal(result.processed, true);
  assert.deepEqual(await readFile(filepath(root, local)), bytes);
  assert.deepEqual(await readFile(filepath(root, result.results[0].originalLocalUrl)), bytes);
  assert.equal((await sharp(await readFile(filepath(root, result.images[0]))).metadata()).format, 'jpeg');
});

test('duplicates, retries, and concurrent calls reuse verified saved files', async (t) => {
  const root = await fixture(t);
  const bytes = await png();
  let calls = 0;
  const fetchImpl = async (...args) => { calls++; return virtualFetch(bytes)(...args); };
  const [first, concurrent] = await Promise.all([prepare(root, [remote, remote], fetchImpl), prepare(root, [remote], fetchImpl)]);
  const retry = await prepare(root, [remote], () => { throw new Error('cache should avoid fetch'); });
  assert.equal(calls, 1);
  assert.equal(first.results[1].status, 'reused');
  assert.equal(concurrent.results[0].status, 'reused');
  assert.equal(retry.results[0].status, 'reused');
  assert.equal(retry.images[0], first.images[0]);
  assert.deepEqual(first.images, [retry.images[0], retry.images[0]]);
  assert.equal((await readdir(path.join(root, 'media'))).length, 3);
});

test('corrupt cached output is regenerated and workflows have separate manifests', async (t) => {
  const root = await fixture(t);
  const bytes = await png();
  let calls = 0;
  const fetchImpl = async (...args) => { calls++; return virtualFetch(bytes)(...args); };
  const first = await prepare(root, [remote], fetchImpl);
  await writeFile(filepath(root, first.images[0]), 'corrupt');
  const repaired = await prepare(root, [remote], fetchImpl);
  assert.equal(repaired.results[0].status, 'processed');
  assert.notEqual(repaired.images[0], first.images[0]);
  await prepare(root, [remote], fetchImpl, 'other-workflow');
  assert.equal(calls, 3);
});

test('other hosts, credentials, ports, insecure URLs and unsafe local paths never fetch', async (t) => {
  const root = await fixture(t);
  const inputs = ['https://example.com/a.jpg', 'https://evilalicdn.com/a.jpg', 'https://alicdn.com.evil.com/a.jpg', 'https://user:secret@alicdn.com/a.jpg', 'https://alicdn.com:444/a.jpg', 'http://alicdn.com/a.jpg', '/media/../data/secret.jpg', '/media/not-a-uuid.png', 'file:///E:/secret.jpg', 'data:image/png;base64,AAAA', 'https://127.0.0.1/a.jpg'];
  const result = await prepare(root, inputs, () => { throw new Error('must not fetch'); });
  assert.deepEqual(result.images, inputs);
  assert.ok(result.results.every((item) => item.status === 'skipped'));
  assert.equal(result.warnings.length, inputs.length);
  assert.equal(result.processed, false);
});

test('bare CDN and explicit HTTPS port 443 are allowed', async (t) => {
  const root = await fixture(t);
  const result = await prepare(root, ['https://alicdn.com:443/a'], async (url) => {
    assert.equal(url, 'https://alicdn.com/a');
    return new Response(await png());
  });
  assert.equal(result.processed, true);
});

test('redirects and HTTP failures preserve URLs with explicit per-image failure', async (t) => {
  const root = await fixture(t);
  for (const response of [{ ok: false, status: 302 }, { ok: true, status: 200, redirected: true }]) {
    const result = await prepare(root, [remote], async () => response);
    assert.equal(result.results[0].status, 'failed');
    assert.equal(result.processed, false);
    assert.deepEqual(result.images, [remote]);
    assert.equal(result.warnings.length, 1);
  }
});

test('both declared oversize and streamed oversize are rejected before decode', async (t) => {
  const root = await fixture(t);
  let cancelled = false;
  const oversized = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(8 * 1024 * 1024));
      controller.enqueue(new Uint8Array(1));
    },
    cancel() { cancelled = true; },
  });
  for (const response of [new Response('x', { headers: { 'content-length': String(8 * 1024 * 1024 + 1) } }), new Response(oversized)]) {
    const result = await prepare(root, [remote], async () => response);
    assert.equal(result.results[0].status, 'failed');
    assert.match(result.results[0].message, /8 MiB/);
    assert.equal(result.processed, false);
  }
  assert.equal(cancelled, true);
});

test('malformed, SVG, GIF and over-40MP images fail individually while a valid image succeeds', async (t) => {
  const root = await fixture(t);
  const huge = await png(6400, 6400);
  const inputs = [Buffer.from('not an image'), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), Buffer.from('GIF89a'), Buffer.from([0xff, 0xd8, 0xff, 0x00]), huge, await png()];
  const urls = inputs.map((_, i) => `https://alicdn.com/${i}`);
  const result = await prepare(root, urls, async (url) => new Response(inputs[Number(new URL(url).pathname.slice(1))]));
  assert.deepEqual(result.results.map((item) => item.status), ['failed', 'failed', 'failed', 'failed', 'failed', 'processed']);
  assert.equal(result.processed, false);
  assert.deepEqual(result.images.slice(0, 5), urls.slice(0, 5));
  assert.equal(result.warnings.length, 5);
});

test('normalization preserves rendered image text and does not claim OCR or translation', async (t) => {
  const root = await fixture(t);
  // Draw a synthetic bitmap directly, avoiding installed fonts or C-drive font caches.
  const letters = {
    T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
    E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
    S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
    ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
    2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
    0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
    6: ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  };
  const pixels = Buffer.alloc(250 * 80 * 3, 255);
  [...'TEST 2026'].forEach((letter, index) => letters[letter].forEach((row, y) => [...row].forEach((pixel, x) => {
    if (pixel === '1') for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) {
      const position = ((y * 3 + 20 + dy) * 250 + index * 24 + 10 + x * 3 + dx) * 3;
      pixels.fill(0, position, position + 3);
    }
  })));
  const textImage = await sharp(pixels, { raw: { width: 250, height: 80, channels: 3 } }).png()
    .withMetadata({ exif: { IFD0: { ImageDescription: 'TEST 2026 original image text' } } }).toBuffer();
  const result = await prepare(root, [remote], virtualFetch(textImage));
  const actual = await readFile(filepath(root, result.images[0]));
  const expected = await sharp(textImage).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
  assert.deepEqual(actual, expected);
  assert.equal((await sharp(actual).metadata()).exif, undefined);
  assert.deepEqual(Object.keys(result.results[0]).sort(), ['originalLocalUrl', 'originalUrl', 'processedUrl', 'status']);
});

test('empty input is not reported complete and more than 30 images are rejected without fetch', async (t) => {
  const root = await fixture(t);
  const result = await prepare(root, [], () => { throw new Error('no fetch'); });
  assert.deepEqual(result, { images: [], results: [], processed: false, warnings: [] });
  await assert.rejects(prepare(root, Array(31).fill(remote), () => { throw new Error('no fetch'); }), /30/);
});
