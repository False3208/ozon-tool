import {ListingError,listingSummary,validateListing,type Listing} from './listings.ts';
type Statement={bind:(...v:unknown[])=>Statement;first:<T=Record<string,unknown>>()=>Promise<T|null>;all:<T=Record<string,unknown>>()=>Promise<{results:T[]}>;run:()=>Promise<{meta:{changes?:number}}>};
export type ListingDB={prepare:(sql:string)=>Statement;batch:(queries:Statement[])=>Promise<{meta:{changes?:number}}[]>};
type Row={id:string;shop:string;sku:string;name:string;model:string;status:Listing['status'];listed_at:string;ozon_url:string;supplier:string;supplier_url:string;notes:string;product_json:string;summary_json:string;revision:number;created_at:string;updated_at:string};
function decode(r:Row):Listing{return {id:r.id,shop:r.shop,sku:r.sku,name:r.name,model:r.model,status:r.status,listedAt:r.listed_at,ozonUrl:r.ozon_url,supplier:r.supplier,supplierUrl:r.supplier_url,notes:r.notes,product:JSON.parse(r.product_json),summary:JSON.parse(r.summary_json),revision:r.revision,createdAt:r.created_at,updatedAt:r.updated_at};}
export async function readListings(db:ListingDB,owner:string){if(!owner)throw new ListingError('请先登录',401);const r=await db.prepare('SELECT * FROM listings WHERE owner_id = ? ORDER BY updated_at DESC, id DESC LIMIT 500').bind(owner).all<Row>();return r.results.map(decode);}
export async function readListingHistory(db:ListingDB,owner:string,id:string){if(!owner)throw new ListingError('请先登录',401);const r=await db.prepare('SELECT snapshot_json FROM listing_revisions WHERE owner_id = ? AND listing_id = ? ORDER BY revision DESC LIMIT 100').bind(owner,id).all<{snapshot_json:string}>();return r.results.map(x=>JSON.parse(x.snapshot_json) as Listing);}
export async function saveListing(db:ListingDB,owner:string,raw:unknown):Promise<Listing>{
 if(!owner)throw new ListingError('请先登录',401);
 const v=validateListing(raw),time=new Date().toISOString();
 const existing=await db.prepare('SELECT * FROM listings WHERE id = ? AND owner_id = ?').bind(v.id,owner).first<Row>();
 if(v.revision>0&&(!existing||existing.revision!==v.revision))throw new ListingError('记录已更新或无法访问，请刷新台账后重试',409);
 if(v.revision===0&&existing)throw new ListingError('该记录已经存在，请刷新台账',409);
 if(!existing){const count=await db.prepare('SELECT COUNT(*) AS n FROM listings WHERE owner_id = ?').bind(owner).first<{n:number}>();if((count?.n??0)>=500)throw new ListingError('个人台账最多500款，请先导出资料',409);}
 if(existing?.listed_at&&!v.listedAt)throw new ListingError('曾上架商品必须保留首次上架日期');
 const record:Listing={...v,name:v.product.name,model:v.product.model,summary:listingSummary(v.product),revision:v.revision+1,createdAt:existing?.created_at??time,updatedAt:time};
 const values=[v.shop,v.sku,record.name,record.model,v.status,v.listedAt,v.ozonUrl,v.supplier,v.supplierUrl,v.notes,JSON.stringify(v.product),JSON.stringify(record.summary),record.revision,time];
 const write=existing?
 db.prepare('UPDATE listings SET shop=?, sku=?, name=?, model=?, status=?, listed_at=?, ozon_url=?, supplier=?, supplier_url=?, notes=?, product_json=?, summary_json=?, revision=?, updated_at=? WHERE id=? AND owner_id=? AND revision=?').bind(...values,v.id,owner,v.revision):
 db.prepare('INSERT INTO listings (shop,sku,name,model,status,listed_at,ozon_url,supplier,supplier_url,notes,product_json,summary_json,revision,updated_at,id,owner_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(...values,v.id,owner,time);
 const history=db.prepare('INSERT INTO listing_revisions (listing_id,owner_id,revision,snapshot_json,created_at) SELECT id,owner_id,revision,?,updated_at FROM listings WHERE id=? AND owner_id=? AND revision=? AND updated_at=? ON CONFLICT(listing_id,revision) DO NOTHING').bind(JSON.stringify(record),v.id,owner,record.revision,time);
 try{const r=await db.batch([write,history]);if(r[0].meta.changes!==1)throw new ListingError('记录已在其他页面修改，请刷新台账',409);}catch(e){if(e instanceof ListingError)throw e;if(/UNIQUE|constraint/i.test((e as Error).message))throw new ListingError('同一店铺的 SKU 或记录编号已存在，请检查后重试',409);throw e;}
 return record;
}
