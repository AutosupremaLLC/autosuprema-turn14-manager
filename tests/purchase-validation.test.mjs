import test from 'node:test';import assert from 'node:assert/strict';import {validateProduct,purchaseValidation} from '../netlify/functions/purchase-validation.mjs';
const p={data:{id:'123',type:'PricingItem',attributes:{purchase_cost:10,can_purchase:true}}},i={data:{id:'123',type:'InventoryItem',attributes:{inventory:{'01':2,'02':3},manufacturer:{stock:99}}}};
test('warehouse stock only',()=>assert.deepEqual(validateProduct('123',p,i),{id:'123',cost:10,can_purchase:true,stock:5}));
test('wrong id',()=>assert.throws(()=>validateProduct('124',p,i)));
test('negative inventory',()=>assert.throws(()=>validateProduct('123',p,{data:{...i.data,attributes:{inventory:{'01':-1}}}})));
test('missing price',()=>assert.throws(()=>validateProduct('123',{data:{...p.data,attributes:{}}},i)));
test('purchase restriction',()=>assert.equal(validateProduct('123',{data:{...p.data,attributes:{purchase_cost:10,can_purchase:false}}},i).can_purchase,false));
test('unauthenticated request',async()=>assert.equal((await purchaseValidation({httpMethod:'POST',headers:{}},{})).statusCode,401));
test('GET rejected',async()=>assert.equal((await purchaseValidation({httpMethod:'GET'},{})).statusCode,405));
