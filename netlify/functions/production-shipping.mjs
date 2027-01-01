import {normalizePage} from './production-normalize.mjs';
import {query} from './production-engine.mjs';
import {requestQuote,managerSandboxQuoteBody} from './quote-request.mjs';
import {summarize} from './live-shipping.mjs';
import {randomUUID} from 'node:crypto';
export async function productionShipping(event,{connect,api,sandboxApi}){
 const out=(statusCode,data)=>({statusCode,headers:{'Content-Type':'application/json','Cache-Control':'no-store'},body:JSON.stringify(data)});
 if(process.env.MANAGER_PRODUCTION_SYNC!=='true')return out(503,{error:'Catálogo no habilitado'});
 if(event.httpMethod!=='POST')return out(405,{error:'POST requerido'});
 const ref=randomUUID();let stage='auth',environment=null;
 try{
  const bearer=event.headers?.authorization;if(!/^Bearer [A-Za-z0-9._-]+$/.test(bearer||''))return out(401,{error:'Sesión requerida'});
  if((event.body||'').length>1000)return out(400,{error:'Solicitud inválida'});
  const b=JSON.parse(event.body);if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b.product||''))return out(400,{error:'Producto inválido'});
  const u=await fetch('https://syluvfueuhivckfocveg.supabase.co/auth/v1/user',{headers:{apikey:'sb_publishable_0J50qw6KvLO1WG0o3N2rug_4PEZpNX3',Authorization:bearer},signal:AbortSignal.timeout(5000)});if(!u.ok)return out(401,{error:'Sesión inválida'});const {id:actor}=await u.json();
  if(b.refresh===true){stage='inventory';const stock=await query(connect,'SELECT catalog_private.explorer_stock_prepare($1,$2) AS result',[actor,b.product]);const rawStock=await api('/v1/inventory/'+stock.item);const arr=Array.isArray(rawStock.data)?rawStock.data:[rawStock.data];const normalized=normalizePage('inventory','',1,{data:arr,meta:{total_pages:1}}).rows;if(normalized.length!==1||normalized[0].item!==stock.item)throw Error('Invalid inventory');const row=normalized[0];const fresh=await query(connect,'SELECT catalog_private.explorer_stock_record($1,$2,$3,$4) AS result',[b.product,row.item,row.warehouse,row.manufacturer]);return out(200,fresh);}
  environment=(process.env.MANAGER_QUOTE_ENV||'').trim();if(!['sandbox','production'].includes(environment))return out(503,{error:'Configuración de envío inválida'});if(environment==='production'&&process.env.MANAGER_PRODUCTION_QUOTES!=='true')return out(503,{error:'Cotizaciones de producción pendientes de habilitación'});
  stage='prepare';const prep=await query(connect,'SELECT catalog_private.explorer_quote_prepare($1,$2) AS result',[actor,b.product]);
  stage='quote';console.info(JSON.stringify({component:'explorer-quote',version:'1.6.1',ref,stage,environment,host:environment==='sandbox'?'apitest.turn14.com':'api.turn14.com',sales_source:environment==='sandbox'?1:3}));const raw=environment==='sandbox'?await sandboxApi('/v1/quote',managerSandboxQuoteBody(prep)):await requestQuote(api,prep,()=>{},'production');stage='parse';const summary={...summarize(raw,prep.items),environment};
  stage='record';const result=await query(connect,'SELECT catalog_private.explorer_quote_finish($1,$2::jsonb) AS result',[prep.request_id,JSON.stringify(summary)]);
  return out(200,result);
 }catch(e){console.info(JSON.stringify({component:'explorer-quote',ref,stage,environment,upstream_error_count:Array.isArray(e.details?.errors)?e.details.errors.length:null,status:e.status||null,code:e.code||null,reason:e.code==='P0001'&&['Access denied','Wait before retry','Invalid product','Price or availability not confirmed'].includes(e.message)?e.message:null}));return out(e.status===429?429:502,{error:e.status===429?'Límite temporal; intenta más tarde':'No se confirmó el envío. Referencia: '+ref});}
}
