import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const src=fs.readFileSync(new URL('../dist/js/browser-market.js',import.meta.url),'utf8'),calls=[];
let ok=false;const real=process.env.LIVE_MARKET==='1';
const ctx={window:{},TextDecoder,URL,AbortController,setTimeout,clearTimeout,fetch:real?fetch:async (u,opt)=>{
 const url=new URL(u);calls.push(url);assert.equal(opt.mode,'cors');assert.equal(opt.credentials,'omit');assert.equal(opt.redirect,'error');
 if(url.host==='scanner.tradingview.com')return Response.json({name:'AAPL',change:2,close:174});
 if(url.host!=='api.exchange.coinbase.com')return Response.json({},{status:503});assert(url.pathname.includes('BTC-USDT'));return Response.json([[172800,10,20,12,18,5],[176400,16,21,18,17,3]]);}};
vm.runInNewContext(src,ctx);const m=ctx.window.TradeItBrowserMarket;
if(real){for(const [s,i] of [['BTCUSD','4h'],['BTCUSDT','1d']]){const r=await m.crypto(s,i,4);assert(r.bars.length);console.log(s,r.source,r.bars.length);}const d=await m.info('AAPL');assert(d.price>0);console.log('AAPL',d.source,d.price);}
else{const b=await m.crypto('BTCUSDT','4h',1);assert.equal(b.source,'coinbase');assert.equal(b.bars[0].h,21);assert.equal(b.bars[0].o,12);assert.equal(b.bars[0].v,8);assert.equal((await m.info('AAPL')).change,.02);const n=calls.length;await assert.rejects(m.crypto('BAD/URL','1d'));await assert.rejects(m.crypto('BTCUSD','unsupported'));assert.equal(calls.length,n);console.log('Browser market fallback: exact Coinbase pair, 4h aggregation, info mapping, input validation, omitted credentials and fixed hosts verified.');}
