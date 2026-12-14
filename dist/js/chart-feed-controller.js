/* Pane-scoped feed requests: native first, and stale completion is ignored. */
(function (root) {
  "use strict";
  function create({ load, delay = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
    const requests = new WeakMap();
    async function request(pane, symbol, instrumentClass, interval, { retry = false, onRetry = () => {} } = {}) {
      const token = {};
      requests.set(pane, token);
      const current = () => requests.get(pane) === token &&
        pane.sym === symbol && pane.cls === instrumentClass && pane.interval === interval;
      let error;
      for (let i = 0; i < (retry ? 2 : 1); i++) {
        try {
          const result = await load(symbol, instrumentClass, interval);
          if (!current()) return { kind: "superseded", current };
          if (!Array.isArray(result?.bars) || !result.bars.length) throw Error("No native chart history");
          return { kind: "native", value: result, current };
        } catch (err) {
          if (!current()) return { kind: "superseded", current };
          error = err;
          if (!retry || i) break;
          onRetry();
          await delay(700);
          if (!current()) return { kind: "superseded", current };
        }
      }
      return { kind: "unavailable", error, current };
    }
    return Object.freeze({ request });
  }
  // The header, watchlist, details and native Y axis must not disagree
  // about small quotes. Retain at least three significant digits below a cent.
  function priceDigits(value,market="") {
    const magnitude=Math.abs(value);
    const fine=magnitude>0&&magnitude<.01 ? Math.min(12,Math.ceil(-Math.log10(magnitude))+3) : 0;
    if(market==="forex")return Math.max(5,fine);
    if(market==="crypto")return Math.max(fine,magnitude>=100?2:magnitude>=1?4:8);
    return Math.max(fine,magnitude>=1?2:5);
  }
  function formatPrice(value,market="",locale,compact=false) {
    if(typeof value!=="number"||!Number.isFinite(value))return "—";
    const places=priceDigits(value,market);
    const minimum=market==="forex"?5:market==="crypto"&&Math.abs(value)<1?0:2;
    const normal=new Intl.NumberFormat(locale,{minimumFractionDigits:minimum,maximumFractionDigits:places,useGrouping:!compact}).format(value);
    // A compact cell must not overflow or round a nonzero balance to zero.
    if(value!==0&&(Math.abs(value)<10**-places||compact&&normal.length>9))
      return value.toExponential(3).replace("e+","e").replace(".",locale==="fr-FR"?",":".");
    return normal;
  }
  function quoteDetails(quote) {
    const source=String(quote?.source||"Source unknown").replace(/\s*· reference rate$/i,"");
    const raw=quote?.t, stamp=Number.isFinite(raw)&&raw>0&&raw<1e11?new Date(raw*1000).toISOString():null;
    if(quote?.referenceOnly)return source+" · reference rate · "+(stamp?.slice(0,10)||"date unknown");
    return source+" · "+(quote?.candle?"daily bar start ":"")+(stamp?stamp.slice(0,10)+" "+stamp.slice(11,16)+" UTC":"time unknown");
  }
  // Historical candles carry period-start timestamps, not trade ticks. Never infer
  // an exchange's real-time entitlement, closure or delay from network fetch time.
  function priceLine(meta={},bar={},interval="1d",market=""){
    const source=String(meta.source||"").trim().replace(/\s*· reference rate$/i,"")||"Source unknown";
    const dt=Number(meta.asOf),stamp=Number.isFinite(dt)&&dt>0&&dt<1e11?new Date(dt*1000).toISOString():null;
    const date=stamp?(meta.referenceOnly?stamp.slice(0,10):stamp.slice(0,10)+" "+stamp.slice(11,16)+" UTC"):"time unknown";
    const unit=({ "1d":"Daily","1w":"Weekly","1wk":"Weekly","1M":"Monthly","1mo":"Monthly" })[interval]||interval;
    const label=meta.referenceOnly?"Reference rate":meta.imported?"Imported "+unit.toLowerCase()+" history":meta.cached?"Saved "+unit.toLowerCase()+" history · not live":unit+" candle";
    const price=formatPrice(bar.close,meta.referenceOnly?"forex":market);
    return {price:price+(price!=="—"&&meta.currency?" "+meta.currency:""),label,source,date,
      detail:meta.imported?"Your local CSV; this is historical, not a current quote.":meta.cached?"Last successful chart history. Prices are not refreshed.":meta.referenceOnly?"Provider observation date; not a tradable live quote.":"Latest candle close value. Time is the provider’s bar start, not the last trade; the open candle may still change."};
  }
  root.TradeItChartFeed = Object.freeze({ create, priceLine, priceDigits, formatPrice, quoteDetails });
})(typeof window === "undefined" ? globalThis : window);
