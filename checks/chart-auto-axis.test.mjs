import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const code=fs.readFileSync(new URL('../dist/js/chart-auto-axis.js',import.meta.url),'utf8'),env={window:{}};vm.runInNewContext(code,env);
const {fit,install}=env.window.TradeItChartAutoAxis;
function rig(){const handlers=new Map(),draw=[],panes=[],root={addEventListener(k,f){handlers.set(k,f)},removeEventListener(k){handlers.delete(k)}};
 const add=id=>{const node={contains:t=>t===node,getBoundingClientRect:()=>({left:90,right:100,top:0,bottom:150})},axis={enabled:false,builds:0,setAutoCalcTickFlag(v){this.enabled=v},buildTicks(force){assert(this.enabled&&force);this.builds++}};
 panes.push({getId:()=>id,getYAxisWidget:()=>({getContainer:()=>node}),getAxisComponent:()=>axis,node,axis});return panes.at(-1)};
 const timeNode={contains:t=>t===timeNode,getBoundingClientRect:()=>({left:0,right:110,top:150,bottom:180}),addEventListener(k,f){this[k]=f},removeEventListener(k){delete this[k]}};
 const price=add('candle_pane'),chart={getDataList:()=>[{}],getContainer:()=>root,getXAxisPane:()=>({getMainWidget:()=>({getContainer:()=>timeNode})}),getAllDrawPanes:()=>panes,getDrawPaneById:id=>panes.find(p=>p.getId()===id),updatePane:(n,id)=>draw.push([n,id]),adjustPaneViewport(){assert.fail('must not remeasure horizontal viewport')}};
 const e=(k,override={})=>handlers.get(k)?.({pointerId:1,button:0,isPrimary:true,pointerType:'touch',clientX:95,clientY:60,target:price.node,timeStamp:k==='pointerdown'?10:120,...override});return {e,chart,add,draw,price,timeNode};}
const a=rig(),b=rig();const off=install(a.chart);assert.equal(install(a.chart),off);install(b.chart);
a.e('pointerdown');a.e('pointerup');assert.deepEqual(a.draw,[[4,'candle_pane']]);assert.equal(b.draw.length,0);const onTime={target:b.timeNode,clientX:20,clientY:160};b.e('pointerdown',onTime);b.e('pointerup',onTime);b.timeNode.keydown({key:'Enter',preventDefault(){}});assert.deepEqual(b.draw,[[4,'candle_pane'],[4,'candle_pane']]);
const ind=a.add('rsi');a.e('pointerdown',{target:ind.node});a.e('pointerup',{target:ind.node});assert.equal(ind.axis.builds,1);
for(const path of [[['pointermove',{clientY:120}],['pointermove',{}]],[['pointercancel',{}]],[['pointerdown',{pointerId:2,isPrimary:false}]],[['pointerleave',{}]]]){a.e('pointerdown');for(const [k,o]of path)a.e(k,o);a.e('pointerup');}
a.e('pointerdown');a.e('pointerup',{timeStamp:900});a.e('pointerdown',{button:2});a.e('pointerup');a.e('pointerdown',{target:{}});a.e('pointerup');assert.equal(a.draw.length,2);off();a.e('pointerdown');a.e('pointerup');assert.equal(a.draw.length,2);
assert(!fit({...a.chart,getDataList:()=>[]},'candle_pane'));assert(!fit(a.chart,'x_axis_pane'));assert(!fit(a.chart,'missing'));
const vendor=fs.readFileSync(new URL('../dist/js/vendor/klinecharts.min.js',import.meta.url),'utf8');
assert.match(vendor,/buildTicks=function\(t\)\{if\(this\._autoCalcTickFlag&&\(this\._range=this\.calcRange\(\)\)/);
assert.match(vendor,/prototype\.updatePane=function\(t,e\).*?getDrawPaneById\(e\).*?\.update\(t\)/);
console.log('Native vertical autoscale method/renderer contract, tap/drag/cancel/hold, two chart isolation and added indicator panes verified.');
