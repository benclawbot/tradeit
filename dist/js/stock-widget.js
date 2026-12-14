// TradeIt links to Yahoo Finance's chart page. No third-party script or iframe
// is loaded by TradeIt; a symbol is the only value passed to the link.
(function(root){
  "use strict";
  const index=Object.freeze({
    "SP:SPX":"^GSPC","DJ:DJI":"^DJI","NASDAQ:IXIC":"^IXIC","NASDAQ:NDX":"^NDX",
    "EURONEXT:PX1":"^FCHI","SIX:SMI":"^SSMI","XETR:DAX":"^GDAXI",
    "BRK.B":"BRK-B","BF.B":"BF-B","FTSE:UKX":"^FTSE","TVC:NI225":"^N225","CBOE:VIX":"^VIX"
  });
  const venueSuffix=Object.freeze({SIX:".SW",XETR:".DE",LSE:".L",MIL:".MI",
    TSX:".TO",TSXV:".V",HKEX:".HK",TSE:".T",ASX:".AX",
    EURONEXTPAR:".PA",EURONEXTAMS:".AS",EURONEXTBRU:".BR",EURONEXTLIS:".LS"});
  const us=new Set(["NASDAQ","NYSE","AMEX","NYSEARCA","ARCA","BATS","CBOE","OTC"]);
  const fx=new Set(["FX","FX_IDC","OANDA","FOREXCOM","SAXO","PEPPERSTONE","ICMARKETS","FXCM"]);
  const crypto=new Set(["BITSTAMP","BINANCE","COINBASE","KRAKEN","BITFINEX","BYBIT","GEMINI","OKX","BITGET","MEXC","KUCOIN"]);
  const nyShareClass=/^([A-Z]{1,6})\.([A-Z])$/;
  const regular=/^\^?[A-Z0-9][A-Z0-9.=-]{0,23}$/;
  const pair=(s)=>/^([A-Z0-9]{2,12})[-/]?(USD|EUR|GBP|CHF|JPY|CAD|AUD|BTC|ETH)$/.exec(s);
  function config(value,cls){
    let raw=String(value||"").trim().toUpperCase(),sym=raw,approximate=false;
    const qualified=/^([A-Z0-9_]{2,20}):([A-Z0-9][A-Z0-9._=/-]{0,23})$/.exec(raw);
    if(Object.hasOwn(index,raw)) sym=index[raw];
    else if(qualified){
      const [,v,s]=qualified;
      if(us.has(v)&&/^[A-Z0-9]+(?:[.-][A-Z])?$/.test(s))sym=s.replace(nyShareClass,"$1-$2");
      else if(Object.hasOwn(venueSuffix,v)&&/^[A-Z0-9]+(?:-[A-Z])?$/.test(s)){
        const n=v==="HKEX"&&/^\d+$/.test(s)?s.padStart(4,"0"):s;
        sym=n+venueSuffix[v];
      }
      else if(fx.has(v)&&/^[A-Z]{3}\/?[A-Z]{3}$/.test(s)){sym=s.replace("/","")+"=X";approximate=true;}
      else if(crypto.has(v)&&pair(s)){sym=pair(s).slice(1).join("-");approximate=true;}
      else return null;
    }else if(cls==="forex"&&/^[A-Z]{3}[-/]?[A-Z]{3}$/.test(sym))sym=sym.replace(/[-/]/g,"")+"=X";
    else if(cls==="crypto"){
      const m=pair(sym);
      if(!m)return null;
      sym=m.slice(1).join("-");
    }
    if(!regular.test(sym))return null;
    return {symbol:sym,approximate,link:"https://finance.yahoo.com/quote/"+encodeURIComponent(sym)+"/chart/"};
  }
  root.TradeItYahooChart=Object.freeze({config});
})(window);
