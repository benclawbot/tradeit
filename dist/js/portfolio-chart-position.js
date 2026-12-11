/* Match only the exact instrument and the verified quote units of this native chart. */
(function(root){
'use strict';
const key='tradeit.personal-portfolio.v1';
const yahooVenue={NMS:'NASDAQ',NGM:'NASDAQ',NCM:'NASDAQ',NYQ:'NYSE',PCX:'AMEX',ASE:'AMEX',BTS:'CBOE',EBS:'SIX',PAR:'EURONEXT',LSE:'LSE'};
function identity(payload){
 const s=typeof payload?.symbol==='string'?payload.symbol.toUpperCase():'';
 const y=typeof payload?.meta?.symbol==='string'?payload.meta.symbol.toUpperCase():'';
 const ex=yahooVenue[payload?.meta?.exchangeName];
 if(payload?.source!=='yahoo'||!s||s!==y||!ex||!/^\^?[A-Z0-9.=-]{1,25}$/.test(s))return null;
 const suffix={SIX:'.SW',EURONEXT:'.PA',LSE:'.L'}[ex];
 if(suffix&&!s.endsWith(suffix))return null;
 if(!suffix&&s.includes('.')&&/\.[A-Z]{2,}$/.test(s))return null;
 const local=suffix?s.slice(0,-suffix.length):s.replace(/-([AB])$/,'.$1');
 return {plain:s,qualified:ex+':'+local};
}
function candidate(symbol){
 const m=/^(NASDAQ|NYSE|AMEX|CBOE|SIX|EURONEXT|LSE):([A-Z][A-Z0-9.-]{0,19})$/.exec(symbol||'');
 if(!m)return null;
 const suffix={SIX:'.SW',EURONEXT:'.PA',LSE:'.L'}[m[1]];
 if(!suffix&&m[2].includes('.')&&!/\.[AB]$/.test(m[2]))return null;
 return m[2].replace(/\.(A|B)$/,'-$1')+(suffix||'');
}
function line(portfolio,book,pane){
 const meta=pane?.meta,symbol=pane?.symbol;
 if(!portfolio||!book||!symbol||!['stock','etf'].includes(pane.cls)||pane.fallback||pane.replay||!meta?.currency)return null;
 const u=root.TradeItPortfolioMarket?.units(meta.currency);
 if(!u?.currency||!(u.factor>0))return null;
 const symbols=new Set([symbol]);
 if(meta.listing&&(symbol===meta.listing.plain||symbol===meta.listing.qualified)){
  symbols.add(meta.listing.plain);symbols.add(meta.listing.qualified);
 }
 let qty=0,cost=0;
 for(const sym of symbols){
  const p=portfolio.nativePosition(book,sym,u.currency);
  if(!p)continue;
  if(!Number.isFinite(p.cost)||!Number.isFinite(p.qty)||p.qty<=0)return null;
  qty+=p.qty;cost+=p.cost;
 }
 const average=(cost/qty)/u.factor;
 return qty>0&&Number.isFinite(average)&&average>0?{symbol,average,qty,currency:meta.currency}:null;
}
let snapshot,book;
function local(portfolio){
 try{const text=root.localStorage.getItem(key);if(text!==snapshot){snapshot=text;book=null;book=portfolio.decode(text);}return book;}
 catch{return null;}
}
root.TradeItPortfolioChartPosition=Object.freeze({key,identity,candidate,line,local});
})(typeof window==='undefined'?globalThis:window);
