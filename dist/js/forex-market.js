// Frankfurter serves ECB daily reference rates, not executable bid/ask quotes.
// KLineCharts requires OHLC input for its close line: all four fields carry
// the same single observed fixing. No intra-period range or volume is inferred.
(function(host){
'use strict';
const DAY=86400000,cache=new Map(),inflight=new Map(),horizons={'1d':730,'1wk':3652,'1mo':7305};
function pair(value){
 let s=String(value||'').trim().toUpperCase();
 if(/^[A-Z]{3}=X$/.test(s))s='USD'+s;
 const m=/^([A-Z]{3})[\/\-]?([A-Z]{3})(?:=X)?$/.exec(s);
 if(!m||m[1]===m[2])return null;
 return {base:m[1],quote:m[2],symbol:m[1]+m[2]+'=X'}
}
function parse(rows,p){
 if(!Array.isArray(rows))throw Error('The exchange-rate provider returned no data.');
 const dated=new Map();
 for(const row of rows){if(row?.base!==p.base||row?.quote!==p.quote||!/^\d{4}-\d{2}-\d{2}$/.test(row.date)||typeof row.rate!=='number'||!Number.isFinite(row.rate)||row.rate<=0)continue;
 const time=Date.parse(row.date+'T00:00:00Z');if(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==row.date)continue;dated.set(time/1000,row.rate)}
 return [...dated].sort((a,b)=>a[0]-b[0])
}
function series(obs,interval){const groups=new Map();
 for(const pt of obs){const day=pt[0]/86400;const bucket=interval==='1wk'?Math.floor((day+3)/7):interval==='1mo'?new Date(pt[0]*1000).toISOString().slice(0,7):day;groups.set(bucket,pt)}
 return [...groups.values()].map(([t,c])=>({t,o:c,h:c,l:c,c,v:null}))
}
async function get(p,days){
 const until=new Date(),to=until.toISOString().slice(0,10),from=new Date(until.getTime()-DAY*days).toISOString().slice(0,10),key=p.symbol+':'+from+':'+to;
 const item=cache.get(key);if(item&&Date.now()-item.time<900000)return item.rows;if(inflight.has(key))return inflight.get(key);
 const req=(async()=>{const url=new URL('https://api.frankfurter.dev/v2/rates');url.search=new URLSearchParams({providers:'ECB',base:p.base,quotes:p.quote,from,to});
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),12000);
 try{const res=await fetch(url,{signal:ctrl.signal,credentials:'omit',referrerPolicy:'no-referrer'});
 if(!res.ok)throw Error(res.status===422||res.status===404?'No ECB reference rate is available for this pair.':'The exchange-rate provider is unavailable.');
 const rows=parse(await res.json(),p);if(!rows.length)throw Error('No ECB reference rate is available for this pair.');
 if(cache.size>=60)cache.delete(cache.keys().next().value);cache.set(key,{rows,time:Date.now()});return rows;
 }finally{clearTimeout(timer)}})();inflight.set(key,req);
 try{return await req}finally{inflight.delete(key)}
}
async function candles(sym,interval='1d'){const p=pair(sym);if(!p)throw Error('Choose a valid FX pair, such as EUR/CHF.');
 if(!Object.hasOwn(horizons,interval))throw Error('FX reference rates are daily. Choose 1D, 1W or 1M.');
 const obs=await get(p,horizons[interval]);return {ok:true,symbol:p.symbol,currency:p.quote,interval,source:'ECB via Frankfurter · reference rate',referenceOnly:true,asOf:obs.at(-1)[0],bars:series(obs,interval)}
}
async function quote(sym){const p=pair(sym);if(!p)throw Error('Invalid FX pair.');const obs=await get(p,21),[t,price]=obs.at(-1),prev=obs.at(-2)?.[1];return {p:price,chg:prev?price/prev-1:null,t}}
host.TradeItForex=Object.freeze({pair,candles,quote});
})(window);
