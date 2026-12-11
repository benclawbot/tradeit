// Browser-local teaching sandbox. Never communicates with a broker or a provider.
(function(root){
'use strict';
const BUDGET=10000, KEY='tradeit.sim.paper.v1', LIMIT=2000;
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
function empty(){return {version:1,cash:BUDGET,positions:{},fills:[]}}
function parseBook(s){if(s==null)return empty();const b=JSON.parse(s);
 if(b?.version!==1||!number(b.cash)||b.cash<0||!b.positions||typeof b.positions!=='object'||Array.isArray(b.positions)||!Object.values(b.positions).every(v=>number(v)&&v>=0)||!Array.isArray(b.fills)||b.fills.length>LIMIT)throw Error('The saved paper ledger cannot be read. It has not been replaced.');return b;
}
function fill(book,order){
 const {symbol,side,qty,price,timestamp}=order;
 if(typeof symbol!=='string'||!/^[A-Z0-9^][A-Z0-9.:_^!=/+-]{0,99}$/i.test(symbol)||Object.hasOwn(Object.prototype,symbol)||!['buy','sell'].includes(side)||!number(qty)||qty<=0||!number(price)||price<=0||!number(timestamp)||timestamp<=0)throw Error('Choose a valid quantity and candle.');
 if(book.fills.length>=LIMIT)throw Error('This paper ledger is full.');
 const units=Number((qty*price).toPrecision(14)),held=book.positions[symbol]||0;
 if(!number(units)||units<=0)throw Error('Invalid order size.');
 if(side==='buy'&&units>book.cash)throw Error('Not enough simulated cash.');
 if(side==='sell'&&qty>held)throw Error('Not enough simulated units to sell.');
 const last=book.fills.at(-1);if(last&&timestamp<last.timestamp)throw Error('This candle predates your latest paper fill. Advance replay or switch back to the current chart.');
 const direction=side==='buy'?1:-1,positions={...book.positions,[symbol]:held+direction*qty};
 return {version:1,cash:Math.max(0,book.cash-direction*units),positions,fills:[...book.fills,{symbol,side,qty,price,timestamp}]};
}
const fmt=n=>Number(n).toLocaleString(undefined,{maximumFractionDigits:4}),day=t=>new Date(t<1e11?t*1000:t).toLocaleString();
function mount(host,hooks){
 const dedicated=['test','paper'].includes(hooks.mode);let mode=dedicated?hooks.mode:'replay',replay=null,snapshot=null,timer=null,alive=true;
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
 const panel=el('section',undefined,'ti-simulation'),tabs=el('div',undefined,'sim-tabs'),body=el('div'),notice=el('p','');notice.setAttribute('role','status');if(!dedicated)panel.append(el('h3','Simulation lab'),tabs);panel.append(body,notice);host.replaceChildren(panel);
 const tell=s=>{notice.textContent=s;hooks.announce?.(s)};
 function button(label,fn){const b=el('button',label);b.type='button';b.onclick=()=>Promise.resolve().then(fn).catch(e=>tell(e.message||'Unable to complete action.'));return b}
 function field(title,input){const l=el('label',title);l.append(input);body.append(l);return input}
 function select(options){const s=el('select');for(const [v,t] of options){const o=el('option',t);o.value=v;s.append(o)}return s}
 function stop(){if(timer!==null)clearInterval(timer);timer=null}
 function end(){stop();if(replay){replay=null;snapshot=null;hooks.applyReplay(null)}}
 function context(){return replay?{...snapshot,bars:replay.visible()}:(dedicated?hooks.simulationChart?.():undefined)||hooks.chart()||{}}
 function current(){const c=context();return {...c,bars:barsOf(c.bars)}}
 function sync(){hooks.applyReplay(replay.visible());}
 function line(t){body.append(el('p',t))}
 function draw(){
  if(!alive)return;tabs.replaceChildren();body.replaceChildren();notice.textContent='';
  if(!dedicated)for(const [id,t] of [['replay','Bar replay'],['test','Backtest'],['paper','Paper trading']]){const b=button(t,()=>{stop();mode=id;draw()});b.setAttribute('aria-pressed',String(mode===id));tabs.append(b)}
  if(mode==='replay'){
   line('Reveal historical candles one at a time. Backtests and paper fills use only the revealed bars while replay is active.');
   if(!replay){const c=current();if(c.bars.length<2){line('Load a chart with at least two candles to start replay.');return}
    const input=el('input');input.type='range';input.min=1;input.max=c.bars.length-1;input.value=Math.max(1,Math.min(c.bars.length-1,Math.floor(c.bars.length/3)));field('Start at candle',input);
    const pos=el('p');const position=()=>pos.textContent=input.value+' / '+c.bars.length+' · '+day(c.bars[Number(input.value)-1].timestamp);position();input.oninput=position;
    body.append(pos,button('Start replay',()=>{snapshot=c;replay=createReplay(c.bars,+input.value);sync();draw()}));return;
   }
   const status=el('p'),speed=select([['1000','1 candle/sec'],['500','2 candles/sec'],['250','4 candles/sec']]);field('Playback speed',speed);
   const canvas=el('canvas');canvas.width=640;canvas.height=220;canvas.style.cssText='width:100%;height:auto;background:#101a26;border-radius:.4rem';canvas.setAttribute('role','img');
   const paint=()=>{const bars=replay.visible().slice(-48),ctx=canvas.getContext('2d'),w=640,h=220;canvas.setAttribute('aria-label','Replayed candles: latest close '+fmt(bars.at(-1).close));if(!ctx)return;ctx.clearRect(0,0,w,h);const lo=Math.min(...bars.map(b=>b.low)),hi=Math.max(...bars.map(b=>b.high)),y=p=>hi===lo?h/2:h-12-(p-lo)/(hi-lo)*(h-24);const dx=w/48;bars.forEach((b,i)=>{const x=(i+.5)*dx;ctx.strokeStyle=ctx.fillStyle=b.close>=b.open?'#36d6a7':'#ff7888';ctx.beginPath();ctx.moveTo(x,y(b.high));ctx.lineTo(x,y(b.low));ctx.stroke();ctx.fillRect(x-dx*.3,Math.min(y(b.open),y(b.close)),dx*.6,Math.max(2,Math.abs(y(b.open)-y(b.close))))})};
   const update=()=>{paint();status.textContent=replay.index+' / '+replay.total+' · '+day(replay.visible().at(-1).timestamp);const done=replay.index>=replay.total;if(done)stop();advance.disabled=play.disabled=done;play.textContent=timer===null?'Play':'Pause'};
   const step=()=>{if(replay.step())sync();update()};
   const advance=button('Next candle',step),play=button('Play',()=>{if(timer===null)timer=setInterval(step,+speed.value);else stop();update()});speed.onchange=()=>{if(timer!==null){stop();timer=setInterval(step,+speed.value)}};body.append(canvas,status,advance,play,button('Exit replay',()=>{end();draw()}));update();
  }else if(mode==='test'){
   const sel=field('Strategy',select(Object.entries(strategies).map(([k,v])=>[k,v.name])));const desc=el('p',strategies.sma.description);sel.onchange=()=>desc.textContent=strategies[sel.value].description;body.append(desc);
   const fees=el('input');fees.type='number';fees.min=0;fees.max=100;fees.value=10;field('Fee per fill (basis points; 10 = 0.10%)',fees);line('Starts with 10,000 simulation credits. Long only, full position, next candle open. No slippage. Open holdings valued at the final close.');
   const result=el('div',undefined,'strategy-report');body.append(button('Run backtest',()=>{result.replaceChildren();const c=current();if(fees.value==='')throw Error('Enter a fee.');const r=backtest(c.bars,sel.value,+fees.value);
    if(dedicated){
     result.append(el('h3','Strategy report'),el('p',c.symbol+' · '+c.bars.length+' candles'+(c.replaying?' · revealed replay candles only':'')));
     const metrics=el('dl',undefined,'strategy-metrics');
     for(const [label,value] of [['Return',fmt(r.returnPct)+'%'],['Max drawdown',fmt(r.maxDrawdownPct)+'%'],['Ending equity',fmt(r.equity)],['Fees',fmt(r.fees)],['Fills',r.fills.length],['Position',r.holding?'Open long':'Cash']]){
      const m=el('div');m.append(el('dt',label),el('dd',value));metrics.append(m);
     }
     const trades=el('details');trades.append(el('summary','Trades ('+r.fills.length+')'));
     const list=el('ol',undefined,'strategy-trades'),fills=r.fills.slice().reverse();let offset=0;
     const more=button('Show more fills',append);
     function append(){for(const f of fills.slice(offset,offset+20))list.append(el('li',day(f.timestamp)+' · '+f.side.toUpperCase()+' '+fmt(f.qty)+' @ '+fmt(f.price)+' · fee '+fmt(f.fee)));offset+=20;more.hidden=offset>=fills.length;}
     if(!fills.length)list.append(el('li','No fills for this strategy and history.'));
     append();trades.append(list,more);result.append(metrics,trades);return;
    }
    result.append(el('p',c.symbol+' · '+c.bars.length+' candles · Return '+fmt(r.returnPct)+'% · Max drawdown '+fmt(r.maxDrawdownPct)+'%'),el('p','Ending equity '+fmt(r.equity)+' · Fees '+fmt(r.fees)+' · '+r.fills.length+' fills'+(r.holding?' · Open long':'')));
    for(const f of r.fills.slice(-10).reverse())result.append(el('p',day(f.timestamp)+' · '+f.side+' @ '+fmt(f.price)));
   }),result);
  }else{
   line('PAPER ONLY · No real money or orders. One price unit = one simulation credit across all markets; no FX conversion, leverage, fees or short selling.');
   let book;try{book=parseBook(root.localStorage.getItem(KEY))}catch(e){line('Paper ledger unavailable; nothing has been overwritten.');return}
   const c=current(),price=c.replaying&&dedicated?null:c.bars.at(-1);line('Cash: '+fmt(book.cash)+' credits · '+(c.symbol||'No symbol')+' held: '+fmt(book.positions[c.symbol]||0));if(price&&c.symbol){
   line('Simulated fill at '+fmt(price.close)+' · candle '+day(price.timestamp)+(replay?' · replay':' · latest available'));
   const side=field('Side',select([['buy','Buy'],['sell','Sell']])),qty=el('input');qty.type='number';qty.min='0';qty.step='any';qty.value='1';field('Quantity',qty);
   body.append(button('Place simulated order',async()=>{
    const order={symbol:c.symbol,side:side.value,qty:+qty.value,price:price.close,timestamp:price.timestamp};
    const save=()=>{const next=fill(parseBook(root.localStorage.getItem(KEY)),order);root.localStorage.setItem(KEY,JSON.stringify(next))};
    if(!root.navigator?.locks?.request)throw Error('Safe local paper orders require browser storage locking.');await root.navigator.locks.request(KEY,save);if(alive){draw();tell('Simulated '+order.side+' filled. No real order was placed.')}
   }))}else line(c.replaying&&dedicated?'Exit Bar Replay to place a paper order using the latest available quote.':'Load a candle chart to place a simulated order.');
   const held=Object.entries(book.positions).filter(([,v])=>v>0);if(held.length)line('Positions: '+held.map(([s,v])=>s+' '+fmt(v)).join(' · '));
   body.append(el('h4','Recent paper fills'));if(!book.fills.length)line('No simulated fills yet.');for(const f of book.fills.slice(-12).reverse())line(day(f.timestamp)+' · '+f.side+' '+fmt(f.qty)+' '+f.symbol+' @ '+fmt(f.price));
  }
 }
 draw();return {refresh(){end();draw()},dispose(){alive=false;end();panel.remove()}};
}
root.TradeItSimulation=Object.freeze({mount,createReplay,backtest,fill,parseBook,empty});
})(typeof window==='undefined'?globalThis:window);
