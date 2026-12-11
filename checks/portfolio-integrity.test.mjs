import test from 'node:test';
import assert from 'node:assert/strict';
import '../dist/js/portfolio-market.js';
import '../dist/js/portfolio.js';
import '../dist/js/portfolio-chart-position.js';
const P=globalThis.TradeItPortfolio,C=globalThis.TradeItPortfolioChartPosition;
const book=entries=>({version:1,base:'USD',entries});
const day='2024-01-05';
const entry=(id,kind,qty,amount,extra={})=>({id,kind,qty,amount,date:day,symbol:'AAPL',...extra});
const listing={plain:'AAPL',qualified:'NASDAQ:AAPL'};
const pane={symbol:'AAPL',cls:'stock',meta:{currency:'USD',listing}};
const deposit={id:'cash',date:day,kind:'deposit',amount:1000};
test('decimal conservation: close a fractional balance exactly; do not erase real dust',()=>{
 const b=book([entry('a','buy',.1,100),entry('b','buy',.2,100)]);
 assert.equal(P.available(b,'AAPL',day),.3);
 b.entries.push(entry('c','sell',.3,100));
 assert.equal(P.available(b,'AAPL',day),0);
 assert.equal(P.calculate(b).holdings.length,0);
 assert.equal(P.calculate(b).stale,false);
 assert.equal(C.line(P,b,pane),null);
 b.entries.push(entry('d','buy',1e-12,5));
 assert.equal(P.calculate(b).holdings[0].qty,1e-12);
 assert.equal(C.line(P,b,pane).qty,1e-12);
 b.entries.push(entry('e','sell',1.01e-12,5));
 assert.throws(()=>P.calculate(b),/Sale exceeds/);
});
test('a positive, very small remainder survives a near-complete sale and a reload',()=>{
 const b=book([entry('a','buy',1,100),entry('b','sell',.9999999999999999,50)]);
 const a=P.decode(JSON.stringify(b));assert.equal(P.available(a,'AAPL',day),1e-16);
 assert.equal(P.calculate(a).holdings[0].qty,1e-16);
 assert.equal(C.line(P,a,pane).average,100);
});
test('a restored same-day purchase goes before the sale; a contradicting order is refused',()=>{
 const b=book([deposit,entry('a','buy',10,10),entry('b','buy',10,20),entry('c','sell',10,25)]);
 const local=book(b.entries.filter(e=>e.id!=='b'));
 const plan=P.importPreview(local,P.backup(b));
 assert.deepEqual(plan.next,b);assert.equal(plan.added,1);assert.equal(plan.duplicates,3);
 assert.deepEqual(plan.ambiguousDates,[]);
 assert.equal(plan.after.equity,1200);assert.equal(plan.after.realized,100);assert.equal(plan.after.holdings[0].average,15);
 const wrong=book([deposit,b.entries[2],b.entries[1],b.entries[3]]);
 assert.throws(()=>P.importPreview(wrong,P.backup(b)),/order/);
 const both=P.importPreview(book([...local.entries,{...deposit,id:'other'}]),P.backup(b));
 assert.deepEqual(both.ambiguousDates,[day]);
});
test('a large v1 export is compact and import accepts its own file and the previous pretty format',()=>{
 const b=book(Array.from({length:21000},(_,i)=>entry('buy-record-2024-01-05-'+i,'buy',.2,110,{quoteCurrency:'CHF',fxRate:1.12,fxDate:day,fxSource:'ECB via Frankfurter',fee:1.23,symbol:'SIX:NESN',listing:'SIX:NESN'})));
 const compact=P.backup(b),legacy=JSON.stringify(JSON.parse(compact),null,2);
 assert.ok(Buffer.byteLength(legacy)>6*1024*1024);assert.ok(Buffer.byteLength(compact)<Buffer.byteLength(legacy));
 const plan=P.importPreview(book([]),compact);assert.deepEqual(plan.next,b);assert.equal(plan.after.holdings[0].qty,4200);
 assert.equal(P.importPreview(book([]),legacy).added,21000);
 assert.throws(()=>P.importPreview(book([]),' '.repeat(16*1024*1024+1)),/16 MiB/);
});
test('provider-confirmed aliases share chronology, basis, available units, and the line; a different venue never joins',()=>{
 const b=book([entry('a','buy',2,100),entry('b','buy',1,160,{symbol:'NASDAQ:AAPL',listing:'NASDAQ:AAPL'}),entry('c','sell',1,135,{symbol:'NASDAQ:AAPL'}),entry('d','buy',2,99,{symbol:'NYSE:AAPL'})]);
 const v=P.calculate(b);assert.equal(v.holdings.length,2);
 assert.equal(v.holdings[0].average,120);assert.equal(v.realized,15);
 assert.equal(P.available(b,'NASDAQ:AAPL',day),2);assert.equal(P.available(b,'NYSE:AAPL',day),2);
 assert.equal(C.line(P,b,pane).average,120);assert.equal(C.line(P,b,pane).qty,2);
 assert.deepEqual(P.importPreview(book([]),P.backup(b)).next,b);
 const legacy=book([entry('a','buy',2,100),entry('b','buy',1,160,{symbol:'NASDAQ:AAPL'})]);
 assert.equal(P.calculate(legacy).holdings.length,2);
 assert.equal(P.calculate(legacy,day,listing).holdings.length,1);
 assert.equal(P.available(legacy,'AAPL',day,undefined,listing),3);
 assert.throws(()=>P.backup(book([entry('a','buy',1,10,{listing:'NASDAQ:MSFT'})])),/listing/);
});
test('only completed daily closes during ownership are imported; no phantom pre- or post-holding history',()=>{
 const b=book([entry('buy','buy',1,100,{symbol:'NASDAQ:AAPL'}),entry('sell','sell',1,101,{date:'2024-01-08',symbol:'NASDAQ:AAPL'})]);
 const bars=Array.from({length:10},(_,i)=>({timestamp:Date.UTC(2024,0,i+1),close:100+i}));
 const c={symbol:'AAPL',listing,currency:'USD',interval:'1d',bars};
 const m=P.chartMarks(b,c,'NASDAQ:AAPL');assert.deepEqual(m.map(x=>x.date),['2024-01-05','2024-01-06','2024-01-07']);
 assert.equal(P.chartMarks(b,{...c,interval:'1wk'}).length,0);
 assert.equal(P.chartMarks(b,{...c,currency:'CHF'}).length,0);
 assert.equal(P.chartMarks(b,{...c,listing:null}).length,0);
 assert.equal(P.chartMarks(b,{...c,bars:bars.slice(0,5),replaying:true}).length,1);
 assert.equal(P.chartMarks(b,c,'','2024-01-06').length,1);
 b.entries.push(...m.map((x,i)=>({...x,id:'m'+i})));
 assert.equal(P.chartMarks(b,c).length,0);
 b.entries.push({...m[0],date:'2024-01-02',id:'early'},{...m[0],date:'2024-01-10',id:'late'});
 assert.deepEqual(P.calculate(b).curve.map(x=>x.date),['2024-01-05','2024-01-06','2024-01-07','2024-01-08']);
});
test('mark freshness follows the observation not entry date, surviving backup transfer',()=>{
 const mark={id:'m',kind:'mark',date:'2024-01-16',symbol:'AAPL',amount:150,quoteDate:day,quoteSource:'Delayed quote'};
 const b=book([entry('buy','buy',1,100),mark]);
 for(const quoteDate of [day,null]){
  mark.quoteDate=quoteDate;const v=P.calculate(P.importPreview(book([]),P.backup(b)).next,'2024-01-16');
  assert.equal(v.stale,true);assert.equal(v.holdings[0].markDate,quoteDate);assert.equal(v.holdings[0].source,mark.quoteSource);
 }
 mark.quoteDate='2024-01-17';assert.throws(()=>P.backup(b),/observation/);
});
test('quote identity validates both provider ticker and venue rather than trusting the requested name',async()=>{
 const src={ok:true,ticker:'AAPL',tv:'NASDAQ:AAPL',exchange:'NASDAQ',price:120,currency:'USD',source:'Fixture'};
 const api=data=>globalThis.TradeItPortfolioMarket.create({TradeItBrowserMarket:{info:async()=>({...src,...data})}});
 assert.deepEqual((await api({}).quote('AAPL')).listing,listing);
 for(const wrong of [{ticker:'GOOGL'},{tv:'NYSE:MSFT'},{exchange:'NYSE'}])await assert.rejects(api(wrong).quote('AAPL'),/No price/);
});
test('viewing a different venue cannot unbind an already settled alias sale or add marks for the wrong instrument',()=>{
 const b=book([entry('a','buy',1,100),entry('b','buy',1,125,{symbol:'NASDAQ:AAPL'}),
  entry('c','sell',2,150,{symbol:'NASDAQ:AAPL',listing:'NASDAQ:AAPL',date:'2024-01-07'})]);
 const other={plain:'AAPL',qualified:'NYSE:AAPL'};
 assert.deepEqual(P.calculate(b,undefined,other),P.calculate(b));
 assert.equal(P.nativePosition(b,'AAPL','USD',day,other),null);
 assert.equal(P.nativePosition(b,'NASDAQ:AAPL','USD',day,other).qty,2);
 assert.deepEqual(P.chartMarks(b,{listing:other,symbol:'AAPL',currency:'USD',interval:'1d',bars:[{timestamp:Date.UTC(2024,0,6),close:190}]}),[]);
});
