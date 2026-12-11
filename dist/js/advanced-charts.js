// Research tools for the native, free OHLCV feed. No private or paid source.
(function(root){
'use strict';
const finite=Number.isFinite,key='tradeit.named-chart-layouts.v1',clone=x=>JSON.parse(JSON.stringify(x)),assert=(v,m)=>{if(!v)throw Error(m)},fmt=x=>Number(x).toLocaleString(undefined,{maximumFractionDigits:5}),svgNS='http://www.w3.org/2000/svg';
const allBars=a=>[...new Map((a||[]).filter(b=>b&&finite(b.timestamp)&&finite(b.close)).map(b=>[b.timestamp,b])).values()].sort((a,b)=>a.timestamp-b.timestamp);
// Some providers timestamp a weekly bar on Monday, others at the final
// session or fixing. Compare only common UTC periods, never forward-fill.
function periodKey(t,tf){
  const day=Math.floor(t/86400000);
  if(tf==='1d')return day;
  if(tf==='1w'||tf==='1wk')return Math.floor((day+3)/7);
  if(tf==='1mo'||tf==='1M'){const d=new Date(t);return d.getUTCFullYear()*12+d.getUTCMonth();}
  return t;
}
function aligned(primary,secondary,mode='index',tf='1d'){const a=allBars(primary),b=allBars(secondary);let stamp=t=>periodKey(t,tf),other=new Map(b.map(x=>[stamp(x.timestamp),x.close])),out=[],base=null;
for(let v of a){let n=other.get(stamp(v.timestamp));if(!finite(n))continue;if(mode==='index'){if(!base){if(v.close===0||n===0)continue;base=[v.close,n]}out.push({t:v.timestamp,a:100*v.close/base[0],b:100*n/base[1]})}else if(mode==='ratio'){if(n!==0)out.push({t:v.timestamp,a:v.close/n})}else if(mode==='spread')out.push({t:v.timestamp,a:v.close-n});else throw Error('Unknown comparison')};return out.filter(o=>finite(o.a)&&(!('b'in o)||finite(o.b)))}
function ha(src){let p=null;return allBars(src).filter(b=>[b.open,b.high,b.low].every(finite)&&b.high>=b.low).map(b=>{let close=(b.open+b.high+b.low+b.close)/4,open=p?(p.open+p.close)/2:(b.open+b.close)/2;p={...b,open,close,high:Math.max(b.high,open,close),low:Math.min(b.low,open,close)};return p})}
function profile(src,n=24){n=Math.max(6,Math.min(80,Math.floor(n)||24));const a=allBars(src).filter(b=>[b.high,b.low,b.volume].every(finite)&&b.volume>0&&b.high>=b.low);if(!a.length)return null;let lo=Math.min(...a.map(b=>b.low)),hi=Math.max(...a.map(b=>b.high)),step=(hi-lo)/n||Math.max(.000001,Math.abs(lo)*.000001);if(hi===lo)hi=lo+step*n;let bins=Array(n).fill(0),total=0;
for(const b of a){let f=Math.max(0,Math.min(n-1,Math.floor((b.low-lo)/step))),l=Math.max(0,Math.min(n-1,Math.floor((b.high-lo)/step)));if(f===l)bins[f]+=b.volume;else for(let i=f;i<=l;i++){let overlap=Math.max(0,Math.min(b.high,lo+(i+1)*step)-Math.max(b.low,lo+i*step));bins[i]+=b.volume*overlap/(b.high-b.low)}total+=b.volume}
let peak=bins.indexOf(Math.max(...bins)),left=peak,right=peak,sum=bins[peak];while(sum<.7*total&&(left>0||right<n-1)){if(left>0&&(right===n-1||bins[left-1]>=bins[right+1]))sum+=bins[--left];else sum+=bins[++right]}return {bins,total,lo,hi,step,peak,poc:lo+(peak+.5)*step,vaLow:lo+left*step,vaHigh:lo+(right+1)*step,count:a.length}}
function risk(entry,stop,target){assert([entry,stop,target].every(finite)&&[entry,stop,target].every(x=>x>0),'Enter three positive prices.');assert((entry-stop)*(target-entry)>0,'The stop and target must be on opposite sides of entry.');return {direction:target>entry?'Long':'Short',ratio:Math.abs((target-entry)/(entry-stop))}}
function capture(state){assert(state?.panes?.A&&state?.panes?.B,'Chart workspace is not ready.');return clone({view:state.view,auto:!!state.auto,sameSym:!!state.sameSym,panes:['A','B'].map(id=>{let p=state.panes[id];return {sym:p.sym,cls:p.cls,interval:p.interval,scale:p.scale,dtype:p.dtype,indicators:Array.from(p.indicators||[]),params:p.indParams||{},styles:p.indStyles||{}}})})}
function shelf(store){let read=()=>{let raw=store.getItem(key);if(!raw)return [];let a=JSON.parse(raw);assert(Array.isArray(a),'Invalid local layout store.');return a};return {all:read,save(name,layout){name=String(name||'').trim();assert(name&&name.length<=48,'Name this layout (1–48 characters).');let a=read();assert(a.length<30,'Limit: 30 named layouts.');assert(!a.some(o=>o.name.toLowerCase()===name.toLowerCase()),'This name is already in use.');a.push({name,layout:clone(layout)});store.setItem(key,JSON.stringify(a))},remove(name){store.setItem(key,JSON.stringify(read().filter(o=>o.name!==name)))}}}
function register(){if(!root.klinecharts||register.done)return;root.klinecharts.registerOverlay({name:'tradeitRiskReward',totalStep:4,needDefaultPointFigure:true,needDefaultXAxisFigure:false,needDefaultYAxisFigure:false,createPointFigures:({coordinates:c,overlay})=>{if(c.length<3)return [];const p=overlay.points;let r;try{r=risk(p[0].value,p[1].value,p[2].value)}catch{return []};let x=Math.min(c[0].x,c[2].x),w=Math.max(6,Math.abs(c[2].x-c[0].x)),out=[];
for(const [i,color]of [[1,'#b44857'],[2,'#268974']]){out.push({type:'rect',attrs:{x,y:Math.min(c[0].y,c[i].y),width:w,height:Math.max(1,Math.abs(c[0].y-c[i].y))},styles:{style:'stroke_fill',color:color+'44',borderColor:color,borderSize:1}},{type:'line',attrs:{coordinates:[{x,y:c[i].y},{x:x+w,y:c[i].y}]},styles:{color,size:1}})}
out.push({type:'text',attrs:{x:x+4,y:c[0].y-2,text:r.direction+' · '+r.ratio.toFixed(2)+'R',baseline:'bottom'},styles:{color:'#fff',backgroundColor:'#18212b',paddingLeft:3,paddingRight:3}});return out}});register.done=true}
// Each focused chart can carry one comparison in an aligned native indicator
// pane. Its y-axis is independent from asset price. Never replay old results
// against a different symbol or interval when the user changes the chart.
const pins=new WeakMap();let serial=0;
function unpin(p){let prev=pins.get(p.chart);if(!prev)return false;p.chart.removeIndicator(prev.pane,prev.name);pins.delete(p.chart);return true}
// A benchmark can publish later in the same daily/weekly/monthly bucket.
// During replay, never borrow that value from beyond the revealed timestamp.
function comparison(primary,secondary,mode,tf,replaying){
 const through=primary.at(-1)?.timestamp;
 const allowed=replaying?(secondary||[]).filter(b=>b?.timestamp<=through):secondary;
 return aligned(primary,allowed,mode,tf);
}
function pin(p,sym,interval,rows,mode,bench,snapshot){
 const map=new Map(rows.map(o=>[o.t,o])),name=pins.get(p.chart)?.name||'TRADEIT_PAIR_'+(++serial);
 const figures=mode==='index'?[{key:'a',title:sym+' ',type:'line'},{key:'b',title:bench+' ',type:'line'}]:[{key:'a',title:mode==='ratio'?'Ratio ':'Spread ',type:'line'}];
 unpin(p);
 root.klinecharts.registerIndicator({name,shortName:sym+' / '+bench+' · '+mode,precision:4,figures,calc:bars=>{
   if(p.sym!==sym||p.interval!==interval)return bars.map(()=>({}));
   // Re-slice a comparison that was pinned before replay began.
   const clipped=snapshot&&bars.at(-1)?.timestamp<snapshot.through;
   const index=clipped?new Map(comparison(bars,snapshot.bars,mode,interval,true).map(o=>[o.t,o])):map;
   return bars.map(b=>index.get(b.timestamp)||{});
 }});
 let slot=p.chart.createIndicator(name,true);assert(slot,'Unable to pin this comparison.');p.chart.setPaneOptions?.({id:slot,height:125});pins.set(p.chart,{name,pane:slot})
}
function useStudies(layout,source,index){assert(source?.panes?.[index]&&layout?.panes?.[index],'Saved pane is unavailable.');let out=clone(layout);for(let k of ['indicators','params','styles'])out.panes[index][k]=clone(source.panes[index][k]|| (k==='indicators'?[]:{}));return out}
function pane(){let id=root.TDRAW?.getFocus?.()||'A',p=root.TD?.state?.panes?.[id];assert(p?.chart&&!p.fallback&&!p.issue&&!p.loading,'A native chart is needed; this feed has no native bars.');return {id,p}}
function elt(tag,text){let e=document.createElement(tag);if(text!=null)e.textContent=text;return e}
function plot(out,kind,data,labels){out.replaceChildren();let svg=document.createElementNS(svgNS,'svg');svg.setAttribute('viewBox','0 0 600 230');svg.setAttribute('width','100%');svg.setAttribute('role','img');svg.setAttribute('aria-label',labels);out.append(svg);
function shape(tag,attrs,txt){let el=document.createElementNS(svgNS,tag);for(let[k,v]of Object.entries(attrs))el.setAttribute(k,String(v));if(txt)el.textContent=txt;svg.append(el)}
let left=64,right=585,top=14,bottom=195;if(kind==='profile'){const {bins,peak,step,lo}=data,max=Math.max(...bins),dh=(bottom-top)/bins.length;bins.forEach((v,i)=>{let y=bottom-(i+1)*dh;shape('rect',{x:left,y,width:v/max*(right-left),height:Math.max(1,dh-1),fill:i===peak?'#e6a445':'#5596bd'});if(i%5===0)shape('text',{x:left-4,y:y+5,'text-anchor':'end','font-size':12,fill:'currentColor'},fmt(lo+i*step))});return}
const vals=kind==='ha'?data.flatMap(o=>[o.high,o.low]):data.flatMap(o=>finite(o.b)?[o.a,o.b]:[o.a]);if(!vals.length)return;let lo=Math.min(...vals),hi=Math.max(...vals),d=hi-lo||Math.abs(hi)*.005||1;lo-=d*.06;hi+=d*.06;let Y=v=>bottom-(v-lo)/(hi-lo)*(bottom-top),X=i=>left+(right-left)*(data.length===1?.5:i/(data.length-1));for(let i=0;i<4;i++){let val=lo+i*(hi-lo)/3,y=Y(val);shape('line',{x1:left,x2:right,y1:y,y2:y,stroke:'#637388','stroke-opacity':.35});shape('text',{x:left-4,y:y+4,'text-anchor':'end','font-size':12,fill:'currentColor'},fmt(val))}
if(kind==='ha'){data.forEach((b,i)=>{let color=b.close>=b.open?'#49bda1':'#ec7c83',w=Math.min(9,(right-left)/data.length*.7);shape('line',{x1:X(i),x2:X(i),y1:Y(b.high),y2:Y(b.low),stroke:color});shape('rect',{x:X(i)-w/2,y:Math.min(Y(b.open),Y(b.close)),width:w,height:Math.max(1,Math.abs(Y(b.open)-Y(b.close))),fill:color})})}else for(let field of ['a','b']){if(!finite(data[0][field]))continue;shape('polyline',{points:data.map((p,i)=>X(i)+','+Y(p[field])).join(' '),fill:'none',stroke:field==='a'?'#47bfac':'#edab53','stroke-width':2.5})}
for(let i of [0,data.length-1])shape('text',{x:X(i),y:218,'text-anchor':i?'end':'start','font-size':12,fill:'currentColor'},new Date(data[i].timestamp??data[i].t).toISOString().slice(0,10))}
function mount(host,h){register();host.replaceChildren();let live=elt('p');live.setAttribute('role','status');let alive=()=>host.contains(live);const say=t=>{if(alive())live.textContent=t};function section(title){let box=elt('details'),s=elt('summary',title);box.append(s);host.append(box);return box}
function btn(group,label,fn){let b=elt('button',label);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){say(e.message||'Action unavailable.')}finally{b.disabled=false}};group.append(b);return b}
function input(group,text,start='',type='text'){let l=elt('label',text+' '),e=elt('input');e.type=type;e.value=start;if(type==='number'){e.step='any';e.inputMode='decimal'}l.append(e);group.append(l);return e}
function select(group,label,opts){let l=elt('label',label+' '),e=elt('select');for(let [v,t]of opts){let o=elt('option',t);o.value=v;e.append(o)}l.append(e);group.append(l);return e}
host.classList?.add('tradeit-adv');const chart=()=>{let s=h.chart();assert(s?.symbol&&s.bars?.length,'No usable native history for this selection.');return s};
if(h.chart()?.replaying)host.append(elt('p','Replay paused. Studies only use candles revealed so far.'));
let plotted=null;let box=section('Compare & chart spreads'),sym=input(box,'Benchmark symbol','SPY'),market=select(box,'Benchmark market',[['etf','Stock / ETF'],['crypto','Crypto'],['forex','Forex']]),mode=select(box,'Display',[['index','Both closes indexed to 100'],['ratio','Primary ÷ benchmark'],['spread','Primary − benchmark']]),cmp=elt('div'),legend=elt('p');box.append(legend,cmp);box.append(elt('small','Aligned observations only; no fills. Raw spreads and ratios do not convert currencies. Green = primary, amber = benchmark.'));
function clearPlot(){plotted=null;legend.textContent='';cmp.replaceChildren();say('');}
sym.oninput=mode.onchange=market.onchange=clearPlot;
btn(box,'Compare on one chart',async()=>{
 const s=chart(),symbol=sym.value.trim().toUpperCase(),kind=mode.value,cls=market.value;
 clearPlot();
 assert(/^[A-Z0-9^][A-Z0-9^.!:=/_-]{0,79}$/.test(symbol),'Enter a valid benchmark symbol.');
 const r=await h.candles(symbol,cls,s.interval);if(!alive())return;
 const now=chart(),through=s.bars.at(-1).timestamp;
 assert(now.paneId===s.paneId&&now.symbol===s.symbol&&now.interval===s.interval&&now.replaying===s.replaying&&now.bars.at(-1).timestamp===through
    &&kind===mode.value&&cls===market.value&&symbol===sym.value.trim().toUpperCase(),'Chart or selection changed; compare again.');
 const pts=comparison(s.bars,r?.bars,kind,s.interval,s.replaying);
 assert(pts.length>=2,'Fewer than two common observations. Use a matching timeframe or another freely available symbol.');
 plotted={symbol:s.symbol,interval:s.interval,rows:pts,mode:kind,bench:symbol,snapshot:{through,bars:r.bars}};
 legend.textContent=s.symbol+' / '+symbol+' · '+pts.length+' aligned bars · '+(kind==='index'?'common base 100':kind==='ratio'?'price ratio':'price difference')+(s.replaying?' · revealed replay only':'');
 plot(cmp,kind,pts,legend.textContent);say('Comparison ready.');
});
btn(box,'Pin comparison on native chart',()=>{const {p}=pane();assert(plotted&&plotted.symbol===p.sym&&plotted.interval===p.interval,'Run a comparison for the focused chart first.');pin(p,plotted.symbol,plotted.interval,plotted.rows,plotted.mode,plotted.bench,plotted.snapshot);say('Pinned below the price chart on its own scale. Recompare to refresh this snapshot.')});
btn(box,'Remove pinned comparison',()=>{say(unpin(pane().p)?'Comparison removed.':'No comparison is pinned on this pane.')});
let study=section('Heikin Ashi & volume profile'),period=select(study,'Last bars',[['60','60'],['120','120'],['250','250']]),graph=elt('div'),detail=elt('p');study.append(detail,graph);
btn(study,'Show Heikin Ashi',()=>{let s=chart(),a=ha(s.bars).slice(-Number(period.value));assert(a.length,'OHLC data unavailable.');detail.textContent=s.symbol+' · '+a.length+' Heikin Ashi candles · synthetic, not execution prices. Latest HA close: '+fmt(a.at(-1).close);plot(graph,'ha',a,detail.textContent);say('Heikin Ashi study ready. Original candles unchanged.')});
btn(study,'Show volume by price',()=>{let s=chart(),r=profile(allBars(s.bars).slice(-Number(period.value)));assert(r,'Volume unavailable: no positive reported volume in this range.');detail.textContent=s.symbol+' · '+r.count+' bars · POC '+fmt(r.poc)+' · estimated 70% value area '+fmt(r.vaLow)+'–'+fmt(r.vaHigh)+'. Volume is allocated uniformly across each bar’s high–low range. Not bid/ask or order flow.';plot(graph,'profile',r,detail.textContent);say('Estimated profile ready.')});
let draw=section('Risk / reward & chart objects'),e=input(draw,'Entry','','number'),s=input(draw,'Stop','','number'),t=input(draw,'Target','','number'),tree=elt('ul');draw.append(elt('small','Places a bracket across the latest 20 bars of the focused native chart. This is a drawing, not an order.'));
async function persist(id){await root.TD.saveDrawingsNow(id)}
function refresh(){tree.replaceChildren();let {id,p}=pane(),arr=root.TDRAW.serialize(p.chart);if(!arr.length)tree.append(elt('li','No saved drawing objects on pane '+id+'.'));for(let d of arr){let li=elt('li'),name=d.name==='tradeitRiskReward'?'Risk / reward':(root.TDRAW.toolLabel?.(d.name)||d.name);li.append(elt('span',name+' · '+(d.visible===false?'hidden':'visible')+' · '+(d.lock?'locked':'unlocked')+' '));for(let [cmd,txt]of [['vis',d.visible===false?'Show':'Hide'],['lock',d.lock?'Unlock':'Lock'],['del','Delete']]){let b=btn(li,txt,async()=>{let current=pane();assert(current.p===p&&current.p.sym===symbol,'Chart changed; refresh the object list.');if(cmd==='del'){assert(!d.lock,'Unlock before deleting.');if(!root.confirm('Delete '+name+' from this symbol?'))return;p.chart.removeOverlay(d.id)}else p.chart.overrideOverlay({id:d.id,...(cmd==='vis'?{visible:d.visible===false}:{lock:!d.lock})});await persist(id);refresh();say(name+' updated.')});b.setAttribute('aria-label',txt+' '+name);if(cmd==='del'&&d.lock)b.disabled=true}const symbol=p.sym;tree.append(li)}}
btn(draw,'Add risk / reward drawing',async()=>{let {p,id}=pane(),r=risk(+e.value,+s.value,+t.value),a=allBars(p.chart.getDataList());assert(a.length>=2,'Need at least two native bars.');let start=a[Math.max(0,a.length-20)].timestamp,end=a.at(-1).timestamp;let uid=p.chart.createOverlay({...root.TDRAW.persistenceHandlers?.(id),name:'tradeitRiskReward',points:[{timestamp:start,value:+e.value},{timestamp:end,value:+s.value},{timestamp:end,value:+t.value}]});assert(uid,'Drawing could not be created.');await persist(id);refresh();say(r.direction+' bracket added to pane '+id+': '+fmt(r.ratio)+'R.')});btn(draw,'Refresh object list',refresh);draw.append(tree);draw.addEventListener('toggle',()=>{if(draw.open)try{refresh()}catch(err){say(err.message)}});
let layout=section('Named chart layouts'),name=input(layout,'New layout name'),options=select(layout,'Saved layout',[]);let ls=()=>shelf(root.localStorage);function load(){options.replaceChildren();for(let o of ls().all()){let x=elt('option',o.name);x.value=o.name;options.append(x)}};layout.append(elt('small','Layouts preserve both pane assignments, timeframes, chart types, scales, study settings, split view and sync. Watchlists and symbol drawings remain separate.'));
btn(layout,'Save current layout',()=>{ls().save(name.value,capture(root.TD.state));load();options.value=name.value.trim();name.value='';say('Named layout saved on this device.')});
btn(layout,'Load selected layout',async()=>{let r=ls().all().find(n=>n.name===options.value);assert(r,'Choose a saved layout.');assert(typeof h.restoreLayout==='function','Layout restoration unavailable.');if(root.confirm('Load “'+r.name+'” and replace the current chart layout?'))await h.restoreLayout(r.layout)});
btn(layout,'Apply studies only to focused pane',async()=>{let src=ls().all().find(n=>n.name===options.value);assert(src,'Choose a saved layout.');let id=root.TDRAW?.getFocus?.()||'A',index=id==='B'?1:0;let next=useStudies(capture(root.TD.state),src.layout,index);assert(typeof h.restoreLayout==='function','Layout restoration unavailable.');if(root.confirm('Apply saved indicators and settings to pane '+id+'? Its symbol, timeframe and chart style stay unchanged.'))await h.restoreLayout(next)});
btn(layout,'Delete selected layout',()=>{assert(options.value,'Choose a saved layout.');if(root.confirm('Delete saved layout “'+options.value+'”?')){ls().remove(options.value);load();say('Named layout deleted.')}});layout.addEventListener('toggle',()=>{if(layout.open)try{load()}catch(err){say(err.message)}});
host.append(live);return ()=>{host.classList?.remove?.('tradeit-adv');host.replaceChildren();}}
register();root.TradeItAdvancedCharts=Object.freeze({mount,aligned,comparison,ha,profile,risk,capture,shelf,useStudies,pin,unpin,register});
})(typeof window==='undefined'?globalThis:window);
