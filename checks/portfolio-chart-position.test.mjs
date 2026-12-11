import test from 'node:test';
import assert from 'node:assert/strict';
await import('../dist/js/portfolio.js');
await import('../dist/js/portfolio-market.js');
await import('../dist/js/portfolio-chart-position.js');
const C=globalThis.TradeItPortfolioChartPosition,P=globalThis.TradeItPortfolio;
const e=(id,symbol,amount,qty,currency='USD')=>({id,symbol,kind:'buy',date:'2025-01-02',amount,qty,quoteCurrency:currency,fxRate:.9});
test('listing identity is provider-confirmed; never join unsupported venues',()=>{
 const input={source:'yahoo',symbol:'GOOGL',meta:{symbol:'GOOGL',exchangeName:'NMS'}};
 assert.deepEqual(C.identity(input),{plain:'GOOGL',qualified:'NASDAQ:GOOGL'});
 assert.equal(C.identity({...input,meta:{...input.meta,symbol:'GOOG'}}),null);
 assert.equal(C.identity({...input,source:'unknown'}),null);
 assert.equal(C.candidate('SIX:NESN'),'NESN.SW');
 assert.equal(C.candidate('NASDAQ:GOOGL'),'GOOGL');
 assert.equal(C.candidate('UNKNOWN:GOOGL'),null);
});
test('merges only verified aliases, counts no wrong listing and does not show on a widget',()=>{
 const b={...P.empty(),entries:[e('a','GOOGL',100,2),e('b','NASDAQ:GOOGL',160,1),e('c','NYSE:GOOGL',500,4)]};
 const p={symbol:'GOOGL',cls:'stock',meta:{currency:'USD',listing:{plain:'GOOGL',qualified:'NASDAQ:GOOGL'}}};
 assert.deepEqual(C.line(P,b,p),{symbol:'GOOGL',qty:3,average:120,currency:'USD'});
 assert.equal(C.line(P,b,{...p,fallback:true}),null);
 assert.equal(C.line(P,b,{...p,replay:true}),null);
 assert.equal(C.line(P,b,{...p,meta:{currency:'EUR'}}),null);
 assert.equal(C.line(P,b,{...p,meta:{currency:'USD'}}).average,100);
});
test('charts quoted in pence use axis units without relabeling the cost',()=>{
 const b={...P.empty(),entries:[e('a','DEF.L',2.1,2,'GBP')]};
 assert.ok(Math.abs(C.line(P,b,{symbol:'DEF.L',cls:'stock',meta:{currency:'GBp'}}).average-210)<1e-9);
 assert.equal(C.line(P,{...b,entries:[]},{symbol:'DEF.L',cls:'stock',meta:{currency:'GBp'}}),null);
});
