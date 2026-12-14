import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const source=name=>readFileSync(new URL('../dist/js/'+name+'.js',import.meta.url),'utf8');
const epoch=Date.UTC(2026,0,1)/1000;
const row=(index,iv=60)=>[epoch+index*iv*60,'0.91','0.97','0.87','0.96','0.92','150.5',12];
const bar=i=>({t:epoch+i*3600,o:.91,h:.97,l:.87,c:.96,v:0});
const yahoo={ok:true,symbol:'EURCHF=X',source:'yahoo',interval:'1h',currency:'CHF',bars:[bar(0),bar(1)]};
const response=(key,rows)=>({error:[],result:{[key]:rows,last:epoch}});
function setup({relay=null,kraken=null}={}){
  const calls=[];
  const w={URL,URLSearchParams,TextDecoder,AbortController,setTimeout,clearTimeout,
    TradeItKeyVault:{open:()=>({ready(){throw Error('No paid data for FX');}})},
    fetch:async (u,opts)=>{
      const url=new URL(u,'https://tradeit.example');calls.push({url,opts});
      if(url.host==='tradeit.example')return Response.json(relay||{}, {status:relay?200:502});
      if(url.host==='api.kraken.com')return Response.json(kraken||{}, {status:kraken?200:502});
      if(url.host==='api.frankfurter.dev')return Response.json([{date:'2026-01-01',base:'EUR',quote:'CHF',rate:.94}]);
      throw Error('Unexpected feed');
    }};
  w.window=w;
  runInNewContext(['browser-market','forex-market','data','stock-widget','chart-feed-controller'].map(source).join('\n'),w);
  return {w,calls,load:(symbol='EURCHF=X',interval='1h')=>w.TD.loadCandles(symbol,'forex',interval)};
}

test('FX native 1H prefers Yahoo candles and keeps fixing-only daily, weekly, monthly lines separate',async()=>{
  const {load,calls,w}=setup({relay:yahoo});
  assert.deepEqual([...w.TD.TF_FOREX],['1h','4h','1d','1wk','1mo']);
  const chart=await load();
  assert.equal(calls.length,1);
  assert.equal(calls[0].url.pathname,'/q/EURCHF%3DX');
  assert.equal(calls[0].url.searchParams.get('interval'),'1h');
  assert.equal(chart.meta.source,'Yahoo Finance');
  assert.equal(chart.meta.referenceOnly,false);
  assert.equal(chart.bars[0].volume,null);
  assert.equal(w.TradeItChartFeed.priceLine(chart.meta,chart.bars[1],'1h','forex').label,'1h candle');
  for(const iv of ['1d','1wk','1mo']){
    const {meta,bars}=await load('EURCHF=X',iv);
    assert.equal(meta.referenceOnly,true);
    assert.equal(calls.at(-1).url.host,'api.frankfurter.dev');
    assert.equal(bars[0].close,.94);
    assert.equal(bars[0].volume,null);
  }
});

test('FX 4H can fall back to an exact direct cash market; never invents trades or leaks credentials',async()=>{
  const rows=[row(2,240),row(0,240),row(1,240),row(2,240),[...row(3,240).slice(0,7),0],
    [row(4,240)[0],'0.9','0.85','0.8','0.92','0.9','1',1]];
  const {load,calls}=setup({kraken:response('USDCHF',rows)});
  const [chart,again]=await Promise.all([load('CHF=X','4h'),load('USDCHF=X','4h')]);
  assert.equal(chart.meta.symbol,'CHF=X');
  assert.equal(again.meta.symbol,'USDCHF=X');
  assert.equal(chart.meta.source,'Kraken spot FX');
  assert.equal(chart.meta.currency,'CHF');
  assert.equal(chart.meta.asOf,row(2,240)[0]);
  assert.deepEqual(Array.from(chart.bars,x=>x.timestamp),[0,1,2].map(i=>row(i,240)[0]*1000));
  assert.equal(chart.bars[0].volume,150.5);
  assert.equal(chart.bars[0].open,.91);
  assert.equal(chart.bars[0].high,.97);
  assert.equal(chart.bars[0].low,.87);
  assert.equal(chart.bars[0].close,.96);
  await load('USDCHF=X','4h');
  assert.equal(calls.length,2,'coalesce simultaneous loads and reuse cached results');
  const {url,opts}=calls[1];
  assert.equal(url.href,'https://api.kraken.com/0/public/OHLC?pair=USDCHF&interval=240');
  assert.equal(opts.credentials,'omit');
  assert.equal(opts.redirect,'error');
  assert.equal(opts.referrerPolicy,'no-referrer');
});

test('Yahoo identity, currency, cadence and reference-only mismatches trigger exact 1H fallback, including legacy venue keys',async()=>{
  for(const change of [{symbol:'CHFUSD=X'},{meta:{symbol:'GBPUSD=X'}},{currency:'EUR'},{interval:'1d'},
                       {referenceOnly:true},{bars:[bar(0),bar(24)]}]){
    const {load,calls}=setup({relay:{...yahoo,symbol:'EURUSD=X',currency:'USD',...change},
      kraken:response('ZEURZUSD',[row(0),row(1)])});
    const chart=await load('EURUSD=X');
    assert.equal(chart.meta.source,'Kraken spot FX');
    assert.equal(calls[1].url.searchParams.get('interval'),'60');
    assert.equal(calls[1].url.searchParams.get('pair'),'EURUSD');
  }
});

test('unsupported, venue-specific and unavailable pairs never silently use a different pair or daily data',async()=>{
  for(const kraken of [null,{error:['EGeneral:Busy'],result:{EURCHF:[row(0),row(1)]}},
                        response('USDCHF',[row(0),row(1)]),response('EURCHF',[row(0),row(24)])]){
    const {load,calls}=setup({kraken});
    await assert.rejects(load());
    assert.equal(calls.length,2);
    assert.ok(!calls.some(x=>x.url.host==='api.frankfurter.dev'));
  }
  const {load,calls}=setup();
  await assert.rejects(load('EURPLN=X'));
  assert.equal(calls.length,1);
  await assert.rejects(load('OANDA:EURCHF'));
  assert.equal(calls.length,1);
});

test('unavailable FX shows the selected interval, a one-click ECB path and a safe external Yahoo link',()=>{
  const {w}=setup();
  function element(){return {children:[],dataset:{},append(...x){this.children.push(...x)},remove(){this.removed=true},setAttribute(){}};}
  const p={sym:'EURCHF=X',cls:'forex',interval:'1h',el:{parentElement:element()}};
  const tf={dispatchEvent(ev){this.changed=ev.type;}};
  Object.assign(w,{navigator:{onLine:true},document:{createElement:element},Event,$:id=>{assert.equal(id,'#tfB');return tf;}});
  const app=source('app');
  const i=app.indexOf('  function externalChart(');
  runInNewContext(app.slice(i,app.indexOf('\n  }',i)+4),w);
  assert.equal(w.externalChart(p,'B'),true);
  const previous=p.fallback;
  assert.match(previous.children[0].textContent,/1H.*ECB/);
  p.interval='4h';w.externalChart(p,'B');
  assert.ok(previous.removed);
  const [note,buttons]=p.fallback.children;
  assert.match(note.textContent,/4H.*daily/);
  const [daily,link]=buttons.children;
  assert.equal(link.href,'https://finance.yahoo.com/quote/EURCHF%3DX/chart/');
  assert.match(link.rel,/noopener noreferrer/);
  daily.onclick();assert.equal(tf.changed,'change');assert.equal(tf.value,'1d');
});

test('a dense hourly stream mislabeled as 4H is rejected rather than sampled every fourth hour',async()=>{
  const relay={...yahoo,interval:'4h',bars:[0,1,2,3,4,5,6,7,8].map(bar)};
  const {load}=setup({relay,kraken:response('EURCHF',[row(0,240),row(1,240)])});
  const chart=await load('EURCHF=X','4h');
  assert.equal(chart.meta.source,'Kraken spot FX');
  assert.equal(chart.bars.length,2);
});
