import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const w={console},src=fs.readFileSync(new URL('../dist/js/advanced-charts.js',import.meta.url),'utf8');vm.runInNewContext(src,w);const x=w.TradeItAdvancedCharts,to=v=>JSON.parse(JSON.stringify(v)),d=86400000,b=(t,c,h=c,l=c,v=10)=>({timestamp:t,open:l,close:c,high:h,low:l,volume:v});
test('index uses first common nonzero basis; skips missing sessions, does not forward-fill; raw ratio excludes 0',()=>{let a=[b(d,4),b(2*d,6),b(3*d,8)],r=[b(2*d+60,3),b(3*d+60,0)];assert.deepEqual(to(x.aligned(a,r)),[{t:2*d,a:100,b:100},{t:3*d,a:800/6,b:0}]);assert.deepEqual(to(x.aligned(a,r,'ratio')), [{t:2*d,a:2}]);assert.equal(x.aligned(a,r,'index','1h').length,0);assert.equal(x.aligned(a,r,'spread')[1].a,8)});
test('Heikin Ashi recursion and source candle preservation',()=>{let bars=[b(d,10,11,7),b(2*d,11,14,8)],result=x.ha(bars);assert.equal(result[0].open,8.5);assert.equal(result[0].close,8.75);assert.equal(result[1].open,8.625);assert.equal(bars[0].open,7)});
test('profile conserves volume including flat-priced bars; refuses missing reported volume',()=>{let p=x.profile([b(d,3,4,0,40),b(2*d,2,2,2,60)],8);assert.equal(p.bins.reduce((s,n)=>s+n,0),100);assert.equal(p.bins[p.peak],65);assert.ok(p.vaLow<=p.poc&&p.poc<=p.vaHigh);assert.equal(x.profile([b(d,2,4,1,0)]),null)});
test('risk/reward handles short and rejects stop on wrong side or zero risk',()=>{assert.equal(x.risk(100,90,120).ratio,2);assert.equal(x.risk(100,102,95).direction,'Short');for(const a of [[100,100,120],[100,102,110],[0,1,2]])assert.throws(()=>x.risk(...a))});
test('templates deep-copy both native panes, reject duplicate names and preserve symbols in study-only mode',()=>{let p={sym:'TEST',dtype:'area',cls:'etf',interval:'1d',scale:'normal',indicators:new Set(['VOL']),indParams:{VOL:{n:5}},indStyles:{}},state={view:'2',sameSym:false,auto:false,panes:{A:p,B:{...p,sym:'QQQ'}}},snap=x.capture(state);let raw;const s=x.shelf({getItem:()=>raw,setItem:(k,v)=>raw=v});s.save('Baseline',snap);assert.throws(()=>s.save('baseline',snap));p.sym='NEW';p.indParams.VOL.n=9;let restored=s.all()[0].layout;assert.equal(restored.panes[0].sym,'TEST');assert.equal(restored.panes[0].params.VOL.n,5);let mix=x.useStudies(x.capture(state),restored,0);assert.equal(mix.panes[0].sym,'NEW');assert.equal(mix.panes[0].params.VOL.n,5);s.remove('Baseline');assert.equal(s.all().length,0)});
class Element{
 constructor(tag){this.tagName=tag;this.children=[];this.attrs={};this.listeners={};this.value='';this.classList={add(){}}}
 append(...els){for(const e of els){this.children.push(e);if(this.tagName==='select'&&!this.value)this.value=e.value}}
 replaceChildren(...els){this.children=[];this.append(...els)}
 contains(el){return this===el||this.children.some(c=>c.contains(el))}
 setAttribute(k,v){this.attrs[k]=v}
 addEventListener(k,f){this.listeners[k]=f}
 all(){return [this,...this.children.flatMap(e=>e.all())]}
}
test('disclosed research UI: mobile actions render accessible chart, check volume disclosures, place and hide a real API drawing',async()=>{let overlays=[],writes=0,definition,focused={sym:'SPY',interval:'1d',chart:{getDataList:()=>bars,createOverlay(o){overlays.push({id:'ov',...o});return 'ov'},overrideOverlay(o){Object.assign(overlays.find(x=>x.id===o.id),o)}}},bars=[b(d,10,12,8),b(2*d,11,13,9)],root=new Element('main'),page={document:{createElement:t=>new Element(t),createElementNS:(_,t)=>new Element(t)},confirm:()=>true,TD:{state:{panes:{A:focused}},saveDrawingsNow:async()=>{writes++}},TDRAW:{getFocus:()=>'A',serialize:()=>overlays},klinecharts:{registerOverlay(d){definition=d}}};page.window=page;vm.runInNewContext(src,page);
page.TradeItAdvancedCharts.mount(root,{chart:()=>({symbol:'SPY',interval:'1d',bars}),candles:async()=>({bars})});assert.equal(root.children.filter(e=>e.tagName==='details').length,4);const button=t=>root.all().find(e=>e.tagName==='button'&&e.textContent===t);await button('Compare on one chart').onclick();assert.ok(root.all().some(e=>e.tagName==='svg'&&e.attrs.role==='img'&&e.attrs['aria-label'].includes('common base')));await button('Show volume by price').onclick();assert.ok(root.all().some(e=>e.textContent?.includes('Not bid/ask')));let fields=root.all().filter(e=>e.type==='number');fields.forEach((el,i)=>el.value=[100,95,115][i]);await button('Add risk / reward drawing').onclick();assert.equal(writes,1);assert.equal(overlays[0].name,'tradeitRiskReward');let figures=definition.createPointFigures({coordinates:[{x:1,y:5},{x:6,y:8},{x:6,y:1}],overlay:overlays[0]});assert.equal(figures.filter(o=>o.type==='rect').length,2);await button('Hide').onclick();assert.equal(overlays[0].visible,false);assert.equal(writes,2);assert.ok(root.all().some(e=>e.attrs['aria-label']==='Show Risk / reward'));
});
test('a later benchmark fixing cannot leak through the same bucket in replay, including existing pins',()=>{
 const a=[b(d,10),b(2*d,20),b(3*d,30)],benchmark=[b(d,4),b(2*d+60,5),b(3*d,6)];
 const view=a.slice(0,2);
 assert.equal(x.comparison(view,benchmark,'ratio','1d',false).length,2);
 assert.equal(x.comparison(view,benchmark,'ratio','1d',true).length,1);
 let def;w.klinecharts={registerIndicator:o=>def=o};
 const p={sym:'A',interval:'1d',chart:{createIndicator:()=>1}};
 x.pin(p,'A','1d',x.aligned(a,benchmark,'ratio'),'ratio','B',{through:3*d,bars:benchmark});
 assert.equal(def.calc(a)[1].a,4);assert.equal(def.calc(view)[1].a,undefined);assert.equal(def.calc(a)[1].a,4);
});
