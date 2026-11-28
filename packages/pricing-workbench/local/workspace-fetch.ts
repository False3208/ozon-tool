// Namespace the original app's local endpoints behind the workbench's token.
export const nativeFetch = window.fetch.bind(window);
let session: Promise<string> | null = null;
export function bindWorkspaceSession(token:string){session=Promise.resolve(token);}
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.href);
  if (url.origin === location.origin && url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/pricing/')) {
    session ??= nativeFetch('/api/session').then(async r => {
      if (!r.ok) throw new Error('请刷新工作台重新连接');
      return (await r.json()).token;
    });
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set('X-Workspace-Token', await session);
    url.pathname = '/api/pricing' + url.pathname.slice(4);
    const response = await nativeFetch(input instanceof Request ? new Request(url, input) : url, { ...init, headers });
    return response;
  }
  if (url.origin === location.origin && url.pathname === '/data/commissions.json') url.pathname = '/pricing-tool/data/commissions.json';
  return nativeFetch(input instanceof Request ? new Request(url, input) : url, init);
};
