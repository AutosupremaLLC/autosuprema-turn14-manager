import { cloudTick } from './api.mjs';
export const config = { schedule: '* * * * *' };
export default async () => {
  try { const result = await cloudTick(); console.log(JSON.stringify({worker:'sandbox',...result})); return new Response(JSON.stringify(result),{status:200}); }
  catch { console.error('Sandbox worker tick failed; lease recovery on next tick'); return new Response('Worker tick failed',{status:500}); }
};
