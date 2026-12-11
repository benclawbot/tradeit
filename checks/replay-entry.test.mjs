// Run actual app bindings and button handlers, with a synthetic chart, DOM and clock.
// No external quotes, browser storage or network are read.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const js=name=>fs.readFileSync('dist/js/'+name+'.js','utf8');
class Element extends EventTarget {
  constructor(doc,tag){super();this.ownerDocument=doc;this.nodeName=tag;this.children=[];this.dataset={};this.style={};
    this.classList={add(){},remove(){}};this.value='';}
  get childElementCount(){return this.children.length;}
  getClientRects(){return [{}];}
  setAttribute(k,v){this[k]=v;}
  append(...nodes){for(const n of nodes){this.children.push(n);if(this.nodeName==='select'&&!this.value)this.value=n.value;}}
  replaceChildren(...nodes){this.children=[];this.append(...nodes);}
  showModal(){this.open=true;}
  close(){this.open=false;this.dispatchEvent(new Event('close'));}
  focus(){this.ownerDocument.activeElement=this;}
  remove(){}
  all(){return [this,...this.children.flatMap(c=>c.all())];}
  click(){this.dispatchEvent(new Event('click'));return this.onclick?.();}
}
test('replay → portfolio → chart → studies → exit retains position and restores current bars',async()=>{
 const document=new EventTarget(),nodes=new Map(),timers=new Map();let serial=0;
 const get=id=>{if(!nodes.has(id))nodes.set(id,new Element(document,id));return nodes.get(id);};
 Object.assign(document,{createElement:tag=>new Element(document,tag),body:get('body'),getElementById:get,querySelector:()=>null});
 const bars=Array.from({length:72},(_,i)=>({timestamp:Date.UTC(2026,0,1+i),open:i+1,high:i+3,low:i+1,close:i+2,volume:i+10}));
 let rows=bars,portfolioChart;
 const p={sym:'TEST',cls:'stock',currency:'USD',interval:'1d',nativeResearchKey:'TEST|1d',
  meta:{source:'Fixture',listing:{qualified:'NASDAQ:TEST'}},chart:{getDataList:()=>rows,applyNewData:value=>rows=value,getDom:()=>null}};
 const scope={document,Event,$:s=>get(s.slice(1)),state:{panes:{A:p}},TDRAW:{getFocus:()=>'A',serialize:()=>[]},
  paneIds:()=>['A'],setPriceContext(){},refreshPositionLine(){},refreshPositionLines(){},fitChartLayout(){},resizeVisibleCharts(){},
  TradeItChartFeed:{priceLine:()=>({})},TradeItPortfolio:{mount(_host,hooks){portfolioChart=hooks.chart();}},
  setInterval:fn=>(timers.set(++serial,fn),serial),clearInterval:id=>timers.delete(id)};
 scope.window=scope;vm.createContext(scope);
 for(const name of ['research-simulation','replay-transport','research-hub'])vm.runInContext(js(name),scope);
 const app=js('app');get('portfolio-view').hidden=true;
 vm.runInContext(app.slice(app.indexOf('  const focusedResearchId='),app.indexOf('  async function start()'))+'\nbindResearch({});',scope);
 const transport=get('chart-replay-transport'),press=t=>transport.all().find(n=>n.textContent===t).click();
 get('chart-replay').click();press('Start here');assert.equal(rows.length,36);
 press('Play');const queued=[...timers.values()][0];queued();assert.equal(rows.length,37);
 get('btn-portfolio').click();queued();assert.equal(timers.size,0);assert.equal(rows.length,37);
 assert.equal(portfolioChart.bars.length,37);assert.equal(portfolioChart.replaying,true);
 get('portfolio-close').click();press('Play');get('chart-study').click();assert.equal(timers.size,0);
 get('research-home').children.find(n=>n.dataset.tool==='TradeItSimulation').click();
 const pane=get('research-tool');
 await pane.all().find(n=>n.textContent==='Run backtest').click();
 assert(pane.all().some(n=>n.textContent==='TEST · 37 candles · revealed replay candles only'));
 get('research-close').click();press('Play');get('btn-data-settings').click();assert.equal(timers.size,0);
 press('Return to latest');assert.equal(rows.length,72);assert(transport.hidden);
});
