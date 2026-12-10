import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs/promises";
const base={window:{}};vm.createContext(base);
for(const name of ["watchlist-model","watchlist-store","watchlist-import-parser"])vm.runInContext(await fs.readFile("dist/js/"+name+".js","utf8"),base);
const model=base.window.TradeItWatchlistModel,store=base.window.TradeItWatchlistStore,parse=base.window.TradeItWatchlistImport.parse;
const same=(actual,expected)=>assert.deepEqual(JSON.parse(JSON.stringify(actual)),expected);
test("old lists and original selections restore without losing tickers",()=>{
  const old={lists:[[{id:"AAPL"}],[],[{id:"ETHUSDT"}]],active:2,grouping:[{sections:[{id:"tech",name:"Tech"}],byTicker:{AAPL:"tech"}}]};
  const got=store.restore(old,[],model);
  same(got.listNames,["Watchlist 1","Watchlist 2","Watchlist 3"]);assert.equal(got.active,2);assert.equal(got.grouping[0].byTicker.AAPL,"tech");
  same(store.restore({symbols:[{id:"AAPL"}]},[],model).lists,[[{id:"AAPL"}],[],[]]);
  same(store.restore({lists:[[]]},[{id:"BTCUSDT"}],model).lists,[[]]);
});
test("multi-file append preserves explicit venue, sections, unique names and selected file",()=>{
 const old=store.restore(null,[{id:"AAPL"}],model);
 const files=[parse("###Crypto,BINANCE:BTCUSDT","Markets.txt"),parse("###Futures,CME_MINI:ES1!,FX_IDC:EURCHF","Markets.txt")];
 const got=store.append(old,files,1,model);
 assert.equal(old.lists.length,3);assert.equal(got.active,4);
 same(got.listNames,["Watchlist 1","Watchlist 2","Watchlist 3","Markets","Markets (2)"]);
 same(got.lists[4].map(x=>x.id),["CME_MINI:ES1!","FX_IDC:EURCHF"]);
 assert.equal(got.grouping[4].byTicker["CME_MINI:ES1!"],"sec-1");
 const round=store.restore(JSON.parse(JSON.stringify(got)),[],model);
 assert.equal(round.active,4);same(round.listNames,["Watchlist 1","Watchlist 2","Watchlist 3","Markets","Markets (2)"]);
 assert.throws(()=>store.append(old,[{name:"Empty",symbols:[]}],0,model),/no valid tickers/i);
});
test("deletion removes only one list, preserves other sections and selects a neighbor",()=>{
 const a=store.restore(null,[{id:"AAPL"}],model), b=store.append(a,[parse("###FX,FX_IDC:EURCHF","A.txt"),parse("BINANCE:BTCUSDT","B.txt")],0,model);
 const afterEarly=store.deleteAt(b,1,model);
 assert.equal(afterEarly.listNames[afterEarly.active],"A");
 const next=store.deleteAt(b,3,model);
 same(next.listNames,["Watchlist 1","Watchlist 2","Watchlist 3","B"]);
 assert.equal(next.listNames[next.active],"B");same(next.lists[0],[{id:"AAPL"}]);
 const only=store.restore({lists:[[{id:"AAPL"}]],listNames:["A"]},[],model),none=store.deleteAt(only,0,model);
 same(none.lists,[[]]);assert.equal(none.active,0);assert.equal(only.lists[0][0].id,"AAPL");
});
test("rename normalizes the name without changing lists, groups, active selection or the original",()=>{
 const c=store.restore({lists:[[{id:"MSFT"}],[]],listNames:["Focus","Travel"],active:1},[],model);
 const r=store.renameAt(c,0,"  Cafe\u0301\t picks ");
 assert.equal(r.listNames[0],"Café picks");assert.equal(r.listNames[1],"Travel");assert.equal(c.listNames[0],"Focus");assert.equal(r.lists,c.lists);assert.equal(r.grouping,c.grouping);assert.equal(r.active,1);
 assert.equal(store.renameAt(c,0,"FOCUS").listNames[0],"FOCUS");
});
test("rename rejects empty, conflicting, oversized names and invalid list indices",()=>{
 const c=store.restore({lists:[[],[]],listNames:["Tech","Café"]},[],model);
 for(const invalid of [null,"  \x00\n", "🦊".repeat(73)," cAFE\u0301 "])assert.throws(()=>store.renameAt(c,0,invalid));
 assert.equal(store.renameAt(c,0,"🦊".repeat(72)).listNames[0],"🦊".repeat(72));
 for(const i of [-1,2,0.5,"0"])assert.throws(()=>store.renameAt(c,i,"New"));
 same(c.listNames,["Tech","Café"]);
});
