import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const src=name=>fs.readFileSync(new URL('../dist/js/'+name+'.js',import.meta.url),'utf8');
function env(...files) {
 const ctx={URL,URLSearchParams,AbortController,setTimeout,clearTimeout,
   location:{hostname:'app.invalid'},TradeItKeyVault:{open:()=>({ready:async()=>{},get:()=>null})},
   fetch:()=>{throw Error('No network expected');}};
 ctx.window=ctx;
 vm.createContext(ctx);
 for(const f of files)vm.runInContext(src(f),ctx);
 return ctx;
}
test('spot pairs beat unverified stocks and retain exact venue and quote on import',async()=>{
 const w=env('forex-search','stock-directory','stock-search','data','watchlist-import-parser');
 for(const [query,id] of [['ETHBTC','ETHBTC'],['eth/btc','ETHBTC'],['coinbase:btc-eur','COINBASE:BTCEUR'],['COINBASE:ETHGBP','COINBASE:ETHGBP'],['BTC/USD','BTCUSD'],['DOGE-GBP','DOGEGBP']]){
    const [r]=(await w.TD.search(query)).results;
    assert.equal(r.s,id);assert.equal(r.t,'CRYPTO');assert(w.TD.isCrypto(r.s));
 }
 const symbols=w.TradeItWatchlistImport.parse('COINBASE:BTC-EUR,COINBASE:BTCEUR,COINBASE:ETHGBP,BTC/EUR,GBP/USD,FX_IDC:EURCHF,NASDAQ:AAPL,BTC-USD').symbols;
 assert.deepEqual(Array.from(symbols,x=>x.id+':'+x.cls),['COINBASE:BTCEUR:crypto','COINBASE:ETHGBP:crypto','BTCEUR:crypto','GBPUSD=X:forex','FX_IDC:EURCHF:forex','AAPL:stock','BTC-USD:crypto']);
 assert.equal((await w.TD.search('USDCHF')).results[0].t,'CURRENCY');
 assert.equal(w.TD.isCrypto('EURUSD'),false);
 assert.equal(w.TD.isCrypto('NYSE:ETHBTC'),false);
});
test('weekly and monthly benchmarks translate to provider dialect and qualified widget interval',async()=>{
 const w=env('data','stock-widget');
 const requests=[];
 const price=(symbol,interval)=>({ok:true,symbol,interval,bars:[{t:1728340000,c:1}]});
 w.fetch=async path=>{const u=new URL(path,'https://app.invalid');requests.push(u);return Response.json(price(u.pathname.split('/').at(-1),u.searchParams.get('interval')))};
 w.TradeItForex={candles:async(s,i)=>price(s,i)};
 w.TradeItBrowserMarket={crypto:async(s,i)=>price(s.split(':').at(-1),i)};
 for(const [other,coin,word] of [['1wk','1w','W'],['1mo','1M','M']]){
   assert.equal((await w.TD.loadCandles('SPY','etf',coin)).meta.interval,other);
   assert.equal((await w.TD.loadCandles('ETHBTC','crypto',other)).meta.interval,coin);
   assert.equal((await w.TD.loadCandles('EURCHF=X','forex',coin)).meta.interval,other);
   const qualified=(await w.TD.loadCandles('COINBASE:BTCGBP','crypto',other)).meta;
   assert.equal(qualified.symbol,'COINBASE:BTCGBP');assert.equal(qualified.interval,coin);
   const cfg=w.TradeItStockWidget.config('KRAKEN:BTCEUR',coin,false);
   assert.equal(JSON.parse(decodeURIComponent(new URL(cfg.embed).hash.slice(1))).interval,word);
 }
 assert.deepEqual(requests.map(u=>u.searchParams.get('interval')),['1wk','1w','1mo','1M']);
});
test('calendar-period comparison respects missing periods, week boundaries, and month rollover',()=>{
 const w=env('advanced-charts'),b=(iso,close)=>({timestamp:Date.parse(iso+'T00:00:00Z'),close});
 const x=w.TradeItAdvancedCharts;
 for(const tf of ['1w','1wk']){
   const got=x.aligned([b('2025-01-06',10),b('2025-01-13',12),b('2025-01-20',9)],[b('2025-01-10',5),b('2025-01-26',3)],'ratio',tf);
   assert.deepEqual(Array.from(got,r=>r.a),[2,3]);
 }
 for(const tf of ['1mo','1M']){
   const got=x.aligned([b('2024-12-01',10),b('2025-01-01',12)],[b('2024-12-24',5),b('2025-01-31',4)],'ratio',tf);
   assert.deepEqual(Array.from(got,r=>r.a),[2,3]);
 }
});
test('provider time, precision and compact quote presentation never infer real-time status or zero',()=>{
 const w=env('chart-feed-controller'),f=w.TradeItChartFeed;
 assert.notEqual(f.formatPrice(1.01045,'forex','fr-FR',true),f.formatPrice(1.01440,'forex','fr-FR',true));
 for(const value of [.00000123,.000000000006543,.0287654,.00001543]){
   const text=f.formatPrice(value,'crypto','fr-FR',true);
   assert.ok(Number(text.replace(',','.'))>0);assert.ok(text.length<=10);
   assert.ok(f.priceDigits(value,'crypto')>=8);
 }
 assert.equal(f.quoteDetails({source:'ECB via Frankfurter · reference rate',referenceOnly:true,t:1704067200}),'ECB via Frankfurter · reference rate · 2024-01-01');
 assert.match(f.quoteDetails({source:'yahoo',candle:true,t:1704067200}),/daily bar start 2024-01-01 00:00 UTC/);
 assert.match(f.quoteDetails({source:'coinbase',t:null}),/time unknown/);
});
test('A → slow B → cached A cannot overwrite details or link; expired same-symbol cache refreshes',async()=>{
 const w=env('chart-feed-controller','data'),els=new Map();
 const get=id=>{if(!els.has(id))els.set(id,{addEventListener(){},classList:{toggle(){}},style:{setProperty(){}},removeAttribute(){},replaceChildren(){}});return els.get(id)};
 let tick=1e6,delayed,apple=0;
 w.document={getElementById:get};w.matchMedia=()=>({matches:false});
 w.Date=class extends Date{static now(){return tick}};w.requestAnimationFrame=f=>{f();return 0};w.cancelAnimationFrame=()=>{};
 w.TD.state={panes:{A:{sym:'AAPL',cls:'stock'}},watchlist:[],quotes:{}};
 w.TDRAW={getFocus:()=>'A'};
 const response=s=>Response.json({ok:true,price:21.25,name:s+' issuer',currency:'USD',url:'https://www.tradingview.com/symbols/NASDAQ-'+s+'/',t:1704067200,source:'fixture'});
 w.fetch=async path=>{if(path.endsWith('MSFT'))return new Promise(r=>delayed=()=>r(response('MSFT')));apple++;return response('AAPL')};
 vm.runInContext(src('symbol-info'),w);
 const choose=s=>{w.TD.state.panes.A.sym=s;return w.TDINFO.update()};
 await choose('AAPL');const slow=choose('MSFT');await choose('AAPL');delayed();await slow;
 assert.match(get('wi-link').href,/NASDAQ-AAPL/);assert.doesNotMatch(get('wi-content').innerHTML,/MSFT|Market open|Market closed/);
 assert.equal(apple,1);tick+=360000;await choose('AAPL');assert.equal(apple,2);
 assert.match(get('wi-content').innerHTML,/fixture · 2024-01-01 00:00 UTC/);
});
test('legacy spot pairs recover in memory without changing IDs, notes, flags, sections or saved inputs',()=>{
 const w=env('data','watchlist-store','watchlist-model');
 w.TradeItStockDirectory=[['SOLCHF','A verified equity','NYSE']];
 const rows=['COINBASE:BTC-EUR','COINBASE:ETHGBP','ETHBTC','NYSE:ETHBTC','SOLCHF','GBPUSD','AAPL'].map(id=>({id,cls:'stock',name:id,note:'keep'}));
 const saved={lists:[[],rows],active:1,grouping:[{},{
   sections:[{id:'fx',name:'Pairs'}],byTicker:{'COINBASE:BTC-EUR':'fx'},flags:{ETHBTC:'red'}
 }]};
 const before=JSON.stringify(saved);
 const after=w.TradeItWatchlistStore.restore(saved,[],w.TradeItWatchlistModel,w.TD.restoredClass);
 assert.equal(after.active,1);
 assert.deepEqual(after.lists[1].map(r=>r.id),rows.map(r=>r.id));
 assert.deepEqual(after.lists[1].map(r=>r.cls),['crypto','crypto','crypto','stock','stock','stock','stock']);
 assert.equal(after.lists[1][0].note,'keep');
 assert.equal(after.grouping[1].byTicker['COINBASE:BTC-EUR'],'fx');assert.equal(after.grouping[1].flags.ETHBTC,'red');
 assert.equal(JSON.stringify(saved),before);
 assert.equal(w.TD.restoredClass('ETHBTC','etf'),'etf');
});
