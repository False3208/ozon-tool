// Derive readable feedback without changing the immutable submission or raw receipt.
export function publicationIssues(job) {
  const groups = new Map();
  for (const item of job.result?.result?.items || []) {
    for (const error of item.errors || []) {
      const code = String(error.code || 'unknown');
      const message = code === 'currency_differs_from_contract'
        ? `提交币种 ${job.snapshot?.currency || '未知'} 与 Ozon 店铺合同币种不一致。请在店铺管理中按 Ozon 后台修改合同币种，再打开草稿重新计算售价并发布。不能只更换币种而保留原金额。`
        : code==='DESCRIPTION_DECLINE' ? 'Ozon 内容审核拒绝：请检查商品文案及款式名称是否含汉字或不允许的字符。款式编号可保留，中文说明应只在本地显示。平台原始原因：'+String(error.message || error.description || code)
        : String(error.message || error.description || code);
      const key = JSON.stringify([code, message]);
      if (!groups.has(key)) groups.set(key, { code, message, skus: [] });
      const group = groups.get(key);
      if (item.offer_id && !group.skus.includes(item.offer_id)) group.skus.push(item.offer_id);
    }
  }
  return [...groups.values()];
}
