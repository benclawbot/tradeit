// Read-only, keyless market feed. No account, relay, brokerage or order endpoints.
const yahoo=['query1.finance.yahoo.com','query2.finance.yahoo.com'],binance=['data-api.binance.vision','api.binance.com'];
const hosts=new Set([...yahoo,...binance,'www.bitstamp.net','scanner.tradingview.com']);
const symRE=/^\^?[A-Z0-9][A-Z0-9.=-]{0,19}$/,coinRE=/^[A-Z0-9]{5,15}$/;
const qualified=/^[A-Z0-9][A-Z0-9_]{1,15}:[A-Z0-9][A-Z0-9._-]{0,23}!?$/;
const epoch=x=>Number.isFinite(+x)&&+x>0&&+x<1e11?Math.floor(+x):null;
const ranges=['1d','5d','1mo','3mo','6mo','1y','2y','5y','10y','20y','50y','max'];
const stocks={'1m':['1m','5d'],'2m':['2m','1mo'],'5m':['5m','1mo'],'15m':['15m','1mo'],'30m':['30m','1mo'],'1h':['1h','1y'],'4h':['1h','1y'],'1d':['1d','10y'],'1wk':['1wk','50y'],'1mo':['1mo','50y']};
const steps={'1m':60,'3m':180,'5m':300,'15m':900,'30m':1800,'1h':3600,'2h':7200,'4h':14400,'6h':21600,'8h':28800,'12h':43200,'1d':86400,'3d':259200,'1w':604800,'1M':0};
const norm=(x)=>x===null||x===undefined||x===''||!Number.isFinite(+x)?null:+x;
const bit=s=>/^[A-Z0-9]{2,10}(USD|BTC)$/.test(s)&&!['EURUSD','GBPUSD','SGDUSD','USDUSD'].includes(s);
const coins=['BTC:Bitcoin','ETH:Ethereum','SOL:Solana','XRP:XRP','LTC:Litecoin','BCH:Bitcoin Cash','LINK:Chainlink','AVAX:Avalanche','ADA:Cardano','DOGE:Dogecoin','DOT:Polkadot'].map(v=>{const [s,n]=v.split(':');return {s:s+'USD',n:n+' / U.S. Dollar',e:'Bitstamp',t:'CRYPTO'}});
const known=[...coins,{s:'ETHBTC',n:'Ethereum / Bitcoin',e:'Bitstamp',t:'CRYPTO'},...['AAPL:Apple Inc.','MSFT:Microsoft','NVDA:NVIDIA','GOOGL:Alphabet','TSLA:Tesla','AMZN:Amazon','META:Meta Platforms','SPY:SPDR S&P 500 ETF','QQQ:Invesco QQQ','^GSPC:S&P 500','^FCHI:CAC 40','^SSMI:Swiss Market Index'].map(v=>{const [s,n]=v.split(':');return {s,n,e:'',t:s[0]==='^'?'INDEX':['SPY','QQQ'].includes(s)?'ETF':'EQUITY'}})];
const suffix={'.SW':'SIX','.PA':'EURONEXT','.DE':'XETR','.L':'LSE','.AS':'EURONEXT','.MI':'MIL','.TO':'TSX','.HK':'HKEX','.T':'TSE'};
const tvIndex={'^GSPC':'SP:SPX','^SPX':'SP:SPX','^DJI':'DJ:DJI','^IXIC':'NASDAQ:IXIC','^FCHI':'EURONEXT:PX1','^SSMI':'SIX:SMI','^GDAXI':'XETR:DAX','^FTSE':'FTSE:UKX','^N225':'TVC:NI225'};
const tvFields='name,description,exchange,type,currency,close,change,time,volume,average_volume_30d_calc,relative_volume_10d_calc,market_cap_basic,fully_diluted_market_cap,volume_market_cap,price_earnings_ttm,earnings_per_share_diluted_ttm,dividends_yield_current,sector,industry,country,update_mode,Perf.W,Perf.1M,Perf.3M,Perf.YTD,Perf.Y,high_52_week,low_52_week';
const bad=()=>{throw Object.assign(new Error('Paramètres de marché invalides.'),{status:400})};
const unavailable=()=>{throw new Error('Source de marché indisponible. Réessayez dans un instant.')};
function bars(rows){
 const map=new Map();
 for(const row of rows){const [t,o,h,l,c,v]=row.map(norm);if(!(t>0&&c>0))continue;const op=o>0?o:c,hi=Math.max(op,c,h>0?h:0,l>0?l:0),lo=Math.min(op,c,l>0?l:Infinity,h>0?h:Infinity);
 map.set(t,{t:Math.floor(t),o:op,h:hi,l:lo,c,v:Math.max(0,v||0)});}
 return [...map.values()].sort((a,b)=>a.t-b.t);
}
export function aggregate(rows,size,week=false){const out=[];for(const p of rows){const shift=week?345600:0,d=new Date(p.t*1000),key=size?Math.floor((p.t-shift)/size)*size+shift:Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)/1000;let last=out.at(-1);if(!last||last.t!==key){out.push({...p,t:key});continue;}last.h=Math.max(last.h,p.h);last.l=Math.min(last.l,p.l);last.c=p.c;last.v+=p.v;}return out;}
function quote(b){const x=b.at(-1),prev=b.at(-2);return x?{p:x.c,t:x.t,chg:prev?.c>0?x.c/prev.c-1:null}:null;}
function reply(d,status,head=false){return new Response(head?null:JSON.stringify(d),{status,headers:{'Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Cache-Control':status===200?'public, max-age=15':'no-store'}});}
export function createMarket(fetcher=(...a)=>fetch(...a)){
 const cache=new Map();let bytes=0;
 async function memo(k,ttl,fn){const t=Date.now(),hit=cache.get(k);if(hit&&hit.until>t)return hit.data;
 const data=await fn(),sz=JSON.stringify(data).length*2;if(sz<=3e6){if(hit&&cache.delete(k))bytes-=hit.sz;while(cache.size>=100||bytes+sz>10e6){const key=cache.keys().next().value;if(key===undefined)break;bytes-=cache.get(key).sz;cache.delete(key);}cache.set(k,{until:t+ttl*1000,data,sz});bytes+=sz;}return data;}
 async function get(host,path,params,ctx){if(!hosts.has(host)||!path.startsWith('/')||path.startsWith('//'))unavailable();
 if(++ctx.count>48)unavailable();const ms=Math.min(5800,ctx.end-Date.now());if(ms<100)unavailable();
 const uri=new URL('https://'+host+path);for(const [k,v]of Object.entries(params))uri.searchParams.set(k,v);
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),ms);try{
 const r=await fetcher(uri.toString(),{headers:{Accept:'application/json','User-Agent':'Mozilla/5.0 (compatible; TradeIt market viewer)'},redirect:'error',signal:ctrl.signal});
 if(!r.ok){await r.body?.cancel().catch(()=>{});unavailable();}const reader=r.body?.getReader();if(!reader)unavailable();let size=0,s='';const dec=new TextDecoder();
 while(true){const {done,value}=await reader.read();if(done)break;if((size+=value.byteLength)>4e6){await reader.cancel();unavailable();}s+=dec.decode(value,{stream:true});}return JSON.parse(s+dec.decode());
 }finally{clearTimeout(timer);}}
 async function any(servers,fn){for(const host of servers){try{return await fn(host);}catch{}}unavailable();}
 async function chart(sym,iv,range,ctx){return memo('y:'+sym+'/'+iv+'/'+range,iv==='1m'?20:60,()=>any(yahoo,async h=>{
 const p={interval:stocks[iv][0],range};if(['20y','50y'].includes(range)){delete p.range;p.period2=Math.floor(Date.now()/1000);p.period1=Math.max(0,p.period2-Math.ceil(parseInt(range)*365.25*86400));}
 const j=await get(h,'/v8/finance/chart/'+encodeURIComponent(sym),p,ctx),r=j.chart?.result?.[0],q=r?.indicators?.quote?.[0];if(!q||(r.meta?.symbol&&r.meta.symbol.toUpperCase()!==sym))unavailable();
 let b=bars((r.timestamp||[]).map((t,i)=>[t,q.open?.[i],q.high?.[i],q.low?.[i],q.close?.[i],q.volume?.[i]]));if(!b.length)unavailable();if(iv==='4h')b=aggregate(b,14400);
 return {ok:true,symbol:sym,currency:r.meta.currency||'',interval:iv,range,source:'yahoo',asOf:b.at(-1).t,bars:b,meta:r.meta};
 }));}
 async function crypto(sym,iv,limit,ctx){return memo('b:'+sym+'/'+iv+'/'+limit,45,async()=>{
 let b,source,currency;
 async function fromStamp(){const step=iv==='8h'?3600:['1w','3d','1M'].includes(iv)?86400:steps[iv];
 const factor=iv==='1M'?31:(steps[iv]||step)/step;let need=Math.ceil(limit*factor),end=null,raw=[];
 for(let page=0;page<8&&need>0;page++){const n=Math.min(1000,need),p={step,limit:n};if(end)p.end=end;let r;try{r=await get('www.bitstamp.net','/api/v2/ohlc/'+sym.toLowerCase()+'/',p,ctx);}catch(e){if(raw.length)break;throw e;}const rows=r.data?.ohlc;if(!Array.isArray(rows)||!rows.length)break;
 const chunk=bars(rows.map(z=>[z.timestamp,z.open,z.high,z.low,z.close,z.volume]));if(!chunk.length||(end&&chunk[0].t>=end))break;raw.push(...chunk.map(z=>[z.t,z.o,z.h,z.l,z.c,z.v]));end=chunk[0].t-1;need-=chunk.length;if(rows.length<n)break;}
 b=bars(raw);if(factor!==1)b=aggregate(b,steps[iv],iv==='1w');if(!b.length)unavailable();source='bitstamp';}
 async function fromBin(){b=await any(binance,async h=>{const r=await get(h,'/api/v3/klines',{symbol:sym,interval:iv,limit:Math.min(1000,limit)},ctx);if(!Array.isArray(r))unavailable();const a=bars(r.map(z=>[Number(z[0])/1000,...z.slice(1,6)]));if(!a.length)unavailable();return a;});source='binance';}
 if(bit(sym)){try{await fromStamp();}catch{await fromBin();}}else{try{await fromBin();}catch{await fromStamp();}}
 b=b.slice(-limit);currency=(sym.match(/(USDT|USDC|BUSD|USD|EUR|GBP|CHF|BTC|ETH|BNB|JPY)$/)||[])[1]||'';
 return {ok:true,symbol:sym,interval:iv,currency,source,range:b.length+' bars',asOf:b.at(-1).t,bars:b};});}
 async function spotQuote(id,ctx){return memo('spot:'+id,15,async()=>{
 const parts=id.split(':'),s=parts.at(-1),venue=parts.length===2?parts[0]:bit(s)?'BITSTAMP':'BINANCE';let p,t,chg=null;
 if(venue==='BITSTAMP'){const j=await get('www.bitstamp.net','/api/v2/ticker/'+s.toLowerCase()+'/',{},ctx);p=norm(j.last);t=epoch(j.timestamp);chg=norm(j.percent_change_24)===null?null:+j.percent_change_24/100;}
 else if(venue==='BINANCE'){const j=await get(binance[0],'/api/v3/ticker/24hr',{symbol:s},ctx);if(j.symbol!==s)unavailable();p=norm(j.lastPrice);t=epoch(j.closeTime/1000);chg=norm(j.priceChangePercent)===null?null:+j.priceChangePercent/100;}
 else unavailable();if(!(p>0))unavailable();return {p,t,chg,source:venue.toLowerCase()};});}
 async function search(q,ctx){return memo('s:'+q,180,async()=>{let online=true,live=[];try{live=await any(yahoo,async h=>{const j=await get(h,'/v1/finance/search',{q,quotesCount:12,newsCount:0},ctx);if(!Array.isArray(j.quotes))unavailable();
 return j.quotes.filter(a=>symRE.test(a.symbol)).map(a=>({s:a.symbol,n:String(a.shortname||a.longname||a.symbol).slice(0,100),t:a.typeDisp||a.quoteType||'',e:a.exchDisp||a.exchange||''}));});}catch{online=false;}
 const local=known.filter(a=>(a.s+' '+a.n).toLowerCase().includes(q.toLowerCase())),hits=[...local.filter(a=>a.e==='Bitstamp').slice(0,4),...live,...local],seen=new Set();
 if(!online&&!hits.length)unavailable();return {ok:true,q,source:online?'yahoo':'catalogue',results:hits.filter(a=>!seen.has(a.s)&&seen.add(a.s)).slice(0,12)};});}
 function tvsym(s,meta){if(qualified.test(s))return s;if(tvIndex[s])return tvIndex[s];if(bit(s))return 'BITSTAMP:'+s;if(/USDT$/.test(s))return 'BINANCE:'+s;if(s.endsWith('=X')){const id=s.slice(0,-2);return 'FX_IDC:'+(id.length===3?'USD':'')+id;}
 for(const [k,v] of Object.entries(suffix))if(s.endsWith(k))return v+':'+s.slice(0,-k.length);
 const ex={NMS:'NASDAQ',NGM:'NASDAQ',NCM:'NASDAQ',NYQ:'NYSE',PCX:'AMEX',ASE:'AMEX',BTS:'CBOE'}[meta?.exchangeName];
 return ex?ex+':'+s:null;}
 async function detail(s,ctx){return memo('d:'+s,180,async()=>{let j=null;
 // Resolve unqualified equities on their actual listing; never display another exchange's matching ticker.
 if(!tvsym(s))try{j=await chart(s,'1d','1mo',ctx);}catch{}
 const id=tvsym(s,j?.meta);if(id)try{const a=await get('scanner.tradingview.com','/symbol',{symbol:id,fields:tvFields},ctx);if(!a.name&&!a.description||qualified.test(s)&&a.name?.toUpperCase()!==s.split(':')[1])unavailable();
 const n=k=>norm(a[k]),pct=k=>n(k)===null?null:n(k)/100;return {ok:true,tv:id,url:'https://www.tradingview.com/symbols/'+encodeURIComponent(id.replace(':','-'))+'/',source:'tradingview',t:epoch(a.time),ticker:a.name||s,name:a.description||s,exchange:a.exchange||id.split(':')[0],type:a.type||'',currency:a.currency||'',price:n('close'),change:pct('change'),volume:n('volume'),avgVolume:n('average_volume_30d_calc'),relVolume:n('relative_volume_10d_calc'),marketCap:n('market_cap_basic'),fdMarketCap:n('fully_diluted_market_cap'),volMarketCap:n('volume_market_cap'),pe:n('price_earnings_ttm'),eps:n('earnings_per_share_diluted_ttm'),yield:pct('dividends_yield_current'),sector:a.sector||'',industry:a.industry||'',country:a.country||'',updateMode:a.update_mode||'',high52:n('high_52_week'),low52:n('low_52_week'),perf:{w:pct('Perf.W'),m:pct('Perf.1M'),'3m':pct('Perf.3M'),ytd:pct('Perf.YTD'),y:pct('Perf.Y')},facts:[]};}catch{}
 if(qualified.test(s))unavailable();if(!j)j=bit(s)||/USDT$/.test(s)?await crypto(s,'1d',31,ctx):await chart(s,'1d','1mo',ctx);const m=j.meta||{},q=quote(j.bars);return {ok:true,ticker:s,name:m.longName||m.shortName||s,exchange:m.fullExchangeName||m.exchangeName||'',source:j.source,t:epoch(q.t),candle:true,currency:j.currency,type:m.instrumentType||'',price:q.p,change:q.chg,volume:j.bars.at(-1).v,high52:norm(m.fiftyTwoWeekHigh),low52:norm(m.fiftyTwoWeekLow),facts:[],perf:{}};});}
 return async function handleMarket(request,env,execution){
 const u=new URL(request.url),path=u.pathname;if(!['/s','/wl','/tv'].includes(path)&&!/^\/(b|q)\//.test(path))return null;
 const head=request.method==='HEAD';if(request.method!=='GET'&&!head)return reply({ok:false,error:'Méthode non autorisée.'},405);
 const getP=k=>u.searchParams.get(k),ctx={count:0,end:Date.now()+19000};
 try{let result;if(path==='/s'){const q=(getP('q')||'').trim();if(!/^[\p{L}\p{N}. ^&=-]{1,40}$/u.test(q))bad();result=await search(q,ctx);}
 else if(path==='/tv'){const s=(getP('s')||'').trim().toUpperCase();if(!symRE.test(s)&&!qualified.test(s))bad();result=await detail(s,ctx);}
 else if(path==='/wl'){const parse=(k,re)=>{const v=getP(k);if(!v)return [];const a=[...new Set(v.toUpperCase().split(',').map(x=>x.trim()))];if(a.some(s=>!s||s.length>48))bad();return a;},a=parse('s',symRE),b=parse('x',coinRE),jobs=[...a.map(s=>[s,0]),...b.map(s=>[s,1])];if(!jobs.length||jobs.length>60)bad();const quotes=Object.create(null);let next=0;
 // Batch stock symbols without consuming one Worker subrequest per watchlist member.
 const plain=a.filter(s=>symRE.test(s));if(plain.length>5)for(let i=0;i<plain.length;i+=15){const batch=plain.slice(i,i+15);try{const j=await get(yahoo[0],'/v7/finance/spark',{symbols:batch.join(','),range:'5d',interval:'1d'},ctx);for(const v of j.spark?.result||[]){if(!batch.includes(v.symbol))continue;const t=v.response?.[0],c=t?.indicators?.quote?.[0]?.close||[],bars=c.map((p,i)=>({c:norm(p),t:t.timestamp?.[i]})).filter(v=>v.c>0&&v.t>0);if(bars.length)quotes[v.symbol]={...quote(bars),currency:t.meta?.currency||'',candle:true,source:'yahoo'};}}catch{}}
 await Promise.all(Array.from({length:Math.min(4,jobs.length)},async()=>{while(next<jobs.length){const [s,c]=jobs[next++];if(quotes[s])continue;if(!qualified.test(s)&&!(c?coinRE:symRE).test(s)){quotes[s]=null;continue;}try{if(c){try{quotes[s]=await spotQuote(s,ctx);continue;}catch{}}if(qualified.test(s)){const j=await get('scanner.tradingview.com','/symbol',{symbol:s,fields:'name,exchange,currency,close,change,time'},ctx);if(j.name?.toUpperCase()!==s.split(':')[1]||!(norm(j.close)>0))unavailable();quotes[s]={p:+j.close,chg:norm(j.change)===null?null:+j.change/100,t:epoch(j.time),currency:j.currency||'',source:'tradingview:'+s.split(':')[0]};}
 else{const j=c?await crypto(s,'1d',2,ctx):await chart(s,'1d','5d',ctx),q=quote(j.bars);const m=j.meta;q.candle=true;if(!c&&m?.regularMarketPrice>0&&epoch(m.regularMarketTime)){q.candle=false;q.p=+m.regularMarketPrice;q.t=epoch(m.regularMarketTime);q.chg=m.previousClose>0?q.p/m.previousClose-1:null;}quotes[s]={...q,currency:j.currency||'',source:j.source};}}catch{quotes[s]=null;}}}));result={ok:true,quotes};}
 else{let sym;try{sym=decodeURIComponent(path.slice(3)).toUpperCase();}catch{bad();}const iv=getP('interval')||'1d';if(path.startsWith('/b/')){const lim=getP('limit')||'1000';if(!coinRE.test(sym)||!Object.hasOwn(steps,iv)||!/^\d{1,5}$/.test(lim)||+lim<1||+lim>12000)bad();result=await crypto(sym,iv,+lim,ctx);}else{if(!symRE.test(sym)||!Object.hasOwn(stocks,iv))bad();const range=getP('range')||stocks[iv][1];if(!ranges.includes(range))bad();const {meta,...out}=await chart(sym,iv,ranges[Math.min(ranges.indexOf(range),ranges.indexOf(stocks[iv][1]))],ctx);result={...out,meta:{symbol:typeof meta?.symbol==='string'?meta.symbol:null,exchangeName:typeof meta?.exchangeName==='string'?meta.exchangeName:null}};}}
 return reply(result,200,head);}catch(e){return reply({ok:false,error:e.status===400?e.message:'Données de marché indisponibles pour cette demande.'},e.status===400?400:502,head);}
 };
}
export const handleMarket=createMarket();
