/* ════════════════════════════════════════════════════════════
   TradeIt — fiche du symbole sélectionné (bas du panneau Favoris)
   ============================================================
   Données : GET /tv?s=<SYM> sur le serveur 8005. Ce endpoint
   interroge les deux ressources publiques de tradingview.com :
   scanner (description, prix, volume, stats) + page du symbole
   (« Key facts today »), avec un cache de 5 min côté serveur.
   Le prix/la variation affichés viennent de /wl (state.quotes),
   plus frais que le scanner ; le reste vient de TradingView.
   La hauteur et l'état replié sont mémorisés en localStorage,
   comme la largeur du panneau Favoris.
   ════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  const root = document.getElementById("wl-info");
  if (!root || !window.TD) return;
  const handle = document.getElementById("wl-info-resize");
  const collapseBtn = document.getElementById("wi-collapse");
  const body = document.getElementById("wi-body");
  const content = document.getElementById("wi-content");
  const link = document.getElementById("wi-link");
  const H_KEY = "tradeit.wlInfoH", OPEN_KEY = "tradeit.wlInfoOpen";
  const TTL = 5 * 60 * 1000;
  const cache = new Map();          // SYM → {t, data}
  let sym = "", data = null, seq = 0, raf = 0;

  // ── hauteur / repli ──────────────────────────────────────────
  function clampHeight(h) {
    const dispo = document.getElementById("side").clientHeight || 600;
    return Math.round(Math.max(80, Math.min(h, Math.max(80, dispo - 110))));
  }
  function applyHeight(h, persist) {
    h = clampHeight(h);
    root.style.setProperty("--wi-h", h + "px");
    if (persist) { try { localStorage.setItem(H_KEY, String(h)); } catch (e) {} }
  }
  function setOpen(open, persist) {
    root.classList.toggle("collapsed", !open);
    collapseBtn.textContent = open ? "⌄" : "⌃";
    if (persist) { try { localStorage.setItem(OPEN_KEY, open ? "1" : "0"); } catch (e) {} }
  }

  try {
    const h = parseInt(localStorage.getItem(H_KEY), 10);
    if (h >= 80) applyHeight(h, false);
    const savedOpen=localStorage.getItem(OPEN_KEY);
    const compact=matchMedia("(max-width:760px), (max-width:950px) and (max-height:500px) and (pointer:coarse)").matches;
    setOpen(savedOpen==null?!compact:savedOpen!=="0",false);
  } catch (e) { setOpen(true, false); }

  collapseBtn.addEventListener("click", () => {
    setOpen(root.classList.contains("collapsed"), true);
  });

  let y0 = 0, h0 = 0, active = false;
  handle.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    e.preventDefault();
    active = true; y0 = e.clientY;
    h0 = root.getBoundingClientRect().height;
    root.classList.add("resizing");
    try { handle.setPointerCapture(e.pointerId); } catch (err) {}
  });
  handle.addEventListener("pointermove", e => {
    if (active) applyHeight(h0 + (y0 - e.clientY), false);
  });
  const endResize = () => {
    if (!active) return;
    active = false;
    // Lire AVANT de réactiver la transition `height` (sinon le navigateur
    // renvoie l'ancienne valeur et le panneau revient à sa hauteur initiale).
    const h = root.getBoundingClientRect().height;
    root.classList.remove("resizing");
    applyHeight(h, true);
  };
  handle.addEventListener("pointerup", endResize);
  handle.addEventListener("pointercancel", endResize);

  // ── formatage ────────────────────────────────────────────────
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = v => (v == null || !isFinite(v)) ? null : v;

  function fmtPct(v) {
    if (v == null || !isFinite(v)) return "—";
    return (v >= 0 ? "+" : "") + (v * 100).toLocaleString("fr-FR", {
      minimumFractionDigits: 2, maximumFractionDigits: 2
    }) + " %";
  }
  function compact(v) {
    if (v == null || !isFinite(v)) return "—";
    const a = Math.abs(v);
    for (const [d, u] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]]) {
      if (a >= d) return (v / d).toFixed(2) + " " + u;
    }
    return v.toFixed(a < 1 ? 5 : a < 10 ? 3 : 2);
  }
  function stat(label, value, cls) {
    if (value == null || value === "") return "";
    return '<div class="wi-stat"><span>' + esc(label) + '</span><b' +
      (cls ? ' class="' + cls + '"' : "") + ">" + esc(value) + "</b></div>";
  }

  // ── rendu ────────────────────────────────────────────────────
  function render() {
    const st = window.TD.state;
    const pane = st.panes[window.TDRAW.getFocus()] || {};
    const entry = st.watchlist.find(w => w.id === sym);
    const q = st.quotes[sym] || null;
    const d = data && data.ok ? data : null;
    const rowQuote = num(q?.p) != null;
    const price = rowQuote ? q.p : num(d?.price);
    const chg = num(rowQuote?q.chg:d?.change);
    const market = pane.cls || entry?.cls || "";
    const fmtPrice = v=>window.TradeItChartFeed.formatPrice(v,market,"fr-FR");
    const cls = chg == null ? "" : (chg >= 0 ? "up" : "down");
    const delta = (price != null && chg != null) ? price - price / (1 + chg) : null;
    const currency = q?.currency || d?.currency || pane.currency ||
      (TD.isForex(sym) ? sym.replace(/=X$/,"").slice(-3) : TD.cryptoListing(sym)?.quote || "");
    const name = (d && d.name) || entry && entry.name || pane.name || sym;
    const exchange = (d && d.exchange) || "";
    const type = (d && d.type) || (entry && entry.cls) || "";
    const typeLabel = { spot: "Spot", stock: "Stock", etf: "ETF", fund: "Fund",
      index: "Index", forex: "Forex", crypto: "Crypto" }[type] || type;
    const vol = d && num(d.volume), avg = d && num(d.avgVolume);
    const ratio = (vol != null && avg > 0) ? Math.min(100, vol / avg * 100) : 0;
    const observation = rowQuote?q:d;
    const when = price==null?"Quote unavailable":window.TradeItChartFeed.quoteDetails(observation);

    let h = '<div class="wi-top">';
    h += '<div class="wi-sym">' + esc(sym) + "</div>";
    h += '<div class="wi-name">' + esc(name) + "</div>";
    h += '<div class="wi-tags">';
    if (exchange) h += "<span>" + esc(exchange) + "</span>";
    if (typeLabel) h += "<span>" + esc(typeLabel) + "</span>";
    h += "</div></div>";
    h += '<div class="wi-price-row"><div class="wi-price">' + esc(fmtPrice(price)) +
      " <small>" + esc(currency) + "</small></div>";
    h += '<div class="wi-change ' + cls + '">' +
      esc(delta == null ? "—" : (delta >= 0 ? "+" : "−") + fmtPrice(Math.abs(delta))) +
      " &nbsp; " + esc(fmtPct(chg)) + "</div></div>";
    // A recent response is not proof that a market is open. Show only the
    // source and observation time of the value actually displayed.
    h += '<div class="wi-status">' + esc(when) + "</div>";

    h += '<div class="wi-vol"><div class="wi-vol-cols"><div>' +
      '<span class="wi-lab">Volume</span><b>' + esc(compact(vol)) + "</b></div><div>" +
      '<span class="wi-lab">Avg. volume (30D)</span><b>' + esc(compact(avg)) +
      '</b></div></div><div class="wi-volbar"><i style="width:' + ratio.toFixed(1) +
      '%"></i><i></i></div></div>';

    if (d && d.facts && d.facts.length) {
      h += '<div class="wi-facts"><div class="wi-facts-head">✦ Key facts</div><p>' +
        esc(d.facts[0]) + "</p>";
      if (d.url) h += '<a href="' + esc(d.url) +
        '" target="_blank" rel="noopener">Keep reading ›</a>';
      h += "</div>";
    }

    const p = d && d.perf || {};
    h += '<div class="wi-stats"><div class="wi-stats-title">Key stats</div>';
    h += stat("Trading volume 24h", compact(vol));
    h += stat("Market capitalization", compact(d && d.marketCap));
    h += stat("Fully diluted market cap", compact(d && d.fdMarketCap));
    h += stat("Volume / Market Cap",
      (d && num(d.volMarketCap)) == null ? null : d.volMarketCap.toFixed(4));
    h += stat("P/E (TTM)", (d && num(d.pe)) == null ? null : d.pe.toFixed(2));
    h += stat("EPS (TTM)", (d && num(d.eps)) == null ? null : d.eps.toFixed(2));
    h += stat("Dividend yield", (d && num(d.yield)) == null ? null :
      (d.yield * 100).toFixed(2) + " %");
    const lo = d && num(d.low52), hi = d && num(d.high52);
    h += stat("52-week range", (lo == null || hi == null) ? null :
      fmtPrice(lo) + " – " + fmtPrice(hi));
    for (const [label, key] of [["Perf. 1W", "w"], ["Perf. 1M", "m"],
                                 ["Perf. YTD", "ytd"], ["Perf. 1Y", "y"]]) {
      if (num(p[key]) != null) h += stat(label, fmtPct(p[key]),
        p[key] >= 0 ? "up" : "down");
    }
    if (d && d.sector) h += stat("Sector", d.sector);
    if (d && d.industry) h += stat("Industry", d.industry);
    h += "</div>";

    if (!d) {
      const err = data && data.error;
      h += '<div class="wi-note">' +
        esc(err ? "TradingView: " + err : "TradingView information unavailable.") +
        "</div>";
    }
    content.innerHTML = h;
    const chart=window.TradeItYahooChart?.config(sym,pane?.cls);
    link.hidden=!chart;
    if(chart)link.href=chart.link;else link.removeAttribute("href");
    link.title=chart?.approximate?"Yahoo Finance chart · venue may differ":"Open "+sym+" chart on Yahoo Finance";
  }

  // ── chargement ───────────────────────────────────────────────
  let pending = null;
  async function update() {
    const st = window.TD.state;
    const focus = window.TDRAW.getFocus();
    const next = (st.panes[focus] && st.panes[focus].sym) || "";
    // Invalidate even when the next selection is cached or empty. Otherwise a
    // delayed response can overwrite the cached instrument and poison its link.
    if(next!==sym){ ++seq; sym=next; pending=null; data=null; }
    if(!next){content.replaceChildren();link.hidden=true;link.removeAttribute("href");return;}
    const hit = cache.get(next);
    if (hit && Date.now() - hit.t < TTL) {
      data = hit.data;
      render();
      return;
    }
    if(pending===next){render();return;}
    const mine = ++seq;
    pending=next;
    data = null;
    render();                                     // prix/nom immédiats, puis stats
    try {
      let j;
      if (TD.isForex(next) && window.TradeItForex) {
        const pair = window.TradeItForex.pair(next);
        const q = await window.TradeItForex.quote(next);
        j = {ok:true,currency:pair.quote,exchange:"ECB",source:"ECB via Frankfurter",type:"forex",referenceOnly:true,t:q.t,price:q.p,change:q.chg};
      } else {
        const requested=TD.isCrypto(next)?TD.mapCrypto(next):next;
        try{
          const res = await fetch(TD.dataRoot()+"/tv?s="+encodeURIComponent(requested),{cache:"no-store"});
          j = await res.json();
        }catch{ j={ok:false,error:"information unavailable"}; }
        if(mine!==seq||sym!==next)return;
        if(!j?.ok && window.TradeItBrowserMarket) j=(await window.TradeItBrowserMarket.info(requested).catch(()=>null))||j;
      }
      if (mine !== seq || sym!==next) return;
      if(cache.size>=100&&!cache.has(next))cache.delete(cache.keys().next().value);
      cache.set(next, { t: Date.now(), data: j });
      data = j;
    } catch (e) {
      if (mine !== seq || sym!==next) return;
      data = { ok: false, error: "information unavailable" };
    } finally {
      if(mine===seq)pending=null;
    }
    if (raf) cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { raf = 0; if(mine===seq&&sym===next)render(); });
  }

  window.TDINFO = { update, render };
})();
