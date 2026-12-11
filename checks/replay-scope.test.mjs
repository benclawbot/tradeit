import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const js=name=>fs.readFileSync(new URL('../dist/js/'+name+'.js',import.meta.url),'utf8');
const app=js('app'),bars=Array.from({length:72},(_,i)=>({timestamp:Date.UTC(2026,0,1+i),open:i+1,high:i+3,low:i+1,close:i+2,volume:i+10}));

test('the production research adapter keeps compare, HA, volume profile and export in sync with replay',()=>{
 let rows=bars;
 const p={sym:'TEST',cls:'stock',currency:'USD',interval:'1d',nativeResearchKey:'TEST|1d',
   meta:{source:'Local fixture',listing:{qualified:'NASDAQ:TEST'}},chart:{getDataList:()=>rows,applyNewData:v=>rows=v}};
 const window={TradeItChartFeed:{priceLine:()=>({})}},scope={window,state:{panes:{A:p}},TDRAW:{getFocus:()=>'A',serialize:()=>[]},
   paneIds:()=>['A'],setPriceContext(){},refreshPositionLine(){}};
 vm.createContext(scope);
 for(const name of ['research-tools','advanced-charts'])vm.runInContext(js(name),scope);
 vm.runInContext(app.slice(app.indexOf('  const focusedResearchId='),app.indexOf('  function bindResearch('))+'\nthis.read=researchChart;',scope);
 const {TradeItResearchTools:tools,TradeItAdvancedCharts:charts}=window;
 assert.equal(scope.read().bars.length,72);
 for(const count of [36,37]){
  scope.researchReplay(bars.slice(0,count));const c=scope.read();
  assert.equal(c.replaying,true);assert.equal(c.listing.qualified,'NASDAQ:TEST');
  assert.equal(c.bars.length,count);assert.equal(charts.ha(c.bars).length,count);
  assert.equal(charts.profile(c.bars).count,count);
  assert.equal(charts.comparison(c.bars,bars,'index',c.interval,c.replaying).length,count);
  const csv=tools.csv(c);assert.equal(csv.trim().split('\r\n').length,count+1);assert(!csv.includes(new Date(bars[count].timestamp).toISOString()));
  c.bars[0].close=1000;assert.equal(scope.read().bars[0].close,2,'consumers get independent snapshots');
 }
 scope.researchReplay(null);assert.equal(scope.read().bars.length,72);assert.equal(scope.read().replaying,false);
});
test('keyless alert history never reads the optional credential or contacts Alpha Vantage',async()=>{
 const targets=[],vault={ready:()=>assert.fail('vault readiness'),get:()=>assert.fail('optional key read')};
 const window={TradeItKeyVault:{open:()=>vault}},ctx={window,AbortController,setTimeout,clearTimeout,
  fetch:async url=>{targets.push(String(url));throw Error('primary unavailable');}};
 vm.runInNewContext(js('data'),ctx);
 await assert.rejects(window.TD.loadCandles('IBM','stock','1d',{keylessOnly:true}),/primary unavailable/);
 assert.deepEqual(targets,['/q/IBM?interval=1d']);
});
