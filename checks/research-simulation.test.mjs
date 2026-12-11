import test from 'node:test';import assert from 'node:assert/strict';
await import('../dist/js/research-simulation.js');const S=globalThis.TradeItSimulation;
const bars=Array.from({length:50},(_,i)=>({timestamp:100+i,open:20+i,high:22+i,low:19+i,close:21+i,volume:10}));
test('replay immutable prefix, deduplicates input, ignores malformed candles, stops on last',()=>{const r=S.createReplay([bars[1],{},bars[0],bars[1]],1);assert.deepEqual(r.visible(),[bars[0]]);r.visible()[0].close=0;assert.equal(r.visible()[0].close,21);assert(r.step());assert(!r.step());assert.equal(r.total,2)});
test('next-open fills, fee, no future-dependent historical trades',()=>{const r=S.backtest(bars,'sma',10);assert.equal(r.fills.length,1);assert.equal(r.fills[0].price,bars[20].open);assert.equal(r.fills[0].signalAt,bars[19].timestamp);assert.deepEqual(S.backtest(bars.slice(0,21),'sma',10).fills,r.fills);assert(r.fees>0);assert.equal(r.equity,r.fills[0].qty*bars.at(-1).close);assert.throws(()=>S.backtest(bars,'sma',-10));assert.throws(()=>S.backtest(bars.slice(0,4),'sma',0))});
test('channel excludes signal candle, executes a bar later, and strategy exits below trailing lows',()=>{const b=bars.map((v,i)=>({...v,close:v.high}));b[42]={...b[42],open:15,high:17,low:12,close:13};const r=S.backtest(b,'breakout',0);assert.equal(r.fills[0].timestamp,b[21].timestamp);assert.equal(r.fills[1].side,'sell');assert.equal(r.fills[1].timestamp,b[43].timestamp);assert(r.maxDrawdownPct>0);assert.equal(r.fees,0)});
test('tester renders revealed chart prefix, full metrics and fills without storage or chart mutations',async()=>{
 class E{constructor(tag){this.tag=tag;this.children=[];this.value='';this.attrs={};this.style={}}setAttribute(k,v){this.attrs[k]=v}append(...nodes){this.children.push(...nodes);if(this.tag==='select'&&nodes.length&&!this.value)this.value=nodes[0].value}replaceChildren(...nodes){this.children=nodes}remove(){}getContext(){return null}all(){return [this,...this.children.flatMap(e=>e.all())]}};
 globalThis.document={createElement:t=>new E(t)};
 const host=new E('main'),ui=S.mount(host,{simulationChart:()=>({symbol:'TEST',replaying:true,bars:bars.slice(0,22)}),chart:()=>assert.fail('must prefer visible replay candles')});
 assert.deepEqual(Object.keys(S).sort(),['backtest','createReplay','mount']);
 const run=host.all().find(n=>n.textContent==='Run backtest');await run.onclick();
 for(const text of ['Strategy report','TEST · 22 candles · revealed replay candles only','Max drawdown','Trades (1)'])assert(host.all().some(n=>n.textContent===text));
 ui.refresh();ui.dispose();
});
