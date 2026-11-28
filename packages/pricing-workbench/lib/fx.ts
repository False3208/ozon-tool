export type FxQuote={fx:number;euroCny:number;date:string;effectiveDate:string;fetchedAt:string;source:string;stale:boolean;future:boolean};
export function parseCbrXml(body:string,now=new Date()):FxQuote{
 const raw=body.match(/<ValCurs\b[^>]*Date="(\d{2})\.(\d{2})\.(\d{4})"/);
 if(!raw)throw Error('央行数据缺少有效日期');
 const effectiveDate=`${raw[3]}-${raw[2]}-${raw[1]}`;
 const date=new Date(effectiveDate+'T00:00:00Z');
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==effectiveDate)throw Error('央行数据日期无效');
 const values:Record<string,number>={};
 for(const m of body.matchAll(/<Valute\b[^>]*>([\s\S]*?)<\/Valute>/g)){
  const code=m[1].match(/<CharCode>(.*?)<\/CharCode>/)?.[1];
  const decimal=(s?:string)=>Number(s?.replace(/\s/g,'').replace(',','.'));
  const value=decimal(m[1].match(/<Value>(.*?)<\/Value>/)?.[1]);
  const nominal=decimal(m[1].match(/<Nominal>(.*?)<\/Nominal>/)?.[1]);
  if(code&&Number.isFinite(value)&&value>0&&Number.isFinite(nominal)&&nominal>0)values[code]=value/nominal;
 }
 if(!values.CNY||!values.EUR||values.CNY>1000||values.CNY<.001)throw Error('央行未返回有效的 CNY / EUR 汇率');
 const moscowDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const age=(new Date(moscowDate+'T00:00:00Z').getTime()-date.getTime())/86400000;
 return {fx:values.CNY,euroCny:Number((values.EUR/values.CNY).toFixed(8)),date:raw[0].match(/Date="([^"]+)"/)![1],effectiveDate,fetchedAt:now.toISOString(),source:'俄罗斯央行每日参考汇率',stale:age>7,future:age<0};
}
