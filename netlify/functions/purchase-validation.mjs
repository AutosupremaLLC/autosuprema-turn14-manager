export function validateProduct(id,price,inventory){
 const p=price?.data,i=inventory?.data;
 if(p?.type!=='PricingItem'||i?.type!=='InventoryItem'||String(p.id)!==id||String(i.id)!==id)throw Error('Respuesta de producto inválida');
 const cost=p.attributes?.purchase_cost, locations=i.attributes?.inventory;
 if(typeof cost!=='number'||!Number.isFinite(cost)||cost<=0||!locations||typeof locations!=='object'||Array.isArray(locations))throw Error('Datos incompletos');
 const values=Object.values(locations);if(!values.length||values.some(v=>!Number.isSafeInteger(v)||v<0))throw Error('Inventario inválido');
 return {id,cost,can_purchase:p.attributes.can_purchase===true,stock:values.reduce((a,b)=>a+b,0)};
}
export async function purchaseValidation(event,{api,connect}){
 const out=(statusCode,data)=>({statusCode,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 try{
 if(event.httpMethod!=='POST')return out(405,{});
 const bearer=event.headers?.authorization;if(!/^Bearer [A-Za-z0-9._-]+$/.test(bearer||''))return out(401,{error:'Sesión requerida'});
 if((event.body||'').length>1000)return out(400,{error:'Solicitud inválida'});
 const {id}=JSON.parse(event.body);if(!/^[0-9a-f-]{36}$/i.test(id||''))return out(400,{error:'Referencia inválida'});
 const base='https://syluvfueuhivckfocveg.supabase.co',headers={apikey:'sb_publishable_0J50qw6KvLO1WG0o3N2rug_4PEZpNX3',Authorization:bearer,'Content-Type':'application/json'};
 const res=await fetch(base+'/rest/v1/rpc/ams_purchase_pilot',{method:'POST',headers,body:JSON.stringify({p_action:'prepare',p_id:id}),signal:AbortSignal.timeout(5000)});
 if(!res.ok)return out(403,{error:'Compra no autorizada o estado inválido'});
 const p=await res.json();if(p.id!==id||!Array.isArray(p.items)||p.items.length<1||p.items.length>3)return out(400,{error:'Piloto limitado a tres artículos externos'});
 const results=[];for(const x of p.items){if(!/^\d+$/.test(x.id))throw Error('ID inválido');const price=await api('/v1/pricing/'+x.id);const inv=await api('/v1/inventory/'+x.id);results.push(validateProduct(x.id,price,inv));}
 const c=await connect();try{const r=await c.query('SELECT catalog_private.ams_purchase_pilot_validate($1,$2,$3) AS result',[id,p.actor,JSON.stringify(results)]);return out(200,r.rows[0].result)}finally{await c.end().catch(()=>{})}
 }catch(e){return out(e.status===429?429:409,{error:'Validación no confirmada: verifica costo, inventario de almacén y vigencia de cotización. No se envió ninguna compra.'})}
}
