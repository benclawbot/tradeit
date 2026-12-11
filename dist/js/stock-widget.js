// TradingView's official cross-origin Advanced Chart embed. No vendor script
// runs in TradeIt's origin, so the widget has no access to local API keys.
(function(root){
  "use strict";
  const exact = Object.freeze({AAPL:"NASDAQ:AAPL",MSFT:"NASDAQ:MSFT",NVDA:"NASDAQ:NVDA",AMZN:"NASDAQ:AMZN",GOOG:"NASDAQ:GOOG",GOOGL:"NASDAQ:GOOGL",META:"NASDAQ:META",TSLA:"NASDAQ:TSLA",VOO:"AMEX:VOO",SPY:"AMEX:SPY",QQQ:"NASDAQ:QQQ","^GSPC":"SP:SPX","^DJI":"DJ:DJI","^IXIC":"NASDAQ:IXIC","^FCHI":"EURONEXT:PX1","^SSMI":"SIX:SMI","^GDAXI":"XETR:DAX"});
  const suffix = Object.freeze({SW:"SIX",PA:"EURONEXT",DE:"XETR",L:"LSE",AS:"EURONEXT",MI:"MIL",TO:"TSX",HK:"HKEX",T:"TSE"});
  const intr = {"15m":"15","30m":"30","1h":"60","4h":"240","1d":"D","1wk":"W","1w":"W","1mo":"M","1M":"M"};
  function symbol(value){
    const s=String(value||"").toUpperCase();
    if (Object.hasOwn(exact,s)) return exact[s];
    if (/^[A-Z0-9][A-Z0-9_]{1,15}:[A-Z0-9][A-Z0-9._-]{0,23}!?$/.test(s)) return s;
    const m=/^([A-Z0-9][A-Z0-9.-]{0,15})\.([A-Z]+)$/.exec(s);
    if(m && Object.hasOwn(suffix,m[2]))return suffix[m[2]]+":"+m[1];
    return /^[A-Z0-9][A-Z0-9.-]{0,19}$/.test(s) ? s : null;
  }
  function config(value,interval,light) {
    const sym=symbol(value);if(!sym)return null;
    const opts={symbol:sym,interval:intr[interval]||"D",locale:"en",theme:light?"light":"dark",
      width:"100%",height:"100%",autosize:true,style:"1",timezone:"Etc/UTC",hide_side_toolbar:false,
      hide_top_toolbar:false,allow_symbol_change:false,save_image:false,withdateranges:true,
      support_host:"https://www.tradingview.com",utm_source:location.hostname,utm_medium:"widget_new",utm_campaign:"advanced-chart"};
    return {
      embed:"https://www.tradingview-widget.com/embed-widget/advanced-chart/?locale=en#"+encodeURIComponent(JSON.stringify(opts)),
      link:"https://www.tradingview.com/symbols/"+encodeURIComponent(sym.replace(":","-"))+"/"
    };
  }
  root.TradeItStockWidget=Object.freeze({symbol,config});
})(window);
