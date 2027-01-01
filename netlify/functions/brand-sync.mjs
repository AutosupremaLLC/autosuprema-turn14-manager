export function normalizeBrands(payload){
 if(!Array.isArray(payload?.data)||!payload.data.length||payload.data.length>5000||payload.links?.next)throw new Error('Respuesta de marcas incompleta o inesperada');
 const seen=new Set();
 return payload.data.map(b=>{
 const a=b.attributes,id=String(b.id??'').trim(),name=a?.name?.trim();
 if(b.type!=='Brand'||!id||!name||seen.has(id)||!Array.isArray(a.pricegroups))throw new Error('Registro de marca inválido o duplicado');seen.add(id);
 const groups=a.pricegroups.map(g=>{if(!Array.isArray(g.purchase_restrictions))return 'unknown';const statuses=g.purchase_restrictions.map(r=>r.your_status);return statuses.includes('not approved')?'not_approved':statuses.every(s=>s==='approved')?'approved':'unknown';});
 const status=!groups.length?'unknown':groups.every(s=>s==='approved')?'approved':groups.every(s=>s==='not_approved')?'not_approved':'unknown';
 const source=!groups.length?'no_pricegroups':status==='unknown'?'mixed_or_unknown':status;
 return {external_brand_id:id,external_brand_name:name,authorization_status:status,source_status:source,raw_data:b};
 });
}
export function summarizeBrands(rows){return {total:rows.length,approved:rows.filter(r=>r.authorization_status==='approved').length,not_approved:rows.filter(r=>r.authorization_status==='not_approved').length,unknown:rows.filter(r=>r.authorization_status==='unknown').length};}
