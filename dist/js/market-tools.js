/* Isolated personal-use market clients. No account, credentials, trade endpoints,
   provider relay, persistent price storage, or automatic network access. */
(function(root){
"use strict";
const pairs=['BTC/USD','ETH/USD','SOL/USD','XRP/USD','BTC/EUR','ETH/EUR','BTC/USDT','ETH/USDT'];
const months='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' '),steps=[86400,21600,3600,900,300,60];
const price=n=>n!=null&&Number.isFinite(+n)?Number(n).toLocaleString(undefined,{maximumFractionDigits:8}):'—';
const num=x=>typeof x==='number'&&Number.isFinite(x)?x:null;
const stamp=t=>Number.isFinite(t)&&t>0?new Date(t).toISOString().slice(0,19).replace('T',' ')+' UTC':'time unknown';
function fail(m){throw Error(m)}
async function getJSON(url,fetcher=fetch){
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),10000);
 try{const r=await fetcher(url,{signal:c.signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'});if(!r.ok)fail('Provider unavailable ('+r.status+').');
 const reader=r.body?.getReader();if(!reader)fail('Provider response unavailable.');let n=0,out='';const dec=new TextDecoder();
 try{for(;;){const {value,done}=await reader.read();if(done)break;n+=value.byteLength;if(n>3e6){await reader.cancel();fail('Provider response exceeded the safe size limit.');}out+=dec.decode(value,{stream:true});}}finally{reader.releaseLock();}
 return JSON.parse(out+dec.decode());}finally{clearTimeout(timer);}
}
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
function barOK(b){return Number.isSafeInteger(b.t)&&b.t>0&&b.t<1e11&&[b.o,b.h,b.l,b.c].every(positive)&&b.h>=Math.max(b.o,b.c)&&b.l<=Math.min(b.o,b.c)&&num(b.v)!==null&&b.v>=0;}
function aggregate(rows,seconds){if(!Number.isSafeInteger(seconds)||seconds<60)fail('Invalid bucket size.');
 const sorted=[...new Map(rows.filter(barOK).map(r=>[r.t,r])).values()].sort((a,b)=>a.t-b.t),out=[];
 for(const r of sorted){const t=Math.floor(r.t/seconds)*seconds,last=out.at(-1);if(!last||last.t!==t)out.push({...r,t});
 else{last.h=Math.max(last.h,r.h);last.l=Math.min(last.l,r.l);last.c=r.c;last.v+=r.v;}}
 return out;
}
async function history(pair,minutes,days,request=getJSON,now=Date.now()){
 if(!pairs.includes(pair)||!Number.isSafeInteger(minutes)||minutes<1||minutes>10080||!Number.isSafeInteger(days)||days<1||days>1825)fail('Use a listed pair, 1–10,080 minutes and 1–1,825 days.');
 const size=minutes*60,step=steps.find(s=>size%s===0),end=Math.floor(now/1000/step)*step,start=end-days*86400;
 if(Math.ceil((end-start)/(step*299))>8)fail('This range needs more than 8 requests. Shorten the history or use a longer interval.');
 const all=[];for(let b=end;b>start;){const a=Math.max(start,b-step*299),url=new URL('https://api.exchange.coinbase.com/products/'+pair.replace('/','-')+'/candles');
 url.search=new URLSearchParams({granularity:step,start:new Date(a*1000).toISOString(),end:new Date(b*1000).toISOString()});
 const j=await request(url.href);if(!Array.isArray(j))fail('No Coinbase candle series.');
 for(const r of j){if(!Array.isArray(r)||r[0]<start||r[0]>=end)continue;const [t,l,h,o,c,v]=r;all.push({t,l,h,o,c,v});}b=a;}
 const bars=aggregate(all,size);if(!bars.length)fail('The exact pair returned no observations for this period.');return {bars,source:'Coinbase Exchange',step,seconds:size,market:pair,start,end};
}
function tradeStream(pair,notify,Socket=root.WebSocket,now=Date.now){
 if(!pairs.includes(pair)||typeof Socket!=='function')fail('Public WebSocket unavailable.');const socket=new Socket('wss://ws.kraken.com/v2');let stopped=false,last=0;
 const tell=(s)=>{if(!stopped)notify(s)};socket.onopen=()=>{if(stopped)return;socket.send(JSON.stringify({method:'subscribe',params:{channel:'trade',symbol:[pair],snapshot:false}}));tell({state:'waiting'})};
 socket.onmessage=({data})=>{if(stopped||typeof data!=='string'||data.length>250000)return;let j;try{j=JSON.parse(data)}catch{return}
 if(j.success===false){tell({state:'error'});return;}if(j.channel!=='trade'||j.type!=='update'||!Array.isArray(j.data))return;
 const row=j.data.filter(t=>t.symbol===pair&&positive(t.price)&&Number.isFinite(Date.parse(t.timestamp))).sort((a,b)=>Date.parse(b.timestamp)-Date.parse(a.timestamp))[0];if(!row)return;
 const time=Date.parse(row.timestamp);if(time<=last||time>now()+10000)return;last=time;tell({state:'trade',time,price:row.price,side:row.side==='buy'?'buy':row.side==='sell'?'sell':''});};
 socket.onerror=()=>tell({state:'error'});socket.onclose=()=>tell({state:'closed'});return ()=>{stopped=true;socket.onopen=socket.onmessage=socket.onclose=socket.onerror=null;try{socket.close()}catch{}};
}
const sessionSet=new Set(['regular','pre','post']);
function importSessions(text){if(typeof text!=='string'||text.length>1e6)fail('CSV limit is 1 MB.');const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);if(lines.shift()?.trim().toLowerCase()!=='symbol,timestamp,open,high,low,close,volume,session')fail('Expected header: symbol,timestamp,open,high,low,close,volume,session');
 if(!lines.length||lines.length>10000)fail('Use between 1 and 10,000 observations.');let symbol=null;const seen=new Set();
 const bars=lines.map((line,i)=>{const [s,time,o,h,l,c,v,ss,...rest]=line.split(',').map(x=>x.trim());if(!/^[A-Z0-9][A-Z0-9.:-]{0,23}$/.test(s)||symbol&&symbol!==s||rest.length||!sessionSet.has(ss)||![o,h,l,c,v].every(n=>n!==undefined&&n!==''))fail('Invalid or mixed instrument/session at row '+(i+2)+'.');symbol=s;
 const ms=/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(time)?Date.parse(time):/^\d{10}$/.test(time)?Number(time)*1000:NaN;
 const row={t:Math.floor(ms/1000),o:+o,h:+h,l:+l,c:+c,v:+v,session:ss};if(!barOK(row)||seen.has(row.t))fail('Invalid or duplicate observation at row '+(i+2)+'.');seen.add(row.t);return row;});
 return {symbol,bars:bars.sort((a,b)=>a.t-b.t)};
}
function selectSession(rows,mode){if(!['all','regular','extended'].includes(mode))fail('Unknown session.');return rows.filter(r=>mode==='all'||(mode==='regular'?r.session==='regular':r.session!=='regular'));}
async function chain(currency,request=getJSON){if(!['BTC','ETH'].includes(currency))fail('Unsupported options underlying.');
 const j=await request('https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency='+currency+'&kind=option');if(!Array.isArray(j.result))fail('No public options snapshot returned.');
 const re=new RegExp('^'+currency+'-(\\d{1,2})([A-Z]{3})(\\d{2})-(\\d+(?:\\.\\d+)?)-([CP])$');const rows=[];
 for(const r of j.result){const m=re.exec(r.instrument_name);if(!m)continue;const month=months.indexOf(m[2]),day=+m[1],strike=+m[4];if(month<0||day<1||day>31||strike<=0)continue;
 const exp=Date.UTC(2000+(+m[3]),month,day,8);if(new Date(exp).getUTCDate()!==day)continue;
 rows.push({instrument:r.instrument_name,exp,strike,type:m[5],bid:num(r.bid_price),ask:num(r.ask_price),mark:num(r.mark_price),oi:num(r.open_interest),volume:num(r.volume)});}
 if(!rows.length)fail('No listed options in this exact chain.');return {currency,rows:rows.sort((a,b)=>a.exp-b.exp||a.strike-b.strike||a.type.localeCompare(b.type)),asOf:Number.isSafeInteger(j.usOut)&&j.usOut>0?Math.floor(j.usOut/1000):null};
}
function mount(host,hooks={}){
 if(!host||host.dataset.tradeMarketReady)return;host.dataset.tradeMarketReady='1';
 const d=host.ownerDocument,make=(p,t,txt)=>{const e=d.createElement(t);if(txt!==undefined)e.textContent=txt;p.append(e);return e;},sub=(p,t)=>make(p,'p',t),btn=(p,t,fn)=>{const b=make(p,'button',t);b.type='button';b.onclick=fn;return b;};
 const select=(p,title,opts)=>{const l=make(p,'label',title+' '),e=make(l,'select');for(const [v,n]of opts){const a=make(e,'option',n);a.value=v}return e;};
 const field=(p,title,def,min,max)=>{const l=make(p,'label',title+' '),el=make(l,'input');el.type='number';el.value=def;el.min=min;el.max=max;el.style.width='6em';return el;};
 const link=(p,title,url)=>{const a=make(p,'a',title);a.href=url;a.target='_blank';a.rel='noreferrer noopener';return a;};
 const group=(title,desc)=>{const c=make(host,'section');make(c,'h3',title);sub(c,desc);return c;};
 function chart(out,bars,title){
   const cv=make(out,'canvas');cv.width=760;cv.height=175;cv.style.width='100%';cv.style.height='auto';cv.setAttribute('role','img');cv.setAttribute('aria-label',title);const cx=cv.getContext('2d');if(!cx)return;
   const n=Math.min(150,bars.length),xs=bars.slice(-n),hi=Math.max(...xs.map(b=>b.h)),lo=Math.min(...xs.map(b=>b.l)),spread=hi-lo||Math.abs(hi*.001)||1,y=v=>155-(v-lo)/spread*135;
   cx.fillStyle='#151d26';cx.fillRect(0,0,760,175);const dx=760/n;xs.forEach((b,i)=>{const x=(i+.5)*dx;cx.fillStyle=cx.strokeStyle=b.c>=b.o?'#64d7ab':'#ff9c8d';cx.beginPath();cx.moveTo(x,y(b.h));cx.lineTo(x,y(b.l));cx.stroke();cx.fillRect(x-dx*.28,Math.min(y(b.o),y(b.c)),Math.max(1,dx*.56),Math.max(1.2,Math.abs(y(b.o)-y(b.c))));});
   sub(out,'Showing the latest '+n+' of '+bars.length+' observed buckets, equally spaced; missing periods are not filled. Last close: '+price(xs.at(-1).c)+'.');
 }
 const ws=group('Exchange tape','Opt in to trades from Kraken. Public spot market only, not a consolidated or equity feed. No signup or API key.');
 const wp=select(ws,'Pair',pairs.map(p=>[p,p])),wsstatus=sub(ws,'Disconnected.');let stop=null,clock=null,last=null;
 const close=()=>{if(stop)stop();stop=null;clearInterval(clock);clock=null;last=null;wsstatus.textContent='Disconnected.';};
 function tick(){if(!host.isConnected||d.hidden||!host.getClientRects().length){close();return;}if(last){const age=Date.now()-last.time;wsstatus.textContent=(age<15000?'Recent trade':'Last trade')+' · Kraken '+wp.value+' · '+price(last.price)+' · '+stamp(last.time)+(age>=15000?' · no recent update':'');}}
 btn(ws,'Connect',()=>{close();wsstatus.textContent='Connecting…';try{stop=tradeStream(wp.value,m=>{if(m.state==='trade'){last=m;tick();}else{last=null;wsstatus.textContent=m.state==='waiting'?'Connected · waiting for first trade':m.state==='closed'?'Disconnected.':'Feed unavailable. Reconnect to retry.';}});clock=setInterval(tick,2000)}catch(e){wsstatus.textContent=e.message}});btn(ws,'Disconnect',close);wp.onchange=close;link(ws,'Kraken feed documentation','https://docs.kraken.com/api/docs/websocket-v2/trade/');
 const hs=group('Custom candle history','Aggregates actual Coinbase trades into UTC-aligned buckets without filling gaps. Coverage depends on the exact product. Crypto trades around the clock. No guarantee of complete history.');
 const hp=select(hs,'Coinbase pair',pairs.map(p=>[p,p])),minutes=field(hs,'Minutes per candle','120',1,10080),days=field(hs,'Lookback (days)','90',1,1825),hout=make(hs,'div');
 let hseq=0;btn(hs,'Load historical candles',async()=>{const k=++hseq;hout.textContent='Loading historical data…';try{const r=await history(hp.value,+minutes.value,+days.value);if(k!==hseq)return;hout.replaceChildren();sub(hout,r.source+' · '+r.market+' · '+r.seconds/60+' min · last observed bucket starts '+stamp(r.bars.at(-1).t*1000)+'. Boundary buckets may be partial.');chart(hout,r.bars,'Historical OHLC for '+r.market)}catch(e){if(k===hseq)hout.textContent=e.message;}});
 for(const c of [hp,minutes,days])c.oninput=()=>{hseq++;hout.textContent='Load history to apply changes.'};link(hs,'Coinbase candle coverage','https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-candles');
 const ss=group('Regular and extended sessions','Free equity feeds here do not establish pre/post-market coverage. Instead, explore one instrument from your own exchange-labeled intraday CSV locally. No uploads or guessed session hours.');
 const hdr='symbol,timestamp,open,high,low,close,volume,session';sub(ss,hdr+' · Time: Unix seconds or ISO with time zone. Session: pre, regular, post.');
 const lbl=make(ss,'label','Choose session CSV '),file=make(lbl,'input');file.type='file';file.accept='.csv,text/csv';
 const sm=select(ss,'Display',[['all','All observed sessions'],['regular','Regular only'],['extended','Pre- and post-market only']]),sout=make(ss,'div');let csv=null,sseq=0;
 const srend=()=>{sout.replaceChildren();if(!csv)return;const r=selectSession(csv.bars,sm.value);if(!r.length){sout.textContent='No observations for this session.';return;}sub(sout,csv.symbol+' · imported, not verified or live · last observation '+stamp(r.at(-1).t*1000));chart(sout,r,csv.symbol+' imported '+sm.value+' session candles');};sm.onchange=srend;
 file.onchange=async()=>{const k=++sseq;csv=null;srend();try{const f=file.files?.[0];if(!f)return;if(f.size>1e6)fail('CSV limit is 1 MB.');const parsed=importSessions(await f.text());if(sseq!==k)return;csv=parsed;srend();}catch(e){if(k===sseq)sout.textContent=e.message;}};
 const os=group('Crypto option chains','Deribit public inverse BTC/ETH option snapshots. Bid, ask and mark premiums are denominated in the underlying coin, not USD. No U.S. equity/OPRA options or order execution.');
 const underlying=select(os,'Underlying',[['BTC','Bitcoin'],['ETH','Ethereum']]),expiry=select(os,'Expiry',[]),osout=make(os,'div');let snap=null,oseq=0;
 const psize=30;let page=0;const render=()=>{osout.replaceChildren();if(!snap)return;const rows=snap.rows.filter(r=>r.exp===+expiry.value);sub(osout,'Deribit · '+underlying.value+' · snapshot response: '+stamp(snap.asOf)+' · '+rows.length+' listed contracts. Quotes may not have updated at that time.');
 const wrap=make(osout,'div');wrap.style.overflowX='auto';const tb=make(wrap,'table'),hdr=make(make(tb,'thead'),'tr');for(const col of ['Strike (USD)','Type','Bid','Ask','Mark','Open interest'])make(hdr,'th',col);const tbody=make(tb,'tbody');for(const row of rows.slice(page*psize,(page+1)*psize)){const tr=make(tbody,'tr');for(const val of [price(row.strike),row.type==='C'?'Call':'Put',price(row.bid),price(row.ask),price(row.mark),price(row.oi)])make(tr,'td',val);}
 if(rows.length>psize){const prev=btn(osout,'Previous',()=>{page--;render()});prev.disabled=!page;const next=btn(osout,'Next',()=>{page++;render()});next.disabled=(page+1)*psize>=rows.length;sub(osout,'Page '+(page+1)+' of '+Math.ceil(rows.length/psize));}};
 expiry.onchange=()=>{page=0;render()};underlying.onchange=()=>{oseq++;snap=null;expiry.replaceChildren();osout.textContent='Load the selected underlying.';};
 btn(os,'Load option chain',async()=>{const k=++oseq;osout.textContent='Loading Deribit snapshot…';snap=null;expiry.replaceChildren();try{const s=await chain(underlying.value);if(k!==oseq)return;snap=s;page=0;for(const exp of new Set(s.rows.map(r=>r.exp))){const op=make(expiry,'option',new Date(exp).toISOString().slice(0,10));op.value=String(exp);}render();}catch(e){if(k===oseq)osout.textContent='Chain unavailable: '+e.message;}});link(os,'Deribit public market-data documentation','https://docs.deribit.com/api-reference/market-data/public-get_book_summary_by_currency');
 return ()=>{close();hseq++;sseq++;oseq++;};
}
root.TradeItMarketTools=Object.freeze({mount,aggregate,history,tradeStream,importSessions,selectSession,chain});
})(typeof window==='undefined'?globalThis:window);
