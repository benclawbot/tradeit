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
  // Historical candles carry period-start timestamps, not trade ticks. Never infer
  // an exchange's real-time entitlement, closure or delay from network fetch time.
  function priceLine(meta={},bar={},interval="1d",market=""){
    const source=String(meta.source||"").trim().replace(/\s*· reference rate$/i,"")||"Source unknown";
    const dt=Number(meta.asOf),stamp=Number.isFinite(dt)&&dt>0&&dt<1e11?new Date(dt*1000).toISOString():null;
    const date=stamp?(meta.referenceOnly?stamp.slice(0,10):stamp.slice(0,10)+" "+stamp.slice(11,16)+" UTC"):"time unknown";
    const unit=({ "1d":"Daily","1w":"Weekly","1wk":"Weekly","1M":"Monthly","1mo":"Monthly" })[interval]||interval;
    const label=meta.referenceOnly?"Reference rate":unit+" candle";
    const magnitude=Math.abs(bar.close);
    const ordinary=market==="stock"||market==="etf"||market==="index";
    const decimals=meta.referenceOnly||market==="forex" ? 5 : ordinary&&magnitude>=1 ? 2 : magnitude>=100 ? 2 : magnitude>=1 ? 4 : 8;
    const price=typeof bar.close==="number"&&Number.isFinite(bar.close)
      ? new Intl.NumberFormat(undefined,{minimumFractionDigits:ordinary&&magnitude>=1?2:0,maximumFractionDigits:decimals}).format(bar.close):"—";
    return {price:price+(price!=="—"&&meta.currency?" "+meta.currency:""),label,source,date,
      detail:meta.referenceOnly?"Provider observation date; not a tradable live quote.":"Latest candle close value. Time is the provider’s bar start, not the last trade; the open candle may still change."};
  }
  root.TradeItChartFeed = Object.freeze({ create, priceLine });
})(typeof window === "undefined" ? globalThis : window);
