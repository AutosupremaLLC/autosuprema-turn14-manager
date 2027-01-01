import {query} from './production-engine.mjs';
import {normalizePage,validPhoto} from './production-normalize.mjs';
export async function productionMedia(event,{connect,api,fetchUser=fetch}){
 const out=(statusCode,data)=>({statusCode,headers:{'Content-Type':'application/json','Cache-Control':'no-store'},body:JSON.stringify(data)});
 if(process.env.MANAGER_PRODUCTION_SYNC!=='true')return out(503,{error:'Servicio no disponible'});
 if(event.httpMethod!=='POST')return out(405,{error:'POST requerido'});
 try{
 const bearer=event.headers?.authorization;if(!/^Bearer [A-Za-z0-9._-]+$/.test(bearer||''))return out(401,{error:'Sesión requerida'});
 if((event.body||'').length>1000)return out(400,{error:'Solicitud inválida'});
 const b=JSON.parse(event.body);if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b.product||''))return out(400,{error:'Producto inválido'});
 const u=await fetchUser('https://syluvfueuhivckfocveg.supabase.co/auth/v1/user',{headers:{apikey:'sb_publishable_0J50qw6KvLO1WG0o3N2rug_4PEZpNX3',Authorization:bearer},signal:AbortSignal.timeout(5000)});if(!u.ok)return out(401,{error:'Sesión inválida'});const {id:actor}=await u.json();
 const prep=await query(connect,'SELECT catalog_private.explorer_media_prepare($1,$2) AS result',[actor,b.product]);
 if(prep.status==='cached')return out(200,{status:'cached',photos:prep.photos});if(prep.status==='busy')return out(202,{status:'busy'});
 if(prep.status!=='fetch'||!/^\d+G?$/.test(prep.item))throw Error('Invalid media request');
 const general=await api('/v1/items/'+prep.item);const g=general.data;if(g?.id===prep.item&&validPhoto(g.attributes?.thumbnail)){const result=await query(connect,'SELECT catalog_private.explorer_media_finish($1,$2,$3::jsonb) AS result',[b.product,prep.token,JSON.stringify([g.attributes.thumbnail])]);return out(200,result);}
 const raw=await api('/v1/items/data/'+prep.item);const arr=Array.isArray(raw.data)?raw.data:[raw.data];
 const rows=normalizePage('media','',1,{data:arr,meta:{total_pages:1}}).rows;
 if(rows.length!==1||rows[0].item!==prep.item)throw Error('Invalid media response');
 const result=await query(connect,'SELECT catalog_private.explorer_media_finish($1,$2,$3::jsonb) AS result',[b.product,prep.token,JSON.stringify(rows[0].photos.slice(0,1))]);
 return out(200,result);
 }catch(e){return out(e.status===429?429:503,{error:'Fotografía temporalmente no disponible'});}
}
