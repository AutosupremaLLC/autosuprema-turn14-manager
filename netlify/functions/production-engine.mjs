import {normalizeBrands} from './brand-sync.mjs';
import {normalizePage,stages} from './production-normalize.mjs';
export async function query(connect,sql,args=[]){const c=await connect();try{return (await c.query(sql,args)).rows[0].result}finally{await c.end().catch(()=>{})}}
export async function productionAction(b,{connect,api}){
 const q=(sql,args)=>query(connect,sql,args);
 if(b.action==='prod_status')return q('SELECT catalog_private.explorer_prod_status() AS result');
 if(process.env.MANAGER_PRODUCTION_SYNC!=='true')throw Object.assign(Error('Importación de producción deshabilitada'),{status:403});
 if(b.action==='prod_start'){
  if(b.confirm!=='IMPORT_PRODUCTION')throw Error('Confirmación requerida');
  const status=await q('SELECT catalog_private.explorer_prod_status() AS result');if(['running','paused'].includes(status.status))throw Error('Ya existe una importación activa');
  const brands=normalizeBrands(await api('/v1/brands')).map(x=>({id:x.external_brand_id,name:x.external_brand_name,allowed:x.authorization_status!=='not_approved'&&!/turn\s*14|^promotional$/i.test(x.external_brand_name)}));
  return q('SELECT catalog_private.explorer_prod_start($1::jsonb,$2) AS result',[JSON.stringify(brands),b.brand?String(b.brand):null]);
 }
 if(['prod_pause','prod_resume','prod_retry'].includes(b.action))return q('SELECT catalog_private.explorer_prod_control($1) AS result',[b.action.slice(5)]);
 throw Error('Acción inválida');
}
export async function productionTick({connect,api}){
 if(process.env.MANAGER_PRODUCTION_SYNC!=='true')return {status:'disabled'};
 const q=(sql,args)=>query(connect,sql,args);
 const task=await q('SELECT catalog_private.explorer_prod_claim() AS result');if(!task?.lease)return {status:task?.status||'idle'};
 try{
  const path=task.stage==='media'?'items/data':task.stage;
  if(!stages.includes(task.stage)||!/^\d+$/.test(task.brand)||!Number.isInteger(task.page)||task.page<1)throw Error('INVALID_TASK');
  const raw=await api(`/v1/${path}/brand/${task.brand}?page=${task.page}`);
  const {rows,total}=normalizePage(task.stage,task.brand,task.page,raw);
  return await q('SELECT catalog_private.explorer_prod_commit($1,$2,$3::jsonb) AS result',[task.lease,total,JSON.stringify(rows)]);
 }catch(e){
  const rate=e.status===429; const code=rate?'RATE_LIMIT':e.status?'HTTP_'+e.status:/^[A-Z_]{3,40}$/.test(e.message)?e.message:'PAGE_FAILED';
  console.info(JSON.stringify({component:'production-sync',brand:task.brand,stage:task.stage,page:task.page,code}));
  return q('SELECT catalog_private.explorer_prod_fail($1,$2,$3,$4) AS result',[task.lease,code,Math.min(86400,Math.max(60,Number(e.retryAfter)||60)),rate]);
 }
}
export async function automaticTick({connect,api}){
 if(process.env.MANAGER_PRODUCTION_SYNC!=='true')return {status:'disabled'};
 const q=(sql,args)=>query(connect,sql,args);
 const d=await q('SELECT catalog_private.explorer_delta_claim() AS result');
 if(d?.lease){try{const raw=await api(`/v1/inventory/updates?page=${d.page}&minutes=60`);const {rows,total}=normalizePage('inventory','',d.page,raw);return await q('SELECT catalog_private.explorer_delta_commit($1,$2,$3::jsonb) AS result',[d.lease,total,JSON.stringify(rows)]);}catch(e){return q('SELECT catalog_private.explorer_delta_fail($1,$2) AS result',[d.lease,Math.max(60,Math.min(86400,Number(e.retryAfter)||60))]);}}
 const result=await productionTick({connect,api});
 if(['completed','completed_with_errors'].includes(result.status)&&process.env.MANAGER_PRODUCTION_AUTO_REFRESH==='true'){
  const st=await q('SELECT catalog_private.explorer_prod_status() AS result');
  if(Date.now()-Date.parse(st.updated_at)>=86400000)return productionAction({action:'prod_start',confirm:'IMPORT_PRODUCTION'},{connect,api});
 }
 return result;
}
