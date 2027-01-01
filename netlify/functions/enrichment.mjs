export function validate(component, item, response){
 const rows=Array.isArray(response?.data)?response.data:[response?.data];
 const r=rows.find(x=>x?.id===item);
 if(!r)throw new Error('Respuesta sin producto solicitado');
 const a=r.attributes;
 if(component==='pricing' && (r.type!=='PricingItem'||!a||typeof a.can_purchase!=='boolean'||typeof a.has_map!=='boolean'||!Array.isArray(a.pricelists)||typeof a.purchase_cost!=='number'||!Number.isFinite(a.purchase_cost)||a.purchase_cost<0))throw new Error('Precio no válido');
 if(component==='inventory' && (r.type!=='InventoryItem'||!a?.inventory||typeof a.inventory!=='object'||Array.isArray(a.inventory)||Object.values(a.inventory).some(v=>!Number.isInteger(v)||v<0)))throw new Error('Inventario no válido');
 if(component==='media' && (r.type!=='ProductData'||!Array.isArray(r.files)||!Array.isArray(r.descriptions)))throw new Error('Contenido no válido');
 return r;
}
export async function enrichment(b,{connect,api,fail}){
 const query=async(sql,args=[])=>{const c=await connect();try{return (await c.query(sql,args)).rows[0].result;}finally{await c.end().catch(()=>{});}};
 const sample=await query('SELECT catalog_private.sandbox_enrichment_sample() AS result');
 if(b.action==='enrichment_sample')return sample;
 const item=String(b.id),component=b.component;
 if(!sample.some(x=>x.external_item_id===item)||!['pricing','inventory','media'].includes(component))throw fail('Fuera de muestra ACT');
 if(b.confirm!=='IMPORT_SANDBOX')throw fail('Confirmación requerida');
 const path=component==='media'?'items/data':component;
 const payload=validate(component,item,await api(`/v1/${path}/${item}`));
 return query('SELECT catalog_private.save_sandbox_enrichment($1,$2,$3::jsonb) AS result',[item,component,JSON.stringify(payload)]);
}
