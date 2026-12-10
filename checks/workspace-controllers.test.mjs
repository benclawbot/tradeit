import test from "node:test";
import assert from "node:assert/strict";
await import("../dist/js/chart-feed-controller.js");
await import("../dist/js/watchlist-quotes.js");

test("without a paid key, a healthy native feed returns before any fallback",async()=>{
  const pane={sym:"AAPL",cls:"stock",interval:"1d"};
  let calls=0;
  const C=globalThis.TradeItChartFeed.create({load:async(...a)=>{
    assert.deepEqual(a,["AAPL","stock","1d"]);calls++;return {bars:[{timestamp:10}],meta:{source:"native"}};
  }});
  const r=await C.request(pane,pane.sym,pane.cls,pane.interval);
  assert.equal(calls,1);assert.equal(r.kind,"native");assert.equal(r.current(),true);
});
test("a superseded response cannot show either stale candles or a fallback widget",async()=>{
  const pane={sym:"AAPL",cls:"stock",interval:"1d"};
  let old;
  const C=globalThis.TradeItChartFeed.create({load:s=>s==="AAPL"?new Promise((_,r)=>old=r):Promise.resolve({bars:[{}]})});
  const a=C.request(pane,pane.sym,pane.cls,pane.interval,{retry:true});
  pane.sym="MSFT";
  assert.equal((await C.request(pane,pane.sym,pane.cls,pane.interval)).kind,"native");
  old(new Error("Old error"));
  assert.equal((await a).kind,"superseded");
});
test("active watchlist quote batches ignore previous-list responses and deduplicate overlapping refreshes",async()=>{
  let release;
  const calls=[], output=[];
  const Q=globalThis.TradeItWatchlistQuotes.create({batchSize:2,load:async(s,c)=>{
    calls.push([...s,...c]);if(s[0]==="OLD")return new Promise(resolve=>release=resolve);
    return {ok:true,quotes:Object.fromEntries(s.map(x=>[x,{p:1,t:12}]))};
  }});
  const previous=Q.refresh(1,[{id:"OLD"}],{apply:o=>output.push({...o})});
  const latest=Q.refresh(2,["AAA","BBB","CCC"].map(id=>({id})),{apply:o=>output.push({...o})});
  await Q.refresh(2,[{id:"AAA"},{id:"CCC"}],{apply:o=>output.push({...o})});
  await latest;release({ok:true,quotes:{OLD:{p:200,t:1}}});await previous;
  assert.deepEqual(calls,[["OLD"],["AAA","BBB"],["CCC"]]);assert.equal(output.length,2);
});
test("scrolling through long lists moves the bounded quote window",()=>{
  const rows=Array.from({length:180},(_,i)=>({id:i,top:i*30,bottom:(i+1)*30}));
  const v=globalThis.TradeItWatchlistQuotes.visibleWindow(rows,3000,3210);
  assert.equal(v.length,60);assert.equal(v[0].id,92);assert(v.some(row=>row.id===100));
});
