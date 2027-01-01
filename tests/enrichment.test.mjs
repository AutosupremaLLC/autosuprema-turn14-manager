import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validate,summarize} from '../netlify/functions/enrichment.mjs';
const media={id:'1',type:'ProductData'};
test('missing arrays preserved, not fabricated',()=>{assert.deepEqual(validate('media','1',{data:media}),media);const s=summarize({components:{media:{payload:media}}});assert.equal(s.photos,null);assert.equal(s.media_status,'incomplete');});
test('explicit empty arrays',()=>{const m={...media,files:[],descriptions:[]};const s=summarize({components:{media:{payload:validate('media','1',{data:[m]})}}});assert.equal(s.photos,0);assert.equal(s.descriptions,0);});
test('malformed media rejected with 422',()=>{for(const files of [{},[null]])assert.throws(()=>validate('media','1',{data:{...media,files}}),{status:422});});
test('wrong item rejected',()=>assert.throws(()=>validate('media','2',{data:media}),{status:422}));
test('MAP margin',()=>assert.equal(summarize({components:{pricing:{payload:{attributes:{purchase_cost:402.46,pricelists:[{name:'MAP',price:505}]}}}}}).margin_at_map,20.3));
