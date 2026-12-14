/* Direct fallback for public, read-only exchange market data. Never sends cookies or credentials. */
(function(root){'use strict';
 const allowed=new Set(['data-api.binance.vision','www.bitstamp.net','api.exchange.coinbase.com','scanner.tradingview.com','api.kraken.com']);
 const steps={'1m':60,'3m':180,'5m':300,'15m':900,'30m':1800,'1h':3600,'2h':7200,'4h':14400,'6h':21600,'8h':28800,'12h':43200,'1d':86400,'3d':259200,'1w':604800,'1M':0};
 const num=x=>x==null||x===''||!Number.isFinite(+x)?null:+x,fail=()=>{throw Error('Public market data are unavailable for this symbol or interval.');};
 async function get(host,path,params,timeout=4800){if(!allowed.has(host))fail();const u=new URL('https://'+host+path);for(const [k,v]of Object.entries(params))u.searchParams.set(k,v);const c=new AbortController(),timer=setTimeout(()=>c.abort(),timeout);
 try{const r=await fetch(u.href,{signal:c.signal,credentials:'omit',referrerPolicy:'no-referrer',mode:'cors',redirect:'error'});if(!r.ok)fail();const max=3_000_000;if(Number(r.headers?.get('Content-Length'))>max){await r.body?.cancel().catch(()=>{});fail();}
 const stream=r.body?.getReader();if(!stream)fail();const chunks=[];let size=0;try{while(true){const {done,value}=await stream.read();if(done)break;size+=value.byteLength;if(size>max){await stream.cancel().catch(()=>{});fail();}chunks.push(value);}}finally{stream.releaseLock();}
 const bytes=new Uint8Array(size);let off=0;for(const chunk of chunks){bytes.set(chunk,off);off+=chunk.byteLength;}return JSON.parse(new TextDecoder().decode(bytes));}finally{clearTimeout(timer);}}
 function clean(rows){const a=new Map();for(const z of rows){const [t,o,h,l,c,v]=z.map(num);if(!(t>0&&o>0&&h>0&&l>0&&c>0))continue;a.set(t,{t,o,h:Math.max(h,o,c),l:Math.min(l,o,c),c,v:Math.max(0,v||0)});}return [...a.values()].sort((a,b)=>a.t-b.t);}
 function agg(b,iv){const out=[],step=steps[iv],ofs=iv==='1w'?345600:0;for(const row of b){const d=new Date(row.t*1000),key=step?Math.floor((row.t-ofs)/step)*step+ofs:Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)/1000;const a=out[out.length-1];if(!a||a.t!==key)out.push({...row,t:key});else{a.h=Math.max(a.h,row.h);a.l=Math.min(a.l,row.l);a.c=row.c;a.v+=row.v;}}return out;}
 async function crypto(sym,iv='1d',limit=1000){
 const raw=String(sym||'').toUpperCase(),parts=raw.split(':'),venue=parts.length===2?parts[0].toLowerCase():null;sym=parts.at(-1);if(parts.length>2||(venue&&!['coinbase','binance','bitstamp'].includes(venue)))fail();if(!/^[A-Z0-9]{5,15}$/.test(sym)||!Object.hasOwn(steps,iv))fail();limit=Math.max(1,Math.min(6000,Math.floor(+limit||1000)));
 const m=/^(.+?)(USDT|USDC|BUSD|USD|EUR|CHF|GBP|BTC|ETH|BNB|JPY)$/.exec(sym);if(!m)fail();
 const native=steps[iv],stampStep=iv==='8h'?3600:['3d','1w','1M'].includes(iv)?86400:native,cbStep=[86400,21600,3600,900,300,60].find(v=>!native||native%v===0);
 const sources={
 binance:async()=>{const j=await get('data-api.binance.vision','/api/v3/klines',{symbol:sym,interval:iv,limit:Math.min(1000,limit)});return clean(j.map(z=>[+z[0]/1000,...z.slice(1,6)]));},
 bitstamp:async()=>{let rows=[],end,need=Math.ceil(limit*(native||2678400)/stampStep);for(let i=0;i<6&&need>0;i++){const n=Math.min(1000,need),params={step:stampStep,limit:n};if(end)params.end=end;
   try{const j=await get('www.bitstamp.net','/api/v2/ohlc/'+sym.toLowerCase()+'/',params),page=j.data.ohlc;if(!page.length)break;const first=Math.min(...page.map(z=>+z.timestamp));if(!Number.isFinite(first)||(end&&first>=end))break;end=first-1;rows.push(...page.map(z=>[z.timestamp,z.open,z.high,z.low,z.close,z.volume]));need-=page.length;if(page.length<n)break;}catch(e){if(!rows.length)throw e;break;}}
   const b=clean(rows);return native===stampStep?b:agg(b,iv);},
 coinbase:async()=>{let rows=[],end=Math.floor(Date.now()/1000/cbStep)*cbStep+cbStep,need=Math.ceil(limit*(native||2678400)/cbStep);
   for(let i=0;i<4&&need>0;i++){const n=Math.min(299,need),start=end-n*cbStep;try{const page=await get('api.exchange.coinbase.com','/products/'+m[1]+'-'+m[2]+'/candles',{granularity:cbStep,start:new Date(start*1000).toISOString(),end:new Date(end*1000).toISOString()});if(!Array.isArray(page)||!page.length)break;rows.push(...page.map(z=>[+z[0],z[3],z[2],z[1],z[4],z[5]]));need-=n;end=start;}catch(e){if(!rows.length)throw e;break;}}
   const b=clean(rows);return native===cbStep?b:agg(b,iv);}
 };
 for(const source of (venue?[venue]:['USD','BTC','EUR','GBP'].includes(m[2])?['bitstamp','coinbase','binance']:['binance','coinbase','bitstamp'])){try{const bars=(await sources[source]()).slice(-limit);if(!bars.length)continue;return {ok:true,symbol:sym,currency:m[2],interval:iv,source,range:bars.length+' bars',asOf:bars.at(-1).t,bars};}catch{}}
 fail();}
 async function cryptoQuote(raw){
  const a=String(raw||'').toUpperCase().split(':'),sym=a.at(-1),m=/^([A-Z0-9]{1,12}?)(USDT|USDC|BUSD|USD|EUR|CHF|GBP|BTC|ETH|BNB|JPY)$/.exec(sym);
  if(!m||a.length>2)fail();
  const venue=a.length===2?a[0].toLowerCase():null,preferences=venue?[venue]:['USD','BTC','EUR','GBP'].includes(m[2])?['bitstamp','coinbase','binance']:['binance','coinbase','bitstamp'];
  for(const source of preferences)try{let p,t,chg=null;
   if(source==='bitstamp'){const q=await get('www.bitstamp.net','/api/v2/ticker/'+sym.toLowerCase()+'/',{});p=num(q.last);t=num(q.timestamp);chg=num(q.percent_change_24)===null?null:+q.percent_change_24/100;}
   else if(source==='binance'){const q=await get('data-api.binance.vision','/api/v3/ticker/24hr',{symbol:sym});if(q.symbol!==sym)continue;p=num(q.lastPrice);t=num(q.closeTime)===null?null:Math.floor(+q.closeTime/1000);chg=num(q.priceChangePercent)===null?null:+q.priceChangePercent/100;}
   else if(source==='coinbase'){const q=await get('api.exchange.coinbase.com','/products/'+m[1]+'-'+m[2]+'/ticker',{});p=num(q.price);t=Math.floor(Date.parse(q.time)/1000);}
   if(p>0)return {p,chg,t:t>0&&t<1e11?Math.floor(t):null,source};
  }catch{}fail();
 }
 const stocks={AAPL:'NASDAQ:AAPL',MSFT:'NASDAQ:MSFT',TSLA:'NASDAQ:TSLA',GOOG:'NASDAQ:GOOG',GOOGL:'NASDAQ:GOOGL',AMZN:'NASDAQ:AMZN',NVDA:'NASDAQ:NVDA',META:'NASDAQ:META',QQQ:'NASDAQ:QQQ',VOO:'AMEX:VOO',SPY:'AMEX:SPY','^GSPC':'SP:SPX','^FCHI':'EURONEXT:PX1','^SSMI':'SIX:SMI','^GDAXI':'XETR:DAX','^DJI':'DJ:DJI','^IXIC':'NASDAQ:IXIC'};
 async function info(sym){const s=String(sym||'').toUpperCase();const qualified=/^[A-Z0-9][A-Z0-9_]{1,15}:[A-Z0-9][A-Z0-9._-]{0,23}!?$/.test(s);if(!qualified&&!/^\^?[A-Z0-9][A-Z0-9.=\-]{0,19}$/.test(s))fail();
 let id=qualified?s:stocks[s];if(!id){const rec=(root.TradeItStockDirectory||[]).find(r=>r[0]===s),venue=rec&&({Nasdaq:'NASDAQ',NYSE:'NYSE',CBOE:'CBOE',OTC:'OTC'})[rec[2]];if(venue)id=venue+':'+s.replace(/-([AB])$/,'.$1');}if(!id){const m=/^([A-Z0-9]+)\.(SW|PA|DE|L|MI|TO)$/.exec(s);if(m)id=({SW:'SIX',PA:'EURONEXT',DE:'XETR',L:'LSE',MI:'MIL',TO:'TSX'})[m[2]]+':'+m[1];else if(/^[A-Z]{6}=X$/.test(s))id='FX_IDC:'+s.slice(0,-2);else if(/USDT$/.test(s))id='BINANCE:'+s;else if(/^[A-Z0-9]{2,10}(USD|BTC)$/.test(s))id='BITSTAMP:'+s;}
 if(!id)fail();const j=await get('scanner.tradingview.com','/symbol',{symbol:id,fields:'name,description,exchange,type,currency,close,change,time,volume,average_volume_30d_calc,market_cap_basic,price_earnings_ttm,earnings_per_share_diluted_ttm,sector,industry,country,high_52_week,low_52_week,Perf.W,Perf.1M,Perf.YTD,Perf.Y'});if(!j.name&&!j.description||qualified&&j.name?.toUpperCase()!==id.split(':')[1])fail();
 const pct=k=>num(j[k])===null?null:num(j[k])/100;return {ok:true,source:'tradingview',t:num(j.time)>0&&num(j.time)<1e11?Math.floor(+j.time):null,tv:id,url:'https://www.tradingview.com/symbols/'+id.replace(':','-')+'/',ticker:j.name||s,name:j.description||s,exchange:j.exchange||id.split(':')[0],currency:j.currency||'',type:j.type||'',price:num(j.close),change:pct('change'),volume:num(j.volume),avgVolume:num(j.average_volume_30d_calc),marketCap:num(j.market_cap_basic),pe:num(j.price_earnings_ttm),eps:num(j.earnings_per_share_diluted_ttm),sector:j.sector||'',industry:j.industry||'',country:j.country||'',high52:num(j.high_52_week),low52:num(j.low_52_week),perf:{w:pct('Perf.W'),m:pct('Perf.1M'),ytd:pct('Perf.YTD'),y:pct('Perf.Y')},facts:[]};}
 // Direct cash markets from Kraken's AssetPairs list. Require the matching
 // result key, including legacy Z-prefixed names. Never proxy FX with a token.
 const cashPairs=Object.freeze({
   AUDJPY:'AUDJPY',AUDUSD:'AUDUSD',EURAUD:'EURAUD',EURCAD:'EURCAD',
   EURCHF:'EURCHF',EURGBP:'EURGBP',EURJPY:'EURJPY',USDCHF:'USDCHF',
   EURUSD:'ZEURZUSD',GBPUSD:'ZGBPZUSD',USDCAD:'ZUSDZCAD',USDJPY:'ZUSDZJPY'
 });
 async function krakenFX(pair,interval){
   if(!Object.hasOwn(cashPairs,pair)||!['1h','4h'].includes(interval))fail();
   const data=await get('api.kraken.com','/0/public/OHLC',{pair,interval:interval==='1h'?60:240},12000);
   const rows=data?.result?.[cashPairs[pair]];
   if(!Array.isArray(data?.error)||data.error.length||!Array.isArray(rows))fail();
   return rows;
 }
 root.TradeItBrowserMarket=Object.freeze({crypto,cryptoQuote,info,krakenFX});
})(window);
