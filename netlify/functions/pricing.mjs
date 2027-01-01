import {summarize} from './enrichment.mjs';
export function calculate(row,rules){
 const p=summarize(row);const rule=[['product',row.item],['brand',row.brand],['category',row.category],['global','*']].map(([s,t])=>rules.find(r=>r.scope===s&&r.target===t)).find(Boolean);
 const rate=Number(rule?.markup);const cost=p.cost;
 const valid=rule&&Number.isFinite(rate)&&rate>=0&&typeof cost==='number'&&Number.isFinite(cost)&&cost>0&&typeof p.has_map==='boolean'&&(!p.has_map||p.map>0)&&p.can_purchase===true;
 const sale=valid?Math.max(Math.ceil((cost*(1+rate/100)-1e-9)*100),p.has_map?Math.ceil(p.map*100-1e-9):0)/100:null;
 return {item:row.item,part:row.part,brand:row.brand,category:row.category,cost,map:p.map,retail:p.retail,markup:rule?rate:null,rule:rule?.scope??null,sale,profit:sale===null?null:Number((sale-cost).toFixed(2)),margin:sale===null?null:Number(((sale-cost)/sale*100).toFixed(2)),status:valid?'preview':'blocked'};
}
export async function pricing(b,{connect,fail}){
 const c=await connect();try{
 if(b.action==='pricing_rule_set'){
 if(b.confirm!=='SANDBOX_RULE'||!['global','brand','category','product'].includes(b.scope)||typeof b.target!=='string'||(b.markup!==null&&(typeof b.markup!=='number'||!Number.isFinite(b.markup))))throw fail('Regla inválida');
 await c.query('SELECT catalog_private.sandbox_markup_set($1,$2,$3)',[b.scope,b.target,b.markup]);
 }
 const d=(await c.query('SELECT catalog_private.sandbox_markup_preview() AS result')).rows[0].result;
 let rules=d.rules;
 if(b.action==='pricing_simulate'){
 if(!['global','brand','category','product'].includes(b.scope)||typeof b.target!=='string'||!Number.isFinite(b.markup)||b.markup<0||b.markup>1000)throw fail('Regla inválida');
 rules=rules.filter(r=>r.scope!==b.scope||r.target!==b.target).concat({scope:b.scope,target:b.target,markup:b.markup});
 }
 return {environment:'test',commercial_publication:false,rules,history:d.history,products:d.products.map(r=>calculate(r,rules))};
 }finally{await c.end().catch(()=>{});}
}
