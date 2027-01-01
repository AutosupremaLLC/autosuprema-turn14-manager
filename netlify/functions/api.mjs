import {liveShipping} from './live-shipping.mjs';
import {pricing} from './pricing.mjs';
import {enrichment} from './enrichment.mjs';
import {issue,valid,cookie,readCookie,equal} from './session.mjs';
import { bulk } from './bulk.mjs';
import { normalizeBrands, summarizeBrands } from './brand-sync.mjs';
import pg from 'pg';
import { timingSafeEqual, randomUUID } from 'node:crypto';
// Public Supabase CA supplied from project dashboard; no private key.
const supabaseCA="-----BEGIN CERTIFICATE-----\nMIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL\nBQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l\ndyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh\nc2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow\nazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD\nYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug\nUm9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW\nQyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q\nDmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2\nGtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi\ncvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4\nO4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt\nNaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX\nuXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt\naUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU\ntVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b\nVW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6\njB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx\nCea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2\nCMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P\no/bKiIz+Fq8=\n-----END CERTIFICATE-----\n";
const base='https://apitest.turn14.com';
let token, expires=0, pending;
import {productionAction,automaticTick} from './production-engine.mjs';
import {productionShipping} from './production-shipping.mjs';
let prodToken,prodExpires=0,prodPending;
const response=(statusCode,data)=>({statusCode,headers:{'Content-Type':'application/json','Cache-Control':'no-store'},body:JSON.stringify(data)});
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
async function reserve(block=0,kind="other",bulk=false){
 const c=await bulkConnect();try{return (await c.query('SELECT catalog_private.manager_api_reserve_v13($1,$2,$3,$4) AS result',[Math.max(1,Math.floor(Number(process.env.MANAGER_API_HOURLY_LIMIT||4000)*(bulk?.8:1))),Math.max(1,Math.floor(Number(process.env.MANAGER_API_DAILY_LIMIT||25000)*(bulk?.8:1))),block,kind])).rows[0].result;}finally{await c.end().catch(()=>{});}
}
async function upstream(path,options={},host=base){
 const kind=path==='/v1/token'?'token':options.method==='GET'?'get':path==='/v1/quote'?'quote':'other';
 const bulk=options.method==='GET'&&(/\/brand\/|\/inventory\/updates/.test(path));
 let permit=await reserve(0,kind,bulk);for(let i=0;i<3&&!permit.allowed&&permit.retry_ms<=1000;i++){await new Promise(r=>setTimeout(r,Math.max(50,permit.retry_ms+30)));permit=await reserve(0,kind,bulk);}
 if(!permit.allowed)throw Object.assign(fail('Presupuesto API temporalmente agotado',429),{retryAfter:permit.retry_after,localBudget:true});
 const r=await fetch(host+path,{...options,redirect:'error',signal:AbortSignal.timeout(8000)});
 if(r.status===429){const h=r.headers.get("retry-after");const seconds=h?(/^\d+$/.test(h)?Number(h):Math.ceil((Date.parse(h)-Date.now())/1000)):60;await reserve(Math.max(60,Math.min(86400,seconds||60)));}
 const raw=await r.text(); let data; try{data=JSON.parse(raw)}catch{data={message:raw.slice(0,2000)}}
 if(!r.ok)throw Object.assign(fail(`Turn14 HTTP ${r.status}`,r.status),{retryAfter:(()=>{const h=r.headers.get('retry-after');return h?Math.max(0,Math.ceil(/^\d+$/.test(h)?Number(h):(Date.parse(h)-Date.now())/1000))||0:0})(),details:path==='/v1/token'?undefined:data}); return data;
}
async function auth(){if(token&&Date.now()<expires)return token;if(!pending)pending=(async()=>{const d=await upstream('/v1/token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({grant_type:'client_credentials',client_id:process.env.TURN14_CLIENT_ID,client_secret:process.env.TURN14_CLIENT_SECRET})});if(!d.access_token||!Number.isFinite(d.expires_in))throw fail('Respuesta OAuth inesperada',502);token=d.access_token;expires=Date.now()+Math.max(0,d.expires_in-60)*1000;return token;})().finally(()=>pending=null);return pending;}
async function api(path,body){for(let i=0;i<2;i++){const t=await auth();try{return await upstream(path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${t}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});}catch(e){if(e.status!==401||i)throw e;token=null;expires=0;}}}
// Read-only catalog endpoints and non-purchasing quote endpoint only.
async function prodAuth(){if(prodToken&&Date.now()<prodExpires)return prodToken;if(!prodPending)prodPending=(async()=>{const d=await upstream('/v1/token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({grant_type:'client_credentials',client_id:process.env.TURN14_CLIENT_ID,client_secret:process.env.TURN14_CLIENT_SECRET})},'https://api.turn14.com');if(!d.access_token||!Number.isFinite(d.expires_in))throw fail('OAuth production invalid',502);prodToken=d.access_token;prodExpires=Date.now()+Math.max(0,d.expires_in-60)*1000;return prodToken})().finally(()=>prodPending=null);return prodPending;}
async function prodApi(path,body){if(body?path!=='/v1/quote'||body.data?.environment!=='production'||process.env.MANAGER_PRODUCTION_QUOTES!=='true':!/^\/v1\/(inventory\/updates\?page=\d+&minutes=60|inventory\/\d+G?|items(?:\/data)?\/\d+G?|brands|(?:items(?:\/data)?|pricing|inventory)\/brand\/\d+\?page=\d+)$/.test(path))throw fail('Production operation not allowed',403);for(let i=0;i<2;i++){const t=await prodAuth();try{return await upstream(path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${t}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})},'https://api.turn14.com')}catch(e){if(e.status!==401||i)throw e;prodToken=null;prodExpires=0;}}}
export async function productionCloudTick(){return automaticTick({connect:bulkConnect,api:prodApi})}
export async function productionShippingHandler(event){return productionShipping(event,{connect:bulkConnect,api:prodApi,sandboxApi:api})}
const id=v=>{v=String(v??'').trim();if(!/^\d+G?$/i.test(v))throw fail('ID inválido');return v;};
const field=(v,n,max,required=true)=>{v=String(v??'').trim();if((required&&!v)||v.length>max)throw fail(`Campo inválido: ${n}`);return v;};
function databaseDiagnostic(e,stage){
 const known={ '28P01':'Autenticación rechazada', '28000':'Autorización rechazada', '42501':'Permisos insuficientes', '3D000':'Base de datos inexistente', '42P01':'Tabla no encontrada', '42704':'Objeto no encontrado', '53300':'Límite de conexiones', '57014':'Consulta cancelada o timeout', '08P01':'Error de protocolo', '08006':'Fallo de conexión', 'ENOTFOUND':'Host no encontrado', 'EAI_AGAIN':'Error DNS temporal', 'ECONNREFUSED':'Conexión rechazada', 'ECONNRESET':'Conexión interrumpida', 'ETIMEDOUT':'Tiempo de conexión agotado', 'SELF_SIGNED_CERT_IN_CHAIN':'Cadena TLS no confiable', 'DEPTH_ZERO_SELF_SIGNED_CERT':'Certificado autofirmado no confiable', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE':'No se pudo verificar certificado TLS', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY':'Emisor TLS no confiable', 'CERT_HAS_EXPIRED':'Certificado TLS vencido', 'ERR_TLS_CERT_ALTNAME_INVALID':'Nombre del certificado TLS no coincide' };
 const code=Object.hasOwn(known,e?.code)?e.code:'UNKNOWN';
 const timeout=code==='UNKNOWN'&&/timeout|timed out/i.test(String(e?.message||''));
 return {stage,code:timeout?'TIMEOUT':code,diagnosis:timeout?'Tiempo de espera agotado':known[code]||'Error no clasificado; revisar configuración del pooler y conexión'};
}
async function databaseStatus(){
 const url=process.env.CATALOG_DATABASE_URL;
 if(!url)throw fail('Falta CATALOG_DATABASE_URL',503);
 let client,stage='configuration';
 try{
 const parsed=new URL(url);
 if(!['postgresql:','postgres:'].includes(parsed.protocol)||!parsed.hostname||!parsed.username||!parsed.password||parsed.search||parsed.hash)throw Object.assign(new Error('Configuración inválida'),{safeConfiguration:true});
 client=new pg.Client({connectionString:url,connectionTimeoutMillis:7000,statement_timeout:7000,query_timeout:8000,ssl:{ca:supabaseCA,rejectUnauthorized:true,servername:parsed.hostname}});
 stage='connect'; await client.connect();
 stage='begin_read_only'; await client.query('BEGIN READ ONLY');
 stage='permissions';
 const {rows:[r]}=await client.query(`SELECT current_user = 'catalog_sync_probe' AS restricted_role, current_setting('transaction_read_only') = 'on' AS read_only, has_schema_privilege(current_user,'catalog','USAGE') AS catalog_access, has_table_privilege(current_user,'catalog.brands','SELECT') AS brands_access, has_table_privilege(current_user,'catalog.brands','INSERT') AS brands_insert, has_schema_privilege(current_user,'catalog_private','USAGE') AS private_access`);
 if(!r.restricted_role||!r.read_only||!r.catalog_access||!r.brands_access||r.brands_insert||r.private_access)throw Object.assign(fail('Permisos de conexión inesperados',503),{details:{stage,code:'PERMISSION_CHECK',checks:r}});
 stage='read_brands'; await client.query('SELECT id FROM catalog.brands LIMIT 1');
 stage='rollback'; await client.query('ROLLBACK');
 return {connected:true,...r,environment:'database_probe',writes_enabled:false};
 }catch(e){
 const details=e?.details?.code==='PERMISSION_CHECK'?e.details:stage==='configuration'?{stage,code:'INVALID_CONFIGURATION',diagnosis:'Revisar URI PostgreSQL; no incluir parámetros ni fragmentos'}:databaseDiagnostic(e,stage);
 console.warn('catalog_database_diagnostic',JSON.stringify(details));
 throw Object.assign(fail('No se pudo verificar Supabase: '+(details.diagnosis||'Permisos inesperados'),503),{details});
 }finally{if(client)await client.end().catch(()=>{});}
}
async function writer(action,rows,brand,page){
 const url=process.env.CATALOG_SYNC_DATABASE_URL;
 if(!url)throw fail('Falta CATALOG_SYNC_DATABASE_URL',503);
 let client,stage='configuration',committing=false;
 try{
 const parsed=new URL(url);
 if(!['postgresql:','postgres:'].includes(parsed.protocol)||!parsed.hostname||!parsed.username||!parsed.password||parsed.search||parsed.hash)throw new Error('URI inválida');
 client=new pg.Client({connectionString:url,connectionTimeoutMillis:7000,statement_timeout:15000,query_timeout:17000,ssl:{ca:supabaseCA,rejectUnauthorized:true,servername:parsed.hostname}});
 stage='connect';await client.connect();stage='begin';await client.query('BEGIN');
 stage='permissions';const {rows:[checks]}=await client.query(`SELECT current_user='catalog_sync_writer' AS restricted_role, current_setting('transaction_read_only')='off' AS writable, has_function_privilege(current_user,'catalog_private.sync_turn14_test_brands(jsonb)','EXECUTE') AS sync_allowed, NOT has_schema_privilege(current_user,'catalog','USAGE') AS commercial_blocked, NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','catalog','catalog_private') AND c.relkind IN ('r','p','v','m','f') AND (has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) AS direct_access_blocked, NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)) AS restricted_flags`);
 if(!Object.values(checks).every(v=>v===true))throw fail('Permisos inesperados',503);
 if(action==='writer_status'){await client.query('ROLLBACK');return {connected:true,...checks};}
 const run=async payload=>(await client.query('SELECT catalog_private.sync_turn14_test_brands($1::jsonb) AS result',[JSON.stringify(payload)])).rows[0].result;
 stage='sync';
 if(action==='product_test'||action==='product_sync'||action==='category_sync'){
 const normalize=async()=>(await client.query('SELECT catalog_private.normalize_turn14_test_categories() AS result')).rows[0].result;
 let result;
 if(action==='category_sync'){result=await normalize();}
 else {
 const products=async()=>(await client.query('SELECT catalog_private.sync_turn14_test_products($1,$2,$3::jsonb) AS result',[brand,page,JSON.stringify(rows)])).rows[0].result;
 result=await products();
 if(result.processed!==rows.length||result.brand_id!==brand||result.page!==page)throw fail('Contadores inesperados',503);
 if(action==='product_test'){
 const second=await products();if(second.unchanged!==rows.length)throw fail('Repetición inesperada',503);
 const categories=await normalize();if(categories.success!==true||categories.environment!=='test'||categories.commercial_publication!==false)throw fail('Normalización inesperada',503);
 stage='rollback';await client.query('ROLLBACK');return {rollback:true,first:result,second,categories};
 }
 }
 if(result.success!==true||result.environment!=='test'||result.commercial_publication!==false)throw fail('Resultado inesperado',503);
 stage='commit';committing=true;await client.query('COMMIT');return {...result,committed:true};
 }
 if(action==='writer_test'){
 const id='AS_TEST_'+randomUUID(), sample={external_brand_id:id,external_brand_name:'Synthetic rollback test',authorization_status:'unknown',source_status:'synthetic',raw_data:{}};
 const first=await run([sample]),second=await run([sample]),third=await run([{...sample,external_brand_name:'Synthetic updated'}]);
 if(first.created!==1||second.unchanged!==1||third.updated!==1)throw fail('Contadores inesperados',503);
 stage='rollback';await client.query('ROLLBACK');return {rollback:true,first,second,third};
 }
 const result=await run(rows);
 if(result.success!==true||result.environment!=='test'||result.commercial_publication!==false||Number(result.processed)!==rows.length)throw fail('Resultado de sincronización inesperado',503);
 stage='commit';committing=true;await client.query('COMMIT');return {...result,committed:true};
 }catch(e){if(client&&!committing)await client.query('ROLLBACK').catch(()=>{});const details=databaseDiagnostic(e,stage);throw Object.assign(fail(committing?'Resultado de COMMIT incierto; verificar antes de repetir':'Prueba o sincronización no completada',503),{details});}finally{if(client)await client.end().catch(()=>{});}
}
async function bulkConnect(){
 const url=process.env.CATALOG_SYNC_DATABASE_URL;if(!url)throw fail('Falta CATALOG_SYNC_DATABASE_URL',503);
 const parsed=new URL(url);if(parsed.search||parsed.hash||!['postgres:','postgresql:'].includes(parsed.protocol))throw fail('URI inválida',503);
 const c=new pg.Client({connectionString:url,connectionTimeoutMillis:5000,statement_timeout:12000,query_timeout:14000,ssl:{ca:supabaseCA,rejectUnauthorized:true,servername:parsed.hostname}});
 try{await c.connect();const {rows:[r]}=await c.query("SELECT current_user='catalog_sync_writer' AS ok");if(!r.ok)throw fail('Rol inesperado',503);return c;}catch(e){await c.end().catch(()=>{});throw fail('Conexión Writer no disponible',503);}
}
// Scheduled function only; no public HTTP action starts a worker tick.
export async function cloudTick(){
 if(process.env.MANAGER_PRODUCTION_SYNC==='true'||process.env.MANAGER_CLOUD_SYNC!=='true')return {status:'disabled'};
 const deps={connect:bulkConnect,api,fail};
 const r=await bulk({action:'bulk_status'},deps);
 if(!r||r.status!=='running')return {status:'idle'};
 if(r.total_brands>1)return {status:'pilot_single_brand_only'};
 const x=await bulk({action:'bulk_step',confirm:'IMPORT_SANDBOX',run_id:r.id},deps);
 return {status:'tick',run_id:r.id,committed:!!x.result,retry:!!x.retry_scheduled,finalized:!!x.finalization?.finalized};
}
export async function handler(event){
 if(event.httpMethod!=='POST')return response(405,{error:'POST requerido'});
 const secret=process.env.MANAGER_PASSWORD;if(!secret||secret.length<16||!process.env.TURN14_CLIENT_ID||!process.env.TURN14_CLIENT_SECRET)return response(503,{error:'Configura las tres variables de entorno; contraseña de 16 caracteres mínimo.'});
 const headers=event.headers||{};const passwordOK=equal(headers['x-manager-password'],secret);const sessionOK=valid(secret,readCookie(headers.cookie));
 if(!passwordOK&&!sessionOK)return response(401,{error:'Acceso denegado'});
 try{if((event.body||'').length>16000)throw fail('Solicitud demasiado grande');const b=JSON.parse(event.body||'{}');let data;
 if(b.action==='session_logout'){const r=response(200,{data:{logged_out:true}});r.headers['Set-Cookie']=cookie('',0);return r;}
 if(b.action==='session_status')return response(200,{data:{authenticated:true,persistent:sessionOK}});
 if(b.action==='session_login'){if(!passwordOK)throw fail('Contraseña requerida',401);const r=response(200,{data:{authenticated:true,persistent:true}});r.headers['Set-Cookie']=cookie(issue(secret));return r;}
 if(typeof b.action==='string'&&b.action.startsWith('prod_')){try{return response(200,{data:await productionAction(b,{connect:bulkConnect,api:prodApi})})}catch(e){return response(e.status||503,{error:'Operación de producción no confirmada; consulta el estado',code:e.code||null})}}
 if(b.action==='bulk_step'&&process.env.MANAGER_CLOUD_SYNC==='true')return response(409,{error:'Worker cloud activo; use Actualizar'});
 if(b.action==='bulk_cloud_status')return response(200,{data:{enabled:process.env.MANAGER_CLOUD_SYNC==='true',pilot:'single_brand',environment:'test'}});
 if(typeof b.action==='string'&&b.action.startsWith('bulk_')){try{return response(200,{data:await bulk(b,{connect:bulkConnect,api,fail})});}catch(e){return response(e.status||503,{error:e.status?e.message:'Operación bulk no confirmada; actualizar estado antes de repetir',details:{code:e.code||'BULK_ERROR'}});}}
 if (['enrichment_sample','enrichment_save','enrichment_status'].includes(b.action)) return response(200,{data:await enrichment(b,{connect:bulkConnect,api,fail})});
 if (['pricing_preview','pricing_simulate','pricing_rule_set'].includes(b.action)) return response(200,{data:await pricing(b,{connect:bulkConnect,fail})});
 switch(b.action){
 case 'writer_status':case 'writer_test':data=await writer(b.action);break;
 case 'brand_preview':case 'brand_sync':{const rows=normalizeBrands(await api('/v1/brands'));if(b.action==='brand_preview'){data={...summarizeBrands(rows),environment:'test',brands:rows.map(({raw_data,...r})=>r)};break;}if(b.confirm!=='IMPORT_SANDBOX')throw fail('Confirmación requerida');data=await writer('brand_sync',rows);break;}
 case 'product_preview':case 'product_test':case 'product_sync':{
 const brand=id(b.brand),page=Number(b.page);if(!Number.isSafeInteger(page)||page<1)throw fail('Página inválida');
 if(b.action==='product_sync'&&b.confirm!=='IMPORT_SANDBOX')throw fail('Confirmación requerida');
 const payload=await api(`/v1/items/brand/${brand}?page=${page}`);const rows=payload.data;
 if(!Array.isArray(rows)||rows.length<1||rows.length>1000||!Number.isSafeInteger(payload.meta?.total_pages)||page>payload.meta.total_pages||rows.some(r=>r.type!=='Item'||typeof r.id!=='string'||String(r.attributes?.brand_id)!==brand)||new Set(rows.map(r=>r.id)).size!==rows.length)throw fail('Página inesperada; revisar estructura',502);
 if(b.action==='product_preview'){data={environment:'test',brand,page,total_pages:payload.meta.total_pages,count:rows.length,commercial_publication:false,sample:rows.slice(0,5).map(r=>({id:r.id,part:r.attributes.mfr_part_number,name:r.attributes.product_name}))};break;}
 data=await writer(b.action,rows,brand,page);data.total_pages=payload.meta.total_pages;break;}
 case 'category_sync':if(b.confirm!=='IMPORT_SANDBOX')throw fail('Confirmación requerida');data=await writer(b.action);break;
 case 'database':data=await databaseStatus();break;
 case 'connect':await auth();data={connected:true,environment:'testing',expiresAt:new Date(expires).toISOString()};break;
 case 'brands':case 'locations':case 'shipping':data=await api('/v1/'+b.action);break;
 case 'catalog':{const page=Number(b.page||1);if(!Number.isSafeInteger(page)||page<1)throw fail('Página inválida');data=await api(`/v1/items/brand/${id(b.brand)}?page=${page}`);break;}
 case 'item':{const x=id(b.id);data={};for(const [k,p] of Object.entries({item:`items/${x}`,pricing:`pricing/${x}`,inventory:`inventory/${x}`,media:`items/data/${x}`,fitment:`items/fitment/${x}`})){try{data[k]=await api('/v1/'+p)}catch(e){data[k]={error:e.message,details:e.details};if(e.status===429)break;}}break;}
 case 'quote':{const q=Number(b.quantity);if(!Number.isInteger(q)||q<1||q>100)throw fail('Cantidad inválida');const zip=field(b.zip,'ZIP',5);if(!/^\d{5}$/.test(zip))throw fail('ZIP inválido');const recipient={name:field(b.name,'nombre',35),address:field(b.address,'dirección',35),address_2:field(b.address2,'dirección 2',35,false),city:field(b.city,'ciudad',30),state:'',country:'PR',zip,phone_number:field(b.phone,'teléfono',25),is_shop_address:false};data=await api('/v1/quote',{data:{environment:'testing',po_number:'ASRTEST-'+randomUUID().slice(0,12),sales_source:1,locations:[{location:'default',combine_in_out_stock:false,items:[{item_identifier:id(b.id),item_identifier_type:'item_id',quantity:q}]}],recipient}});break;}
 default:throw fail('Operación no permitida');}
 return response(200,{data});}catch(e){return response(e.status||500,{error:e.message,details:e.details,retry_after:e.retryAfter});}
}

export async function shippingHandler(event){return liveShipping(event,{api,connect:bulkConnect});}
export async function purchaseHandler(event){return response(403,{error:'Purchase pilot paused'});}

export async function productionMediaHandler(event){const {productionMedia}=await import('./production-media.mjs');return productionMedia(event,{connect:bulkConnect,api:prodApi});}
