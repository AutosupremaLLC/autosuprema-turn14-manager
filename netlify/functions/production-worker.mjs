import {productionCloudTick} from './api.mjs';
import {productionBatch} from './production-batch.mjs';
export const config={schedule:'* * * * *'};
export default async()=>{try{const result=await productionBatch(productionCloudTick,{maxPages:Number(process.env.MANAGER_PRODUCTION_BATCH_PAGES||20)});console.info(JSON.stringify({worker:'production',...result}));return new Response('ok')}catch{console.error('Production worker failed; lease recovery on next tick');return new Response('Failed',{status:500})}};
