import {randomUUID} from 'node:crypto';
export function quoteBody(prep,state='',environment='testing'){
 const r=prep.recipient;
 if(r.country!=='PR')throw Error('Destino no admitido');
 const phone=String(r.phone_number).replace(/\D/g,'');
 if(!/^\d{10}$/.test(phone))throw Error('Teléfono inválido');
 const recipient={...r,state,country:'PR',is_shop_address:false,phone_number:phone.replace(/^(\d{3})(\d{3})(\d{4})$/,'$1-$2-$3')};
 if(r.is_shop_address)recipient.company='Autosuprema';
 const items=new Map();for(const i of prep.items){const k=String(i.item_identifier);if(!/^\d+G?$/.test(k)||!Number.isInteger(i.quantity)||i.quantity<1)throw Error('Artículo inválido');items.set(k,(items.get(k)||0)+i.quantity)}
 return {data:{environment,po_number:(environment==='production'?'ASRQUOTE-':'ASRTEST-')+randomUUID().slice(0,12),sales_source:3,locations:[{location:'default',combine_in_out_stock:false,items:[...items].map(([item_identifier,quantity])=>({item_identifier,item_identifier_type:'item_id',quantity}))}],recipient}};
}
export async function requestQuote(api,prep,log=()=>{},environment='testing'){
 let body=quoteBody(prep,'',environment);try{return await api('/v1/quote',body)}catch(e){
 const errors=e.details?.errors;const stateError=e.status===400&&Array.isArray(errors)&&errors.some(x=>/\/recipient\/state\/?$/i.test(x.source?.pointer||'')||/^(invalid state|state is required|missing state)$/i.test(x.title||''));
 if(!stateError)throw e;
 // Only retry an explicitly rejected quote, never a timeout or an accepted quote.
 // PR remains the country; state PR is a compatibility candidate, not documented as required.
 log('quote_state_compatibility_retry',{country:'PR',state:'PR'});body=quoteBody(prep,'PR',environment);return api('/v1/quote',body);
 }
}

// Match the Manager's proven manual Sandbox quote format; no purchase operation.
export function managerSandboxQuoteBody(prep){
 const body=quoteBody(prep,'','testing');const r=prep.recipient;
 body.data.sales_source=1;
 body.data.recipient={name:r.name,address:r.address,address_2:r.address_2||'',city:r.city,state:'',country:'PR',zip:r.zip,phone_number:String(r.phone_number).replace(/\D/g,''),is_shop_address:false};
 return body;
}
