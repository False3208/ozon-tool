import http from 'node:http';
import { readFile, writeFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase, ROOT, createBackup } from './database.mjs';
import { Workspace } from './service.mjs';
import { AppError, requireValue } from '../../packages/core/errors.mjs';
import { acquireLock } from './lock.mjs';
import { aiStatus, saveAi, assistDraft } from './assistant.mjs';
import { translateTexts, categoryCandidates } from './translation.mjs';
import { translationConfig, saveTranslationConfig } from './translation-models.mjs';
import { WorkflowService } from './workflows.mjs';
import { procurementWorkbook } from './procurement-export.mjs';
import { prepareWorkflowImages } from './workflow-images.mjs';
import { ImageTranslationService } from './image-translation.mjs';
import { preparePublication } from './publish-preparation.mjs';
import {readStandards,saveStandards} from './standards.mjs';
import { createLocalApi } from '../../packages/pricing-workbench/local/runtime.mjs';
import { previewDraftPricing } from '../../packages/core/pricing-integration.mjs';
import {createLocalModelStarter} from './local-model-start.mjs';
import {ImagePublisher} from './image-publishing.mjs';
import {modelRuntime} from './model-runtime.mjs';

export async function createApp({
  root = ROOT,
  port = 4780,
  workspaceOptions = {},
  startWorker = true,
  autoStartLocalModel = false,
} = {}) {
  const release = acquireLock(root);
  let db;
  try {
    db = await openDatabase(root);
  } catch (error) {
    release();
    throw error;
  }
  const service = new Workspace(db, workspaceOptions);
  const imagePublisher = new ImagePublisher({root,workspace:service,fetchImpl:workspaceOptions.imagePublishingFetch});
  const ensureLocalModel = autoStartLocalModel
    ? createLocalModelStarter({setting:key=>service.setting(key)}) : () => Promise.resolve('skipped');
  if (autoStartLocalModel) void ensureLocalModel();
  const imageTranslations = new ImageTranslationService({root,workspace:service,...workspaceOptions.imageTranslationOptions});
  const pricingApi = createLocalApi({ database: db, fetcher: workspaceOptions.pricingFetch ?? fetch });
  const workflows = new WorkflowService(service, {root, imageProcessor: prepareWorkflowImages, suggestCategory: true});
  const token = randomBytes(32).toString('hex');
  const origins = new Set([
    `http://127.0.0.1:${port}`,
    `http://localhost:${port}`,
    'http://127.0.0.1:4781',
  ]);
  const matches = (a, b) =>
    typeof a === 'string' &&
    typeof b === 'string' &&
    a.length === b.length &&
    Buffer.byteLength(a) === Buffer.byteLength(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b));
  const send = (res, code, data) => {
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(data));
  };
  async function body(req) {
    const chunks = [];
    let length = 0;
    for await (const chunk of req) {
      length += chunk.length;
      if (length > 12 * 1024 * 1024) throw new AppError('请求超过 12 MB', 413);
      chunks.push(chunk);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString() || '{}');
    } catch {
      throw new AppError('JSON 格式错误');
    }
  }
  async function serveFile(res, filename) {
    const types = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript',
      '.css': 'text/css',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.webp': 'image/webp',
      '.ico': 'image/x-icon',
    };
    const content = await readFile(filename);
    res.writeHead(200, {
      'Content-Type': types[path.extname(filename)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(content);
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    );
    try {
      requireValue(
        [...origins].some(value=>new URL(value).host===req.headers.host),
        '仅允许本机访问',
        403,
      );
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      const route = url.pathname;
      if (route.startsWith('/pricing-tool/')) {
        // Only the embedded calculator may be framed, and only by this origin.
        res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; connect-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'");
      }
      const origin = req.headers.origin;
      const extension = /^chrome-extension:\/\/[a-p]{32}$/.test(origin || '');
      const bridge = ['/api/agent-bridge/claim', '/api/agent-bridge/complete'].includes(route);
      const extensionRoute = route === '/api/collect' || route === '/api/pairing/check' || bridge;
      if (origin && !origins.has(origin) && !(extension && extensionRoute))
        throw new AppError('来源不被允许', 403);
      if (extension) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
      if (req.method === 'OPTIONS') {
        requireValue(extensionRoute && extension, '请求不被允许', 403);
        res.writeHead(204, {
          'Access-Control-Allow-Headers': 'content-type, x-pairing-token',
          'Access-Control-Allow-Methods': 'POST',
        });
        res.end();
        return;
      }
      if (route === '/api/health' && req.method === 'GET')
        return send(res, 200, { ok: true, version: '0.1.0' });
      if (route === '/api/session' && req.method === 'GET') {
        requireValue(
          !['cross-site', 'same-site'].includes(req.headers['sec-fetch-site']) ||
            origins.has(origin),
          '跨站请求不被允许',
          403,
        );
        void ensureLocalModel();
        return send(res, 200, { token, version: '0.1.0' });
      }
      if (route.startsWith('/api/')) {
        const extensionAuth =
          extensionRoute &&
          matches(req.headers['x-pairing-token'], service.setting('pairingToken'));
        requireValue(
          matches(req.headers['x-workspace-token'], token) || extensionAuth,
          '连接已过期，请刷新页面；扩展请检查配对码',
          401,
        );
        if (route === '/api/pairing/check') {
          requireValue(extensionAuth && req.method === 'POST', '需要扩展配对凭据', 403);
          return send(res, 200, { ok: true });
        }
        if (bridge) {
          requireValue(extensionAuth && req.method === 'POST', '自动任务需要扩展配对凭据', 403);
          const input = await body(req);
          return send(res, 200, route.endsWith('/claim') ? workflows.claim() : await workflows.complete(input));
        }
        if (route === '/api/pricing/preview' && req.method === 'POST') {
          const input = await body(req);
          const current = service.draft(input.draft?.id);
          requireValue(current.revision === input.draft.revision, '草稿已更新，请重新载入后计算。', 409);
          try { return send(res, 200, previewDraftPricing(input.draft, input.product)); }
          catch (error) { throw new AppError(error.message); }
        }
        if (route.startsWith('/api/pricing/') && ['GET', 'POST'].includes(req.method)) {
          const forwarded = new URL(req.url, `http://127.0.0.1:${port}`);
          forwarded.pathname = '/api/' + route.slice('/api/pricing/'.length);
          const payload = req.method === 'POST' ? JSON.stringify(await body(req)) : undefined;
          requireValue(!payload || Buffer.byteLength(payload) <= 1_000_000, '定价资料超过 1 MB', 413);
          const response = await pricingApi.handle(new Request(forwarded, {
            method: req.method, headers: { 'Content-Type': 'application/json', Origin: forwarded.origin },
            ...(payload === undefined ? {} : { body: payload }),
          }));
          res.writeHead(response.status, Object.fromEntries(response.headers));
          return res.end(Buffer.from(await response.arrayBuffer()));
        }
        if (req.method === 'GET' && route === '/api/workflows') return send(res, 200, workflows.list());
        if (req.method === 'GET' && route === '/api/procurement/export') {
          const rows = workflows.exportRows().map((row) => {
            const draft = row.draftId ? service.draft(row.draftId, true) : null;
            const job = row.jobId ? service.jobs().find((j) => j.id === row.jobId) : null;
            const snapshot = job?.snapshot || draft;
            return {...row, storeName: service.stores().find((s) => s.id === snapshot?.storeId)?.name || '',
              quantity: snapshot?.variants.find((v) => v.sku === row.salesSku)?.stock ?? 0};
          });
          res.writeHead(200, {'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': 'attachment; filename="procurement.xlsx"', 'Cache-Control': 'no-store'});
          return res.end(procurementWorkbook(rows));
        }
        if (req.method === 'GET' && route === '/api/standards') return send(res,200,readStandards(service));
        if (req.method === 'GET' && route === '/api/state') return send(res, 200, service.state());
        if (req.method === 'GET' && route === '/api/assistant/config')
          return send(res, 200, aiStatus(service));
        if (req.method === 'GET' && route === '/api/image-publishing/config') return send(res,200,imagePublisher.status());
        if (req.method === 'GET' && route === '/api/model-runtime') return send(res,200,await modelRuntime(service));
        if (req.method === 'GET' && route === '/api/translation/config')
          return send(res, 200, translationConfig(service));
        if (req.method === 'GET' && route === '/api/system')
          return send(res, 200, {
            version: '0.1.0',
            schema: db.prepare('PRAGMA user_version').get().user_version,
            root,
            pairingToken: service.setting('pairingToken'),
            apiContract: '待真实店铺联调',
            sources: ['1688', 'manual'],
            platforms: ['ozon'],
          });
        requireValue(req.method === 'POST', '接口不存在', 404);
        const input = await body(req);
        if (route === '/api/image-publishing/config') return send(res,200,await imagePublisher.configure(input));
        if (route === '/api/image-publishing/test') return send(res,200,await imagePublisher.storage());
        if (route === '/api/standards') return send(res,200,saveStandards(service,input));
        if (route === '/api/workflows') return send(res, 200, workflows.create(input));
        const workflowRoute = route.match(/^\/api\/workflows\/([a-f0-9-]+)\/([a-z-]+)$/);
        if (workflowRoute) return send(res, 200, await workflows.act(workflowRoute[1], workflowRoute[2], input));
        if (route === '/api/translation/config')
          return send(res, 200, await saveTranslationConfig(service, input));
        if (route === '/api/translation')
          return send(res, 200, await translateTexts(service, input));
        const categoryRoute = route.match(/^\/api\/drafts\/([a-f0-9-]+)\/suggest-category$/);
        if (categoryRoute) {
          const draft = service.draft(categoryRoute[1]);
          const data = await service.metadata(input.storeId || draft.storeId, 'categories', {});
          return send(res, 200, categoryCandidates(data.result || [], draft.sourceTitle));
        }
        if (route === '/api/assistant/config') return send(res, 200, await saveAi(service, input));
        const imageTranslationRoute = route.match(/^\/api\/drafts\/([a-f0-9-]+)\/image-translation\/(history|analyze|translate|render)$/);
        if (imageTranslationRoute) {
          const [,id,action]=imageTranslationRoute;
          return send(res,200,action==='history'?imageTranslations.history(id):await imageTranslations[action](id,input));
        }
        const assistRoute = route.match(/^\/api\/drafts\/([a-f0-9-]+)\/assist$/);
        if (assistRoute) return send(res, 200, await assistDraft(service, assistRoute[1], input));
        const preparationRoute = route.match(/^\/api\/drafts\/([a-f0-9-]+)\/prepare-publish$/);
        if (preparationRoute) {
          const prepared=await preparePublication(service,preparationRoute[1],input);
          if(input.publishImages===true && !input.refreshStandards && prepared.draft.storeId && service.store(prepared.draft.storeId)?.mode==='live') {
            try {const result=await imagePublisher.publish(preparationRoute[1],{revision:prepared.draft.revision});prepared.draft=result.draft;prepared.imagePublishing={uploaded:result.uploaded,cleaned:result.cleaned};}
            catch(error){if(error.status===409)throw error;prepared.unresolved.push({name:'图片自动上传',reason:error.message});}
          }
          return send(res,200,prepared);
        }
        const productRoute = route.match(/^\/api\/products\/([a-f0-9-]+)\/(delete|restore)$/);
        if (productRoute)
          return send(
            res,
            200,
            service.deleteProduct(productRoute[1], input, productRoute[2] === 'restore'),
          );
        if (route === '/api/collect') return send(res, 200, service.collect(input));
        if (route === '/api/drafts') {
          requireValue(!workflows.list().some((w) => !w.sourceApproval && !['completed', 'cancelled'].includes(w.status) && w.candidates.some((c) => c.productId === input.productId)), '工作流候选请通过工作流初审生成草稿', 409);
          return send(res, 200, service.createDraft(input.productId, input.storeId));
        }
        if (route === '/api/drafts/delete-batch') return send(res, 200, service.deleteDrafts(input.items));
        const draftRemoval = route.match(/^\/api\/drafts\/([a-f0-9-]+)\/(delete|restore)$/);
        if (draftRemoval) return send(res, 200, service.deleteDraft(draftRemoval[1], input, draftRemoval[2] === 'restore'));
        const draftRoute = route.match(/^\/api\/drafts\/([a-f0-9-]+)(?:\/(validate|publish))?$/);
        if (draftRoute) {
          const [, id, action] = draftRoute;
          if (action === 'publish') requireValue(workflows.canPublishDraft(id), '请回到 Agent 工作流完成第二次审核', 409);
          return send(
            res,
            200,
            action === 'validate'
              ? await service.validate(id)
              : action === 'publish'
                ? await service.enqueue(id, input)
                : service.saveDraft(id, input),
          );
        }
        if (route === '/api/stores') return send(res, 200, await service.saveStore(input));
        const metadata = route.match(
          /^\/api\/stores\/([a-f0-9-]+)\/(categories|attributes|values|warehouses)$/,
        );
        if (metadata)
          return send(res, 200, await service.metadata(metadata[1], metadata[2], input));
        const jobRoute = route.match(/^\/api\/jobs\/([a-f0-9-]+)\/refresh$/);
        if (jobRoute) return send(res, 200, await service.refreshJob(jobRoute[1]));
        const saleRoute = route.match(/^\/api\/jobs\/([a-f0-9-]+)\/sale-status$/);
        if (saleRoute) return send(res,200,await service.checkSale(saleRoute[1]));
        const stockRoute = route.match(/^\/api\/jobs\/([a-f0-9-]+)\/stocks$/);
        if (stockRoute) {
          const result=await service.setStocks(stockRoute[1],input);
          if(result.status==='updated')await service.checkSale(stockRoute[1]).catch(error=>service.event('sale-status',`库存已更新，但可售状态尚未核实：${error.message}`));
          return send(res,200,result);
        }
        const reconcileRoute = route.match(/^\/api\/jobs\/([a-f0-9-]+)\/reconcile$/);
        if (reconcileRoute) return send(res, 200, service.reconcile(reconcileRoute[1], input));
        if (route === '/api/demo') return send(res, 200, service.seedDemo());
        if (route === '/api/backup') return send(res, 200, await createBackup(db, root));
        if (route === '/api/pairing/reset') {
          service.setSetting('pairingToken', randomBytes(32).toString('hex'));
          return send(res, 200, { ok: true });
        }
        if (route === '/api/media') {
          const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(
            input.data || '',
          );
          requireValue(match, '仅支持 PNG、JPEG、WebP 图片');
          const buffer = Buffer.from(match[2], 'base64');
          requireValue(buffer.length <= 8 * 1024 * 1024, '图片不能超过 8 MB');
          const valid =
            match[1] === 'png'
              ? buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
              : match[1] === 'jpeg'
                ? buffer.subarray(0, 3).toString('hex') === 'ffd8ff'
                : buffer.subarray(0, 4).toString() === 'RIFF' &&
                  buffer.subarray(8, 12).toString() === 'WEBP';
          requireValue(valid, '图片内容与格式不匹配');
          const filename = `${randomUUID()}.${match[1] === 'jpeg' ? 'jpg' : match[1]}`;
          await writeFile(path.join(root, 'media', filename), buffer);
          return send(res, 200, { url: `/media/${filename}` });
        }
        throw new AppError('接口不存在', 404);
      }
      requireValue(req.method === 'GET', '请求方法不被允许', 405);
      if (route.startsWith('/pricing-tool/')) {
        const base = path.join(ROOT, 'dist/pricing-tool');
        const relative = decodeURIComponent(route.slice('/pricing-tool/'.length)) || 'index.html';
        const file = path.resolve(base, relative);
        requireValue(file.startsWith(base + path.sep), '定价器文件路径无效', 403);
        return await serveFile(res, file);
      }
      if (route === '/media/demo-box.svg')
        return await serveFile(res, path.join(ROOT, 'apps/web/public/demo-box.svg'));
      if (route.startsWith('/media/')) {
        requireValue(/^\/media\/[a-z0-9-]+\.(jpg|png|webp)$/.test(route), '文件不存在', 404);
        if(!existsSync(path.join(root,route))&&imagePublisher.redirect(route)) {
          res.writeHead(302,{Location:imagePublisher.redirect(route),'Cache-Control':'no-store'});return res.end();
        }
        return await serveFile(res, path.join(root, route));
      }
      const web = path.join(ROOT, 'dist/web');
      const candidate = path.resolve(web, `.${decodeURIComponent(route)}`);
      requireValue(candidate.startsWith(web + path.sep) || candidate === web, '路径无效', 403);
      if (existsSync(candidate) && (await stat(candidate)).isFile())
        return await serveFile(res, candidate);
      requireValue(!path.extname(route), '文件不存在', 404);
      return await serveFile(res, path.join(web, 'index.html'));
    } catch (error) {
      send(res, error.status || (error.code === 'ENOENT' ? 404 : 500), {
        error: error.status
          ? error.message
          : error.code === 'ENOENT'
            ? '文件不存在，请先构建网站'
            : '操作失败，请检查配置或运行日志',
      });
    }
  });
  const timer = startWorker
    ? setInterval(() => {
        service.tick().catch(() => {});
        workflows.tick().catch((error) => service.event('workflow-error', error.message || '工作流执行失败'));
      }, 1500)
    : null;
  return {
    server,
    db,
    service,
    workflows,
    internalToken: token,
    async close() {
      service.stopping = true;
      workflows.stopping = true;
      if (timer) clearInterval(timer);
      while (service.busy) await new Promise((r) => setTimeout(r, 50));
      while (workflows.busy) await new Promise((r) => setTimeout(r, 50));
      await new Promise((r) => server.close(r));
      db.close();
      release();
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4780);
  const app = await createApp({ port, autoStartLocalModel: true });
  app.server.listen(port, '127.0.0.1', () =>
    console.log(`拾货工作台 v0.1.0  http://127.0.0.1:${port}\n数据位置：${ROOT}`),
  );
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  app.server.on('error', (error) => {
    console.error(
      error.code === 'EADDRINUSE'
        ? '端口被占用，请关闭已运行的工作台或使用其他 PORT。'
        : '服务启动失败',
    );
    shutdown();
  });
}
