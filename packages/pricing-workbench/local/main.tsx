import {createRoot} from 'react-dom/client';
import Home from '../app/page';
import '../app/globals.css';
import {nativeFetch,bindWorkspaceSession} from './workspace-fetch';
nativeFetch('/api/session').then(async response=>{
  if(!response.ok)throw Error('无法连接本机工作台');
  bindWorkspaceSession((await response.json()).token);
  createRoot(document.getElementById('root')!).render(<Home/>);
}).catch(error=>{
  document.getElementById('root')!.textContent=`定价器连接失败：${error.message}。请刷新工作台。`;
});
