import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const src=fs.readFileSync(new URL('../dist/js/watchlist-alerts.js',import.meta.url),'utf8'),data=new Map(),key='tradeit.watchlist-alerts.v1';const storage={getItem:k=>data.has(k)?data.get(k):null,setItem:(k,v)=>data.set(k,v)};
class Node{constructor(t){this.t=t;this.ch=[];this.events={};this.attrs={};}append(...els){this.ch.push(...els)}replaceChildren(...els){this.ch=els}setAttribute(k,v){this.attrs[k]=v}addEventListener(k,f){this.events[k]=f}showModal(){this.open=true}close(){this.open=false;this.events.close?.()}focus(){}remove(){} flatten(){return [this,...this.ch.flatMap(n=>n instanceof Node?n.flatten():[])];}}
function env(){const body=new Node('body'),doc={body,createElement:t=>new Node(t),createTextNode:t=>t};const window={localStorage:storage,document:doc};vm.runInNewContext(src,{window,document:doc});return [window.TradeItWatchlistAlerts,body];}
const now=Math.floor(Date.now()/1000);let [api,body]=env();function edit(symbol,threshold,dir,enabled=true){api.open(symbol,100);const f=body.flatten().find(x=>x.t==='form');const n=f.flatten();n.find(x=>x.type==='number').value=threshold;n.find(x=>x.t==='select').value=dir;n.find(x=>x.type==='checkbox').checked=enabled;f.events.submit({preventDefault(){}});}
edit('AAPL',105,'above');edit('USDCHF=X','0.80','below');assert.equal(JSON.parse(data.get(key)).length,2);
assert.equal(api.check({AAPL:{p:null},'USDCHF=X':{p:-1,t:now}}).length,0);assert.equal(api.check({AAPL:{p:104,t:now}}).length,0);
assert.equal(api.check({AAPL:{p:105}}).length,0);assert.equal(api.check({AAPL:{p:105,t:now-36*3600-1}}).length,0);assert.equal(api.check({AAPL:{p:105,t:now+600}}).length,0);
assert.equal(api.check({AAPL:{p:105,t:now}})[0].symbol,'AAPL');assert.equal(api.check({AAPL:{p:106,t:now}}).length,0);
[api,body]=env();assert.equal(api.check({AAPL:{p:106,t:now}}).length,0);assert.equal(api.check({'USDCHF=X':{p:.79,t:now}})[0].direction,'below');assert(body.flatten().some(n=>n.attrs['aria-live']==='polite'));
edit('AAPL',110,'above',false);assert.equal(api.check({AAPL:{p:150,t:now}}).length,0);edit('AAPL',120,'above');assert.equal(api.check({AAPL:{p:125,t:now}}).length,1);
api.open('AAPL',123);body.flatten().find(x=>x.textContent==='Remove alert').onclick();assert(!JSON.parse(data.get(key)).some(x=>x.symbol==='AAPL'));assert.equal(api.open('<bad>',0),false);
edit('TEST',140,'above');const set=storage.setItem;storage.setItem=()=>{throw Error('QuotaExceeded')};assert.equal(api.check({TEST:{p:141,t:now}}).length,0);edit('TEST',150,'above');assert.equal(JSON.parse(data.get(key)).find(a=>a.symbol==='TEST').threshold,140);assert.ok(body.flatten().some(x=>x.textContent?.includes('Could not save')));storage.setItem=set;assert.equal(api.check({TEST:{p:141,t:now}}).length,1);
console.log('Price alerts: accessible dialog, two directions, threshold equality, invalid quotes, local persistence, one-shot across reload, disable/rearm/remove verified.');
{
 const panel=new Node('section'),handle=api.mountManager(panel),details=panel.ch[0];
 details.open=true;details.ontoggle();
 const editor=panel.flatten().find(n=>n.attrs['aria-label']==='Edit TEST price alert');
 assert.ok(editor,'global list includes one-shot rules after firing');editor.onclick();
 body.flatten().find(x=>x.textContent==='Remove alert').onclick();
 assert(!JSON.parse(data.get(key)).some(x=>x.symbol==='TEST'));
 assert(!panel.flatten().some(x=>x.attrs['aria-label']==='Edit TEST price alert'));
 handle.dispose();
}
{
 const before=data.get(key),malformed='{"version":9}';data.set(key,malformed);
 assert.equal(api.check({TEST:{p:150,t:now}}).length,0);edit('NEW',100,'above');
 assert.equal(data.get(key),malformed,'unknown alert data must not be overwritten');
 data.set(key,before);
}
