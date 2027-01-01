import {productionCloudTick} from './api.mjs';
export const config={schedule:'* * * * *'};
export default async()=>{try{const result=await productionCloudTick();console.info(JSON.stringify({worker:'production',...result}));return new Response('ok')}catch{console.error('Production worker failed; lease recovery on next tick');return new Response('Failed',{status:500})}};
