import type {Category} from './commission-import.ts';

// Product interpretation never supplies a rate. Rates always come from the
// selected full catalog row, including its Russian path and brand scope.
const normalize=(s:string)=>s.normalize('NFKC').toLocaleLowerCase().replace(/[‐‑–—]/g,'-').replace(/\s+/g,' ').trim();
const has=(text:string,term:string)=>{
 const t=normalize(term);if(!t||!text.includes(t))return false;
 if(/[\u3400-\u9fff]/.test(t))return text.includes(t);
 const escaped=t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 return new RegExp('(^|[^\\p{L}\\p{N}])'+escaped+'(?=$|[^\\p{L}\\p{N}])','u').test(text);
};
type Intent={test:RegExp;names:string[];label:string;context?:RegExp};
// Specific accessories precede their host device. Missing accessory types
// must not silently fall back to a host-device or unrelated broad-category fee.
const intents:Intent[]=[
 {test:/(?:存储卡|内存卡).*(?:盒|收纳包)|卡片收纳盒|memory card (?:case|holder)/,names:['Memory Card Case'],label:'存储卡收纳盒'},
 {test:/读卡器|card reader|картридер/,names:['Card Reader','Memory Card Reader'],label:'读卡器'},
 {test:/存储卡|内存卡|micro\s?sd|tf卡|sd卡|memory card|карт[аы] памяти/,names:['Memory Card','MicroSD Card','SD Memory Card'],label:'存储卡'},
 {test:/u盘支架|usb flash drive desktop holder/,names:['USB Flash Drive Desktop Holder'],label:'U盘桌面支架'},
 {test:/u盘|优盘|usb flash drive|флеш.?накопитель/,names:['USB Flash Drive','Flash Drive'],label:'U盘'},
 {test:/鼠标垫|mouse ?pad|коврик для мыши/,names:['Mouse Pad'],label:'鼠标垫'},
 {test:/鼠标套|mouse case/,names:['Mouse Case'],label:'鼠标套'},
 {test:/鼠标.*(?:接收器|充电底座|底座)|mouse.*(?:receiver|charging dock)/,names:['Mouse Receiver','Mouse Charging Dock'],label:'鼠标接收器 / 充电底座配件'},
 {test:/(?:键鼠|键盘.{0,4}鼠标|鼠标.{0,4}键盘).{0,8}(?:套装|组合)|keyboard and mouse set/,names:['Gaming Keyboard and Mouse Set','Keyboard and Mouse Set'],label:'键鼠套装'},
 {test:/鼠标.*(?:配件|脚贴|微动)|mouse.*(?:accessor|skates|switch)/,names:['Keyboard and Mouse Accessory'],label:'鼠标配件'},
 {test:/(?:游戏|电竞).{0,6}鼠标|gaming mouse|игровая мышь/,names:['Gaming Mouse'],label:'游戏鼠标'},
 {test:/鼠标|\bmouse\b|компьютерная мышь/,names:['Computer Mouse','Gaming Mouse'],label:'鼠标（需区分游戏或普通电脑鼠标）'},
 {test:/键盘.*(?:套|罩)|keyboard case/,names:['Keyboard Case'],label:'键盘套'},
 {test:/键盘.*(?:配件|键帽|轴体)|键帽|keyboard.*(?:accessor|keycap)/,names:['Keyboard and Mouse Accessory','Keyboard Upgrade Kit'],label:'键盘配件'},
 {test:/(?:游戏|电竞).{0,6}键盘|gaming keyboard/,names:['Gaming Keyboard'],label:'游戏键盘'},
 {test:/键盘|\bkeyboard\b|клавиатура/,names:['Keyboard','Gaming Keyboard','MIDI Keyboard'],label:'键盘（需确认用途）'},
 {test:/游戏手柄支架|gamepad stand/,names:['Gamepad Stand'],label:'游戏手柄支架'},
 {test:/游戏手柄|\bgamepad\b/,names:['Gamepad','Game Controller'],label:'游戏手柄'},
 {test:/耳机盒|耳机收纳|headphone case/,names:['Headphone Case'],label:'耳机盒'},
 {test:/耳机支架|headphones? stand/,names:['Headphones Stand','Headphone Stand'],label:'耳机支架'},
 {test:/耳垫|ear ?pads/,names:['Headphones Ear Pads'],label:'耳机耳垫'},
 {test:/耳机|\bheadphones?\b|\bearbuds\b|наушники/,names:['Headphones'],label:'音频耳机',context:/音频|视频/},
 {test:/(?:车载|车用|汽车).*(?:手机|支架)|(?:手机支架).*(?:车载|车用|汽车)|car.*phone.*(?:stand|mount)/,names:['Phone Stand/Mount','Car Mounting Bracket'],label:'车载支架（需确认汽车配件分类）'},
 {test:/手机支架|phone (?:stand|mount)/,names:['Phone Stand/Mount'],label:'手机支架'},
 {test:/三脚架云台|tripod head/,names:['Tripod Head'],label:'三脚架云台'},
 {test:/三脚架|\btripod\b/,names:['Tripod','Tripod Stand'],label:'三脚架（需区分摄影或野餐用品）'},
 {test:/相机背带|camera strap/,names:['Camera Strap'],label:'相机背带'},
 {test:/充电宝|移动电源|power ?bank/,names:['Power Bank'],label:'移动电源'},
];
const brandAliases:[string,RegExp][]=[['Apple',/苹果|\bapple\b|\bairpods\b|magic mouse/],['Samsung',/三星|\bsamsung\b/],['Sony',/索尼|\bsony\b/],['Dyson',/戴森|\bdyson\b/]];
export type MatchResult={status:'empty'|'missing'|'ambiguous'|'matched';rows:Category[];message:string;brand:string|null};
export function identifyCategory(rows:Category[],product:string,brandOverride='auto'):MatchResult{
 const q=normalize(product).slice(0,1500);
 if(!q||q==='新商品')return {status:'empty',rows:[],brand:null,message:'填写商品名称和用途，例如「绿联游戏鼠标」或「相机背带」。只有型号时，请补充商品类型。'};
 // Compatibility does not establish the product's own brand.
 const ownBrandText=q.replace(/(?:适用|兼容|适配|用于|compatible with|suitable for|\bfor\b).*/g,'');
 const foundBrands=brandAliases.filter(([,re])=>re.test(ownBrandText)).map(([brand])=>brand);
 const brand=brandOverride==='auto'?(foundBrands.length===1?foundBrands[0]:null):brandOverride;
 let intent=intents.find(x=>x.test.test(q));
 // Protective earmuffs and audio ANC headphones are different products.
 if(/劳保|防护耳罩|射击|industrial|shooting|earmuff/.test(q)&&/耳|head|earmuff/.test(q))intent={test:/.*/,names:['Noise-Cancelling Headphones'],label:'防护耳罩',context:/防护|消防/};
 let matches:Category[];
 if(intent){
  matches=rows.filter(x=>intent!.names.some(n=>normalize(n)===normalize(x.en))&&(!intent!.context||intent!.context.test(x.group+' '+x.subgroup)));
  if(/摄影|相机|camera|photo/.test(q)&&/三脚架|tripod/.test(q))matches=matches.filter(x=>/三脚架|稳定器|摄影|camera|photo|tripod/i.test(x.group+' '+x.subgroup));
 }else{
  const full=rows.filter(x=>[x.name,x.en,x.ru].some(term=>normalize(term).length>=2&&has(q,term)));
  // Retain all overlapping product types, not just the longest title match.
  // A short product name may mention a host device alongside an accessory.
  matches=full.filter(x=>!full.some(y=>y.id!==x.id&&y.name.length>x.name.length&&y.name.includes(x.name)));
 }
 if(!matches.length)return {status:'missing',rows:[],brand,message:intent?`识别为「${intent.label}」，当前目录未找到对应商品类型。请导入现行官方表或按后台手动录入；不会套用其他类目。`:'无法可靠识别。请补充商品类型、用途或在下方搜索目录；不会沿用上一款商品佣金。'};
 if(brand){
  // Use a brand-specific exception only for the exact same full type/path.
  // The source puts brand exceptions into dedicated Russian MP groups
  // (e.g. Устройства Apple); compare native type/subgroup and Chinese MP
  // category to find the corresponding generic row, retaining the full ID.
  const identity=(c:Category)=>JSON.stringify([c.ru,c.subgroupRu,c.group]);
  const special=new Set(matches.filter(x=>normalize(x.brand)===normalize(brand)).map(identity));
  const samsungUnclear=brand==='Samsung'&&matches.some(x=>x.en==='Headphones')&&!/tws|真无线/.test(q);
  matches=matches.filter(x=>samsungUnclear?(x.brand==='All'||x.brand==='Samsung'):special.has(identity(x))?normalize(x.brand)===normalize(brand):x.brand==='All');
 }
 if(!matches.length)return {status:'missing',rows:[],brand,message:'此商品类型没有适用所选品牌的费率，请核对后台。'};
 const ambiguousBrand=!brand&&matches.some(x=>x.brand!=='All');
 return {status:matches.length===1&&!ambiguousBrand?'matched':'ambiguous',rows:matches,brand,
  message:ambiguousBrand?'此类型含品牌专属费率，请选择商品自身品牌，再确认完整分类路径。':matches.length===1?`匹配到「${matches[0].name}」。应用后按该条目和实际计费金额计算佣金。`:'有多个可能类型或分类路径，请按商品用途选择。费率相同也不会自动合并类目。'};
}
export function searchCategories(rows:Category[],query:string,limit=40):Category[]{
 const q=normalize(query);if(!q)return [];
 const terms=q.split(/\s+/).filter(Boolean);
 return rows.map((row,index)=>{
  const full=normalize([row.name,row.en,row.ru,row.brand,row.group,row.subgroup,row.groupRu,row.subgroupRu].join(' '));
  if(!terms.every(t=>full.includes(t)))return null;
  const score=[row.name,row.en,row.ru].some(v=>normalize(v)===q)?3:[row.name,row.en,row.ru].some(v=>normalize(v).startsWith(q))?2:1;
  return {row,index,score};
 }).filter((v):v is {row:Category;index:number;score:number}=>v!==null).sort((a,b)=>b.score-a.score||a.index-b.index).slice(0,limit).map(v=>v.row);
}
