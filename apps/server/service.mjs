import { randomUUID, randomBytes } from 'node:crypto';
import { requireValue, parse, now, AppError } from '../../packages/core/errors.mjs';
import { normalizeProduct } from '../../packages/sources/index.mjs';
import { validateDraft } from '../../packages/core/validation.mjs';
import { platforms } from '../../packages/platforms/index.mjs';
import { importState, toOzonItems } from '../../packages/platforms/ozon.mjs';
import { vault } from './vault.mjs';
import {summarizeSale} from '../../packages/core/sale-audit.mjs';
import { reconcileJob, stocksAcknowledged } from '../../packages/core/reconciliation.mjs';

export class Workspace {
  constructor(db, options = {}) {
    this.db = db;
    this.vault = options.vault || vault;
    this.adapterFactory = options.adapterFactory;
    this.assistantFetch = options.assistantFetch;
    this.translationFetch = options.translationFetch;
    this.busy = false;
    this.stopping = false;
    if (!this.setting('pairingToken'))
      this.setSetting('pairingToken', randomBytes(32).toString('hex'));
    // Submission may have reached Ozon before a crash. Never automatically send it again.
    db.prepare(
      "UPDATE jobs SET status='uncertain', result=?, updated_at=? WHERE status='submitting'",
    ).run(
      JSON.stringify({ message: '程序在提交期间退出，结果未知。请在 Ozon 核对，避免重复提交。' }),
      now(),
    );
    for (const job of db.prepare('SELECT id,result FROM jobs WHERE result IS NOT NULL').all()) {
      const result = JSON.parse(job.result);
      if (result?.inventory?.status === 'submitting') {
        result.inventory.status = 'uncertain';
        result.inventory.message = '程序在库存提交期间退出，请先核对 Ozon 仓库库存。';
        db.prepare('UPDATE jobs SET result=?,updated_at=? WHERE id=?').run(
          JSON.stringify(result),
          now(),
          job.id,
        );
      }
    }
  }
  setting(key) {
    const row = this.db.prepare('SELECT value FROM settings WHERE key=?').get(key);
    return row ? JSON.parse(row.value) : null;
  }
  setSetting(key, value) {
    this.db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(key, JSON.stringify(value));
  }
  event(kind, message) {
    this.db
      .prepare('INSERT INTO events(kind,message,created_at) VALUES (?,?,?)')
      .run(kind, message, now());
  }
  products(deleted = false) {
    return this.db
      .prepare('SELECT * FROM products ORDER BY updated_at DESC')
      .all()
      .map(parse)
      .filter((p) => !!p.deletedAt === deleted);
  }
  deleteProduct(id, input, restore = false) {
    const row = this.db.prepare('SELECT * FROM products WHERE id=?').get(id);
    requireValue(row, '商品不存在', 404);
    requireValue(input.updatedAt === row.updated_at, '商品已更新，请刷新后重试', 409);
    const body = JSON.parse(row.body);
    if (restore) delete body.deletedAt;
    else body.deletedAt = now();
    this.db
      .prepare('UPDATE products SET body=?,updated_at=? WHERE id=?')
      .run(JSON.stringify(body), now(), id);
    this.event('product', `${restore ? '恢复' : '移入回收站'}商品：${body.title}`);
    return { ok: true };
  }
  drafts(deleted = false) {
    return this.db.prepare('SELECT * FROM drafts ORDER BY updated_at DESC').all().map(parse)
      .filter((draft) => !!draft.deletedAt === deleted);
  }
  deleteDraft(id, input, restore = false) {
    const row = this.db.prepare('SELECT * FROM drafts WHERE id=?').get(id);
    requireValue(row, '草稿不存在', 404);
    requireValue(input.revision === row.revision, '草稿已更新，请刷新后重试', 409);
    const body = JSON.parse(row.body);
    requireValue(restore ? !!body.deletedAt : !body.deletedAt, restore ? '草稿已恢复，请刷新' : '草稿已在回收站', 409);
    if (!restore) {
      const activeJob = this.db.prepare("SELECT id FROM jobs WHERE draft_id=? AND status IN ('queued','submitting','submitted','uncertain') LIMIT 1").get(id);
      requireValue(!activeJob, '此草稿还有进行中或待核对的发布任务，请先处理任务', 409);
      const activeWorkflow = this.db.prepare("SELECT body FROM workflows WHERE status NOT IN ('completed','cancelled')").all()
        .some((workflow) => JSON.parse(workflow.body).draftId === id);
      requireValue(!activeWorkflow, '此草稿仍由工作流使用，请先完成或取消该工作流', 409);
      body.deletedAt = now();
    } else delete body.deletedAt;
    const result = this.db.prepare('UPDATE drafts SET body=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?')
      .run(JSON.stringify(body), now(), id, row.revision);
    requireValue(result.changes === 1, '草稿已更新，请刷新后重试', 409);
    this.event('draft', `${restore ? '恢复' : '移入回收站'}草稿：${body.title || body.sourceTitle}`);
    return { ok: true };
  }
  deleteDrafts(items) {
    requireValue(Array.isArray(items) && items.length > 0 && items.length <= 100, '请选择 1–100 份草稿');
    requireValue(items.every((item) => item && typeof item.id === 'string' && Number.isInteger(item.revision)), '草稿选择格式不正确');
    requireValue(new Set(items.map((item) => item.id)).size === items.length, '不能重复选择同一份草稿');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const item of items) this.deleteDraft(item.id, item);
      this.db.exec('COMMIT');
      return { ok: true, count: items.length };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  stores() {
    return this.db
      .prepare(
        'SELECT id,body,created_at,secret IS NOT NULL AS hasKey FROM stores ORDER BY created_at DESC',
      )
      .all()
      .map(parse);
  }
  jobs() {
    return this.db
      .prepare('SELECT * FROM jobs ORDER BY created_at DESC')
      .all()
      .map((j) => ({
        ...j,
        snapshot: JSON.parse(j.snapshot),
        result: JSON.parse(j.result || 'null'),
      }));
  }
  state() {
    return {
      products: this.products(),
      deletedProducts: this.products(true),
      drafts: this.drafts(),
      deletedDrafts: this.drafts(true),
      stores: this.stores(),
      jobs: this.jobs(),
      events: this.db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT 20').all(),
    };
  }
  store(id) {
    const store = this.stores().find((x) => x.id === id);
    requireValue(store, '店铺不存在', 404);
    return store;
  }
  draft(id, includeDeleted = false) {
    const draft = parse(this.db.prepare('SELECT * FROM drafts WHERE id=?').get(id));
    requireValue(draft, '草稿不存在', 404);
    requireValue(includeDeleted || !draft.deletedAt, '草稿已移入回收站，请先恢复', 409);
    return draft;
  }
  collect(input) {
    const product = normalizeProduct(input);
    product.sourceKey ||= randomUUID();
    const existing = this.db
      .prepare('SELECT id FROM products WHERE source=? AND source_key=?')
      .get(product.source, product.sourceKey);
    const id = existing?.id || randomUUID();
    this.db
      .prepare(
        'INSERT INTO products VALUES (?,?,?,?,?,?) ON CONFLICT(source,source_key) DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at',
      )
      .run(id, product.source, product.sourceKey, JSON.stringify(product), now(), now());
    this.event('collect', `${existing ? '更新' : '采集'}商品：${product.title}`);
    return { id, updated: !!existing };
  }
  createDraft(productId, storeId) {
    const p = parse(this.db.prepare('SELECT * FROM products WHERE id=?').get(productId));
    requireValue(p && !p.deletedAt, '来源商品不存在或已删除，请先恢复', 404);
    const store = storeId ? this.store(storeId) : null;
    const draft = {
      title: '',
      description: '',
      sourceTitle: p.title,
      storeId: store?.id || '',
      platform: 'ozon',
      currency: store?.currency || 'RUB',
      categoryId: 0,
      typeId: 0,
      images: p.images,
      variants: p.variants.map((v) => ({
        ...v,
        sku: `${p.sourceKey}-${v.sku}`.slice(0, 100),
        price: 0,
        stock: 999,
      })),
      weight: p.packaging?.weight || 0,
      width: p.packaging?.width || 0,
      height: p.packaging?.height || 0,
      depth: p.packaging?.length || 0,
      vat: '0',
      attributes: [],
      sourceReviewed: false,
    };
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO drafts VALUES (?,?,1,?,?,?)')
      .run(id, p.id, JSON.stringify(draft), now(), now());
    this.event('draft', `创建草稿：${p.title}`);
    return this.draft(id);
  }
  saveDraft(id, input) {
    const current = this.draft(id);
    requireValue(
      input.revision === current.revision,
      '此草稿已在另一个页面更新，请重新打开，避免覆盖。',
      409,
    );
    requireValue(Array.isArray(input.variants) && input.variants.length <= 100, '规格数量不正确');
    requireValue(input.mergeGroup===undefined || (typeof input.mergeGroup==='string' && input.mergeGroup.length<=100),'合并编号最长 100 字');
    requireValue(
      input.variants.every(
        (v) =>
          v &&
          typeof v.sku === 'string' &&
          (!v.attributes ||
            (Array.isArray(v.attributes) &&
              v.attributes.every(
                (a) => Number.isInteger(Number(a.id)) && Array.isArray(a.values),
              ))),
      ),
      '规格属性格式不正确',
    );
    requireValue(
      Array.isArray(input.images) &&
        input.images.length <= 30 &&
        input.images.every((x) => typeof x === 'string'),
      '图片格式不正确',
    );
    requireValue(
      Array.isArray(input.attributes) &&
        input.attributes.length <= 200 &&
        input.attributes.every(
          (x) =>
            Number.isInteger(Number(x.id)) &&
            Array.isArray(x.values) &&
            x.values.length <= 100 &&
            x.values.every((v) => typeof v === 'object' && v !== null),
        ),
      '属性格式不正确',
    );
    const fields = [
      'title',
      'description',
      'sourceTitle',
      'storeId',
      'platform',
      'currency',
      'categoryId',
      'typeId',
      'images',
      'variants',
      'weight',
      'width',
      'height',
      'depth',
      'vat',
      'attributes',
      'sourceReviewed',
      'reviewTranslation',
      'localizedContent',
      'pricingConfig',
      'mergeGroup',
    ];
    const body = Object.fromEntries(fields.map((key) => [key, input[key] ?? current[key]]));
    requireValue(
      typeof body.title === 'string' && typeof body.description === 'string',
      '标题和描述格式不正确',
    );
    requireValue(body.platform === 'ozon', '当前仅接入 Ozon');
    if (body.storeId) this.store(body.storeId);
    const result = this.db
      .prepare(
        'UPDATE drafts SET body=?, revision=revision+1, updated_at=? WHERE id=? AND revision=?',
      )
      .run(JSON.stringify(body), now(), id, current.revision);
    requireValue(result.changes === 1, '保存冲突，请重新打开草稿', 409);
    return this.draft(id);
  }
  async saveStore(input) {
    requireValue(typeof input.name === 'string' && input.name.trim(), '请填写店铺名称');
    requireValue(['live', 'demo'].includes(input.mode), '店铺模式不正确');
    requireValue(['RUB', 'CNY', 'USD', 'EUR'].includes(input.currency), '请选择币种');
    const id = input.id || randomUUID();
    const current = input.id ? this.store(input.id) : null;
    requireValue(!current || current.mode === input.mode, '店铺模式不能更改，请新建店铺');
    requireValue(
      !current || current.clientId === String(input.clientId || ''),
      'Client ID 代表店铺身份，不能更改；请添加新店铺，以保留旧任务的正确归属。',
    );
    requireValue(
      input.mode === 'demo' ||
        (/^\d+$/.test(input.clientId || '') && (input.apiKey?.trim() || current?.hasKey)),
      '真实店铺需要 Client ID 和 API Key',
    );
    let secret = current
      ? this.db.prepare('SELECT secret FROM stores WHERE id=?').get(id).secret
      : null;
    if (input.apiKey?.trim() && input.mode === 'live')
      secret = await this.vault('protect', input.apiKey.trim());
    const body = {
      name: input.name.trim().slice(0, 100),
      platform: 'ozon',
      mode: input.mode,
      currency: input.currency,
      clientId: String(input.clientId || ''),
      verifiedAt: null,
    };
    this.db
      .prepare(
        'INSERT INTO stores VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body,secret=excluded.secret',
      )
      .run(id, JSON.stringify(body), secret, now());
    this.event('store', `保存店铺：${body.name}`);
    return this.store(id);
  }
  async adapter(store) {
    if (this.adapterFactory) return this.adapterFactory(store);
    requireValue(store.mode === 'live' && store.hasKey, '请先配置真实店铺密钥');
    const secret = this.db.prepare('SELECT secret FROM stores WHERE id=?').get(store.id).secret;
    return platforms[store.platform].create({
      clientId: store.clientId,
      apiKey: await this.vault('unprotect', secret),
    });
  }
  async metadata(storeId, kind, input = {}) {
    const store = this.store(storeId);
    if (store.mode === 'demo') {
      if (kind === 'categories')
        return {
          result: [
            {
              description_category_id: 100,
              category_name: '演示 · 家居收纳',
              children: [{ type_id: 101, type_name: '演示 · 收纳盒', children: [] }],
            },
          ],
        };
      if (kind === 'attributes')
        return { result: [{ id: 85, name: '品牌（演示）', is_required: true, dictionary_id: 0 }] };
      if (kind === 'warehouses') return { result: [{ warehouse_id: 1, name: '演示仓库' }] };
      return { result: [] };
    }
    const checkedSecret = this.db
      .prepare('SELECT secret FROM stores WHERE id=?')
      .get(storeId).secret;
    const adapter = await this.adapter(store);
    let result;
    if (kind === 'categories') result = await adapter.categories();
    else if (kind === 'attributes')
      result = await adapter.attributes(input.categoryId, input.typeId);
    else if (kind === 'values')
      result = await adapter.values(
        input.categoryId,
        input.typeId,
        input.attributeId,
        input.query,
        input.lastValueId,
      );
    else if (kind === 'warehouses') result = await adapter.warehouses();
    else throw new AppError('元数据接口不存在', 404);
    if (kind === 'categories') {
      const { id, created_at, hasKey, ...body } = this.store(storeId);
      // Do not overwrite a concurrent settings edit or certify a different key.
      if (
        this.db.prepare('SELECT secret FROM stores WHERE id=?').get(storeId).secret !==
        checkedSecret
      )
        return result;
      this.db
        .prepare('UPDATE stores SET body=? WHERE id=?')
        .run(JSON.stringify({ ...body, verifiedAt: now() }), id);
    }
    return result;
  }
  async validate(id) {
    const d = this.draft(id);
    const store = this.stores().find((x) => x.id === d.storeId);
    let attrs = [];
    const warnings = [];
    if (store && d.categoryId && d.typeId) {
      try {
        attrs = (await this.metadata(store.id, 'attributes', d)).result || [];
      } catch (e) {
        warnings.push(`无法校验平台必填属性：${e.message}`);
      }
    }
    const issues = validateDraft(d, store, attrs);
    if (warnings.length) issues.push({ field: 'attributes', message: warnings[0] });
    return {
      revision: d.revision,
      issues,
      requiredAttributes: attrs.filter(a => a.is_required && issues.some(issue => issue.attributeId === Number(a.id))),
      valid: issues.length === 0,
      payload: issues.length ? null : { items: toOzonItems(d) },
    };
  }
  async enqueue(id, input) {
    requireValue(input.confirmed === true, '请先确认发布内容');
    const before = this.draft(id);
    requireValue(before.revision === input.revision, '草稿版本已更新，请重新校验', 409);
    const check = await this.validate(id);
    requireValue(check.valid, check.issues.map((x) => x.message).join('；'));
    const d = this.draft(id);
    requireValue(d.revision === input.revision, '校验期间草稿已更新，请重新确认', 409);
    if (typeof input.beforeCommit === 'function') input.beforeCommit(d);
    const existing = this.db
      .prepare('SELECT id FROM jobs WHERE draft_id=? AND revision=?')
      .get(id, d.revision);
    if (existing) return { id: existing.id, duplicate: true };
    const store = this.store(d.storeId);
    const skus = new Set(d.variants.map((v) => v.sku));
    const overlapping = this.db
      .prepare(
        "SELECT snapshot FROM jobs WHERE store_id=? AND status IN ('queued','submitting','submitted','uncertain')",
      )
      .all(store.id)
      .some((row) => JSON.parse(row.snapshot).variants.some((v) => skus.has(v.sku)));
    requireValue(
      !overlapping,
      '这些 SKU 已有进行中或结果待核对的任务。请先核对原任务，避免重复提交。',
      409,
    );
    const createJob = () => {
      const jobId = randomUUID();
      this.db
        .prepare('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,NULL,NULL,?,?)')
        .run(jobId, id, d.revision, store.id, store.mode, 'queued', JSON.stringify(d), now(), now());
      this.event('publish', `${store.mode === 'demo' ? '演练' : '发布'}任务已创建：${d.sourceTitle}`);
      return { id: jobId };
    };
    return typeof input.commitJob === 'function' ? input.commitJob(createJob) : createJob();
  }
  updateJob(id, status, result, remoteId) {
    this.db
      .prepare(
        'UPDATE jobs SET status=?,result=?,remote_id=COALESCE(?,remote_id),updated_at=? WHERE id=?',
      )
      .run(status, JSON.stringify(result), remoteId == null ? null : String(remoteId), now(), id);
  }
  async tick() {
    if (this.busy || this.stopping) return;
    this.busy = true;
    try {
      const row = this.db
        .prepare("SELECT * FROM jobs WHERE status='queued' ORDER BY created_at LIMIT 1")
        .get();
      if (!row) {
        const pending = this.db
          .prepare(
            "SELECT id FROM jobs WHERE status='submitted' AND remote_id IS NOT NULL AND updated_at < ? ORDER BY updated_at LIMIT 1",
          )
          .get(new Date(Date.now() - 30000).toISOString());
        if (pending) {
          try {
            await this.refreshJob(pending.id);
          } catch {
            this.db.prepare('UPDATE jobs SET updated_at=? WHERE id=?').run(now(), pending.id);
          }
        }
        return;
      }
      this.updateJob(row.id, 'submitting', null);
      if (row.mode === 'demo') {
        this.updateJob(row.id, 'simulated', { message: '本地演练完成，未向 Ozon 发送商品。' });
        return;
      }
      let dispatched = false;
      try {
        const store = this.store(row.store_id);
        const adapter = await this.adapter(store);
        dispatched = true;
        const result = await adapter.publish(JSON.parse(row.snapshot));
        if (!result.result?.task_id) {
          this.updateJob(row.id, 'uncertain', {
            message: 'Ozon 未返回任务编号，请在卖家后台核对，不要直接重发。',
          });
          return;
        }
        this.updateJob(
          row.id,
          'submitted',
          { message: 'Ozon 已接收，等待导入结果。' },
          result.result.task_id,
        );
      } catch (error) {
        this.updateJob(row.id, !dispatched || error.rejected ? 'failed' : 'uncertain', {
          message: error.message || '提交结果未知，请核对平台记录',
        });
      }
    } finally {
      this.busy = false;
    }
  }
  async refreshJob(id) {
    const job = this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
    requireValue(job, '任务不存在', 404);
    requireValue(job.remote_id && job.mode === 'live', '此任务没有可查询的平台任务编号');
    requireValue(
      !['verified', 'closed'].includes(job.status),
      '此任务已人工核对，请查看核对记录',
      409,
    );
    const result = await (await this.adapter(this.store(job.store_id))).status(job.remote_id);
    requireValue(
      this.db.prepare('SELECT status FROM jobs WHERE id=?').get(id).status === job.status,
      '查询期间任务状态已更新，请刷新列表',
      409,
    );
    const latest = JSON.parse(
      this.db.prepare('SELECT result FROM jobs WHERE id=?').get(id).result || '{}',
    );
    this.updateJob(id, importState(result), { ...latest, ...result });
    if(importState(result)==='imported')await this.checkSale(id).catch(error=>this.event('sale-status',`导入已完成，但可售状态尚未核实：${error.message}`));
    return { status: importState(result) };
  }
  async checkSale(id) {
    const job=this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
    requireValue(job&&job.mode==='live','只能查询真实发布任务',400);
    requireValue(['submitted','imported','verified','failed'].includes(job.status),'请先等待提交结果明确',409);
    const snapshot=JSON.parse(job.snapshot),adapter=await this.adapter(this.store(job.store_id));
    const rows=summarizeSale(snapshot.variants.map(v=>v.sku),await adapter.products(snapshot.variants.map(v=>v.sku)));
    const latest=this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
    requireValue(latest.updated_at===job.updated_at&&latest.status===job.status,'查询期间任务已更新，请重新查询',409);
    const saleAudit={checkedAt:now(),rows,selling:rows.filter(r=>r.state==='selling').length,total:rows.length};
    this.updateJob(id,latest.status,{...JSON.parse(latest.result||'{}'),saleAudit});
    return saleAudit;
  }
  reconcile(id, input) {
    const job = this.jobs().find((j) => j.id === id);
    requireValue(job, '任务不存在', 404);
    const next = reconcileJob(job, input);
    this.updateJob(id, next.status, next.result);
    this.event(
      'reconcile',
      `人工核对${input.target === 'product' ? '商品' : '库存'}：${id}（${input.outcome}）`,
    );
    return next;
  }
  async setStocks(id, input) {
    requireValue(input.confirmed === true, '请确认仓库与库存数量');
    const job = this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
    requireValue(job, '任务不存在', 404);
    requireValue(
      ['imported', 'simulated', 'verified'].includes(job.status),
      '请先等待商品卡导入完成',
    );
    requireValue(
      Number.isSafeInteger(Number(input.warehouseId)) && Number(input.warehouseId) > 0,
      '请选择仓库',
    );
    const warehouses = (await this.metadata(job.store_id, 'warehouses')).result || [];
    const warehouse = warehouses.find((w) => Number(w.warehouse_id) === Number(input.warehouseId));
    requireValue(warehouse, '所选仓库不属于当前店铺');
    const current = this.db.prepare('SELECT result FROM jobs WHERE id=?').get(id);
    const previous = JSON.parse(current.result || '{}');
    requireValue(
      !previous.inventory || previous.inventory.status === 'failed',
      '此任务已有库存提交记录，请核对平台结果，不要重复提交。',
      409,
    );
    if (previous.inventory)
      previous.inventoryHistory = [...(previous.inventoryHistory || []), previous.inventory];
    const variants = JSON.parse(job.snapshot).variants;
    requireValue(
      variants.every((v) => Number.isInteger(Number(v.stock)) && Number(v.stock) >= 0),
      '库存数量必须是非负整数',
    );
    const inventory = {
      status: 'submitting',
      warehouseId: Number(input.warehouseId),
      warehouseName: warehouse.name,
      submittedAt: now(),
    };
    this.db
      .prepare('UPDATE jobs SET result=?,updated_at=? WHERE id=?')
      .run(JSON.stringify({ ...previous, inventory }), now(), id);
    let dispatched = false;
    try {
      if (job.mode === 'demo') inventory.status = 'simulated';
      else {
        const adapter = await this.adapter(this.store(job.store_id));
        dispatched = true;
        const response = await adapter.stocks(input.warehouseId, variants);
        inventory.response = response;
        const results = response.result;
        // Missing or partial acknowledgements must not be reported as success.
        inventory.status = stocksAcknowledged(results, variants, input.warehouseId)
          ? 'updated'
          : 'needs_review';
      }
    } catch (error) {
      inventory.status = !dispatched || error.rejected ? 'failed' : 'uncertain';
      inventory.message = error.message || '库存提交结果未知，请核对平台。';
    }
    const latest = JSON.parse(
      this.db.prepare('SELECT result FROM jobs WHERE id=?').get(id).result || '{}',
    );
    this.db
      .prepare('UPDATE jobs SET result=?,updated_at=? WHERE id=?')
      .run(JSON.stringify({ ...latest, inventory }), now(), id);
    this.event('inventory', `${job.mode === 'demo' ? '演练' : '提交'}仓库库存：${warehouse.name}`);
    return inventory;
  }
  seedDemo() {
    let store = this.stores().find((x) => x.mode === 'demo');
    if (!store) {
      const id = randomUUID();
      this.db.prepare('INSERT INTO stores VALUES (?,?,NULL,?)').run(
        id,
        JSON.stringify({
          name: 'Ozon 演示店铺',
          platform: 'ozon',
          currency: 'RUB',
          mode: 'demo',
          clientId: '',
          verifiedAt: null,
        }),
        now(),
      );
      store = this.store(id);
    }
    const result = this.collect({
      source: 'manual',
      sourceKey: 'demo-storage-box',
      title: '可折叠桌面收纳盒 · 示例商品',
      description: '这是用于熟悉流程的演示商品，不是真实货源。',
      images: ['/media/demo-box.svg'],
      variants: [
        { sku: 'BOX-WHITE', name: '米白色 / 中号', cost: 12.5, stock: 20 },
        { sku: 'BOX-GREEN', name: '苔绿色 / 中号', cost: 12.5, stock: 20 },
      ],
      warnings: ['示例数据，仅用于本地演练'],
    });
    // Demo artwork is served by the app, not accepted as arbitrary uploaded SVG.
    const p = parse(this.db.prepare('SELECT * FROM products WHERE id=?').get(result.id));
    p.images = ['/media/demo-box.svg'];
    this.db.prepare('UPDATE products SET body=? WHERE id=?').run(JSON.stringify(p), p.id);
    let d = this.drafts().find((x) => x.product_id === p.id && x.storeId === store.id);
    if (!d) {
      d = this.createDraft(p.id, store.id);
      this.saveDraft(d.id, {
        ...d,
        title: 'Складной органайзер для хранения',
        description:
          'Демонстрационный органайзер для хранения мелочей. Пример товара для проверки рабочего процесса.',
        categoryId: 100,
        typeId: 101,
        weight: 280,
        width: 210,
        height: 120,
        depth: 160,
        attributes: [{ id: 85, values: [{ value: 'Нет бренда' }] }],
        variants: d.variants.map((x) => ({ ...x, price: 590 })),
        sourceReviewed: true,
      });
    }
    return { productId: p.id };
  }
}
