export function workspaceAddress(value:string):URL {
  const url=new URL(value.trim());
  if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
  if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)
    throw new Error('请填写本机工作台地址，例如 http://127.0.0.1:4780，不含路径');
  return url;
}
