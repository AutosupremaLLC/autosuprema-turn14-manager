export const stages=['items','pricing','inventory','media'];
const id=x=>String(x??'');
const text=(v,max=4000)=>typeof v==='string'?v.trim().slice(0,max):'';
const safeText=(v,max)=>text(v,max).replace(/turn\s*14(?:\s+distribution)?/gi,'Distribuidor');
const money=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<1e8?v:null;
const stock=v=>Number.isInteger(v)&&v>=0&&v<=2147483647?v:null;
export const validPhoto=u=>typeof u==='string'&&/^https:\/\/[a-z0-9.-]+\/[a-z0-9_./%~-]+\.(jpg|jpeg|png|webp)$/i.test(u);
export function normalizePage(stage,brand,page,response){
 if(!stages.includes(stage)||!Array.isArray(response?.data))throw Error('INVALID_PAGE');
 const total=response.meta?.total_pages;
 if(!Number.isInteger(total)||total<0||total>100000||page>Math.max(total,1)||response.data.length>(stage==='media'?500:1000)||(!response.data.length&&(page!==1||total>1))||(total===0&&response.data.length))throw Error('INVALID_PAGINATION');
 const seen=new Set();const rows=response.data.map(r=>{
  const item=id(r?.id),a=r?.attributes;
  if(!/^\d+G?$/.test(item)||seen.has(item))throw Error('INVALID_ITEM_ID');seen.add(item);
  if(stage==='items'){
   if(r.type!=='Item'||!a||id(a.brand_id)!==brand||typeof a.active!=='boolean')throw Error('INVALID_PRODUCT');
   return {item,active:a.active,part:safeText(a.mfr_part_number,200)||safeText(a.part_number,200),sku:safeText(a.part_number,200),name:safeText(a.product_name,500),description:safeText(a.part_description,4000),category:safeText(a.category,200),subcategory:safeText(a.subcategory,200),thumbnail:validPhoto(a.thumbnail)?a.thumbnail:null,dimensions:Array.isArray(a.dimensions)?a.dimensions.slice(0,30).filter(d=>d&&[d.length,d.width,d.height,d.weight].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0)).map(d=>({box_number:d.box_number,length:d.length,width:d.width,height:d.height,weight:d.weight})):[]};
  }
  if(stage==='pricing'){
   if(r.type!=='PricingItem'||!a||typeof a.can_purchase!=='boolean'||typeof a.has_map!=='boolean'||!Array.isArray(a.pricelists))throw Error('INVALID_PRICING');
   const map=a.pricelists.filter(x=>String(x?.name).trim().toLowerCase()==='map').map(x=>money(x.price));
   return {item,cost:money(a.purchase_cost),map:map.length&&map.every(x=>x!==null)?Math.max(...map):null,has_map:a.has_map,can_purchase:a.can_purchase};
  }
  if(stage==='inventory'){
   if(r.type!=='InventoryItem'||!a?.inventory||typeof a.inventory!=='object'||Array.isArray(a.inventory))throw Error('INVALID_INVENTORY');
   const vals=Object.values(a.inventory).map(stock);const sum=vals.reduce((x,y)=>x+(y??0),0);const warehouse=sum>0&&sum<=2147483647?sum:['01','02','03','59'].every(k=>stock(a.inventory[k])!==null)&&vals.every(x=>x!==null)?0:null;
   return {item,warehouse,manufacturer:stock(a.manufacturer?.stock)};
  }
  if(r.type!=='ProductData'||['files','descriptions'].some(k=>r[k]!=null&&!Array.isArray(r[k])))throw Error('INVALID_MEDIA');
  const photos=(r.files||[]).filter(x=>x?.type==='Image'&&(/^photo/i.test(x.media_content||'')||/^user \d+$/i.test(x.media_content||''))).sort((a,b)=>Number(b.media_content==='Photo - Primary')-Number(a.media_content==='Photo - Primary')).flatMap(x=>{const links=(Array.isArray(x.links)?x.links:[]).filter(l=>/^https:\/\/[a-z0-9.-]+\/[a-z0-9_./%~-]+\.(jpg|jpeg|png|webp)$/i.test(l?.url||'')&&(l.size==='L'||(Number(l.width)>=600&&Number(l.height)>=600)));return [links.sort((a,b)=>(Number(b.width)*Number(b.height)||0)-(Number(a.width)*Number(a.height)||0)||(['L','M','S'].indexOf(a.size)+3)%3-(['L','M','S'].indexOf(b.size)+3)%3)[0]?.url].filter(Boolean)});
  return {item,photos:[...new Set(photos)].slice(0,8),detail:safeText((r.descriptions||[]).find(x=>x?.type==='Market Description')?.description||(r.descriptions||[])[0]?.description,4000)};
 });return {total,rows};
}
