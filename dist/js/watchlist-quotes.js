/* The caller supplies only the active watchlist (or its visible window).
 * Never use this controller for alert polling, which has its own lifecycle. */
(function (root) {
  "use strict";
  function create({ load, now = Date.now, batchSize = 24, ttl = 45_000 }) {
    const seen = new Map(), pending = new Map();
    let listKey, epoch = 0;
    function switchTo(key) {
      if (key === listKey) return;
      listKey = key; epoch++;
      seen.clear(); pending.clear();
    }
    async function refresh(key, rows, { force = false, apply } = {}) {
      switchTo(key);
      const g = epoch, ids = new Set(), fresh = [];
      for (const w of rows) {
        if (!w?.id || ids.has(w.id) || pending.has(w.id)) continue;
        if (!force && seen.has(w.id) && now() - seen.get(w.id) < ttl) continue;
        ids.add(w.id);
        fresh.push(w);
        pending.set(w.id, g);
      }
      try {
        for (let i=0; i<fresh.length && epoch===g; i+=batchSize) {
          const group=fresh.slice(i,i+batchSize);
          const stocks=group.filter(w=>w.cls!=="crypto").map(w=>w.id);
          const crypto=group.filter(w=>w.cls==="crypto").map(w=>w.id);
          try {
            const result=await load(stocks,crypto);
            if (epoch!==g || !result?.ok || !result.quotes) continue;
            const patch=Object.create(null);
            for (const {id} of group) {
              patch[id]=result.quotes[id] ?? null;
              seen.set(id,now());
            }
            apply?.(patch);
          } catch { /* A later refresh may retry the failed batch. */ }
        }
      } finally {
        for (const id of ids) if (pending.get(id)===g) pending.delete(id);
      }
    }
    return Object.freeze({ refresh, switchTo });
  }
  function visibleWindow(rows, listTop, listBottom, limit=60) {
    if (rows.length <= limit) return rows;
    const start=rows.findIndex(row=>row.bottom>listTop && row.top<listBottom);
    if (start<0) return rows.slice(0,limit);
    return rows.slice(Math.max(0,start-8),Math.max(0,start-8)+limit);
  }
  root.TradeItWatchlistQuotes=Object.freeze({create,visibleWindow});
})(typeof window === "undefined" ? globalThis : window);
