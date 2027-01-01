import {createHmac,timingSafeEqual,randomBytes} from 'node:crypto';
export const ttl=30*86400;
const mac=(s,p)=>createHmac('sha256',s).update('manager-session-v1:'+p).digest('base64url');
export function equal(a,b){const x=Buffer.from(a||''),y=Buffer.from(b||'');return x.length===y.length&&timingSafeEqual(x,y);}
export function issue(secret,now=Date.now()){const p=`${Math.floor(now/1000)+ttl}.${randomBytes(24).toString('base64url')}`;return p+'.'+mac(secret,p);}
export function valid(secret,value,now=Date.now()){if(typeof value!=='string'||value.length>200)return false;const [exp,nonce,sig,...rest]=value.split('.');return !rest.length&&/^\d+$/.test(exp)&&/^[\w-]{32}$/.test(nonce||'')&&Number(exp)>Math.floor(now/1000)&&equal(sig,mac(secret,exp+'.'+nonce));}
export function cookie(value,maxAge=ttl){return `__Host-manager=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;}
export function readCookie(header=''){return header.split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-manager='))?.slice(15)||'';}
