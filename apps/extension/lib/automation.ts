// These functions are shared with the local replay tests. No account storage is read.
export function commandUrl(command: { kind: string; payload: { keywords?: string; url?: string } }) {
  if (command.kind === 'search1688') {
    const keywords = command.payload.keywords?.trim();
    if (!keywords || keywords.length > 200) throw new Error('搜索词无效');
    return `https://s.1688.com/selloffer/offer_search.htm?keywords=${encodeURIComponent(keywords)}`;
  }
  const url = new URL(command.payload.url || '');
  if (command.kind !== 'capture1688' || url.protocol !== 'https:' ||
      url.hostname !== 'detail.1688.com' || url.port || url.username || url.password ||
      !/^\/offer\/\d+\.html$/.test(url.pathname)) throw new Error('任务地址不在允许的 1688 商品范围内');
  return `${url.origin}${url.pathname}`;
}

// Self-contained because scripting.executeScript serializes this function.
export function extractSearch1688(limit: number) {
  if (/验证码|访问验证|安全验证|登录/.test(document.title) || location.pathname.includes('_____tmd_____'))
    throw new Error('请在任务标签页完成登录或验证，再到工作流点击恢复');
  const candidates: {url: string; title: string}[] = [];
  const seen = new Set<string>();
  for (const anchor of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    let url: URL;
    try { url = new URL(anchor.href, location.href); } catch { continue; }
    if (url.protocol !== 'https:' || url.hostname !== 'detail.1688.com' ||
        !/^\/offer\/\d+\.html$/.test(url.pathname)) continue;
    const canonical = `${url.origin}${url.pathname}`;
    if (seen.has(canonical)) continue;
    const title = (anchor.getAttribute('title') || anchor.querySelector('img')?.alt || anchor.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 300);
    if (!title) continue;
    seen.add(canonical);
    candidates.push({url: canonical, title});
    if (candidates.length >= Math.min(5, Math.max(1, limit))) break;
  }
  return {candidates};
}
