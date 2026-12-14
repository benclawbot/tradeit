import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const get=(p)=>readFileSync(new URL('../dist/js/'+p,import.meta.url),'utf8');
function setup(){
 const cache=new Map([["private-key","keep"]]);
 const w={localStorage:{getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k),key:i=>[...cache.keys()][i],get length(){return cache.size}}};
 runInNewContext(get('chart-history-local.js'),{window:w});
 runInNewContext(get('chart-feed-controller.js'),{window:w});
 return {store:w.TradeItLocalHistory,feed:w.TradeItChartFeed,cache};
}
const clean='Date,Open,High,Low,Close,Adj Close,Volume\n2026-08-03,10,12,9,11,90,30\n2026-08-04,11,13,10,12,80,20\n2026-08-10,11,15,10,14,99,50';
test('authentic uploaded OHLC and currency survive same-venue fallback and weekly grouping',()=>{
 const {store,feed,cache}=setup();
 const v=store.csv(clean,'NASDAQ:AAPL','USD');
 assert.equal(v.bars.at(-1).close,14);
 assert.ok(store.remember('NASDAQ:AAPL','1d',v,true));
 assert.equal(store.get('NYSE:AAPL','1d'),null);
 const w=store.get('NASDAQ:AAPL','1wk');
 assert.equal(w.bars.length,2);
 assert.equal(w.bars[0].timestamp,Date.UTC(2026,7,3));
 assert.equal(w.bars[0].volume,50);
 assert.equal(w.bars[0].high,13);
 assert.equal(w.meta.currency,'USD');
 assert.match(feed.priceLine(w.meta,w.bars.at(-1),'1wk').label,/Imported weekly history/i);
 assert.equal(store.get('NASDAQ:AAPL','4h'),null);
 assert.equal(cache.get("private-key"),"keep");
});
test('refuse malformed OHLC, impossible date, invalid currency and duplicate rows',()=>{
 const {store}=setup();
 for(const csv of [clean.replace('08-10','02-31'),clean.replace('11,15,10,14','11,8,10,14'),clean+"\n2026-08-04,11,13,10,12,80,20"])
  assert.throws(()=>store.csv(csv,'AAPL','USD'));
 assert.throws(()=>store.csv(clean,'AAPL','garage'));
});
test('live history and CSV stay separate; cached metadata never says live',()=>{
 const {store,feed}=setup();
 const j=store.csv(clean,'AAPL','USD');
 assert.ok(store.remember('AAPL','1d',{...j,meta:{...j.meta,source:'Yahoo',listing:{qualified:'NASDAQ:AAPL'}}}));
 const cache=store.get('AAPL','1d');
 assert.equal(cache.meta.listing.qualified,'NASDAQ:AAPL');
 assert.match(feed.priceLine(cache.meta,cache.bars.at(-1)).label,/not live/);
 assert.ok(store.remember('AAPL','1d',j,true));
 assert.ok(store.remember('AAPL','1d',j));
 assert.ok(store.get('AAPL','1d').meta.imported);
});
