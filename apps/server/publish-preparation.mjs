import { fillFromSource } from '../../packages/core/source-autofill.mjs';
import { requireValue, parse } from '../../packages/core/errors.mjs';
import { categoryCandidates } from './translation.mjs';
import {readStandards} from './standards.mjs';
import {selectPublicationCategory} from './category-model.mjs';
export async function preparePublication(workspace,id,input) {
  let draft = workspace.draft(id);
  requireValue(input.revision === draft.revision,'草稿已更新，请重新打开后发布',409);
  const original = JSON.stringify(draft);
  const source = parse(workspace.db.prepare('SELECT * FROM products WHERE id=?').get(draft.product_id));
  if (!source || !draft.storeId) return {draft,filled:0,unresolved:[]};
  let typeName = '', categories;
  const fields = [];
  const categoryIssues=[];
  try {
    categories = (await workspace.metadata(draft.storeId,'categories')).result || [];
    if (!draft.categoryId || !draft.typeId) {
      let candidate;
      if(workspace.setting('aiConfig')?.model) {
        try {candidate=await selectPublicationCategory(workspace,draft,source,categories);}
        catch(error){categoryIssues.push({name:'商品类型',reason:error.message});}
      } else candidate = categoryCandidates(categories,source.title).category;
      if (candidate) draft = {...draft,categoryId:candidate.categoryId,typeId:candidate.typeId};
      else if(!categoryIssues.length) categoryIssues.push({name:'商品类型',reason:'未找到可确认的店铺类目，请检查商品名称和定价器类目后重试'});
    }
    const walk = (nodes,category=0) => {
      for (const node of nodes) {
        if (node.disabled) continue;
        const current = node.description_category_id || category;
        if (Number(node.type_id)===Number(draft.typeId) && Number(current)===Number(draft.categoryId)) typeName=node.type_name;
        walk(node.children || [],current);
      }
    };
    walk(categories);
  } catch { categoryIssues.push({name:'商品类型',reason:'无法读取店铺类目，请检查 Ozon 连接后重试；不会使用定价器的费率编号代替平台类型'}); }
  if (draft.categoryId && draft.typeId) {
    try { fields.push(...((await workspace.metadata(draft.storeId,'attributes',draft)).result || [])); }
    catch { return {draft:workspace.draft(id),filled:0,unresolved:[{name:'平台属性',reason:'读取失败，未自动填写，请重试'}]}; }
  }
  const library=readStandards(workspace);
  const result = await fillFromSource(draft,source,fields,(field,query)=>workspace.metadata(draft.storeId,'values',{
    categoryId:draft.categoryId,typeId:draft.typeId,attributeId:field.id,query,
  }),typeName,{library,refreshStandards:input.refreshStandards===true});
  result.unresolved.push(...categoryIssues);
  if (JSON.stringify(readStandards(workspace))!==JSON.stringify(library)) throw new Error('标准库已更新，请重新填写');
  result.standardsRevision=library.revision;
  requireValue(workspace.draft(id).revision === input.revision,'自动填写期间草稿已更新，请重新打开',409);
  // saveDraft enforces the revision again; preparation never creates a Job.
  if (JSON.stringify(result.draft)!==original) result.draft=workspace.saveDraft(id,result.draft);
  return result;
}
