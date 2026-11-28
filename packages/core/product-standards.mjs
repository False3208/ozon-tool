const rows = [
  ['36','3XS','70–75','53–57','80–82'],['38','XXS','76–80','58–62','83–86'],
  ['40','XS','81–83','63–65','86–88'],['42','S','84–87','66–69','89–93'],
  ['44','S/M','88–92','70–74','94–98'],['46','M','93–97','75–78','99–102'],
  ['48','L','98–100','79–82','102–104'],['50','L/XL','101–104','82–86','105–108'],
  ['52','XL','105–107','87–95','109–113'],['54','XXL','107–110','96–102','114–118'],
  ['56','3XL','111–116','103–106','119–122'],['58','4XL','117–121','107–110','123–126'],
  ['60','4XL','121–123','110–112','126–129'],['62','4XL','124–127','113–115','130–133'],
  ['64','5XL','128–131','116–118','134–137'],['66','5XL','132–135','119–122','138–141'],
  ['68','6XL','136–139','122–125','142–145'],['70','6XL','140–144','126–129','146–149'],
  ['72','7XL','145–148','129–132','150–153'],['74','7XL','148–151','133–136','153–157'],
  ['76','8XL','152–155','136–137','158–161'],['78','8XL','156–159','138–141','162–165'],
  ['80','8XL','160–163','142–144','166–169'],
];
export function defaultStandards() {
  return {revision:0,items:[{id:'women-2026-10-21',name:'女装通用尺码表',kind:'size',gender:'female',sourceKey:'',enabled:true,
    note:'按用户 2026-10-21 最新三张截图录入；单位 cm。XXL/2XL=RU54，3XL=RU56。重复国际尺码需具体量体数据或商品专用标准，不能任选。',
    rows:rows.map(([ru,input,chest,waist,hips])=>({input,output:ru,chest,waist,hips}))}]};
}
export const normalizeSize = value => String(value||'').normalize('NFKC').trim().toUpperCase().replace(/\s/g,'').replace(/^2XL$/,'XXL').replace(/^XXXL$/,'3XL').replace(/^XXS$/,'2XS');
const normalized = value => String(value||'').normalize('NFKC').trim().toLowerCase();
export function genderKey(value) {
  if (['女','女性','女士','женский','female'].includes(normalized(value))) return 'female';
  if (['男','男性','男士','мужской','male'].includes(normalized(value))) return 'male';
  return '';
}
export function standardValues(library,kind,input,{gender='',sourceKey=''}={}) {
  const candidates=(library?.items||[]).filter(s=>s.enabled&&s.kind===kind&&(!s.sourceKey||s.sourceKey===sourceKey)&&(!s.gender||s.gender===genderKey(gender)));
  const key=(value,s)=>kind==='size'?normalizeSize(value):normalized(s.sourceKey?String(value).replace(/[【\[].*?[】\]]/g,''):value);
  const matching=candidates.map(s=>({s,rows:s.rows.filter(r=>key(r.input,s)===key(input,s))})).filter(x=>x.rows.length);
  const scoped=matching.some(x=>x.s.sourceKey)?matching.filter(x=>x.s.sourceKey):matching;
  return [...new Set(scoped.flatMap(x=>x.rows.map(r=>r.output.trim())).filter(Boolean))];
}
export function validateStandards(value) {
  if (!Array.isArray(value?.items)||value.items.length>100) throw Error('标准数量应为 0–100');
  const ids=new Set();
  const text=(x,max=200)=>{if(typeof x!=='string'||x.length>max)throw Error('标准文字格式或长度不正确');return x.trim();};
  return value.items.map(s=>{
    const id=text(s.id,80),name=text(s.name,100);
    if(!id||!name||ids.has(id)||!['size','color','reference'].includes(s.kind)||typeof s.enabled!=='boolean')throw Error('请填写不重复的标准编号、名称及有效类型');
    ids.add(id);
    if(!['','female','male'].includes(s.gender))throw Error('标准适用性别无效');
    if(!Array.isArray(s.rows)||s.rows.length>500)throw Error('每份标准最多 500 行');
    return {id,name,kind:s.kind,enabled:s.enabled,gender:s.gender,sourceKey:text(s.sourceKey,100),note:text(s.note,10000),rows:s.rows.map(r=>{
      const input=text(r.input),output=text(r.output);if(!input||!output)throw Error('标准每行需要来源值和对应值');
      if(s.kind==='color' && /^\d+(?:【.*】)?$/.test(input) && !s.sourceKey.trim())throw Error('款号颜色规则必须限定来源商品编号');
      return {input,output,chest:text(r.chest||''),waist:text(r.waist||''),hips:text(r.hips||'')};
    })};
  });
}
