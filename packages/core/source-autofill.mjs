import { userRussianSize } from './user-size-guide.mjs';
import { colorAlternatives } from './color-matching.mjs';
import { defaultStandards, standardValues } from './product-standards.mjs';
import {ozonStyleLabel} from './ozon-text.mjs';
// Source facts stay independent of platform IDs. Resolve IDs from the selected store's dictionary.
const norm = value => String(value || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
const groupingField = field => [8292,9048].includes(Number(field.id)) || /合并.*卡片|объедин.*карточк|название модели.*объедин/i.test(field.name || '');
const equivalents = [
  ['女','女性','女士','женский','female'], ['男','男性','男士','мужской','male'],
  ['无品牌','без бренда','нет бренда','no brand'],
  ['红','红色','красный','red'], ['蓝','蓝色','синий','blue'], ['黑','黑色','черный','чёрный','black'],
  ['白','白色','белый','white'], ['绿','绿色','зеленый','зелёный','green'], ['粉','粉色','розовый','pink'],
  ['黄','黄色','желтый','жёлтый','yellow'], ['紫','紫色','фиолетовый','purple'], ['灰','灰色','серый','grey'],
  ['棕','棕色','коричневый','brown'], ['米色','бежевый','beige'],
  ['橙','橙色','оранжевый','orange'],
];
const names = (value) => equivalents.find(group => group.map(norm).includes(norm(value))) || [value];
function fact(attributes, labels) {
  const hits = [...new Set((attributes || []).filter(a=>labels.map(norm).includes(norm(a.name))).map(a=>String(a.value).trim()).filter(Boolean))];
  return hits.length === 1 ? hits[0] : '';
}
function sourceVariant(draftVariant, source) {
  const hits = (source.variants || []).filter(v => draftVariant.sourceSku
    ? v.sku === draftVariant.sourceSku
    : v.sku === draftVariant.sku || `${source.sourceKey}-${v.sku}`.slice(0,100) === draftVariant.sku);
  return hits.length === 1 ? hits[0] : null;
}
function sizeFromChart(source, size) {
  const hits = [];
  for (const rows of source.sizeCharts || []) {
    const header = rows[0] || [];
    const ru = header.findIndex(x=>/俄罗斯|俄码|russian|^ru(?:\s*size)?$/i.test(String(x).trim()));
    const local = header.findIndex((x,i)=>i!==ru && /尺码|^size$|国际|international/i.test(String(x).trim()));
    if (ru < 0 || local < 0) continue;
    for (const row of rows.slice(1)) if (norm(row[local]) === norm(size) && row[ru]) hits.push(row[ru]);
  }
  return new Set(hits).size === 1 ? hits[0] : '';
}
function candidates(field, variant, source, typeName, options) {
  const local = variant?.sourceAttributes || [];
  const global = source.sourceAttributes || [];
  const read = labels => fact(local,labels) || fact(global,labels);
  if (groupingField(field))
    return [options.mergeGroup || `${source.source || 'source'}-${source.sourceKey}`].filter(Boolean);
  if (field.id === 8229) return typeName ? [typeName] : [];
  if (field.id === 31 || /品牌/.test(field.name)) return [read([field.name,'品牌','品牌名称']) || '无品牌'];
  if (field.id === 9163) return [read(['性别','适用性别'])].filter(Boolean);
  if (field.id === 10096 || field.id === 10097) {
    const value = fact(local,['颜色','商品颜色','颜色分类']) ||
      (variant?.name || '').split(' / ').find(x=>colorAlternatives(x).length || /^\d{3,}(?:【.*】)?$/.test(x.trim())) ||
      fact(global,['商品颜色','颜色']);
    if (!fact(local,['颜色','商品颜色','颜色分类']) && /[,，;；]/.test(value)) return [];
    if (field.id===10097) return value ? [ozonStyleLabel(value)] : [];
    const mapped=standardValues(options.library,'color',value,{sourceKey:source.sourceKey,gender:read(['性别','适用性别'])});
    if(mapped.length>1)return [];
    if(mapped.length===1)return mapped;
    return value ? [value] : [];
  }
  if (field.id === 4295) {
    const explicit = read(['俄罗斯尺码','俄码','RU']);
    if (explicit) return explicit.split(/[;；]/).map(x=>x.trim()).filter(Boolean);
    const size = fact(local,['尺码','尺寸','size']) || (variant?.name || '').split(' / ').find(x=>/^(?:[2-8]?X{0,3}[SML]|XL|S\/M|L\/XL)$/i.test(x.trim())) || '';
    const russian = sizeFromChart(source,size) || userRussianSize(size,read(['性别','适用性别']),options.library,source.sourceKey);
    // A literal source size is allowed only if the platform itself offers the exact same value.
    return russian ? russian.split(/[;；]/).map(x=>x.trim()).filter(Boolean) : size ? [size] : [];
  }
  return [read([field.name])].filter(Boolean);
}
function valid(values, field) {
  return values?.length && (field.dictionary_id
    ? values.every(v=>Number(v.dictionary_value_id)>0)
    : values.some(v=>String(v.value || '').trim()));
}
export async function fillFromSource(input, source, fields, lookup, typeName = '', options = {}) {
  options={library:defaultStandards(),...options,mergeGroup:input.mergeGroup || options.mergeGroup};
  const draft = structuredClone(input), unresolved = [], cache = new Map();
  if(options.refreshStandards) {
    draft.attributes=(draft.attributes||[]).filter(a=>![4295,10096,10097].includes(Number(a.id)));
    draft.variants.forEach(v=>v.attributes=(v.attributes||[]).filter(a=>![4295,10096,10097].includes(Number(a.id))));
  }
  let filled = 0;
  async function resolve(field, value) {
    if (!field.dictionary_id) return {value};
    const alternatives = names(value);
    for (const query of ['', ...alternatives]) {
      const key = `${field.id}:${query}`;
      if (!cache.has(key)) cache.set(key, Promise.resolve(lookup(field,query)));
      const result = await cache.get(key);
      const matches = (result.result || []).filter(item => alternatives.some(x=>norm(x)===norm(item.value)));
      const unique = [...new Map(matches.map(x=>[Number(x.id),x])).values()].filter(x=>Number(x.id)>0);
      if (unique.length === 1) return {dictionary_value_id:Number(unique[0].id),value:unique[0].value};
      if (unique.length > 1) return null;
    }
    return null;
  }
  for (const field of fields.filter(a=>a.is_required || [10096,10097].includes(Number(a.id)) || groupingField(a))) {
    const failures = new Set();
    for (const variant of draft.variants) {
      const old = [...(draft.attributes || []), ...(variant.attributes || [])].findLast(a=>Number(a.id)===Number(field.id))?.values;
      const sourceRow = sourceVariant(variant,source);
      const legacyGroup=field.id===8292 && old?.length===1 && old[0].value===`${source.sourceKey}-${sourceRow?.sku}`.slice(0,100);
      if (valid(old,field) && !legacyGroup && !(groupingField(field) && input.mergeGroup)) continue;
      const inputs = candidates(field,sourceRow,source,typeName,options);
      if(field.id===10096 && inputs.length && inputs.every(value=>/^[\d\s-]+(?:【.*】|\[.*\])?$/.test(value))) {
        failures.add('1688 颜色字段只有款号，没有可匹配的色名'); continue;
      }
      if (!inputs.length) { failures.add('采集资料中未找到对应信息'); continue; }
      if ((!field.is_collection && inputs.length>1) || (field.max_value_count>0 && inputs.length>field.max_value_count)) {
        failures.add('来源值数量与平台要求不一致'); continue;
      }
      let values;
      try {
        values = await Promise.all(inputs.map(value=>resolve(field,value)));
        // User-approved fallback; still resolve the real platform dictionary ID.
        if (field.dictionary_id && (field.id===31 || /品牌/.test(field.name)) && values.some(value=>!value))
          values = [await resolve(field,'无品牌')];
        if (field.id===10096 && values.some(value=>!value)) {
          const alternatives=inputs.flatMap(colorAlternatives);
          if(alternatives.length) {
            values=[];
            for(const group of alternatives) {
              let match=null;
              for(const shade of group) { match=await resolve(field,shade); if(match)break; }
              values.push(match);
            }
            values=[...new Map(values.map(value=>[value?.dictionary_value_id ?? null,value])).values()];
          }
        }
      }
      catch { failures.add('平台字典读取失败，请重试'); continue; }
      if ((!field.is_collection && values.length>1) || (field.max_value_count>0 && values.length>field.max_value_count)) {
        failures.add('颜色数量超过平台允许数量'); continue;
      }
      if (values.some(value=>!value)) { failures.add(field.id===4295 ? '未采集到可匹配的俄罗斯尺码对照' : field.id===10096 && !inputs.some(value=>colorAlternatives(value).length) ? '1688 颜色字段只有款号或未识别的名称，没有可匹配的色名' : '来源值在当前平台字典中没有唯一匹配'); continue; }
      variant.attributes = [...(variant.attributes || []).filter(a=>Number(a.id)!==Number(field.id)),
        {id:Number(field.id),complex_id:field.attribute_complex_id || 0,values}];
      filled++;
    }
    if (failures.size) unresolved.push({id:field.id,name:field.name,reason:[...failures].join('；')});
  }
  return {draft,filled,unresolved};
}
