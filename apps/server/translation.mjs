import { createHash } from 'node:crypto';
import { AppError, requireValue } from '../../packages/core/errors.mjs';
import { resolveTranslation, modelTranslation } from './translation-models.mjs';
// Protocol and language mapping from xnx3/translate 4.0.0 client.edge.
// Fixed upstream; caller cannot choose a URL or send merchant credentials.
export async function translateTexts(workspace, input) {
  const languages = ['zh-CHS', 'ru', 'en'];
  requireValue(languages.includes(input.from) && languages.includes(input.to), '不支持的翻译语言');
  requireValue(
    Array.isArray(input.texts) &&
      input.texts.length > 0 &&
      input.texts.length <= 10 &&
      input.texts.every((t) => typeof t === 'string' && t.trim() && t.length <= 10000) &&
      input.texts.join('').length <= 20000,
    '翻译文本为空或超过限制',
  );
  const config = resolveTranslation(workspace, input);
  const cacheKey =
    'translation:' +
    createHash('sha256')
      .update(JSON.stringify([config.fingerprint, input.from, input.to, input.texts]))
      .digest('hex');
  const cached = workspace.setting(cacheKey);
  if (cached) return { ...cached, cached: true };
  if (config.id !== 'edge') {
    const output = await modelTranslation(workspace, config, input);
    workspace.setSetting(cacheKey, output);
    return { ...output, cached: false };
  }
  let response;
  try {
    response = await (workspace.translationFetch || fetch)(
      `https://edge.microsoft.com/translate/translatetext?from=${input.from}&to=${input.to}&isEnterpriseClient=false`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input.texts),
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
      },
    );
  } catch {
    throw new AppError('翻译服务连接失败或超时，请稍后再试；原文已保留');
  }
  requireValue(response.ok, `翻译服务暂不可用（HTTP ${response.status}），原文已保留`);
  let result;
  try {
    const data = await response.json();
    result = data.map((item) => item.translations?.[0]?.text);
  } catch {
    throw new AppError('翻译服务返回格式异常');
  }
  requireValue(
    result.length === input.texts.length &&
      result.every((t) => typeof t === 'string' && t.trim() && t.length <= 20000),
    '翻译结果不完整，请重试',
  );
  const output = { texts: result, provider: 'edge', model: '', fingerprint: config.fingerprint };
  workspace.setSetting(cacheKey, output);
  return output;
}
export function categoryCandidates(nodes, title) {
  const rows = [];
  const walk = (list, trail = [], category = 0) => {
    for (const n of list) {
      if (n.disabled) continue;
      const id = n.description_category_id || category;
      const names = [...trail, n.category_name || n.type_name].filter(Boolean);
      if (n.type_id) {
        const name = String(n.type_name || '').replace(/^演示\s*·\s*/, '');
        let score = name.length >= 2 && title.includes(name) ? name.length * 2 : 0;
        if (
          /啤酒服|啤酒节|表演服|演出服/.test(title) &&
          /演出服|表演服|狂欢节|化装|карнавальн/i.test(name)
        )
          score += 20;
        if (score)
          rows.push({ categoryId: id, typeId: n.type_id, label: names.join(' / '), score });
      }
      walk(n.children || [], names, id);
    }
  };
  walk(nodes);
  rows.sort((a, b) => b.score - a.score);
  return {
    candidates: rows.slice(0, 8),
    category:
      rows[0]?.score >= 6 && (!rows[1] || rows[0].score >= rows[1].score + 2) ? rows[0] : null,
  };
}
