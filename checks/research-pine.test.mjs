import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const scripts=new Map();const window={localStorage:{getItem:k=>scripts.get(k)},PINEIND:{registerLocal:(id,source)=>({id,source})}}; const context=vm.createContext({window,console});
const read=file=>fs.readFileSync(new URL('../dist/js/'+file,import.meta.url),'utf8');
vm.runInContext(read('research-pine.js'),context);
const pine=window.TradeItLocalPine,good='//@version=6\nindicator("Simple MA", overlay=true)\nplot(ta.sma(close, 20), title="MA")';
test('valid bounded source survives local reload and bundled Pine can parse it',()=>{
 assert.equal(pine.validate(good).name,'Simple MA');
 scripts.set('tradeit.pine.local.v1',JSON.stringify([{id:'local_0000000000000001',source:good},{id:'fake',source:good}]));
 assert.equal(pine.load().length,1);
 vm.runInContext(read('pine/pine-parser.js'),context);vm.runInContext(read('pine/pine-engine.js'),context);
 const program=window.PINEP.parse(pine.validate(good).source);
 const result=window.PINEE.run(program,Array.from({length:50},(_,x)=>({close:x+1,open:x+1,high:x+2,low:x,timestamp:1700000000000+x*86400000,volume:1000})),{});
 assert.equal(result.plots.length,1);assert.equal(result.plots[0].values.at(-1),40.5);
});
test('unsupported statements, duplicate output names and excessive work are rejected',()=>{
 for(const x of ['plot(ta.sma(close, 1000000))','strategy.entry("x", strategy.long)','plot(request.security("AAPL", "5", close))','plot(close, title="A")\nplot(close, title="a")','plot(ta.sma(close, -1))'])assert.throws(()=>pine.validate('indicator("Example", overlay=false)\n'+x));
 assert.throws(()=>pine.validate('x'.repeat(1801)),/at most/);
});
