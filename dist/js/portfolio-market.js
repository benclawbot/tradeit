/* Read-only adapters. Prices and units travel together from the same instrument and observation. */
(function(root){'use strict';
 const ticker=/^(?:[A-Z0-9][A-Z0-9_]{1,15}:)?\^?[A-Z0-9][A-Z0-9.!_=-]{0,25}$/;
 const coinVenue=new Set('BITSTAMP BINANCE COINBASE KRAKEN OKX BYBIT GEMINI BITFINEX KUCOIN MEXC'.split(' '));
 const fiat=new Set('EUR USD CHF GBP JPY CAD AUD NZD CNY SEK NOK DKK PLN BRL CZK HKD HUF IDR ILS INR ISK KRW MXN MYR PHP RON SGD THB TRY ZAR BGN HRK RUB CYP EEK LTL LVL MTL ROL SIT SKK TRL'.split(' '));
 const number=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
 const epoch=x=>Number.isFinite(x)&&x>0&&x<1e11?Math.floor(x):null;
 const dateOK=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
 const fxMatch=s=>/^([A-Z]{3})([A-Z]{3})=X$/.exec(s)||(/^([A-Z]{3})=X$/.test(s)?[s,'USD',s.slice(0,3)]:null);
 function units(raw){if(['GBp','GBX','GBx'].includes(raw))return {currency:'GBP',factor:.01,unit:raw};if(raw==='ZAc')return {currency:'ZAR',factor:.01,unit:raw};if(raw==='ILA')return {currency:'ILS',factor:.01,unit:raw};return {currency:typeof raw==='string'&&/^[A-Z]{3,8}$/.test(raw)?raw:null,factor:1,unit:typeof raw==='string'&&raw||null};}
 function selection(row){
  let symbol=String(row?.s??row?.symbol??'').trim().toUpperCase(),name=String(row?.n??row?.name??symbol),venue=String(row?.e??row?.venue??'');if(!ticker.test(symbol))return null;
  const explicit=symbol.includes(':')?symbol.split(':')[0]:'',type=String(row?.cls||row?.t||'').toLowerCase();
  const cash=/^([A-Z]{3})([A-Z]{3})$/.exec(symbol.split(':').at(-1)),fxPair=cash&&fiat.has(cash[1])&&fiat.has(cash[2])&&cash[1]!==cash[2],simpleCoin=!type&&!explicit&&!fxPair&&/^[A-Z0-9]{1,12}-?(?:USDT|USDC|USD|BTC|ETH)$/.test(symbol);
  let cls=type.includes('crypto')||coinVenue.has(explicit)||simpleCoin?'crypto':type.includes('currency')||type==='forex'||fxMatch(symbol)||fxPair&&['OANDA','FX_IDC','FX','FOREXCOM','FXCM'].includes(explicit)?'forex':type.includes('etf')?'etf':type.includes('index')||symbol.startsWith('^')?'index':'stock';
  const stockVenues={NASDAQ:'NASDAQ',NASDAQGS:'NASDAQ',NASDAQGM:'NASDAQ',NASDAQCM:'NASDAQ',NYSE:'NYSE','NYSE ARCA':'AMEX',AMEX:'AMEX',CBOE:'CBOE',OTC:'OTC'};
  if(explicit)venue=explicit;else if(['stock','etf'].includes(cls)&&stockVenues[venue.toUpperCase()]&&/^[A-Z][A-Z0-9-]*$/.test(symbol)){symbol=stockVenues[venue.toUpperCase()]+':'+symbol.replace(/-([AB])$/,'.$1');}
  else if(cls==='crypto'&&coinVenue.has(venue.toUpperCase())){symbol=venue.toUpperCase()+':'+symbol.replace(/^([A-Z0-9]+)-(USDT|USDC|USD|EUR|BTC)$/,'$1$2');}
  return {symbol,name,venue,cls};
 }
 function create(env=root){
  const cache=new Map();const td=()=>env.TD;
  async function search(input){const q=String(input??'').trim().slice(0,80);if(!q)return [];
   const j=await td().search(q),raw=q.toUpperCase(),list=(j?.results||[]).map(selection).filter(Boolean);if(raw.includes(':')&&ticker.test(raw)&&!list.some(r=>r.symbol===raw))list.unshift(selection({s:raw,n:raw+' · unverified listing'}));
   return [...new Map(list.map(r=>[r.symbol,r])).values()].slice(0,20);
  }
  async function quote(input){const row=selection(typeof input==='string'?{s:input}:input);if(!row)throw Error('Invalid ticker.');const {symbol,cls}=row,api=env.TradeItBrowserMarket,fx=fxMatch(symbol),pair=symbol.split(':').at(-1);
   const qcc=cls==='crypto'?/^([A-Z0-9]+?)[-/]?(USDT|USDC|BUSD|USD|EUR|GBP|CHF|JPY|BTC|ETH|BNB)$/.exec(pair)?.[2]:null;
   function observation(p,raw,source,t,kind){if(!number(p))throw Error('No positive price from this provider.');const u=units(raw);return {symbol,price:u.factor===.01?p/100:p,rawPrice:p,currency:u.currency,unit:u.unit,source:source||'Source unknown',t:epoch(t),kind,delay:kind==='reference'?'Daily reference fixing':kind==='candle'?'Historical candle; timestamp is the bar start':'Provider delay unknown; not an execution price'};}
   if(fx&&cls==='forex'&&env.TradeItForex){const q=await env.TradeItForex.quote(symbol);return observation(q.p,fx[2],'ECB via Frankfurter',q.t,'reference');}
   if(cls==='crypto'&&api?.cryptoQuote)try{const q=await api.cryptoQuote(symbol.replace(/-([A-Z]+)$/,'$1'));return observation(q.p,qcc,q.source,q.t,'last');}catch{}
   const listings=env.TradeItPortfolioChartPosition||root.TradeItPortfolioChartPosition;
   if(api?.info)try{
    const q=await api.info(symbol),tv=q?.tv||'',plain=listings?.candidate(tv),[venue,local]=tv.split(':');
    const exact=symbol.includes(':')?tv===symbol:plain?plain===symbol:(!q?.ticker||q.ticker===symbol||q.ticker===local);
    const tickerOK=!q?.ticker||String(q.ticker).toUpperCase()===local||String(q.ticker).toUpperCase()===symbol;
    const exchangeOK=!q?.exchange||String(q.exchange).toUpperCase()===venue;
    if(q?.ok&&exact&&tickerOK&&exchangeOK&&q.currency){
     const rated=observation(q.price,q.currency,tv?q.source+' · '+tv:q.source,q.t,'snapshot');
     if(plain&&q.ticker&&q.exchange&&['stock','etf'].includes(cls))rated.listing={plain,qualified:tv};
     return rated;
    }
   }catch{}
   // Never attach currency from a second quote/venue to the relay price.
   let unknown=null;try{const j=await td().loadQuotes(cls==='crypto'?[]:[symbol],cls==='crypto'?[symbol]:[]),q=j?.quotes?.[symbol];if(q)unknown=observation(q.p,q.currency||qcc,q.source,q.t,q.referenceOnly?'reference':'snapshot');if(unknown?.currency)return unknown;}catch{}
   try{const r=await td().loadCandles(symbol,cls,'1d'),m=r?.meta,b=r?.bars?.at(-1);if(m?.symbol===symbol&&b){const rated=observation(b.close,m.currency,m.source,m.asOf,'candle');if(m.listing)rated.listing=m.listing;if(rated.currency||!unknown)return rated;}}catch{}
   if((cls==='stock'||cls==='etf')&&symbol.includes(':')&&td().yahoo)try{
    const [venue,rawSymbol]=symbol.split(':'),candidate=rawSymbol.replace(/\.([AB])$/,'-$1');
    const j=await td().yahoo(candidate,'1d',5000),meta=j?.meta||{},b=j?.bars?.at(-1);
    const exchange={NMS:'NASDAQ',NGM:'NASDAQ',NCM:'NASDAQ',NYQ:'NYSE',PCX:'AMEX',ASE:'AMEX',BTS:'CBOE'}[meta.exchangeName];
    if(j?.ok&&j.symbol===candidate&&String(meta.symbol||'').toUpperCase()===candidate&&exchange===venue&&b&&j.currency){
      const rated=observation(b.c,j.currency,j.source,j.asOf,'candle');rated.listing={plain:candidate,qualified:symbol};if(rated.currency)return rated;
    }
   }catch{}
   if(unknown)return unknown;throw Error('No price is available for this exact listing. Enter the executed unit price and currency manually.');
  }
  async function fx(from,to,date){if(!dateOK(date)||date>new Date().toLocaleDateString('sv-SE'))throw Error('Choose a valid transaction date that is not in the future.');
   if(typeof from!=='string'||typeof to!=='string'||!(/^[A-Z]{3,8}$/).test(from)||!(/^[A-Z]{3,8}$/).test(to))throw Error('Invalid currency. Normalize subunits first.');
   if(from===to)return {from,to,rate:1,date,source:'Same currency',kind:'identity'};
   if(!fiat.has(from)||!fiat.has(to))throw Error('No ECB fiat fixing for this currency or token pair. Enter a documented rate; USDT is not USD.');
   const key=[from,to,date].join(':');if(cache.has(key))return cache.get(key);
   const start=new Date(Date.parse(date+'T00:00:00Z')-14*864e5).toISOString().slice(0,10),u=new URL('https://api.frankfurter.dev/v2/rates');u.search=new URLSearchParams({providers:'ECB',base:from,quotes:to,from:start,to:date});
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8500);
   try{const res=await (env.fetch||fetch).call(env,u.href,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:controller.signal});if(!res.ok)throw Error('ECB rate unavailable.');
    const raw=await res.json(),r=Array.isArray(raw)&&raw.filter(x=>x?.base===from&&x.quote===to&&dateOK(x.date)&&x.date>=start&&x.date<=date&&number(x.rate)).sort((a,b)=>b.date.localeCompare(a.date))[0];
    if(!r)throw Error('No ECB daily fixing found on or within 14 days before this date.');
    const result={from,to,rate:r.rate,date:r.date,source:'ECB via Frankfurter',kind:'reference'};if(date<new Date().toISOString().slice(0,10)){if(cache.size>=128)cache.delete(cache.keys().next().value);cache.set(key,result);}return result;
   }finally{clearTimeout(timer);}
  }
  return {search,quote,fx};
 }
 root.TradeItPortfolioMarket=Object.freeze({...create(),create,units});
})(typeof window==='undefined'?globalThis:window);
