import {shippingCors} from './shipping-cors.mjs';
export async function handler(event){
 const cors=shippingCors(event);
 if(cors.response)return cors.response;
 try{
 const {shippingHandler}=await import('./api.mjs');
 const result=await shippingHandler(cors.event);
 return {...result,headers:{...result.headers,...cors.headers}};
 }catch{
 return {statusCode:502,headers:{...cors.headers,'Content-Type':'application/json'},body:JSON.stringify({error:'Servicio de shipping no disponible'})};
 }
}
