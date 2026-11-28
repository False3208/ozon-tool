import {defaultStandards,validateStandards} from '../../packages/core/product-standards.mjs';
import {requireValue,AppError} from '../../packages/core/errors.mjs';
export const readStandards = workspace => workspace.setting?.('productStandards') || defaultStandards();
export function saveStandards(workspace,input) {
  const current=readStandards(workspace);
  requireValue(input.revision===current.revision,'标准已被其他窗口更新，请刷新后重新编辑',409);
  let items;try {items=validateStandards(input);}catch(e){throw new AppError(e.message);}
  const next={revision:current.revision+1,items};
  workspace.setSetting('productStandards',next);
  workspace.event('standards',`更新标准库 v${next.revision}，共 ${items.length} 份标准`);
  return next;
}
