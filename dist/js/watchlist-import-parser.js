/* TradingView text exports contain comma-separated EXCHANGE:TICKER tokens, with
 * optional ###section markers. Parsing is entirely local; no symbol resolution
 * or market request is sent to any provider. */
(function(root){'use strict';
const fxVenues=new Set(['FX','FX_IDC','OANDA','FOREXCOM','FXCM','SAXO','PEPPERSTONE']);
const currencies=new Set('EUR USD CHF GBP JPY CAD AUD NZD CNY SEK NOK DKK PLN BRL CZK HKD HUF IDR ILS INR ISK KRW MXN MYR PHP RON SGD THB TRY ZAR'.split(' '));
const exact={ 'NASDAQ:AAPL':'AAPL','NASDAQ:MSFT':'MSFT','NASDAQ:NVDA':'NVDA','NASDAQ:AMZN':'AMZN','NASDAQ:GOOG':'GOOG','NASDAQ:GOOGL':'GOOGL','NASDAQ:META':'META','NASDAQ:TSLA':'TSLA','NASDAQ:QQQ':'QQQ','AMEX:SPY':'SPY','AMEX:VOO':'VOO','SP:SPX':'^GSPC','DJ:DJI':'^DJI','NASDAQ:IXIC':'^IXIC','EURONEXT:PX1':'^FCHI','SIX:SMI':'^SSMI','XETR:DAX':'^GDAXI'};
const etfs=new Set(['VOO','SPY','QQQ','IVV','BND','VTI','VT','VXUS','IWM','DIA','GLD','TLT','SCHD','AGG','EEM','EFA','XLE','XLF','XLK']);
const popular={'NESN.SW':'Nestlé','NOVN.SW':'Novartis','ROG.SW':'Roche Holding','MC.PA':'LVMH','OR.PA':'L’Oréal','AI.PA':'Air Liquide','ASML.AS':'ASML Holding',VOO:'Vanguard S&P 500 ETF',SPY:'SPDR S&P 500 ETF Trust',QQQ:'Invesco QQQ Trust'};
const suffix={SIX:'SW',XETR:'DE',LSE:'L',MIL:'MI',TSX:'TO',HKEX:'HK',TSE:'T'};
let sec=null;
function listing(raw){
 if(!sec)sec=new Map((root.TradeItStockDirectory||[]).map(([s,n,e])=>[s,[n,e]]));
 const tv=raw.toUpperCase(),i=tv.indexOf(':'),exchange=i<0?'':tv.slice(0,i),code=i<0?tv:tv.slice(i+1);
 if(i>=0&&!/^[A-Z0-9][A-Z0-9_]{1,15}$/.test(exchange))return null;
 if(!/^(?:\^?[A-Z0-9][A-Z0-9._-]{0,23}(?:=X|!)?|[A-Z0-9]{2,12}\/[A-Z]{3,4})$/.test(code))return null;
 const fx=code.replace(/=X$/,'').replace(/^([A-Z]{3})[/-]([A-Z]{3})$/,'$1$2');let pair=fx;if(pair.length===3&&code.endsWith('=X'))pair='USD'+pair;
 if((!exchange||fxVenues.has(exchange))&&/^[A-Z]{6}$/.test(pair)&&currencies.has(pair.slice(0,3))&&currencies.has(pair.slice(3))&&pair.slice(0,3)!==pair.slice(3))return {id:exchange?exchange+':'+pair:pair+'=X',name:pair.slice(0,3)+' / '+pair.slice(3),cls:'forex'};
 // Keep an explicit venue and the original unqualified Yahoo-style id.
 // A separator on a qualified exchange pair is notation, not part of its symbol.
 const cr=/^([A-Z0-9]{2,12}?)[/-]?(USDT|USDC|BUSD|USD|BTC|ETH|BNB|EUR|GBP|CHF|JPY)$/.exec(code);
 if(cr&&cr[1]!==cr[2]&&(!exchange&&!sec.has(code)||['BITSTAMP','COINBASE','BINANCE','KRAKEN','BYBIT','OKX','GEMINI','BITFINEX','MEXC','KUCOIN'].includes(exchange))){
   const compact=cr[1]+cr[2];
   return {id:exchange?exchange+':'+compact:code.includes('/')?compact:code,name:cr[1]+' / '+cr[2],cls:'crypto'};
 }
 if(code.includes('/'))return null;
 let id=exchange?tv:code;
 if(Object.hasOwn(exact,tv))id=exact[tv];
 else if(exchange&&Object.hasOwn(suffix,exchange)&&!/[=!]/.test(code))id=code+'.'+suffix[exchange];
 // EURONEXT is a multi-country identifier: only map explicitly known listings.
 else if(exchange==='EURONEXT'&&Object.hasOwn(popular,code+'.PA'))id=code+'.PA';
 else if(tv==='EURONEXT:ASML')id='ASML.AS';
 const [name,venue]=sec.get(code.replace(/\.([AB])$/,'-$1'))||[];
 if(exchange&&id===tv&&name&&({'Nasdaq':'NASDAQ','NYSE':'NYSE','CBOE':'CBOE','OTC':'OTC'})[venue]===exchange)id=code.replace(/\.([AB])$/,'-$1');
 const matchesUS=(!exchange||({'Nasdaq':'NASDAQ','NYSE':'NYSE','CBOE':'CBOE','OTC':'OTC'})[venue]===exchange);
 const cls=id.startsWith('^')?'index':(!exchange||['AMEX','NASDAQ','NYSEARCA'].includes(exchange))&&etfs.has(code)?'etf':'stock';
 return {id,name:popular[id]||(matchesUS&&name)||id,cls};}
const trimName=(s,n)=>[...String(s||'').normalize('NFC').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim()].slice(0,n).join('');
function parse(text,filename=''){
 if(typeof text!=='string')throw new TypeError('Expected a text watchlist.');
 if(text.length>2_000_000)throw new Error('Watchlist file is too large (2 MB limit).');
 const name=trimName(String(filename||'').split(/[\\/]/).pop().replace(/\.(?:txt|csv)$/i,''),64)||'Imported watchlist';
 const meta={sections:[],byTicker:Object.create(null)},symbols=[],seen=new Set(),sections=new Map();let current='',duplicates=0,skipped=0;
 // Commas and newlines are equivalent in TradingView TXT. This is deliberately
 // not a general CSV parser: table headers, prices and comments are not records.
 for(const entry of text.replace(/^\uFEFF/,'').split(/[,\r\n]/)){
  let token=entry.trim();if(!token)continue;
  if(token.startsWith('###')){const title=trimName(token.slice(3),48),key=title.toLowerCase();if(!title){skipped++;continue;}
   if(sections.has(key)){current=sections.get(key);continue;}
   if(meta.sections.length>=60){current='';skipped++;continue;}current='sec-'+(meta.sections.length+1);sections.set(key,current);meta.sections.push({id:current,name:title});continue;}
  const o=listing(token);if(!o){skipped++;continue;}if(seen.has(o.id)){duplicates++;continue;}
  seen.add(o.id);symbols.push(o);if(current)meta.byTicker[o.id]=current;
 }
 return {name,symbols,meta,skipped,duplicates};
}
root.TradeItWatchlistImport=Object.freeze({parse});
})(window);
