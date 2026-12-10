import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import {createMarket} from '../server/market.mjs';
const js=n=>fs.readFileSync(new URL('../dist/js/'+n+'.js',import.meta.url),'utf8');
test('mixed qualified symbols return independent exact quotes and unknowns cannot poison good rows',async()=>{
 const calls=[],h=createMarket(async str=>{const u=new URL(str);calls.push(u);
 if(u.hostname==='scanner.tradingview.com'){const sym=u.searchParams.get('symbol');if(sym==='CME_MINI:ES1!')return Response.json({name:'ES1!',close:5001,change:1});return Response.json({name:'DIFFERENT',close:999});}
 if(u.pathname.includes('/v8/'))return Response.json({chart:{result:[{meta:{symbol:'AAPL',currency:'USD',regularMarketPrice:119.4,regularMarketTime:1728344012,previousClose:118},timestamp:[1728340000],indicators:{quote:[{close:[110]}]}}]}});
 if(u.pathname.includes('/ticker/'))return Response.json({symbol:'BTCUSDT',lastPrice:'43000',priceChangePercent:'1',closeTime:1728344000789});
 throw Error('unknown');});
 const resp=await h(new Request('https://app.invalid/wl?s=AAPL,CME_MINI:ES1!,OTHER:WRONG,BAD%40&x=BINANCE:BTCUSDT'));assert.equal(resp.status,200);const {quotes:q}=await resp.json();
 assert.equal(q.AAPL.p,119.4);assert.equal(q.AAPL.t,1728344012);assert.equal(q['CME_MINI:ES1!'].p,5001);assert.equal(q['CME_MINI:ES1!'].t,null);assert.equal(q['OTHER:WRONG'],null);assert.equal(q['BAD@'],null);assert.equal(q['BINANCE:BTCUSDT'].t,1728344000);assert.equal(q['BINANCE:BTCUSDT'].source,'binance');
});
test('every missing listing gets a fair fallback (including #67) at bounded concurrency',async()=>{
 let concurrent=0,max=0;const pages=[];const root={TradeItKeyVault:{open:()=>({ready(){},get(){},set(){}})},TradeItBrowserMarket:{async info(s){concurrent++;max=Math.max(max,concurrent);await new Promise(r=>setTimeout(r,1));concurrent--;return {ok:true,tv:'NASDAQ:'+s,source:'tradingview',price:300,change:null,t:null};}}};
 const ctx=vm.createContext({window:root,URL,URLSearchParams,AbortController,setTimeout,clearTimeout,fetch:async u=>{pages.push(new URL(u,'https://app.invalid').searchParams.get('s').split(','));throw Error('down')}});vm.runInContext(js('data'),ctx);
 const symbols=Array.from({length:67},(_,i)=>'QQ'+i),r=await root.TD.loadQuotes(symbols,[]);assert.equal(Object.keys(r.quotes).length,67);assert.equal(r.quotes.QQ66.t,null);assert.equal(r.quotes.QQ66.source,'tradingview:NASDAQ');assert(max<=5);assert.equal(pages.flat().length,67);assert(pages.every(v=>v.length<=15));assert.equal(root.TD.mapCrypto('BTC-USD'),'BTCUSD');assert.equal(root.TD.mapCrypto('BTC-USDT'),'BTCUSDT');
});
test('explicit Coinbase group does not switch to other exchanges or quote currencies',async()=>{
 const urls=[],root={};vm.runInNewContext(js('browser-market'),{window:root,URL,AbortController,setTimeout,clearTimeout,fetch:async i=>{urls.push(new URL(i));throw Error('unavailable');}});await assert.rejects(root.TradeItBrowserMarket.crypto('COINBASE:BTCUSD','1d',3));await assert.rejects(root.TradeItBrowserMarket.cryptoQuote('COINBASE:BTCUSD'));assert(urls.every(u=>u.host==='api.exchange.coinbase.com'&&u.pathname.includes('/BTC-USD/')));
});

test('ECB reference pairs never sent to a market relay or traded venue',async()=>{
 const calls=[],root={TradeItKeyVault:{open:()=>({})},TradeItForex:{quote:async id=>({p:.91,chg:.02,t:1728344000})}};
 vm.runInNewContext(js('data'),{window:root,URL,AbortController,setTimeout,clearTimeout,fetch:async u=>{calls.push(u);throw Error('unexpected request')}});const r=await root.TD.loadQuotes(['CHF=X'],[]);assert.equal(r.quotes['CHF=X'].referenceOnly,true);assert.match(r.quotes['CHF=X'].source,/ECB/);assert.equal(calls.length,0);
});
test('bounds browser response regardless of reported Content-Length',async()=>{
 const root={};vm.runInNewContext(js('browser-market'),{window:root,TextDecoder,URL,AbortController,setTimeout,clearTimeout,fetch:async()=>new Response(new Uint8Array(3000001),{headers:{'Content-Length':'2'}})});await assert.rejects(root.TradeItBrowserMarket.info('AAPL'));
});
