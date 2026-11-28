import { reactive } from 'vue';
import { ElMessage } from 'element-plus';
import type { WorkspaceState } from './types';
let token = '';
export const state = reactive<WorkspaceState>({
  deletedDrafts: [],
  deletedProducts: [],
  products: [],
  drafts: [],
  stores: [],
  jobs: [],
  events: [],
});
export const connection = reactive({ ready: false, loading: false, error: '' });
export async function api<T = any>(path: string, data?: unknown): Promise<T> {
  if (!token) {
    const response = await fetch('/api/session');
    if (!response.ok) throw new Error('无法连接本地工作台');
    token = (await response.json()).token;
  }
  const response = await fetch(`/api${path}`, {
    method: data === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Workspace-Token': token },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401) token='';
    throw new Error(result.error || '请求失败');
  }
  return result;
}
export async function refresh() {
  connection.loading = true;
  try {
    const result=await api<WorkspaceState>('/state');Object.assign(state,result);
    connection.error = '';
    connection.ready = true;
  } catch (e) {
    connection.error = (e as Error).message;
  } finally {
    connection.loading = false;
  }
}
export async function downloadProcurement() {
  if (!token) await api('/workflows');
  const response = await fetch('/api/procurement/export', {headers: {'X-Workspace-Token': token}});
  if (!response.ok) throw new Error((await response.json()).error || '采购表导出失败');
  const url = URL.createObjectURL(await response.blob());
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = '采购对应表.xlsx'; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function run<T>(action: () => Promise<T>, success?: string) {
  try {
    const result = await action();
    if (success) ElMessage.success(success);
    return result;
  } catch (e) {
    ElMessage.error((e as Error).message);
    return undefined;
  }
}
export const date = (value?: string) =>
  value
    ? new Intl.DateTimeFormat('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(value))
    : '—';
export const jobLabels: Record<string, string> = {
  queued: '等待提交',
  submitting: '正在提交',
  submitted: '平台已接收',
  imported: '商品已导入',
  simulated: '演练完成',
  failed: '处理失败',
  uncertain: '结果待核对',
  verified: '人工核实已导入',
  closed: '核实未接收 · 已关闭',
};
export const jobTone = (s: string) =>
  ['imported', 'simulated'].includes(s)
    ? 'success'
    : ['failed', 'uncertain'].includes(s)
      ? 'danger'
      : 'warning';
