export function shippingCors(event, allowed=process.env.AMS_ALLOWED_ORIGIN){
 const h=Object.fromEntries(Object.entries(event.headers||{}).map(([k,v])=>[k.toLowerCase(),v]));
 const origin=h.origin||''; const headers={'Cache-Control':'no-store','Vary':'Origin, Access-Control-Request-Method, Access-Control-Request-Headers','X-AMS-Shipping-Version':'0.9.1'};
 const ok=Boolean(allowed)&&origin===allowed.trim();
 if(ok) Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Max-Age':'300'});
 const method=String(event.httpMethod||'').toUpperCase();
 if(!ok)return {response:{statusCode:403,headers,body:'Origin not allowed'}};
 if(method==='OPTIONS'){
 const requested=(h['access-control-request-headers']||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
 if((h['access-control-request-method']||'POST').toUpperCase()!=='POST'||requested.some(x=>!['authorization','content-type'].includes(x)))return {response:{statusCode:403,headers,body:'Preflight not allowed'}};
 return {response:{statusCode:204,headers,body:''}};
 }
 return {event:{...event,httpMethod:method,headers:h},headers};
}
