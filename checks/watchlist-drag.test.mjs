import assert from "node:assert/strict";
import test from "node:test";
import "../dist/js/watchlist-model.js";
const W=globalThis.TradeItWatchlistModel;
const ids=a=>a.map(t=>t.id);
test("a drop places the symbol before or after the target and changes section when needed",()=>{
  const tickers=["AAPL","IBM","MSFT","USDCHF","EURCHF"].map(id=>({id}));
  const m=W.create(null,"FX"), fx=m.sections[0].id;
  const original=W.assign(W.assign(m,"USDCHF",fx),"EURCHF",fx);
  const up=W.placeTicker(tickers,original,"MSFT","AAPL",false);
  assert.deepEqual(ids(W.groups(up.tickers,up.meta)[0].tickers),["MSFT","AAPL","IBM"]);
  const down=W.placeTicker(up.tickers,up.meta,"AAPL","EURCHF",true);
  assert.deepEqual(ids(W.groups(down.tickers,down.meta)[1].tickers),["USDCHF","EURCHF","AAPL"]);
  assert.equal(down.meta.byTicker.AAPL,fx);
  assert.equal(original.byTicker.AAPL,undefined);
  assert.deepEqual(ids(tickers),["AAPL","IBM","MSFT","USDCHF","EURCHF"]);
  assert.equal(W.placeTicker(down.tickers,down.meta,"AAPL","EURCHF",true),null);
  assert.equal(W.placeTicker(tickers,original,"AAPL","AAPL",true),null);
  assert.equal(W.placeTicker(tickers,original,"AAPL","GONE",true),null);
});

test("a new section starts at the pressed ticker and flags persist with that ticker",()=>{
  const tickers=["AAPL","IBM","MSFT","USDCHF","EURCHF"].map(id=>({id}));
  const m=W.create(null,"FX"), fx=m.sections[0].id;
  const before=W.flag(W.assign(W.assign(m,"USDCHF",fx),"EURCHF",fx),"EURCHF","cyan");
  const after=W.sectionAbove(tickers,before,"IBM","Core");
  assert.deepEqual(W.groups(tickers,after).map(g=>[g.name,ids(g.tickers)]),[
    ["Ungrouped",["AAPL"]],["Core",["IBM","MSFT"]],["FX",["USDCHF","EURCHF"]]]);
  const tail=W.sectionAbove(tickers,after,"EURCHF","European cross");
  assert.deepEqual(W.groups(tickers,tail).map(g=>[g.name,ids(g.tickers)]),[
    ["Ungrouped",["AAPL"]],["Core",["IBM","MSFT"]],["FX",["USDCHF"]],["European cross",["EURCHF"]]]);
  assert.equal(W.normalize(JSON.parse(JSON.stringify(tail)),tickers).flags.EURCHF,"cyan");
  assert.equal(W.forget(tail,"EURCHF").flags,undefined);
  assert.equal(W.sectionAbove(tickers,after,"IBM","fX"),null);
});

test("filtering and keyboard movement match color flags without hiding or deleting stored symbols",()=>{
  const ts=["AAPL","IBM","MSFT","BTCUSDT"].map(id=>({id}));
  const m=W.flag(W.flag(W.flag(null,"AAPL","pink"),"MSFT","pink"),"BTCUSDT","cyan");
  assert.deepEqual({...W.flagCounts(ts,m)},{pink:2,cyan:1});
  assert.deepEqual(ids(W.groups(ts,m,"pink")[0].tickers),["AAPL","MSFT"]);
  assert.deepEqual(ids(W.moveTicker(ts,m,"AAPL",1,"pink")),["MSFT","IBM","AAPL","BTCUSDT"]);
  assert.deepEqual(ids(W.groups(ts,m)[0].tickers),ids(ts));
  assert.deepEqual({...W.flagCounts(ts.slice(1),m)},{pink:1,cyan:1});
});
