export async function readPricing():Promise<any>{
  return JSON.parse(localStorage.getItem('ozon-pricing-v1')||'null');
}
export async function writePricing(value:unknown){
  localStorage.setItem('ozon-pricing-v1',JSON.stringify(value));
}
