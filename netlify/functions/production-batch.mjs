// Sequential checkpoints; existing SQL leases and API reservation remain authoritative.
export async function productionBatch(tick,{maxPages=20,startWindowMs=18000,now=Date.now}={}){
 const started=now();let pages=0,records=0,last=null;
 const cap=Number.isInteger(maxPages)?Math.max(1,Math.min(30,maxPages)):20;
 while(pages<cap){
  if(pages>0&&now()-started>=startWindowMs)break;
  last=await tick();
  if(!['committed','delta_committed'].includes(last?.status))break;
  pages++;records+=Number(last.records)||0;
 }
 return {status:last?.status||'idle',pages_this_tick:pages,records_this_tick:records,elapsed_ms:now()-started,last};
}
