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
  root.TradeItChartFeed = Object.freeze({ create });
})(typeof window === "undefined" ? globalThis : window);
