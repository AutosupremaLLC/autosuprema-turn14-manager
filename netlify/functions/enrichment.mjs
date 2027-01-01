const invalid=message=>Object.assign(new Error(message),{status:422});
export function validate(component, item, response){
 const rows=Array.isArray(response?.data)?response.data:[response?.data];
 const r=rows.find(x=>x?.id===item);
 if(!r)throw invalid('Respuesta sin producto solicitado');
 const a=r.attributes;
 if(component==='pricing' && (r.type!=='PricingItem'||!a||typeof a.can_purchase!=='boolean'||typeof a.has_map!=='boolean'||!Array.isArray(a.pricelists)||typeof a.purchase_cost!=='number'||!Number.isFinite(a.purchase_cost)||a.purchase_cost<0))throw invalid('Precio no válido');
 if(component==='inventory' && (r.type!=='InventoryItem'||!a?.inventory||typeof a.inventory!=='object'||Array.isArray(a.inventory)||Object.values(a.inventory).some(v=>!Number.isInteger(v)||v<0)))throw invalid('Inventario no válido');
 if(component==='media' && (r.type!=='ProductData'||['files','descriptions'].some(k=>r[k]!=null&&(!Array.isArray(r[k])||r[k].some(x=>!x||typeof x!=='object'||Array.isArray(x))))))throw invalid('Contenido no válido: estructura inesperada');
 return r;
}
export async function enrichment(b,{connect,api,fail}){
 const query=async(sql,args=[])=>{const c=await connect();try{return (await c.query(sql,args)).rows[0].result;}finally{await c.end().catch(()=>{});}};
 if(b.action==='enrichment_status')return (await query('SELECT catalog_private.sandbox_enrichment_status() AS result')).map(summarize);
 const sample=await query('SELECT catalog_private.sandbox_enrichment_sample() AS result');
 if(b.action==='enrichment_sample')return sample;
 const item=String(b.id),component=b.component;
 if(!sample.some(x=>x.external_item_id===item)||!['pricing','inventory','media'].includes(component))throw fail('Fuera de muestra ACT');
 if(b.confirm!=='IMPORT_SANDBOX')throw fail('Confirmación requerida');
 const path=component==='media'?'items/data':component;
 const payload=validate(component,item,await api(`/v1/${path}/${item}`));
 return query('SELECT catalog_private.save_sandbox_enrichment($1,$2,$3::jsonb) AS result',[item,component,JSON.stringify(payload)]);
}

export function summarize(row){
 const c=row.components||{}, p=c.pricing?.payload?.attributes, i=c.inventory?.payload?.attributes, m=c.media?.payload;
 const price=name=>{const v=p?.pricelists?.filter(x=>x.name===name)||[];return v.length===1&&typeof v[0].price==='number'&&Number.isFinite(v[0].price)&&v[0].price>=0?v[0].price:null;};
 const esd=i?.manufacturer?.esd??null;
 const primary=m?.files?.filter(x=>x.type==='Image'&&x.generic===false&&x.media_content==='Photo - Primary')||[];
 return {item:row.item,part:row.part,completed:Object.keys(c),cost:p?.purchase_cost??null,map:price('MAP'),retail:price('Retail'),has_map:p?.has_map??null,can_purchase:p?.can_purchase??null,warehouse_stock:i?Object.values(i.inventory).reduce((a,b)=>a+b,0):null,manufacturer_stock:i?.manufacturer?.stock??null,esd,esd_expired:typeof esd==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(esd)?esd<new Date().toISOString().slice(0,10):null,primary_image_id:primary.length===1?primary[0].id:null,photos:Array.isArray(m?.files)?m.files.filter(x=>x.type==='Image'&&x.generic===false).length:null,descriptions:m?.descriptions?.length??null,media_status:!m?null:!Array.isArray(m.files)||!Array.isArray(m.descriptions)?'incomplete':'received',margin_at_map:p?.purchase_cost!=null&&price('MAP')>0?Number(((price('MAP')-p.purchase_cost)/price('MAP')*100).toFixed(2)):null};
}
