// Browser-local teaching sandbox. Never communicates with a broker or a provider.
(function(root){
'use strict';
const BUDGET=10000;
const strategies={sma:{name:'Moving average · 5 / 20',description:'Long when the last 5 closes average above the last 20; otherwise cash.'},breakout:{name:'Channel breakout · 20 / 10',description:'Enter above the previous 20 highs; exit below the previous 10 lows. The signal candle is excluded from the channel.'}};
const number=n=>typeof n==='number'&&Number.isFinite(n);
function barsOf(raw){
 const byTime=new Map();for(const b of raw||[]){
  if(!b||![b.timestamp,b.open,b.high,b.low,b.close].every(number)||b.timestamp<=0||Math.min(b.open,b.low,b.close)<=0||b.low>Math.min(b.open,b.close)||b.high<Math.max(b.open,b.close))continue;
  byTime.set(b.timestamp,{timestamp:b.timestamp,open:b.open,high:b.high,low:b.low,close:b.close,volume:number(b.volume)?b.volume:0});
 }return [...byTime.values()].sort((a,b)=>a.timestamp-b.timestamp);
}
function createReplay(raw,count=1){
 const bars=barsOf(raw);if(!bars.length)throw Error('Load a candle chart first.');
 let n=Math.max(1,Math.min(bars.length,Math.floor(count)||1));
 return {get index(){return n},get total(){return bars.length},visible:()=>bars.slice(0,n).map(b=>({...b})),step(){if(n>=bars.length)return false;n++;return true}};
}
function signal(bars,i,id,held){
 if(id==='sma'){if(i<19)return false;let a=0,b=0;for(let k=0;k<20;k++){b+=bars[i-k].close;if(k<5)a+=bars[i-k].close}return a/5>b/20}
 if(i<20)return false;
 return held?bars[i].close>=Math.min(...bars.slice(i-10,i).map(b=>b.low)):bars[i].close>Math.max(...bars.slice(i-20,i).map(b=>b.high));
}
function backtest(raw,id='sma',bps=10){
 if(!Object.hasOwn(strategies,id))throw Error('Choose a strategy.');
 if(!number(bps)||bps<0||bps>100)throw Error('Use a fee between 0 and 100 basis points.');
 const bars=barsOf(raw);if(bars.length< (id==='sma'?21:22))throw Error('Not enough candles. Load more history or advance replay.');
 const fee=bps/10000,fills=[];let cash=BUDGET,qty=0,peak=BUDGET,maxDrawdown=0,fees=0;
 for(let i=1;i<bars.length;i++){
  const target=signal(bars,i-1,id,qty>0),b=bars[i];if(target !== (qty>0)){
   const side=target?'buy':'sell',shares=target?cash/(b.open*(1+fee)):qty,amount=b.open*shares,cost=amount*fee;
   if(target){cash=0;qty=shares}else{cash=amount-cost;qty=0}fees+=cost;
   fills.push({timestamp:b.timestamp,signalAt:bars[i-1].timestamp,side,price:b.open,qty:shares,fee:cost});
  }
  const equity=cash+qty*b.close;peak=Math.max(peak,equity);maxDrawdown=Math.max(maxDrawdown,1-equity/peak);
 }
 const equity=cash+qty*bars.at(-1).close;return {fills,equity,returnPct:(equity/BUDGET-1)*100,maxDrawdownPct:maxDrawdown*100,fees,holding:qty>0};
}
const fmt=n=>Number(n).toLocaleString(undefined,{maximumFractionDigits:4}),day=t=>new Date(t<1e11?t*1000:t).toLocaleString();
function mount(host,hooks){
 let alive=true,clearReport=()=>{};
 const reference=c=>c.referenceOnly===true||/\bECB\b|reference rate/i.test(c.source||'');
 const referenceNotice='Reference rates are observations, not executable opens. Choose a native OHLC chart to run a test.';
 const onFeed=e=>{if(e.detail?.paneId===current().paneId)clearReport('Chart data changed. Run the test again.');};
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
 const panel=el('section',undefined,'ti-simulation'),body=el('div'),notice=el('p','');notice.setAttribute('role','status');panel.append(body,notice);host.replaceChildren(panel);
 const tell=s=>{notice.textContent=s;hooks.announce?.(s)};
 function button(label,fn){const b=el('button',label);b.type='button';b.onclick=()=>Promise.resolve().then(fn).catch(e=>tell(e.message||'Unable to complete action.'));return b}
 function field(title,input){const l=el('label',title);l.append(input);body.append(l);return input}
 function select(options){const s=el('select');for(const [v,t] of options){const o=el('option',t);o.value=v;s.append(o)}return s}
 function current(){const c=hooks.simulationChart?.()||hooks.chart?.()||{};return {...c,bars:barsOf(c.bars)}}
 function line(t){body.append(el('p',t))}
 function draw(){
  if(!alive)return;body.replaceChildren();notice.textContent='';
   const opened=current();
   if(reference(opened)){line(referenceNotice);return;}
   if(!opened.bars.length){line('Load native OHLC candles before running a test. Embedded charts do not share their history.');return;}
   const result=el('div',undefined,'strategy-report');
   let shown=false;
   clearReport=(reason='Inputs changed. Run the test again.')=>{
     if(!shown)return;
     shown=false;result.replaceChildren();notice.textContent=reason;
   };
   const sel=field('Strategy',select(Object.entries(strategies).map(([k,v])=>[k,v.name])));const desc=el('p',strategies.sma.description);
   sel.onchange=()=>{desc.textContent=strategies[sel.value].description;clearReport();};body.append(desc);
   const fees=el('input');fees.type='number';fees.min=0;fees.max=100;fees.step='any';fees.value=10;
   fees.oninput=fees.onchange=()=>clearReport();field('Fee per fill (basis points; 10 = 0.10%)',fees);
   line('10,000 simulation credits. Long only. Each signal assumes a fill at the next candle open, without slippage. Open holdings use the final close.');
   body.append(button('Run backtest',()=>{
     result.replaceChildren();shown=false;notice.textContent='';
     const c=current();if(reference(c))throw Error(referenceNotice);
     if(fees.value==='')throw Error('Enter a fee.');const r=backtest(c.bars,sel.value,+fees.value);
     result.append(el('h3','Strategy report'),el('p',c.symbol+' · '+c.bars.length+' candles'+(c.replaying?' · revealed replay candles only':'')));
     const through=new Date(c.bars.at(-1).timestamp).toISOString().slice(0,16).replace('T',' ');
     result.append(el('p',strategies[sel.value].name+' · '+fmt(+fees.value)+' bps per fill'),
       el('p',(c.source||'Source unavailable')+(c.interval?' · '+c.interval:'')+' · Last bar starts '+through+' UTC. The final candle may still change.'));
     shown=true;
     const metrics=el('dl',undefined,'strategy-metrics');
     for(const [label,value] of [['Return',fmt(r.returnPct)+'%'],['Max drawdown',fmt(r.maxDrawdownPct)+'%'],['Ending equity',fmt(r.equity)],['Fees',fmt(r.fees)],['Fills',r.fills.length],['Position',r.holding?'Open long':'Cash']]){
      const m=el('div');m.append(el('dt',label),el('dd',value));metrics.append(m);
     }
     const trades=el('details');trades.append(el('summary','Trades ('+r.fills.length+')'));
     const list=el('ol',undefined,'strategy-trades'),fills=r.fills.slice().reverse();let offset=0;
     const more=button('Show more fills',append);
     function append(){for(const f of fills.slice(offset,offset+20))list.append(el('li',day(f.timestamp)+' · '+f.side.toUpperCase()+' '+fmt(f.qty)+' @ '+fmt(f.price)+' · fee '+fmt(f.fee)));offset+=20;more.hidden=offset>=fills.length;}
     if(!fills.length)list.append(el('li','No fills for this strategy and history.'));
     append();trades.append(list,more);result.append(metrics,trades);
   }),result);
 }
 draw();document.addEventListener?.('tradeit:replay-feed',onFeed);
 return {refresh:draw,dispose(){alive=false;document.removeEventListener?.('tradeit:replay-feed',onFeed);panel.remove()}};
}
root.TradeItSimulation=Object.freeze({mount,createReplay,backtest});
})(typeof window==='undefined'?globalThis:window);
