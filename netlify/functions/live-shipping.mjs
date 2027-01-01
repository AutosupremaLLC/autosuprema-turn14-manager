import {requestQuote} from './quote-request.mjs';
import {randomUUID} from 'node:crypto';
export function summarize(raw,items){
 const d=raw?.data, shipments=d?.attributes?.shipment;if(d?.type!=='Quote'||!d.id||!Array.isArray(shipments)||!shipments.length)throw Error('Cotización incompleta');
 const expected=new Map(items.map(x=>[String(x.item_identifier),x.quantity])), actual=new Map();let shipping=0,fees=0;
 const cents=x=>{if(typeof x!=='number'||!Number.isFinite(x)||x<0||x>100000)throw Error('Importe inválido');return Math.round(x*100)};
 for(const s of shipments){if(!Array.isArray(s.items)||!s.items.length||!Array.isArray(s.shipping)||!Array.isArray(s.fees))throw Error('Envío incompleto');for(const i of s.items){if(!Number.isInteger(i.quantity)||i.quantity<1)throw Error('Cantidad inválida');const k=String(i.item_id);actual.set(k,(actual.get(k)||0)+i.quantity)}
 const options=s.shipping.filter(o=>o.shipping_quote_id&&/^\d+$/.test(String(o.shipping_code))&& ![20,33].includes(Number(o.shipping_code))).map(o=>({cost:cents(o.cost),id:o.shipping_quote_id})).sort((a,b)=>a.cost-b.cost);if(!options.length)throw Error('Sin método elegible');shipping+=options[0].cost;for(const f of s.fees)fees+=cents(f.fee_amount);
 }if(actual.size!==expected.size||[...expected].some(([k,v])=>actual.get(k)!==v))throw Error('La cotización no cubre todos los artículos');return {external_quote_id:String(d.id),shipping:shipping/100,fees:fees/100,shipments:shipments.length};
}
// Structural diagnostics only: never log customer addresses, tokens or raw response text.
function shape(v,depth=0){
 if(v===null)return 'null';if(depth>=5)return typeof v;
 if(Array.isArray(v))return {length:v.length,sample:v.slice(0,2).map(x=>shape(x,depth+1))};
 if(typeof v==='object')return Object.fromEntries(Object.keys(v).slice(0,40).map(k=>[k,shape(v[k],depth+1)]));return typeof v;
}
// Private diagnostic only. Redact recipient values and common credential patterns.
export function safeApiErrors(raw,recipient={}){
 const sensitive=Object.entries(recipient).filter(([k,v])=>typeof v==='string'&&v.trim()&& !['country','state'].includes(k)).map(([,v])=>v).sort((a,b)=>b.length-a.length);
 const clean=v=>{if(typeof v!=='string')return null;let t=v;for(const x of sensitive)t=t.replace(new RegExp(x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'),'[redacted]');return t.replace(/Bearer\s+[^\s,;]+/gi,'[redacted]').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[redacted]').replace(/(?:\+?1[- .]?)?\(?\d{3}\)?[- .]?\d{3}[- .]?\d{4}/g,'[redacted]').replace(/[A-Za-z0-9_-]{24,}/g,'[redacted]').replace(/[\r\n\t]/g,' ').slice(0,500)};
 return Array.isArray(raw?.errors)?raw.errors.slice(0,5).map(e=>({status:clean(e?.status),title:clean(e?.title),pointer:clean(e?.source?.pointer),detail:clean(e?.detail)})):[];
}
export async function liveShipping(event,{api,connect}){
 const origin=event.headers?.origin||'',allowed=(process.env.AMS_ALLOWED_ORIGIN||'').trim();const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin'};if(origin===allowed&&allowed)Object.assign(headers,{'Access-Control-Allow-Origin':allowed,'Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'POST,OPTIONS'});const out=(statusCode,data)=>({statusCode,headers,body:JSON.stringify(data)});
 if(!allowed||origin!==allowed)return out(403,{error:'Origen no autorizado'});if(event.httpMethod==='OPTIONS')return out(204,{});if(event.httpMethod!=='POST')return out(405,{});
 const diagnostic=randomUUID();let stage='authentication', recipientForLog={};
 const log=(step,details={})=>console.info(JSON.stringify({component:'ams-shipping',version:'0.9.5',diagnostic,step,...details}));
 try{const bearer=event.headers?.authorization;if(!/^Bearer [A-Za-z0-9._-]+$/.test(bearer||''))return out(401,{error:'Sesión requerida'});if((event.body||'').length>16000)return out(400,{error:'Solicitud extensa'});const b=JSON.parse(event.body);const base='https://syluvfueuhivckfocveg.supabase.co';const key='sb_publishable_0J50qw6KvLO1WG0o3N2rug_4PEZpNX3';const h={apikey:key,Authorization:bearer,'Content-Type':'application/json'};
 const u=await fetch(base+'/auth/v1/user',{headers:h,signal:AbortSignal.timeout(5000)});if(!u.ok)return out(401,{error:'Sesión inválida'});const user=await u.json();stage='prepare';const r=await fetch(base+'/rest/v1/rpc/ams_live_shipping_prepare',{method:'POST',headers:h,body:JSON.stringify({p_items:b.items,p_destination:b.destination}),signal:AbortSignal.timeout(5000)});if(!r.ok)return out(403,{error:'Carrito, dirección o permisos inválidos; verifica regla guardada'});const prep=await r.json();if(prep.actor!==user.id)return out(403,{error:'Sesión inválida'});
 recipientForLog=prep.recipient||{};stage='quote_api';log(stage,{items:prep.items.map(x=>({id:x.item_identifier,qty:x.quantity})),country:prep.recipient?.country,store:prep.recipient?.is_shop_address,dropship:true,is_shop_address:false,address_present:!!prep.recipient?.address,zip_valid:/^\d{5}$/.test(prep.recipient?.zip||'')});const raw=await requestQuote(api,prep,log);stage='quote_parse';log(stage,{shape:shape(raw),type:raw?.data?.type==='Quote'?'Quote':'other',shipment_count:raw?.data?.attributes?.shipment?.length});const summary=summarize(raw,prep.items);log('quote_parsed',{shipping:summary.shipping,fees:summary.fees,shipments:summary.shipments});stage='database_connect';const c=await connect();try{stage='database_record';const result=(await c.query('SELECT catalog_private.ams_live_shipping_record($1,$2,$3) AS result',[prep.request_id,JSON.stringify(summary),JSON.stringify(raw)])).rows[0].result;log('completed');return out(200,result)}finally{await c.end().catch(()=>{})}
 }catch(e){const known=['Cotización incompleta','Envío incompleto','Cantidad inválida','Importe inválido','Sin método elegible','La cotización no cubre todos los artículos'];log('failed',{stage,status:e.status||null,code:/^[A-Z0-9_]{1,40}$/.test(e.code||'')?e.code:null,reason:known.includes(e.message)?e.message:'Error no clasificado',upstream_shape:shape(e.details),upstream_errors:stage==='quote_api'?safeApiErrors(e.details,recipientForLog):[]});return out(e.status===429?429:502,{error:e.status===429?'Límite temporal del API; intenta más tarde':'No se confirmó una cotización completa. Revisa dirección, disponibilidad y configuración. Referencia: '+diagnostic})}
}
