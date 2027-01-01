export async function bulk(b,{connect,api,fail}){
 const rpc=async(name,args=[])=>{const c=await connect();try{return (await c.query(`SELECT catalog_private.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) AS result`,args)).rows[0].result;}finally{await c.end().catch(()=>{});}};
 const status=()=>rpc('bulk_manager_status');
 if(b.action==='bulk_status')return status();
 if(b.action==='bulk_approved_summary')return rpc('manager_approved_summary');
 if(b.action==='bulk_empty_probe'){const id=String(b.brand_id||'');if(!/^\d+$/.test(id))throw fail('ID inválido');const p=await api(`/v1/items/brand/${id}?page=1`);return {brand_id:id,data_is_array:Array.isArray(p.data),count:Array.isArray(p.data)?p.data.length:null,meta:p.meta??null,links:p.links??null};}
 if(b.action==='bulk_diagnostic'){
 const a=await connect();let c;try{c=await connect();await Promise.all([a.query('BEGIN'),c.query('BEGIN')]);const results=await Promise.all([a.query('SELECT pg_backend_pid() pid,current_user AS role,pg_sleep(1)'),c.query('SELECT pg_backend_pid() pid,current_user AS role,pg_sleep(1)')]);const rows=results.map(x=>x.rows[0]);return {sessions:rows,independent:rows[0].pid!==rows[1].pid,scope:'connection diagnostic only'};}finally{await Promise.all([a.end(),c?.end()]);}}
 if(b.confirm!=='IMPORT_SANDBOX')throw fail('Confirmación requerida');
 if(b.action==='bulk_create'){if(b.mode==='full_catalog'){if(process.env.MANAGER_ENABLE_APPROVED_BULK!=='true')throw fail('Importación masiva bloqueada: validación pendiente',409);return rpc('manager_create_approved_run');}const ids=b.mode==='full_catalog'?null:String(b.brands||'').split(',').map(x=>x.trim()).filter(Boolean);return rpc('create_bulk_sync_run',[b.mode,ids]);}
 const r=await status();if(!r||r.id!==b.run_id)throw fail('Actualiza el estado de la operación',409);
 if(b.action==='bulk_control')return rpc('control_bulk_sync_run',[r.id,b.command]);
 if(b.action==='bulk_verify')return rpc('verify_bulk_sync_integrity',[r.id]);
 if(b.action==='bulk_normalize'){if(!['completed','completed_with_errors'].includes(r.status))throw fail('Operación no completada',409);const a=await rpc('verify_bulk_sync_integrity',[r.id]);if(!a.integrity_verified)throw fail('Integridad no verificada',409);return rpc('normalize_turn14_test_categories');}
 if(b.action!=='bulk_step')throw fail('Operación inválida');
 if(r.status!=='running')return {status:r.status,stop:true};
 await rpc('manager_reconcile_approved',[r.id]);await rpc('reconcile_bulk_sync_authorizations',[r.id]);await rpc('recover_bulk_sync_leases',[r.id]);
 const t=await rpc('claim_bulk_sync_task',[r.id,120]);
 if(!t.task_available){const f=await rpc('finalize_bulk_sync_run',[r.id]);return {claim:t,finalization:f,stop:f.finalized===true,wait_ms:5000};}
 let rows,total;
 try{const p=await api(`/v1/items/brand/${encodeURIComponent(t.brand_id)}?page=${t.page}`);rows=p.data;total=p.meta?.total_pages;if(!Array.isArray(rows)||!rows.length||rows.length>1000||!Number.isSafeInteger(total)||total<t.page||rows.some(x=>x.type!=='Item'||typeof x.id!=='string'||String(x.attributes?.brand_id)!==String(t.brand_id))||new Set(rows.map(x=>x.id)).size!==rows.length)throw Object.assign(new Error('Invalid page'),{invalidPage:true});}
 catch(e){if(e.localBudget)return {retry:await rpc('manager_defer_budget',[r.id,t.task_id,t.lease_token,Math.max(1,Math.min(86400,e.retryAfter||60))]),wait_ms:30000,stop:true,retry_scheduled:true};const code=e.status===429?'RATE_LIMIT':e.invalidPage?'INVALID_PAGE':e.status?'UPSTREAM':'NETWORK';const delay=code==='RATE_LIMIT'?Math.max(60,Math.min(86400,e.retryAfter||60)):30;return {retry:await rpc('bulk_manager_failure',[r.id,t.task_id,t.lease_token,code,delay]),wait_ms:delay*1000,stop:code==='RATE_LIMIT',retry_scheduled:true};}
 // Never retry an uncertain database commit; lease recovery and receipt audit resolve it.
 const result=await rpc('manager_commit_page',[r.id,t.task_id,t.lease_token,t.page,total,JSON.stringify(rows)]);
 const finalization=await rpc('finalize_bulk_sync_run',[r.id]);return {result,finalization,stop:finalization.finalized===true,wait_ms:1500};
}
