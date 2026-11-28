// Ordered from source shade to the closest common platform color. No image/model calls.
const shades = [
  ['藏青|海军蓝|宝蓝|深蓝', ['深蓝色','темно-синий','蓝色']],
  ['天蓝|浅蓝|湖蓝|冰蓝', ['浅蓝色','голубой','蓝色']],
  ['酒红|枣红|暗红|勃艮第', ['酒红色','бордовый','红色']],
  ['玫红|玫瑰红|桃红|珊瑚粉', ['玫红色','粉色','红色']],
  ['墨绿|军绿|橄榄绿|深绿', ['深绿色','темно-зеленый','绿色']],
  ['薄荷绿|浅绿|豆绿|草绿', ['浅绿色','светло-зеленый','绿色']],
  ['奶油白|奶白|乳白|象牙白|本白', ['乳白色','白色','米色']],
  ['卡其|香槟|杏色|燕麦|奶茶|米白', ['米色','бежевый','棕色']],
  ['咖啡|驼色|巧克力|栗色', ['棕色','коричневый']],
  ['藕粉|豆沙粉|裸粉|樱花粉|浅粉|粉红', ['粉色','розовый']],
  ['炭灰|烟灰|银灰|深灰|浅灰', ['灰色','серый']],
  ['薰衣草紫|香芋紫|葡萄紫|浅紫|深紫', ['紫色','фиолетовый']],
  ['黑|black|черный|чёрный', ['黑色']], ['白|white|белый', ['白色']],
  ['红|red|красный', ['红色']], ['蓝|blue|синий', ['蓝色']],
  ['绿|green|зеленый|зелёный', ['绿色']], ['粉|pink|розовый', ['粉色']],
  ['黄|yellow|желтый|жёлтый', ['黄色']], ['紫|purple|фиолетовый', ['紫色']],
  ['灰|gr[ae]y|серый', ['灰色']], ['棕|brown|коричневый', ['棕色']],
  ['米色|beige|бежевый', ['米色']], ['橙|orange|оранжевый', ['橙色']],
  ['金色|gold|золотой', ['金色','золотой','黄色']], ['银色|silver|серебристый', ['银色','серебристый','灰色']],
];
export function colorAlternatives(value) {
  // Drop package descriptions so e.g. “黑色扣子” inside a set description isn't a variant color.
  let text=String(value || '').toLowerCase().replace(/[【\[].*?[】\]]/g,part=>/上衣|裙|围裙|丝带|扣|套|配件/.test(part)?'':part);
  const found=[];
  const pattern=new RegExp(shades.map(([pattern])=>`(?:${pattern})色?`).join('|'),'gi');
  for(const match of text.matchAll(pattern)) {
    const group=shades.find(([pattern])=>new RegExp(`^(?:${pattern})色?$`,'i').test(match[0]));
    if(group)found.push([...new Set([match[0],...group[1]])]);
  }
  return found;
}
