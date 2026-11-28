import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, lstat } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const VERSION = 1;
const LOCAL_IMAGE = /^\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$/i;
const locks = new Map();
const digest = (value) => createHash('sha256').update(value).digest('hex');
const mediaPath = (root, url) => path.join(root, 'media', url.slice('/media/'.length));

function remoteUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      (!url.port || url.port === '443') &&
      (url.hostname === 'alicdn.com' || url.hostname.endsWith('.alicdn.com')) ? url : null;
  } catch { return null; }
}

function imageFormat(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  throw new Error('仅支持 JPEG、PNG、WebP 图片，未处理原图');
}

async function download(url, fetchImpl) {
  const response = await fetchImpl(url.href, { redirect: 'error', signal: AbortSignal.timeout(20_000) });
  if (!response.ok || response.redirected) throw new Error(`图片下载失败（HTTP ${response.status || '重定向'}）`);
  const size = Number(response.headers?.get('content-length'));
  if (Number.isFinite(size) && size > MAX_BYTES) {
    await response.body?.cancel?.();
    throw new Error('图片超过 8 MiB 限制');
  }
  if (!response.body || typeof response.body[Symbol.asyncIterator] !== 'function') throw new Error('图片下载未提供可读取的数据流');
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.byteLength;
    if (total > MAX_BYTES) throw new Error('图片超过 8 MiB 限制');
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks, total);
}

async function validCache(root, entry) {
  if (!entry || !LOCAL_IMAGE.test(entry.originalLocalUrl || '') || !LOCAL_IMAGE.test(entry.processedUrl || '')) return false;
  try {
    const [original, processed] = await Promise.all([
      readFile(mediaPath(root, entry.originalLocalUrl)), readFile(mediaPath(root, entry.processedUrl)),
    ]);
    return original.length <= MAX_BYTES && digest(original) === entry.originalDigest && digest(processed) === entry.processedDigest;
  } catch { return false; }
}

async function prepare({ root, workflowId, images, fetchImpl }) {
  const media = path.join(root, 'media');
  await mkdir(media, { recursive: true });
  const manifestPath = path.join(media, `workflow-images-${digest(workflowId)}.json`);
  let manifest = { version: VERSION, entries: {} };
  try {
    const saved = JSON.parse(await readFile(manifestPath, 'utf8'));
    if (saved?.version === VERSION && saved.entries && typeof saved.entries === 'object' && !Array.isArray(saved.entries)) manifest = saved;
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }
  const results = [];
  const warnings = [];
  const output = [];
  for (const originalUrl of images) {
    const local = typeof originalUrl === 'string' && LOCAL_IMAGE.test(originalUrl);
    const remote = typeof originalUrl === 'string' ? remoteUrl(originalUrl) : null;
    if (!local && !remote) {
      const message = '仅自动处理本地 JPEG/PNG/WebP 或 HTTPS alicdn.com 图片；此图片保留原地址，请人工检查';
      output.push(originalUrl);
      results.push({ originalUrl, status: 'skipped', message });
      warnings.push(message);
      continue;
    }
    const key = digest(`${VERSION}\n${originalUrl}`);
    try {
      // A local file may be edited or replaced while retaining its URL.
      let sourceBytes;
      if (local) {
        const info = await lstat(mediaPath(root, originalUrl));
        if (!info.isFile() || info.size > MAX_BYTES) throw new Error('本地图片不存在或超过 8 MiB 限制');
        sourceBytes = await readFile(mediaPath(root, originalUrl));
        if (sourceBytes.length > MAX_BYTES) throw new Error('图片超过 8 MiB 限制');
      }
      const cached = manifest.entries[key];
      if ((!local || digest(sourceBytes) === cached?.originalDigest) && await validCache(root, cached)) {
        output.push(cached.processedUrl);
        results.push({ originalUrl, originalLocalUrl: cached.originalLocalUrl, processedUrl: cached.processedUrl, status: 'reused' });
        continue;
      }
      sourceBytes ||= await download(remote, fetchImpl);
      const format = imageFormat(sourceBytes);
      const decoder = sharp(sourceBytes, { limitInputPixels: MAX_PIXELS, failOn: 'warning' });
      const metadata = await decoder.metadata();
      if (!['jpeg', 'png', 'webp'].includes(metadata.format) || metadata.format !== format || !metadata.width || !metadata.height ||
          metadata.width * metadata.height > MAX_PIXELS || (metadata.pages || 1) > 1) {
        throw new Error('图片格式、尺寸或动画不受支持，未处理原图');
      }
      const processedBytes = await decoder.rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
      const originalLocalUrl = `/media/${randomUUID()}.${format === 'jpeg' ? 'jpg' : format}`;
      const processedUrl = `/media/${randomUUID()}.jpg`;
      await writeFile(mediaPath(root, originalLocalUrl), sourceBytes, { flag: 'wx' });
      await writeFile(mediaPath(root, processedUrl), processedBytes, { flag: 'wx' });
      manifest.entries[key] = { originalLocalUrl, processedUrl, originalDigest: digest(sourceBytes), processedDigest: digest(processedBytes) };
      const temp = `${manifestPath}.${randomUUID()}.tmp`;
      await writeFile(temp, JSON.stringify(manifest), { flag: 'wx' });
      await rename(temp, manifestPath);
      output.push(processedUrl);
      results.push({ originalUrl, originalLocalUrl, processedUrl, status: 'processed' });
    } catch (error) {
      const message = `图片规范化失败，已保留原地址：${error.message}`;
      output.push(originalUrl);
      results.push({ originalUrl, status: 'failed', message });
      warnings.push(message);
    }
  }
  return { images: output, results, processed: results.length > 0 && results.every((item) => ['processed', 'reused'].includes(item.status)), warnings };
}

/** Local normalization only: no OCR, image-text translation, or upload. */
export async function prepareWorkflowImages({ root, workflowId, images, fetchImpl = fetch }) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw new Error('图片目录必须是绝对路径');
  if (typeof workflowId !== 'string' || !workflowId.trim()) throw new Error('工作流编号不能为空');
  if (!Array.isArray(images) || images.length > 30) throw new Error('图片列表最多支持 30 张');
  const lockKey = `${path.resolve(root)}\n${workflowId}`;
  const previous = locks.get(lockKey) || Promise.resolve();
  const work = previous.catch(() => {}).then(() => prepare({ root, workflowId, images, fetchImpl }));
  locks.set(lockKey, work);
  try { return await work; }
  finally { if (locks.get(lockKey) === work) locks.delete(lockKey); }
}
