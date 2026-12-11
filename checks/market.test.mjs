import assert from 'node:assert/strict';import {createMarket,aggregate} from '../server/market.mjs';
const base=172800,units=[11,12,9,16,14],ts=units.map((_,i)=>base+3600*i),calls=[];
async function provider(url,opts){const u=new URL(url);calls.push(u);assert.equal(opts.redirect,'error');assert(opts.signal);if(u.hostname.startsWith('query1'))return new Response('rate limit',{status:429});let j;
 if(u.pathname.includes('/chart/'))j={chart:{result:[{meta:{currency:'USD',symbol:'AAPL',exchangeName:'NMS'},timestamp:ts,indicators:{quote:[{open:units,close:units,high:units,low:units,volume:[1,2,3,4,5]}]}}]}};
 else if(u.pathname.includes('/search'))j={quotes:[{symbol:'AAPL',quoteType:'EQUITY',longname:'Apple Inc.'}]};
 else if(u.pathname.includes('/ohlc/'))j={data:{ohlc:[{timestamp:ts[0],open:'9',high:'12',low:'8',close:'10',volume:'1'},{timestamp:ts[1],open:'10',high:'14',low:'9',close:'12',volume:'2'}]}};
 else if(u.hostname==='scanner.tradingview.com')j={name:'AAPL',change:2.5,'Perf.W':-3.4,close:12};else j=[[ts[0]*1000,9,11,8,10,3],[ts[1]*1000,10,13,9,12,5]];return Response.json(j);}
const h=createMarket(provider),req=async(p,method='GET')=>h(new Request('https://test.invalid'+p,{method}));let r;
assert.equal(await req('/account'),null);for(const p of ['/q/%2Fetc','/b/AB%3FX','/q/AAPL?range=forever','/b/BTCUSD?interval=1wk','/b/BTCUSD?limit=-1','/s?q=%3F','/wl?s=AAPL,,MSFT','/q/AAPL?interval=constructor','/tv?s=%5B'])assert.equal((await req(p)).status,400,p);
assert.equal((await req('/q/AAPL','POST')).status,405);assert.equal(calls.length,0);
let q=await(await req('/q/AAPL?interval=4h&range=max')).json();assert.equal(q.range,'1y');assert.equal(q.source,'yahoo');assert.deepEqual(q.meta,{symbol:'AAPL',exchangeName:'NMS'});assert.deepEqual(q.bars,[{t:base,o:11,h:16,l:9,c:16,v:10},{t:base+14400,o:14,h:14,l:14,c:14,v:5}]);assert.equal(q.asOf,base+14400);assert(calls.find(u=>u.hostname.startsWith('query2')&&u.searchParams.get('interval')==='1h'));
assert.equal((await(await req('/q/AAPL?interval=4h&range=max','HEAD')).text()).length,0);
q=await(await req('/wl?s=AAPL&x=BTCUSD,BTCUSDT')).json();assert.equal(q.quotes.AAPL.p,14);assert.equal(q.quotes.BTCUSD.p,12);assert.equal(q.quotes.BTCUSDT.t,ts[1]);
q=await(await req('/tv?s=AAPL')).json();assert.equal(q.perf.w,-.034);assert.equal(q.change,.025);assert.equal(q.tv,'NASDAQ:AAPL');
q=await(await req('/s?q=Apple')).json();assert(q.results.some(x=>x.s==='AAPL'));const dead=createMarket(async()=>Response.json({},{status:502}));r=await dead(new Request('https://example.org/q/AAPL'));assert.equal(r.status,502);assert.equal((await r.json()).ok,false);
q=await(await dead(new Request('https://example.org/s?q=Apple'))).json();assert.equal(q.source,'catalogue');
const rows=[{t:Date.UTC(2024,0,30)/1000,o:1,h:3,l:1,c:2,v:4},{t:Date.UTC(2024,0,31)/1000,o:2,h:4,l:2,c:3,v:5},{t:Date.UTC(2024,1,1)/1000,o:3,h:6,l:2,c:4,v:7}];assert.equal(aggregate(rows,0).length,2);assert.equal(aggregate(rows,0)[0].v,9);console.log('Market endpoints: 4h OHLCV, cache, capped range, HEAD, allowlisted fallback, watchlist, details, search, calendar buckets, malformed symbols/intervals and clean failures passed.');
