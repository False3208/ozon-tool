import { requireValue, now } from './errors.mjs';

// A local, explicit human decision; never dispatch a platform request here.
export function reconcileJob(job, input) {
  requireValue(input.confirmed === true, '请先确认已逐项核对平台记录');
  requireValue(job.updated_at === input.expectedUpdatedAt, '任务已更新，请刷新后重新核对', 409);
  requireValue(
    typeof input.note === 'string' && input.note.trim().length >= 10 && input.note.length <= 2000,
    '请填写 10 至 2000 字的核对依据（店铺、SKU、平台记录或核对时间）',
  );
  const result = job.result || {};
  const record = {
    target: input.target,
    outcome: input.outcome,
    note: input.note.trim(),
    at: now(),
  };
  let status = job.status;
  let inventory = result.inventory;
  if (input.target === 'product') {
    requireValue(job.status === 'uncertain', '当前商品任务不需要人工核对', 409);
    requireValue(['imported', 'not_received'].includes(input.outcome), '请选择商品核对结果');
    status = input.outcome === 'imported' ? 'verified' : 'closed';
  } else {
    requireValue(input.target === 'inventory', '核对类型不正确');
    requireValue(
      ['uncertain', 'needs_review'].includes(inventory?.status),
      '当前库存记录不需要人工核对',
      409,
    );
    requireValue(['updated', 'not_applied'].includes(input.outcome), '请选择库存核对结果');
    inventory = { ...inventory, status: input.outcome === 'updated' ? 'verified' : 'failed' };
  }
  record.previousStatus = input.target === 'product' ? job.status : result.inventory.status;
  return {
    status,
    result: {
      ...result,
      ...(inventory ? { inventory } : {}),
      reconciliations: [...(result.reconciliations || []), record],
    },
  };
}

export function stocksAcknowledged(results, variants, warehouseId) {
  if (!Array.isArray(results) || results.length !== variants.length) return false;
  const expected = new Set(variants.map((v) => v.sku));
  return (
    results.every(
      (r) =>
        r &&
        r.updated === true &&
        !r.errors?.length &&
        (r.warehouse_id == null || Number(r.warehouse_id) === Number(warehouseId)) &&
        expected.delete(r.offer_id),
    ) && expected.size === 0
  );
}
