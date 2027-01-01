import test from 'node:test';import assert from 'node:assert/strict';import {shippingCors} from '../netlify/functions/shipping-cors.mjs';import {handler} from '../netlify/functions/ams-shipping.mjs';
const origin='https://ams.example.com';const event={httpMethod:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization, content-type'}};
test('preflight entry without credentials or database',async()=>{process.env.AMS_ALLOWED_ORIGIN=origin;const r=await handler(event);assert.equal(r.statusCode,204);assert.equal(r.body,'');assert.equal(r.headers['Access-Control-Allow-Origin'],origin)});
test('reject foreign origin',()=>assert.equal(shippingCors(event,'https://other.example').response.statusCode,403));
test('reject missing config',()=>assert.equal(shippingCors(event,'').response.statusCode,403));
test('reject unexpected headers',()=>assert.equal(shippingCors({...event,headers:{...event.headers,'Access-Control-Request-Headers':'x-other'}},origin).response.statusCode,403));
test('POST delegated with normalized headers',()=>{const r=shippingCors({...event,httpMethod:'POST',headers:{Origin:origin,Authorization:'Bearer abc'}},origin);assert.equal(r.event.headers.authorization,'Bearer abc');assert.equal(r.response,undefined)});
