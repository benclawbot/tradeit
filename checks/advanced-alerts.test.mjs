import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const source=fs.readFileSync(new URL('../dist/js/advanced-alerts.js',import.meta.url),'utf8'),T=1765512000000;
const boot=(opts={})=>{const w={...opts};vm.runInNewContext(source,{window:w,Date,Math});return w.TradeItAdvancedAlerts;};
const rule={symbol:'BTCUSD',cls:'crypto',interval:'15m',combine:'all',mode:'repeat',days:2,conditions:[{type:'price',dir:'above',value:100}]};
const bars=(v,t=T)=>v.map((close,i)=>({timestamp:t-(v.length-1-i)*900000,close}));
function harness(){const store=new Map,storage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},fires=[];let now=T,b=bars([99]),visible=true,tally=0;
 const e=boot().create({storage,clock:()=>now,visible:()=>visible,fetchBars:async()=>{tally++;return {bars:b}},signal:(r,o)=>fires.push([r,o])});return {e,fires,storage,b:v=>b=v,now:v=>now=v,hide:v=>visible=!v,fetches:()=>tally};}
test('rule engine repeats on false→true only; no second notification in a candle, expiry stops requests',async()=>{
 const h=harness();h.e.add(rule);await h.e.tick();h.b(bars([110]));await h.e.tick();await h.e.tick();assert.equal(h.fires.length,1);h.b(bars([98]));await h.e.tick();h.b(bars([105]));await h.e.tick();assert.equal(h.fires.length,1);
 h.now(T+900000);h.b(bars([95],T+900000));await h.e.tick();h.b(bars([120],T+900000));await h.e.tick();assert.equal(h.fires.length,2);h.now(T+3*86400000);const n=h.fetches();await h.e.tick();assert.equal(h.fetches(),n);});
test('once, hidden, missing/invalid/future/stale bars, and failed persistence suppress notification',async()=>{
 const h=harness();const r=h.e.add({...rule,mode:'once'});h.hide(true);await h.e.tick();assert.equal(h.fetches(),0);h.hide(false);
 for(const b of [[],[{close:110}],[{timestamp:T+101,close:110}],bars([110],T-3600000)]){h.b(b);await h.e.tick();}assert.equal(h.fires.length,0);h.b(bars([150]));const save=h.storage.setItem;h.storage.setItem=()=>{throw Error('quota')};await assert.rejects(h.e.tick(),/quota/);assert.equal(h.fires.length,0);h.storage.setItem=save;await h.e.tick();assert.equal(h.fires.length,1);assert.equal(h.e.armed().length,0);h.e.remove(r.id);assert.equal(h.e.all().length,0);});
test('threshold equality, Wilder RSI, SMA, projected anchored trendlines, AND/OR and warm-up',()=>{
 const {observation:o}=boot(),c=[{type:'sma',dir:'above',period:3},{type:'rsi',dir:'above',period:3,value:100},{type:'line',dir:'below',points:[{timestamp:T-1800000,value:99},{timestamp:T-900000,value:101}]}];
 const data=bars([99,100,101,103]);assert.equal(o({...rule,conditions:c},data,T).met,true);c[2].points[1].value=99;assert.equal(o({...rule,conditions:c},data,T).met,false);assert.equal(o({...rule,conditions:c,combine:'any'},data,T).met,true);assert.ok(o({...rule,conditions:c},bars([100]),T).issue);});
test('actual Research mount arms a rule using chart hooks; visible poll fires with panel detached',async()=>{
 class N{constructor(tag){this.tag=tag;this.children=[];this.style={};this.isConnected=true;}append(n){this.children.push(n);if(this.tag==='select'&&!this.value)Object.defineProperty(this,'value',{get:()=>this.children[0]?.value,set(v){Object.defineProperty(this,'value',{value:v,writable:true,configurable:true})},configurable:true});}replaceChildren(){this.children=[];}setAttribute(){}flat(){return [this,...this.children.flatMap(x=>x.flat())];}}
 const d={hidden:false,createElement:t=>new N(t),addEventListener(){}},m=new Map,storage={getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v)},timers=new Map;let id=0;
 const a=boot({document:d,localStorage:storage,addEventListener(){},setTimeout(fn){timers.set(++id,fn);return id},clearTimeout(i){timers.delete(i)}}),host=new N('main'),msg=[],now=Date.now();
 const h={chart:()=>({symbol:'BTCUSD',class:'crypto',interval:'15m',bars:bars([100],now)}),candles:async(s,c,i,opts)=>{assert.equal(opts.keylessOnly,true);assert.equal(s,'BTCUSD');return {bars:bars([101],now)};},announce:v=>msg.push(v)};
 a.start(h);assert.equal(timers.size,0);a.mount(host,h);host.flat().find(n=>n.tag==='form').onsubmit({preventDefault(){}});assert.equal(timers.size,1);
 host.isConnected=false;const f=[...timers.values()][0];await f();assert.match(msg[0],/BTCUSD alert met/);assert.equal(JSON.parse([...m.values()][0])[0].enabled,false);});
test('an OR hit survives SMA warmup, unknown OR misses cannot re-arm, and ALL still waits',async()=>{
 const h=harness(),conditions=[...rule.conditions,{type:'sma',period:3,dir:'above'}];
 const r=h.e.add({...rule,conditions,combine:'any'}),{observation}=boot();
 const unresolved=observation(r,bars([90]),T);
 assert.ok(unresolved.issue);assert.equal(unresolved.met,undefined);
 assert.equal(observation(r,bars([101]),T).met,true);
 assert.ok(observation({...r,combine:'all'},bars([101]),T).issue);
 h.b(bars([101]));await h.e.tick();assert.equal(h.fires.length,1);
 h.now(T+900000);h.b(bars([90],T+900000));await h.e.tick();
 assert.equal(h.e.all()[0].lastMet,true);
});
test('scheduled checks group duplicate feeds and back off errors without starving other symbols',async()=>{
 let now=T,stored,requests=[],unavailable=true;
 const h=boot().create({storage:{getItem:()=>stored,setItem:(_,v)=>stored=v},clock:()=>now,
  fetchBars:async sym=>{requests.push(sym);if(sym==='TEST'&&unavailable)throw Error();return {bars:bars([90],now)};},signal:assert.fail});
 for(const symbol of ['TEST','TEST','OTHER'])h.add({...rule,cls:'stock',interval:'1d',symbol});
 const poll=()=>h.tick({scheduled:true});
 await poll();await poll();await poll();assert.deepEqual(requests,['TEST','OTHER']);
 assert.equal(h.dueIn(),900000);now+=900000;await poll();assert.deepEqual(requests,['TEST','OTHER','OTHER']);
 unavailable=false;now+=900000;await poll();await poll();
 assert.deepEqual(requests,['TEST','OTHER','OTHER','TEST','OTHER']);
 assert.equal(h.dueIn(),900000);
});
