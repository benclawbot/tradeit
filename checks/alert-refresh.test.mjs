import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const src=fs.readFileSync(new URL('../dist/js/watchlist-alerts.js',import.meta.url),'utf8'),key='tradeit.watchlist-alerts.v1',data=new Map(),timers=new Map(),events={};let seq=0;const doc={hidden:false,addEventListener:(e,fn)=>events[e]=fn,removeEventListener:e=>delete events[e]};
const win={localStorage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)},setTimeout:(fn,delay)=>(timers.set(++seq,{fn,delay}),seq),clearTimeout:id=>timers.delete(id),document:doc};vm.runInNewContext(src,{window:win,document:doc});
const now=Math.floor(Date.now()/1000),api=win.TradeItWatchlistAlerts,rows=Array.from({length:26},(_,i)=>({symbol:'T'+String(i).padStart(2,'0'),direction:'above',threshold:100,enabled:true}));rows.push({symbol:'BTC',direction:'above',threshold:100,enabled:true});data.set(key,JSON.stringify(rows));
const calls=[];let release;function pull(){const [id,{fn}]=timers.entries().next().value;timers.delete(id);return fn();}
const stop=api.start({classify:s=>s==='BTC'?'crypto':'stock',loadQuotes:(s,c)=>{calls.push([...s,...c]);if(c.length)assert.deepEqual([...c],['BTC']);return new Promise(r=>release=r);}});
assert.equal(timers.size,1);let pass=pull();assert.equal(timers.size,0);doc.hidden=true;events.visibilitychange();release({quotes:{BTC:{p:110,t:now}}});await pass;assert.equal(timers.size,0);assert.equal(JSON.parse(data.get(key)).at(-1).enabled,true);
doc.hidden=false;events.visibilitychange();for(let i=0;i<3;i++){pass=pull();release({quotes:{BTC:{p:110,t:now-16*60}}});await pass;}
assert.equal(JSON.parse(data.get(key)).at(-1).enabled,true,'stale crypto may not fire');assert.equal(new Set(calls.flat()).size,27);assert.ok(calls.every(b=>b.length<=12));assert.equal(timers.size,1);stop();assert.equal(timers.size,0);assert(!events.visibilitychange);
console.log('Standalone visible-only alerts: independent load, crypto classification, age guard, bounded batches, no overlap, pause/resume and cleanup verified.');
{
 let watchlists=[[{id:'AAPL'}],[{id:'AAPL'}]],requests=0,resolve;
 data.set(key,JSON.stringify([{symbol:'AAPL',direction:'above',threshold:100,enabled:true}]));
 const stop=api.start({watchlists:()=>watchlists,loadQuotes:stocks=>{
   assert.deepEqual([...stocks],['AAPL']);requests++;return new Promise(r=>resolve=r);
 }});
 watchlists.shift();let p=pull();assert.equal(requests,1,'a duplicate remains in the second list');
 watchlists[0]=[];resolve({quotes:{AAPL:{p:101,t:now}}});await p;
 assert.equal(JSON.parse(data.get(key))[0].enabled,true,'completion after deletion does not fire');
 await pull();assert.equal(requests,1,'no more calls with no list membership');
 watchlists[0]=[{id:'AAPL'}];p=pull();assert.equal(requests,2,'undo or re-add resumes');
 resolve({quotes:{AAPL:{p:90,t:now}}});await p;stop();
}
