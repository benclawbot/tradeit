/* ════════════════════════════════════════════════════════════
   TradeIt — application (2 panneaux A/B, recherche, watchlist,
   indicateurs, dessins, persistance)
   ============================================================
   État : window.TD.state = { panes: {A, B}, watchlist, auto }.
   Persistance :
     - data/watchlist.json  (moteur 8805, debounce 600 ms)
     - data/layout.json     (moteur 8805, debounce 800 ms)
     - data/drawings/<SYM>.json — UN FICHIER PAR SYMBOLE :
       {symbol, notes, tf:{'*':[dessins partagés à tous les TF]}} (8805, immédiat)
   Lecture des fichiers : serveur statique 8005 (data/*.json).
   ════════════════════════════════════════════════════════════ */
(function main() {
  "use strict";

  // ── état ──────────────────────────────────────────────────────
  const state = {
    panes: {},       // A/B → {chart, el, sym, cls, name, currency, interval,
                     //        indicators:Set, indPane:{name→paneId}, meta}
    view: "1",       // "1" | "2" — nombre de charts affichés (défaut : 1)
    sameSym: false,  // les 2 panneaux affichent le même symbole (TF distincts)
    syncingCrosshair: false,
    quotes: {},      // sym → {p, chg, t} — cotation du jour (favoris)
    sideSort: { key: "code", dir: 1 },   // tri du panneau Favoris (1 = asc)
    preferredView: "1", // A compact viewport may temporarily display one of two panes.
    sideCollapsed: true,
    toolsCollapsed: true,               // menu outils de dessin (gauche)
    valueCache: Object.create(null),                      // SYM → fichier valeur (drawings/<SYM>.json)
    watchlists: [[], [], []],
    watchNames: ["Watchlist 1","Watchlist 2","Watchlist 3"],
    watchMeta: [null, null, null],
    foldedGroups: [new Set(),new Set(),new Set()],
    wlActive: 0,           // liste affichée (0, 1 ou 2)
    watchlist: [],         // alias de la liste active (voir setWatchlist)
    auto: false,
    timer: null,
    lastUpdate: 0
  };
  window.TD.state = state;

  // Indicateurs proposés dans le menu déroulant.
  //  - VOL : seul indicateur NATIF conservé (volume).
  //  - les autres sont fournis par l'interpréteur Pine : chaque script
  //    .pine du dossier indicators/ est chargé puis ajouté ici par
  //    pine-loader.js (avant l'application du layout sauvegardé).
  // main: tracé sur le panneau bougies ; sinon panneau oscillateur dédié.
  const INDICATORS = [
    { name: "VOL", main: false, label: "Volume" }
  ];
  window.TD.INDICATORS = INDICATORS;
  const DEFAULT_WATCHLIST = [
    { id: "AAPL",    name: "Apple Inc.",              cls: "stock" },
    { id: "VOO",     name: "Vanguard S&P 500 ETF",    cls: "etf" },
    { id: "XEYX.DE", name: "BNP P.Easy CAC 40 ESG",   cls: "etf" },
    { id: "MC.PA",   name: "LVMH",                    cls: "stock" },
    { id: "BTCUSDT", name: "Bitcoin / Tether",        cls: "crypto" },
    { id: "ETHUSDT", name: "Ethereum / Tether",       cls: "crypto" },
    { id: "USDCHF=X", name: "US Dollar / Swiss Franc", cls: "forex" },
    { id: "EURCHF=X", name: "Euro / Swiss Franc",      cls: "forex" }
  ];

  const $ = sel => document.querySelector(sel);
  let msgTimer = null;

  // Un seul « commit » de géométrie par frame : resize(), marges verticales
  // et marge droite sont regroupés dans commitChartGeometry() (plus bas).
  // Les messages font varier la hauteur de la barre d'état → on reprogramme
  // ce commit au lieu de redessiner directement les charts.
  let geomRaf = 0;
  function scheduleGeometry() {
    if (geomRaf) return;
    geomRaf = requestAnimationFrame(() => {
      geomRaf = 0;
      commitChartGeometry();
    });
  }

  function msg(text, cls) {
    const el = $("#msg");
    el.textContent = text || "";
    el.className = cls || "";
    const empty = !text;
    const bar = document.querySelector(".statusbar");
    if (bar) bar.classList.toggle("no-msg", empty);
    document.body.classList.toggle("no-status", empty);
    scheduleGeometry();
    if (msgTimer) clearTimeout(msgTimer);
    if (text) msgTimer = setTimeout(() => {
      el.textContent = ""; el.className = "";
      if (bar) bar.classList.add("no-msg");
      document.body.classList.add("no-status");
      scheduleGeometry();
    }, 8000);
  }
  window.TD.msg = msg;   // utilisé aussi par drawings.js (statut des dessins)
  window.TD.commitGeometry = commitChartGeometry;   // idem : drag du panneau Outils
  msg("");               // barre d'état repliée tant qu'il n'y a rien à afficher

  function stamp() {
    const d = new Date();
    const p = n => String(n).padStart(2, "0");
    $("#src").textContent = "TradeIt v1.2 · updated " +
      p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  }

  /** Format de l'axe des temps : il dépend du timeframe, pas de la plage
      visible. On remplace complètement les ticks de KLineChart (qui formatte
      en MM-DD / YYYY-MM) et on prolonge la grille dans la marge « futur ». */
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const pad2 = n => String(n).padStart(2, "0");

  function tickMode(interval) {
    switch (interval) {
      case "1mo": case "1M": case "1wk": case "1w": return "year";
      case "1d": return "month";
      case "4h": return "day";
      case "1h": case "30m": return "hour";
      case "15m": return "half";
      default: return "day";
    }
  }

  /** Plage visible en jours. Le bouton surbrillant donne la valeur exacte,
      mais il est effacé au premier zoom/pan manuel : on retombe alors sur
      l'intervalle réellement affiché, pour que le formatage suive la vue. */
  function visibleRangeDays(id) {
    const btn = document.querySelector("#ranges" + id + " .range-btn.on");
    if (btn) return btn.dataset.days === "all" ? null : Number(btn.dataset.days);
    const p = state.panes[id];
    if (!p) return null;
    const c = p.chart, data = c.getDataList();
    if (data.length < 2) return null;
    const vr = c.getVisibleRange();
    const i0 = Math.max(0, Math.min(data.length - 1,
      Math.floor(vr.realFrom != null ? vr.realFrom : vr.from)));
    const i1 = Math.max(0, Math.min(data.length - 1,
      Math.ceil(vr.realTo != null ? vr.realTo : vr.to)));
    return (data[i1].timestamp - data[i0].timestamp) / 86400000;
  }

  /** Repères de mois sur les axes hebdomadaires (1w/1wk). Chaque entrée est
      { month: Date.getMonth(), text: libellé ('' = grille sans titre),
        at: 'start' | 'end' }.
      3Y : avril, juillet, octobre en début de mois → cadence régulière
      de 3 mois avec les années en janvier. 5Y : fin juin. */
  function extraMonthsFor(id) {
    const days = visibleRangeDays(id);
    if (days == null) return [];
    if (days >= 1500 && days <= 2100)
      return [{ month: 5, text: "Jun", at: "end" }];
    if (days >= 950 && days <= 1250) return [
      { month: 3, text: "Apr", at: "start" },
      { month: 6, text: "Jul", at: "start" },
      { month: 9, text: "Oct", at: "start" }
    ];
    return [];
  }

  /** Clé de la transition qui crée une graduation : année, mois, jour,
      heure pleine ou demi-heure. */
  function tickKey(mode, d) {
    switch (mode) {
      case "year": return d.getFullYear();
      case "month": return d.getFullYear() + "-" + d.getMonth();
      case "day": return d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate();
      case "hour": return tickKey("day", d) + "-" + d.getHours();
      case "half": return tickKey("hour", d) + "-" + (d.getMinutes() < 30 ? 0 : 1);
      default: return tickKey("day", d);
    }
  }

  function tickText(mode, d, showExtra) {
    switch (mode) {
      case "year":
        return String(d.getFullYear());
      case "month":
        // Mois seul + année au début de l'année (ou à la fin si aucun tick
        // de janvier n'est visible dans cette année).
        return MONTHS[d.getMonth()] + (showExtra ? " " + d.getFullYear() : "");
      case "day":
        // Jour seul + mois au début du mois (ou à la fin si le 1er est sauté).
        return String(d.getDate()) + (showExtra ? " " + MONTHS[d.getMonth()] : "");
      case "hour":
        // Minuit = 24 h → on affiche le jour du mois, pas "00".
        return d.getHours() === 0 ? String(d.getDate()) : pad2(d.getHours());
      case "half":
        if (d.getHours() === 0 && d.getMinutes() < 30) return String(d.getDate());
        return pad2(d.getHours()) + ":" + (d.getMinutes() < 30 ? "00" : "30");
      default:
        return String(d.getDate());
    }
  }

  /** Décide où porter l'information supplémentaire (année pour le mode mois,
      mois pour le mode jour) : au 1er janvier / 1er du mois si ce tick existe
      parmi ceux qu'on affiche, sinon au dernier tick du groupe (jour).
      Pour les mois, l'année va UNIQUEMENT sur janvier, sans repli. */
  function markExtra(kept, mode, id) {
    const marked = new Set();
    if (mode === "month") {
      const groups = new Map();
      kept.forEach((c, i) => {
        const y = c.d.getFullYear();
        if (!groups.has(y)) groups.set(y, []);
        groups.get(y).push(i);
      });
      groups.forEach(idxs => {
        // L'année ne s'affiche que sur janvier, jamais en fin d'année.
        const jan = idxs.find(i => kept[i].d.getMonth() === 0);
        if (jan !== undefined) marked.add(jan);
      });
    } else if (mode === "day") {
      const groups = new Map();
      kept.forEach((c, i) => {
        const k = c.d.getFullYear() + "-" + c.d.getMonth();
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(i);
      });
      const list = [...groups.values()];
      list.forEach((idxs, gi) => {
        const first = idxs.find(i => kept[i].d.getDate() === 1);
        if (first !== undefined) { marked.add(first); return; }
        // Pas de 1er affiché : on marque la fin du mois, sauf si le mois
        // suivant porte déjà son propre libellé sur son premier jour
        // (sinon on aurait deux noms de mois côte à côte).
        const next = list[gi + 1];
        const nextHasFirst = next && next.some(i => kept[i].d.getDate() === 1);
        if (!nextHasFirst) marked.add(idxs[idxs.length - 1]);
      });
    }
    return marked;
  }

  function buildTimeTicks(ctx, id) {
    const fallback = (ctx.defaultTicks || []).slice();
    const p = state.panes[id];
    if (!p) return fallback;
    const chart = p.chart, ts = chart.getChartStore().getTimeScaleStore();
    const data = chart.getDataList();
    if (data.length < 2) return fallback;
    const width = (ctx.bounding && ctx.bounding.width) || 0;
    const last = data.length - 1;
    const iv = data[last].timestamp - data[last - 1].timestamp;
    if (!(iv > 0)) return fallback;
    const mode = tickMode(p.interval);
    const minPx = mode === "year" ? 62
      : mode === "month" ? 46
        : mode === "day" ? 38 : 46;
    const vr = chart.getVisibleRange();
    const from = Math.max(0, Math.min(last, vr.realFrom != null ? vr.realFrom : vr.from));

    // Repères de mois sur les bougies hebdo (selon la plage visible).
    const extra = mode === "year" ? extraMonthsFor(id) : [];
    // Candidats : premier tick visible + chaque franchissement de frontière.
    const cands = [];
    let prevKey = null, prevDate = null;
    for (let i = from; i <= from + 5000; i++) {
      const coord = ts.dataIndexToCoordinate(i);
      if (coord > width - 2) break;
      const val = i < data.length ? data[i].timestamp
        : data[last].timestamp + (i - last) * iv;
      const d = new Date(val);
      const key = tickKey(mode, d);
      if (key !== prevKey) {
        cands.push({ coord, value: val, d, kind: "main" });
        prevKey = key;
      } else if (extra.length && prevDate &&
                 (d.getFullYear() !== prevDate.getFullYear() ||
                  d.getMonth() !== prevDate.getMonth())) {
        // `at:'end'` marque le mois qui se termine (tick sur le mois suivant) ;
        // `at:'start'` marque le mois qui commence (tick sur sa 1ʳᵉ barre).
        const e = extra.find(x => x.month ===
          (x.at === "start" ? d.getMonth() : prevDate.getMonth()));
        if (e) cands.push({ coord, value: val, d,
          kind: e.text ? "month" : "grid", text: e.text });
      }
      prevDate = d;
    }
    if (!cands.length) return fallback;

    // Espacement minimal (plus serré pour les repères de mois), puis libellés.
    const kept = [];
    let prevCoord = -Infinity;
    // Quand des repères de mois sont ajoutés, on resserre les espacements
    // pour que les années et les mois puissent cohabiter sur le même axe.
    const yearNeed = extra.length ? 36 : minPx;
    const monthNeed = extra.length ? 26 : 38;
    cands.forEach((c, idx) => {
      const isExtra = c.kind === "month" || c.kind === "grid";
      const need = isExtra ? monthNeed : yearNeed;
      if (c.coord - prevCoord < need) return;
      // Un repère de mois ne doit pas faire sauter l'année suivante.
      if (isExtra) {
        const nextYear = cands.slice(idx + 1).find(x => x.kind === "main");
        if (nextYear && nextYear.coord - c.coord < yearNeed) return;
      }
      kept.push(c);
      prevCoord = c.coord;
    });
    const marked = markExtra(kept, mode, id);
    return kept.map((c, i) => ({
      text: c.kind === "month" || c.kind === "grid"
        ? c.text : tickText(mode, c.d, marked.has(i)),
      coord: c.coord, value: c.value
    }));
  }

  function registerExtendedXAxis() {
    ["A", "B"].forEach(id => klinecharts.registerXAxis({
      name: "ext_" + id,
      createTicks: ctx => buildTimeTicks(ctx, id)
    }));
  }

  /** Légendes du tooltip du chart : les cinq premières lignes sont celles
      de KLineChart ; la ligne Volume prend la couleur hausse/baisse de la
      bougie survolée. */
  /** Volume abrégé K / M / B avec une décimale (comme le formatage natif). */
  function compactVolume(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return "n/a";
    const a = Math.abs(n);
    if (a >= 1e9) return (n / 1e9).toFixed(1) + "B";
    if (a >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (a >= 1e3) return (n / 1e3).toFixed(1) + "K";
    return n.toFixed(1);
  }

  function candleTooltipLegends(info, styles, referenceOnly) {
    if(referenceOnly) return [{title:"date",value:"{time}"},{title:"reference rate",value:"{close}"}];
    const cur = (info && info.current) || {};
    const up = Number(cur.close) >= Number(cur.open);
    const mark = (styles && styles.priceMark && styles.priceMark.last) || {};
    const color = up ? mark.upColor : mark.downColor;
    const volumeText = compactVolume(cur.volume);
    return [
      { title: "time", value: "{time}" },
      { title: "open", value: "{open}" },
      { title: "high", value: "{high}" },
      { title: "low", value: "{low}" },
      { title: "close", value: "{close}" },
      { title: "volume", value: { text: volumeText, color } }
    ];
  }

  // ── panneaux : création ───────────────────────────────────────
  function initPane(id) {
    const el = $("#chart" + id);
    const p = {
      chart: klinecharts.init(el, {
        types: [{ type: "candle_solid" }],
        locale: "en-US"
      }),
      el,
      sym: null, cls: "stock", name: "", currency: "",
      interval: "1d", scale: "normal",   // "normal" | "log" (échelle de prix)
      dtype: "candle_solid",             // "candle_solid" | "ohlc" | "area"
      baseBarSpace: null,                // largeur de bougie du réglage par défaut
      indicators: new Set(),
      indPane: {},
      indParams: {},          // nom Pine → { inputId: valeur } (par panneau)
      indStyles: {},          // nom Pine → { plots:{}, fills:{} } (par panneau)
      chips: {},          // nom d'indicateur → chip de CE panneau (INDICATORS est partagé)
      meta: null,
      loading: false
    };
    state.panes[id] = p;
    const legend = $("#legend-" + id);
    const legendButton = legend.querySelector("button");
    try { p.legendCollapsed = localStorage.getItem("tradeit.indicatorLegend." + id) === "collapsed"; } catch {}
    legendButton.addEventListener("click", () => {
      p.legendCollapsed = !p.legendCollapsed;
      try {localStorage.setItem("tradeit.indicatorLegend." + id,p.legendCollapsed?"collapsed":"expanded");} catch {}
      updateIndicatorLegend(id);
    });
    p.legend = legend;
    window.TradeItPinch?.attach({chart:p.chart,el});
    window.TradeItChartAutoAxis?.install(p.chart);
    applyPriceGap(id);
    p.chart.setStyles(document.documentElement.classList.contains("theme-light") ? CHART_THEME_LIGHT : CHART_THEME_DARK);
    // Légendes : les icônes occupent la gauche (12-45 px), le texte démarre à
    // 54 px via offsetLeft (appliqué une seule fois) plutôt que via marginLeft
    // (appliqué à chaque valeur) — sinon les valeurs étaient très espacées.
    p.chart.setStyles({
      candle: {
        tooltip: {
          offsetLeft: 46, text: { marginRight: 4 },
          // Volume coloré selon le sens de la bougie survolée.
          custom: (info,styles) => candleTooltipLegends(info,styles,p.meta?.referenceOnly)
        }
      },
      indicator: { tooltip: { showRule: p.legendCollapsed ? "none" : "always", offsetLeft: 46, text: { marginLeft: 8, marginRight: 4 } } }
    });
    // Ordre des étiquettes de prix sur l'axe Y : échelle (déjà dessinée en
    // premier), puis ligne de prix, puis cours courant au-dessus de tout.
    try {
      const yw = p.chart.getDrawPaneById("candle_pane").getYAxisWidget();
      const overlayDraw = yw.updateOverlay;
      yw.updateOverlay = function (ctx) {
        // Rien à dessiner sur l'axe Y tant que les bougies ne sont pas là
        // (le crosshair KLineChart lit un prix sur une liste vide).
        const data = p.chart.getDataList();
        if (!data || !data.length) return;
        overlayDraw.call(this, ctx);
        if (this._candleLastPriceLabelView) this._candleLastPriceLabelView.draw(ctx);
      };
    } catch (e) {}
    // Échelle en pourcentage : ligne de niveau 0 % en trait tiré, blanche
    // pâle, visible UNIQUEMENT dans ce mode. KLineChart prend pour base la
    // clôture de la 1re bougie visible — on la convertit en pixel à chaque
    // redraw, donc la ligne suit le zoom/le défilement.
    try {
      const mw = p.chart.getDrawPaneById("candle_pane")._mainWidget;
      const origMain = mw.updateMain.bind(mw);
      mw.updateMain = function (ctx) {
        origMain(ctx);
        if (p.scale !== "percentage") return;
        const base = p.chart.getChartStore().getVisibleFirstData();
        if (!base || !Number.isFinite(base.close)) return;
        const yAxis = p.chart.getDrawPaneById("candle_pane").getAxisComponent();
        const y = yAxis && yAxis.convertToPixel(base.close);
        if (!Number.isFinite(y)) return;
        const width = mw.getBounding().width;
        const light = document.documentElement.classList.contains("theme-light");
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = light ? "rgba(50,56,66,0.38)" : "rgba(225,228,234,0.45)";
        ctx.beginPath();
        ctx.moveTo(0, Math.round(y) + 0.5);
        ctx.lineTo(width, Math.round(y) + 0.5);
        ctx.stroke();
        ctx.restore();
      };
    } catch (e) {}
    // axe X étendu : dates aussi dans la zone future (après la dernière bougie)
    const xp = p.chart.getXAxisPane();
    xp.setOptions({ axisOptions: { name: "ext_" + id, scrollZoomEnabled: true } });
    const ax = xp.getAxisComponent();
    if (ax && ax.buildTicks) ax.buildTicks(true);
    p.chart.subscribeAction("onDataReady", () => {
      // Un bouton de plage vient de régler le zoom : ne pas l'écraser avec
      // le zoom mémorisé du symbole (onDataReady peut arriver après le nôtre).
      if (p.rangeLock) return;
      restoreZoom(id);   // dernier zoom du symbole (ou défaut)
      p.chart.setOffsetRightDistance(futureMargin(p.chart));
    });
    p.chart.subscribeAction("onCrosshairChange", ch => onCrosshairChange(id, ch));

    // ⚙ dans la légende du panneau Pine → ouvre les réglages de ce script.
    p.chart.subscribeAction("onTooltipIconClick", ev => {
      if (!ev || ev.iconId !== "pine-settings" || !ev.indicatorName) return;
      const cfg = INDICATORS.find(c => c.name === ev.indicatorName);
      if (!cfg) return;
      // Le ⚙ du menu est dans une liste fermée (rect 0) : on ancre le dialogue
      // sur le bouton du menu déroulant, toujours visible.
      const anchor = document.querySelector("#ind" + id + " .ind-dd-btn");
      if (anchor) {
        paramPopupOpenedAt = Date.now();
        openParamPopup(id, cfg, anchor);
      }
    });

    // select timeframe
    const tf = $("#tf" + id);
    tf.addEventListener("change", () => {
      if (!tfList(id).includes(tf.value)) return;   // valeur vide/invalide → ignoré
      clearActiveRange(id);
      p.pendingRange=null; p.pendingRangeAll=false;
      p.interval = tf.value;
      updateTfSelect(id);
      loadPane(id);
      saveLayoutSoon();
    });

    // Copie en boutons du menu déroulant : accès direct à 1H / 4H / D.
    const tfq = $("#tfq" + id);
    [["1h", "1H"], ["4h", "4H"], ["1d", "D"]].forEach(([value, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tf-quick-btn";
      b.dataset.tf = value;
      b.textContent = label;
      b.title = "Timeframe " + label;
      b.addEventListener("click", () => {
        if (tf.value === value) return;
        tf.value = value;
        tf.dispatchEvent(new Event("change", { bubbles: true }));
      });
      tfq.appendChild(b);
    });

    // échelle normale / log / pourcentage
    $("#scale" + id).addEventListener("click", () => cycleScale(id));
    $("#af" + id).addEventListener("click", () => autoFill(id));

    // type d'affichage (bougies / barres / ligne)
    setupDTypeDropdown(id);
    $("#dtype" + id).addEventListener("change", e => setChartType(id, e.target.value));

    // échelle de temps en bas du chart
    const rangeHost = $("#ranges" + id);
    if (rangeHost) {
      RANGES.forEach(([label, days, kind]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "range-btn";
        b.textContent = label;
        b.dataset.days = days === null ? "all" : String(days);
        b.title = "Show " + label;
        b.addEventListener("click", ev => { ev.stopPropagation(); applyRange(id, days, kind); });
        rangeHost.appendChild(b);
      });
    }
    // Zoom/scroll manuels (molette, glisser) → la plage choisie n'est plus
    // active. KLineChart garde sinon l'état « clic sur point » du dernier
    // dessin posé : les poignées « ouvertes » réapparaissent au zoom suivant.
    el.addEventListener("wheel", () => {
      clearActiveRange(id);
      if (TDRAW.clearEventState) TDRAW.clearEventState(id);
    }, { passive: true });
    el.addEventListener("pointermove", e => {
      if (!e.buttons) return;
      clearActiveRange(id);
      const store = p.chart.getChartStore().getOverlayStore();
      const click = store.getClickInstanceInfo && store.getClickInstanceInfo();
      const pressed = store.getPressedInstanceInfo && store.getPressedInstanceInfo();
      // On ne touche pas à l'état pendant le glisser d'un point de dessin.
      if (click && click.instance && (!pressed || !pressed.instance) &&
          TDRAW.clearEventState) TDRAW.clearEventState(id);
    }, { passive: true });

    // indicateurs — liste déroulante (remplace la rangée de chips :
    // libère de l'espace dans le menu du panneau)
    const bar = $("#ind" + id);
    const dd = document.createElement("div");
    dd.className = "ind-dd-box";
    const btn = document.createElement("button");
    btn.className = "ind-dd-btn";
    btn.title = "Indicators — show/hide in this pane";
    btn.setAttribute("aria-label","Indicators, pane " + id);
    btn.setAttribute("aria-expanded","false");
    const caret = document.createElement("span");
    caret.className = "ind-dd-caret";
    caret.textContent = "▾";
    const badge = document.createElement("span");
    badge.className = "ind-dd-count hidden";
    btn.innerHTML =
      '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" ' +
      'stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="1.2" y="2.2" width="13.6" height="11.6" rx="1.2"/>' +
      '<path d="M3 10.2l2.5-2.9 2.2 1.7 3.3-4.4"/>' +
      '<path d="M8.7 4.6H11v2.3"/>' +
      '<path d="M3.6 12.1v-1.8M5.8 12.1v-3M8 12.1v-2.1"/>' +
      '</svg>';
    btn.appendChild(caret);
    btn.appendChild(badge);
    const list = document.createElement("div");
    list.className = "ind-dd-list hidden";
    p.indList = list;
    buildIndicatorItems(id);
    dd.appendChild(btn);
    dd.appendChild(list);
    bar.appendChild(dd);
    p.dd = { btn, list, badge };
    btn.addEventListener("click", ev => {
      ev.stopPropagation();
      const willOpen = list.classList.contains("hidden");
      closeIndDropdowns();
      if (willOpen) {
        list.classList.remove("hidden");
        btn.classList.add("open");
        btn.setAttribute("aria-expanded","true");
      }
    });
    // (les outils de dessin sont dans le menu GAUCHE global — #toolsmenu)
  }

  // ── paramètres des scripts Pine (input()) ─────────────────────
  let paramPopup = null;
  let paramPopupOpenedAt = 0;   // évite que le clic sur l'icône referme le popup
  function closeParamPopup() {
    if (paramPopup) { paramPopup.remove(); paramPopup = null; }
  }

  function swatchButton(color, title, defColor) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pp-swatch";
    b.style.backgroundColor = color;
    b.dataset.color = color;
    b.dataset.def = defColor || color;
    b.title = title;
    b.addEventListener("click", () => {
      if (!window.TDCOLOR) return;
      const hex = /^#[0-9a-f]{6}$/i.test(color) ? color : "#8a8f98";
      window.TDCOLOR.open({
        color: hex, anchor: b, title: title,
        onPick: c => { b.style.backgroundColor = c; b.dataset.color = c; }
      });
    });
    return b;
  }

  /** Onglet Style : une ligne par plot/fill du script, générée depuis ses
      métadonnées (describe()). Renvoie {el, collect(), reset()}. */
  function buildStylePanel(cfg, saved) {
    const el = document.createElement("div");
    el.className = "pp-panel pp-style hidden";
    const ctrl = { plots: {}, fills: {} };
    const savedPlots = (saved && saved.plots) || {};
    const savedFills = (saved && saved.fills) || {};

    const mkRow = (title, visible, controls) => {
      const row = document.createElement("div");
      row.className = "pp-style-row";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = visible;
      cb.className = "pp-style-check";
      const n = document.createElement("span");
      n.className = "pp-name";
      n.textContent = title;
      const box = document.createElement("span");
      box.className = "pp-style-ctrl";
      controls.forEach(c => box.appendChild(c));
      row.appendChild(cb); row.appendChild(n); row.appendChild(box);
      el.appendChild(row);
      return cb;
    };

    (cfg.plots || []).forEach(pl => {
      if (pl.isShape && String(pl.shape || "").indexOf("triangle") >= 0) return;
      const ov = savedPlots[pl.key] || {};
      const color = ov.color || (typeof pl.color === "string" ? pl.color : "#8a8f98");
      const sw = swatchButton(color, (pl.title || pl.key) + " color",
        typeof pl.color === "string" ? pl.color : "#8a8f98");
      const resetColor = document.createElement("button");
      resetColor.type = "button";
      resetColor.className = "pp-style-reset";
      resetColor.textContent = "R";
      resetColor.title = "Reset this color to the script default";
      resetColor.addEventListener("click", ev => {
        ev.stopPropagation();
        // Une seule couleur : les autres réglages de la ligne sont gardés.
        sw.dataset.color = sw.dataset.def;
        sw.style.backgroundColor = sw.dataset.def;
      });
      const sel = document.createElement("select");
      sel.className = "pp-style-select";
      [["native", "Native"], ["solid", "Solid"], ["dashed", "Dashed"], ["dotted", "Dotted"]]
        .forEach(([v, t]) => {
          const o = document.createElement("option");
          o.value = v; o.textContent = t;
          if (v === (ov.dash || "native")) o.selected = true;
          sel.appendChild(o);
        });
      // Épaisseur du trait (size KLineChart) — 1 à 5 px, défaut = linewidth Pine.
      const wsel = document.createElement("select");
      wsel.className = "pp-style-width";
      wsel.title = "Line width";
      const defWidth = Number.isFinite(pl.linewidth) && pl.linewidth > 0
        ? pl.linewidth : 1;
      wsel.dataset.def = String(defWidth);
      for (let w = 1; w <= 5; w++) {
        const o = document.createElement("option");
        o.value = String(w); o.textContent = String(w);
        if (w === (ov.width !== undefined ? Number(ov.width) : defWidth)) o.selected = true;
        wsel.appendChild(o);
      }
      const controls = [sw, resetColor, sel, wsel];
      let val = null;
      if (Number.isFinite(pl.value)) {
        val = document.createElement("input");
        val.type = "number";
        val.className = "pp-style-value";
        val.dataset.def = pl.value;
        val.value = ov.value !== undefined ? ov.value : pl.value;
        controls.push(val);
      }
      const cb = mkRow(pl.title || pl.key, ov.visible !== false, controls);
      ctrl.plots[pl.key] = { cb, sw, sel, wsel, val };
    });

    (cfg.fills || []).forEach((fl, i) => {
      const ov = savedFills[i] || {};
      const color = ov.color || (typeof fl.color === "string" ? fl.color : "#8a8f98");
      const sw = swatchButton(color, "Fill " + (i + 1) + " color",
        typeof fl.color === "string" ? fl.color : "#8a8f98");
      const controls = [sw];
      let topSw = null, botSw = null;
      if (fl.gradient) {
        topSw = swatchButton(ov.topColor || fl.topColor || "#8a8f98", "Gradient top",
          fl.topColor || "#8a8f98");
        botSw = swatchButton(ov.bottomColor || fl.bottomColor || "#8a8f98", "Gradient bottom",
          fl.bottomColor || "#8a8f98");
        controls.push(topSw, botSw);
      }
      const cb = mkRow("Fill " + (i + 1), ov.visible !== false, controls);
      ctrl.fills[i] = { cb, sw, topSw, botSw };
    });

    return {
      el,
      collect() {
        const plots = {}, fills = {};
        Object.keys(ctrl.plots).forEach(key => {
          const c = ctrl.plots[key];
          plots[key] = {
            visible: c.cb.checked,
            color: c.sw.dataset.color,
            dash: c.sel.value,
            width: Number(c.wsel.value),
            value: c.val ? Number(c.val.value) : undefined
          };
        });
        Object.keys(ctrl.fills).forEach(i => {
          const c = ctrl.fills[i];
          fills[i] = {
            visible: c.cb.checked, color: c.sw.dataset.color,
            topColor: c.topSw ? c.topSw.dataset.color : undefined,
            bottomColor: c.botSw ? c.botSw.dataset.color : undefined
          };
        });
        const plotValues = {};
        Object.keys(plots).forEach(k => {
          if (Number.isFinite(plots[k].value)) plotValues[k] = plots[k].value;
        });
        return { plots, fills, plotValues };
      },
      reset() {
        el.querySelectorAll(".pp-swatch").forEach(s => {
          s.dataset.color = s.dataset.def;
          s.style.backgroundColor = s.dataset.def;
        });
        Object.keys(ctrl.plots).forEach(key => {
          const c = ctrl.plots[key];
          c.cb.checked = true; c.sel.value = "native";
          c.wsel.value = c.wsel.dataset.def;
          if (c.val) c.val.value = c.val.dataset.def;
        });
        Object.keys(ctrl.fills).forEach(i => { ctrl.fills[i].cb.checked = true; });
      }
    };
  }

  function openParamPopup(id, cfg, anchor) {
    closeParamPopup();
    const p = state.panes[id];
    if (!p) return;
    const defs = (cfg.inputs || []).filter(i => !i.hidden);
    const vals = Object.assign({}, p.indParams[cfg.name] || {});
    const styleSaved = p.indStyles[cfg.name] || {};
    const pop = document.createElement("div");
    pop.className = "pine-params";
    pop.addEventListener("click", e => e.stopPropagation());
    const title = document.createElement("div");
    title.className = "pp-title";
    title.textContent = cfg.label || cfg.name;
    const close = document.createElement("button");
    close.type = "button";
    close.className = "pp-title-close";
    close.textContent = "×";
    close.title = "Close without saving";
    close.addEventListener("click", ev => {
      ev.stopPropagation();
      closeParamPopup();
    });
    title.appendChild(close);
    pop.appendChild(title);

    const tabs = document.createElement("div");
    tabs.className = "pp-tabs";
    const inputPanel = document.createElement("div");
    inputPanel.className = "pp-panel pp-fields";
    const stylePanel = buildStylePanel(cfg, styleSaved);
    const tabDefs = [
      ["Inputs", inputPanel],
      ["Style", stylePanel.el]
    ];
    tabDefs.forEach(([label, panel], i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pp-tab" + (i === 0 ? " on" : "");
      b.textContent = label;
      b.addEventListener("click", () => {
        tabDefs.forEach(([, pn]) => pn.classList.add("hidden"));
        tabs.querySelectorAll(".pp-tab").forEach(x => x.classList.remove("on"));
        panel.classList.remove("hidden");
        b.classList.add("on");
      });
      tabs.appendChild(b);
      panel.classList.toggle("hidden", i !== 0);
      pop.appendChild(panel);
    });

    defs.forEach(inp => {
      const row = document.createElement("label");
      row.className = "pp-row";
      const name = document.createElement("span");
      name.className = "pp-name";
      name.textContent = inp.title || inp.id;
      const cur = vals[inp.id] !== undefined ? vals[inp.id] : inp.defval;
      let ctrl;
      if (inp.type === "bool") {
        ctrl = document.createElement("input");
        ctrl.type = "checkbox";
        ctrl.checked = !!cur;
      } else if (inp.options && inp.options.length) {
        ctrl = document.createElement("select");
        inp.options.forEach(o => {
          const op = document.createElement("option");
          op.value = o; op.textContent = o;
          if (String(o) === String(cur)) op.selected = true;
          ctrl.appendChild(op);
        });
      } else {
        ctrl = document.createElement("input");
        ctrl.type = inp.type === "number" ? "number" : "text";
        if (inp.type === "number") {
          if (inp.minval !== undefined) ctrl.min = inp.minval;
          if (inp.maxval !== undefined) ctrl.max = inp.maxval;
          if (inp.step !== undefined) ctrl.step = inp.step;
        }
        ctrl.value = cur;
      }
      ctrl.dataset.input = inp.id;
      row.appendChild(name);
      row.appendChild(ctrl);
      inputPanel.appendChild(row);
    });

    const foot = document.createElement("div");
    foot.className = "pp-foot";
    let resetAll = false;
    const reset = document.createElement("button");
    reset.type = "button"; reset.textContent = "Defaults";
    reset.title = "Restore script defaults";
    const apply = document.createElement("button");
    apply.type = "button"; apply.textContent = "Apply";
    reset.addEventListener("click", () => {
      inputPanel.querySelectorAll("[data-input]").forEach(c => {
        const inp = defs.find(x => x.id === c.dataset.input);
        if (!inp) return;
        if (c.type === "checkbox") c.checked = !!inp.defval;
        else c.value = inp.defval;
      });
      stylePanel.reset();
      resetAll = true;
    });
    apply.addEventListener("click", () => {
      const next = {};
      inputPanel.querySelectorAll("[data-input]").forEach(c => {
        const inp = defs.find(x => x.id === c.dataset.input);
        if (!inp) return;
        next[inp.id] = inp.type === "bool" ? c.checked
          : inp.type === "number" ? Number(c.value) : c.value;
      });
      p.indParams[cfg.name] = next;
      p.indStyles[cfg.name] = resetAll ? {} : stylePanel.collect();
      if (p.indicators.has(cfg.name)) {
        if (p.indPane[cfg.name]) p.chart.removeIndicator(p.indPane[cfg.name], cfg.name);
        const conf = indicatorConfig(cfg, next, p.indStyles[cfg.name], id);
        const paneId = cfg.main
          ? p.chart.createIndicator(conf, true, { id: "candle_pane" })
          : p.chart.createIndicator(conf, true);
        p.indPane[cfg.name] = paneId;
      }
      saveLayoutNow();   // persistence immédiate (même si on recharge vite)
      closeParamPopup();
    });
    foot.appendChild(reset);
    foot.appendChild(apply);
    pop.appendChild(foot);
    pop.insertBefore(tabs, foot);
    document.body.appendChild(pop);
    paramPopup = pop;
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)) + "px";
    let top = r.bottom + 4;
    if (top + pop.offsetHeight > window.innerHeight - 8)
      top = Math.max(8, r.top - pop.offsetHeight - 4);
    pop.style.top = top + "px";
  }

  // Icônes SVG (carré + croix / engrenage) : rendu net et alignement prévisible,
  // contrairement aux glyphes « × » et « ⚙ » dont les métriques varient.
  const IND_CLOSE_ICON =
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">' +
      '<rect x="1.5" y="1.5" width="13" height="13" rx="2" fill="none" ' +
        'stroke="currentColor" stroke-width="1.2"/>' +
      '<path d="M5 5 11 11M11 5 5 11" fill="none" stroke="currentColor" ' +
        'stroke-width="1.3" stroke-linecap="round"/>' +
    '</svg>';
  const IND_GEAR_ICON =
    '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">' +
      '<path fill="currentColor" d="M19.14,12.94c0.04-0.3,0.06-0.61,0.06-0.94' +
      'c0-0.32-0.02-0.64-0.06-0.94l2.03-1.58c0.18-0.14,0.23-0.41,0.12-0.61' +
      'l-1.92-3.32c-0.12-0.22-0.37-0.29-0.59-0.22l-2.39,0.96' +
      'c-0.5-0.38-1.03-0.7-1.62-0.94L14.4,2.81c-0.04-0.24-0.24-0.41-0.48-0.41' +
      'h-3.84c-0.24,0-0.43,0.17-0.47,0.41L9.25,5.35C8.66,5.59,8.12,5.92,7.63,6.29' +
      'L5.24,5.33c-0.22-0.08-0.47,0-0.59,0.22L2.73,8.87' +
      'C2.62,9.08,2.66,9.34,2.86,9.48l2.03,1.58C4.84,11.36,4.8,11.69,4.8,12' +
      's0.02,0.64,0.06,0.94l-2.03,1.58c-0.18,0.14-0.23,0.41-0.12,0.61' +
      'l1.92,3.32c0.12,0.22,0.37,0.29,0.59,0.22l2.39-0.96' +
      'c0.5,0.38,1.03,0.7,1.62,0.94l0.36,2.54c0.05,0.24,0.24,0.41,0.48,0.41' +
      'h3.84c0.24,0,0.43-0.17,0.47-0.41l0.36-2.54c0.59-0.24,1.13-0.56,1.62-0.94' +
      'l2.39,0.96c0.22,0.08,0.47,0,0.59-0.22l1.92-3.32' +
      'c0.12-0.22,0.07-0.49-0.12-0.61L19.14,12.94z M12,15.6c-1.98,0-3.6-1.62-3.6-3.6' +
      's1.62-3.6,3.6-3.6s3.6,1.62,3.6,3.6S13.98,15.6,12,15.6z"/>' +
    '</svg>';

  // Boutons DOM superposés à la légende : clics natifs fiables (le canvas ne
  // donne pas d'icônes cliquables exploitables).
  const IND_CONTROLS = [
    { kind: "close", icon: IND_CLOSE_ICON, left: 12, top: 9, title: "Remove — " },
    { kind: "gear", icon: IND_GEAR_ICON, left: 30, top: 8, title: "Settings — " }
  ];

  function updateIndicatorLegend(id) {
    const p = state.panes[id], n = p.indicators.size;
    const button = p.legend.querySelector("button");
    p.legend.hidden = n === 0 || Boolean(p.fallback || p.issue);
    p.legend.classList.toggle("is-collapsed", Boolean(p.legendCollapsed));
    button.setAttribute("aria-expanded", String(!p.legendCollapsed));
    button.setAttribute("aria-label", (p.legendCollapsed ? "Expand" : "Collapse") + " indicator labels (" + n + ")");
    button.title = p.legendCollapsed ? "Expand indicator labels" : "Collapse indicator labels";
    button.querySelector("span").textContent = n + (n === 1 ? " indicator" : " indicators");
    p.el.parentElement.classList.toggle("indicator-labels-hidden", Boolean(p.legendCollapsed));
    p.chart.setStyles({indicator:{tooltip:{showRule:p.legendCollapsed ? "none" : "always"}}});
    if (!p.legendCollapsed) positionIndicatorControls(id);
  }

  function positionIndicatorControls(id) {
    const p = state.panes[id];
    if (!p) return;
    const wrap = document.querySelector("#chart" + id).parentElement;
    const store = p.chart.getChartStore().getIndicatorStore();
    Object.keys(p.indPane || {}).forEach(name => {
      if (!p.indPane[name]) return;
      // Sur le panneau bougies, la légende Pine est dessinée sous celle des
      // bougies, une ligne par indicateur visible (~20 px d'écart).
      const isMain = p.indPane[name] === "candle_pane";
      let line = 0;
      if (isMain) {
        try {
          const visible = store.getInstances("candle_pane").filter(i => i.visible);
          line = Math.max(0, visible.findIndex(i => i.name === name));
        } catch (e) {}
      }
      try {
        const b = p.chart.getDrawPaneById(p.indPane[name]).getBounding();
        const shift = isMain ? 21 + 20 * line : 0;
        IND_CONTROLS.forEach(ctl => {
          const btn = wrap && wrap.querySelector('.ind-legend-' + ctl.kind +
            '[data-ind="' + name + '"]');
          if (!btn) return;
          btn.style.top = (b.top + ctl.top + shift) + "px";
          btn.style.left = ctl.left + "px";
        });
      } catch (e) {}
    });
  }

  function addIndicatorControls(id, name) {
    const wrap = document.querySelector("#chart" + id).parentElement;
    if (!wrap) return;
    const cfg = INDICATORS.find(c => c.name === name);
    IND_CONTROLS.forEach(ctl => {
      // Pas de ⚙ pour un indicateur natif sans réglages (ex. VOL).
      if (ctl.kind === "gear" && !(cfg && cfg.inputs && cfg.inputs.length)) return;
      let btn = wrap.querySelector('.ind-legend-' + ctl.kind +
        '[data-ind="' + name + '"]');
      if (!btn) {
        btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ind-legend-" + ctl.kind;
        btn.dataset.ind = name;
        btn.innerHTML = ctl.icon;
        btn.title = ctl.title + name;
        btn.addEventListener("click", ev => {
          ev.stopPropagation();
          const p = state.panes[id];
          if (ctl.kind === "close") {
            // Même chemin que le bouton du menu : retire le plot et le panneau.
            if (cfg && p && p.indicators.has(name)) toggleIndicator(id, cfg);
          } else {
            const anchor = document.querySelector("#ind" + id + " .ind-dd-btn");
            if (cfg && anchor) {
              paramPopupOpenedAt = Date.now();
              openParamPopup(id, cfg, anchor);
            }
          }
        });
        wrap.appendChild(btn);
      }
    });
    positionIndicatorControls(id);
  }

  function removeIndicatorControls(id, name) {
    const wrap = document.querySelector("#chart" + id).parentElement;
    if (!wrap) return;
    IND_CONTROLS.forEach(ctl => {
      const btn = wrap.querySelector('.ind-legend-' + ctl.kind +
        '[data-ind="' + name + '"]');
      if (btn) btn.remove();
    });
    // Les légendes des autres indicateurs du panneau bougies remontent d'une ligne.
    positionIndicatorControls(id);
  }

  // Reconstruit le menu d'un panneau à partir de INDICATORS (appelé à
  // l'init puis après le chargement asynchrone des scripts Pine).
  function buildIndicatorItems(id) {
    const p = state.panes[id];
    if (!p || !p.indList) return;
    p.indList.innerHTML = "";
    p.chips = {};
    INDICATORS.forEach(cfg => {
      const row = document.createElement("div");
      row.className = "ind-dd-item";
      row.dataset.ind = cfg.name;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ind-dd-toggle";
      b.textContent = cfg.label || cfg.name;
      b.title = cfg.main ? "Script Pine tracé sur le graphique de prix"
        : (cfg.name === "VOL" ? "Volume (natif)" : "Script Pine — panneau dédié");
      b.addEventListener("click", ev => {
        ev.stopPropagation();
        toggleIndicator(id, cfg);
      });
      row.appendChild(b);
      if (cfg.inputs && cfg.inputs.length) {
        const gear = document.createElement("button");
        gear.type = "button";
        gear.className = "ind-dd-gear";
        gear.textContent = "⚙";
        gear.title = "Parameters — " + (cfg.label || cfg.name);
        gear.addEventListener("click", ev => {
          ev.stopPropagation();
          openParamPopup(id, cfg, gear);
        });
        row.appendChild(gear);
      }
      p.indList.appendChild(row);
      p.chips[cfg.name] = row;
      row.classList.toggle("on", p.indicators.has(cfg.name));
    });
    if (p.dd) {   // null lors du tout premier appel (initPane crée p.dd juste après)
      p.dd.badge.textContent = p.indicators.size;
      p.dd.badge.classList.toggle("hidden", p.indicators.size === 0);
    }
  }

  window.TD.rebuildIndicatorMenus = function () {
    ["A", "B"].forEach(id => { if (state.panes[id]) buildIndicatorItems(id); });
  };

  function tfList(id) {
    const p = state.panes[id];
    return TD.isForex(p.sym,p.cls) ? TD.TF_FOREX : TD.isCrypto(p.sym,p.cls) ? TD.TF_CRYPTO : TD.TF_STOCK;
  }

  // Libellés courts (style TradingView) — la valeur envoyée au serveur
  // reste l'intervalle natif (1d, 1wk, 1w…).
  const TF_LABEL = { "1d": "D", "1wk": "W", "1w": "W", "1mo": "M", "1M": "M" };

  function updateTfSelect(id) {
    const p = state.panes[id];
    const tf = $("#tf" + id);
    const list = tfList(id);
    p.interval = TD.marketInterval(p.cls,p.interval);
    if (!list.includes(p.interval)) p.interval = "1d";   // layout ancien → D
    tf.innerHTML = "";
    list.forEach(t => {
      const o = document.createElement("option");
      o.value = t;
      o.textContent = TF_LABEL[t] || t;
      if (t === p.interval) o.selected = true;
      tf.appendChild(o);
    });
    // Le bouton actif indique la taille de bougie courante.
    const quick = $("#tfq" + id);
    if (quick) quick.querySelectorAll(".tf-quick-btn").forEach(b => {
      b.classList.toggle("hidden",!list.includes(b.dataset.tf));
      b.classList.toggle("on", b.dataset.tf === p.interval);
    });
    $("#ddtype"+id)?.classList.toggle("hidden",TD.isForex(p.sym,p.cls)&&!window.TradeItForex?.isIntraday(p.interval));
  }

  function setPaneStatus(id, text, cls) {
    const el = $("#st" + id);
    el.textContent = text || "";
    el.className = "pane-status" + (cls ? " " + cls : "");
  }

  function setPriceContext(id,quote,placeholder="Awaiting chart data"){
    const box=$("#price-context-"+id);
    if(!box)return;
    box.firstElementChild.textContent=quote?.price||"—";
    box.lastElementChild.textContent=quote?[quote.label,quote.source,quote.date].join(" · "):placeholder;
    box.title=quote?.detail||placeholder;
  }

  function updatePaneHead(id) {
    const p = state.panes[id];
    $("#sym" + id).textContent = p.sym || "—";
    $("#name" + id).textContent = (p.name || "") + (p.currency ? " · " + p.currency : "");
  }

  // ── indicateurs ───────────────────────────────────────────────
  function closeIndDropdowns() {
    ["A", "B"].forEach(pid => {
      const p = state.panes[pid];
      if (!p) return;
      if (p.dd) {
        p.dd.list.classList.add("hidden");
        p.dd.btn.classList.remove("open");
        p.dd.btn.setAttribute("aria-expanded","false");
      }
      if (p.dtypeDD) {
        p.dtypeDD.list.classList.add("hidden");
        p.dtypeDD.btn.classList.remove("open");
        p.dtypeDD.btn.setAttribute("aria-expanded","false");
      }
    });
  }

  function indicatorConfig(cfg, inputs, style, id) {
    // VOL est un indicateur NATIF : ses calcParams sont des nombres (5,10,20).
    // Lui passer ceux des scripts Pine ([{},{}]) donnait « MA[object Object] »
    // et aucune moyenne de volume tracée.
    if (cfg.name === "VOL") return { name: "VOL" };
    // KLineChart dimensionne l'axe d'un indicateur avec un pas de
    // 10^-precision. Les scripts Pine déclarent 2 décimales : beaucoup trop
    // peu pour les paires cotées en BTC (MACD ~0,0002), ce qui étirait
    // l'axe à ±0,05 et aplatissait la courbe. On prend au moins une décimale
    // de plus que la précision de prix du symbole.
    const p = state.panes[id];
    const digits = p?.priceDigits ?? window.TradeItChartFeed.priceDigits(p?.chart?.getDataList()?.at(-1)?.close,p?.cls);
    const precision = Math.max(Number.isFinite(cfg.precision) ? cfg.precision : 2,
      digits + 1);
    return {
      name: cfg.name,
      calcParams: [inputs, style],
      styles: { __pineOverrides: style },
      precision
    };
  }

  function toggleIndicator(id, cfg, params, style) {
    const p = state.panes[id];
    const cp = params || p.indParams[cfg.name] || {};
    const st = style || p.indStyles[cfg.name] || {};
    if (p.indicators.has(cfg.name)) {
      if (p.indPane[cfg.name]) p.chart.removeIndicator(p.indPane[cfg.name], cfg.name);
      delete p.indPane[cfg.name];
      removeIndicatorControls(id, cfg.name);
      p.indicators.delete(cfg.name);
    } else {
      let paneId;
      if (cfg.main) {
        // Tracé SUR le panneau bougies (v9 : l'id du panneau est explicite ;
        // isStack=true pour empiler sans écraser les autres indicateurs).
        paneId = p.chart.createIndicator(
          indicatorConfig(cfg, cp, st, id), true, { id: "candle_pane" });
      } else {
        // Panneau oscillateur dédié (nouveau panneau, auto-supprimé s'il
        // redevient vide — removeIndicator).
        paneId = p.chart.createIndicator(indicatorConfig(cfg, cp, st, id), true);
        // Panneau oscillateur plus haut : le tooltip ne recouvre pas la courbe.
        if (paneId) {
          try { p.chart.setPaneOptions({ id: paneId, height: 160 }); }
          catch (e) {}
        }
      }
      p.indPane[cfg.name] = paneId;
      p.indicators.add(cfg.name);
      addIndicatorControls(id, cfg.name);
    }
    p.chips[cfg.name].classList.toggle("on", p.indicators.has(cfg.name));
    // badge du bouton : nombre d'indicateurs actifs sur ce panneau
    p.dd.badge.textContent = p.indicators.size;
    p.dd.badge.classList.toggle("hidden", p.indicators.size === 0);
    updateIndicatorLegend(id);
    saveLayoutSoon();
  }

  function applyIndicators(id, names, paramsMap, stylesMap) {
    const p = state.panes[id];
    INDICATORS.forEach(cfg => {
      const want = (names || []).includes(cfg.name);
      const has = p.indicators.has(cfg.name);
      if (want !== has) toggleIndicator(id, cfg,
        paramsMap && paramsMap[cfg.name], stylesMap && stylesMap[cfg.name]);
    });
  }

  // ── nombre de charts (1 ou 2) ─────────────────────────────────
  function paneIds() {
    return state.view === "2" ? ["A", "B"] : ["A"];
  }

  // Échelle par défaut : 85 % du bar space natif (≈ +18 % de bougies visibles).
  // Espace « futur » à droite : réglable dans les préférences (Right space).
  // Par défaut 20 % de la largeur du chart ; persisté par drawings.js dans
  // localStorage.tradeit.params.rightSpace.
  const BAR_FACTOR = 0.85;
  // Marge verticale du panneau prix : KLineChart met 20/10 % par défaut, ce
  // qui étire les bougies quand peu de barres sont visibles (ex. 1D en 1h).
  // Au-delà de 100 %, l'API attend des PIXELS (elle divise par la hauteur du
  // panneau) : on exprime donc la marge en multiples de cette hauteur.
  const PRICE_GAP = { top: 0.35, bottom: 0.2 };

  function applyPriceGap(id) {
    const p = state.panes[id];
    if (!p || !p.chart) return;
    try {
      const pane = p.chart.getDrawPaneById("candle_pane");
      if (!pane) return;
      const h = pane.getYAxisWidget().getBounding().height
        || p.chart.getContainer().clientHeight || 400;
      pane.setOptions({ gap: { top: PRICE_GAP.top * h, bottom: PRICE_GAP.bottom * h } });
      const ax = pane.getAxisComponent();
      if (ax && ax.buildTicks) ax.buildTicks(true);
    } catch (e) {}
  }
  let futureRatio = 0.20;
  const futureMargin = chart => {
    const el = chart.getContainer();
    const w = (el && (el.clientWidth || Math.round(el.getBoundingClientRect().width)))
      || chart.getSize().width || 800;
    return Math.round(w * futureRatio);
  };

  // Dernier zoom choisi, mémorisé PAR SYMBOLE (localStorage).
  const ZOOM_KEY = "tradeit.zoom";
  let zoomMap = (() => {
    try {
      const o = JSON.parse(localStorage.getItem(ZOOM_KEY) || "null");
      return o && typeof o === "object" && !Array.isArray(o) ? o : {};
    } catch (e) { return {}; }
  })();
  function saveZoom(sym, barSpace) {
    if (!sym || !Number.isFinite(barSpace) || barSpace <= 0) return;
    zoomMap[sym] = barSpace;
    try { localStorage.setItem(ZOOM_KEY, JSON.stringify(zoomMap)); } catch (e) {}
  }

  /** Réapplique le dimensionnement prédéfini (= bouton Reset) et le mémorise. */
  function applyDefaultZoom(id) {
    const p = state.panes[id];
    if (!p) return;
    clearActiveRange(id);
    if (TDRAW.clearEventState) TDRAW.clearEventState(id);   // poignées fantômes
    const c = p.chart;
    if (p.baseBarSpace === null) p.baseBarSpace = c.getBarSpace() * BAR_FACTOR;
    c.setBarSpace(p.baseBarSpace);
    c.setOffsetRightDistance(futureMargin(c));
    saveZoom(p.sym, p.baseBarSpace);
  }

  /** Recadre TOUTES les bougies dans 80 % de la largeur utile, en laissant
      20 % de vide à droite (marge « futur »). */
  function autoFill(id) {
    const p = state.panes[id];
    if (!p) return;
    clearActiveRange(id);
    if (TDRAW.clearEventState) TDRAW.clearEventState(id);   // poignées fantômes
    const c = p.chart, data = c.getDataList();
    if (!data.length) return;
    const totalW = c.getContainer().clientWidth || c.getSize().width || 800;
    let axisW = 72;
    try {
      const yw = c.getDrawPaneById("candle_pane").getYAxisWidget();
      if (yw && yw.getBounding().width) axisW = yw.getBounding().width;
    } catch (e) {}
    const usable = Math.max(1, totalW - axisW);
    // KLineChart ignore les valeurs hors de [1, 50] : on borne nous-mêmes.
    const space = Math.max(1, Math.min(50, usable * 0.8 / data.length));
    c.setBarSpace(space);
    // Toujours 20 % de vide à droite, même si toutes les bougies ne tiennent pas.
    c.setOffsetRightDistance(usable * 0.2);
    try { c.scrollToRealTime(); }
    catch (e) { c.scrollToDataIndex(data.length - 1); }
    saveZoom(p.sym, space);
    msg("Toutes les bougies affichées — 20 % d'espace à droite.");
  }

  /** Restaure le zoom mémorisé pour le symbole chargé (ou le défaut). */
  function restoreZoom(id) {
    const p = state.panes[id];
    if (!p) return;
    if (p.baseBarSpace === null) p.baseBarSpace = p.chart.getBarSpace() * BAR_FACTOR;
    const saved = zoomMap[p.sym];
    p.chart.setBarSpace(Number.isFinite(saved) && saved > 0 ? saved : p.baseBarSpace);
  }

  /** Zoom par bloc de 50 bougies : on ajuste le bar space pour que le nombre
      de bougies visibles varie de ±50, sans toucher à la marge droite. */
  function zoomByCandles(id, delta) {
    const p = state.panes[id];
    if (!p) return;
    clearActiveRange(id);
    if (TDRAW.clearEventState) TDRAW.clearEventState(id);   // poignées fantômes
    const c = p.chart, v = c.getVisibleRange();
    const visible = Math.max(1, v.to - v.from + 1);
    const target = Math.max(10, visible + delta);
    const space = Math.max(0.1, c.getBarSpace() * visible / target);
    c.setBarSpace(space);
    c.setOffsetRightDistance(futureMargin(c));
    saveZoom(p.sym, space);
  }

  // Plages temporelles rapides (jours ; null = toute l'histoire) et timeframe
  // associé : 30 = 30m, H = 1h, h = 4h, d = journalier, w = hebdo, m = mensuel.
  const RANGES = [
    ["1D", 1, "30"], ["3D", 3, "H"], ["1W", 7, "H"], ["1M", 30, "h"],
    ["3M", 90, "h"], ["6M", 182, "d"], ["1Y", 365, "d"],
    ["3Y", 1095, "d"], ["5Y", 1825, "w"], ["All", null, "m"]
  ];
  // Vide à droite exprimé en jours de données (ajoutés à la plage visible).
  const RANGE_EXTRA_DAYS = {
    1: 0, 3: 1, 7: 2, 30: 7, 90: 14, 182: 30,
    365: 45, 1095: 100, 1825: 200, all: 300
  };
  const BARS_PER_DAY = {
    "15m": 96, "30m": 48, "1h": 36, "4h": 6, "1d": 1,
    "1wk": 1 / 7, "1w": 1 / 7, "1mo": 1 / 30, "1M": 1 / 30
  };

  /** Surbrillance du bouton de plage actif (1D…All). */
  function setActiveRange(id, days) {
    const key = days === null || days === undefined ? "all" : String(days);
    document.querySelectorAll("#ranges" + id + " .range-btn").forEach(b =>
      b.classList.toggle("on", b.dataset.days === key));
  }
  function clearActiveRange(id) { setActiveRange(id, NaN); }

  function tfForRange(id, kind) {
    const p=state.panes[id];
    if(kind==="30"&&TD.isForex(p.sym,p.cls))return "1h";
    const crypto = state.panes[id].cls === "crypto";
    return kind === "30" ? "30m" : kind === "H" ? "1h" : kind === "h" ? "4h" : kind === "d" ? "1d"
      : kind === "w" ? (crypto ? "1w" : "1wk")
      : (crypto ? "1M" : "1mo");
  }

  /** Choisit la plage : change le timeframe si besoin puis cale le zoom. */
  /** Protège le zoom réglé par un bouton de plage contre le callback
      onDataReady, qui sinon réapplique le zoom mémorisé et la marge par défaut. */
  function lockRangeZoom(id) {
    const p = state.panes[id];
    if (!p) return;
    p.rangeLock = true;
    // Chargement paramétré (TradingView/Alpha Vantage) : onDataReady peut
    // arriver après plusieurs secondes — le verrou doit couvrir ce délai.
    setTimeout(() => { if (state.panes[id] === p) p.rangeLock = false; }, 5000);
  }

  function applyRange(id, days, kind) {
    const p = state.panes[id];
    if (!p) return;
    setActiveRange(id, days);
    const tf = tfForRange(id, kind);
    lockRangeZoom(id);
    if (p.interval !== tf) {
      p.interval = tf;
      updateTfSelect(id);
      saveLayoutSoon();
      p.pendingRange = days;
      p.pendingRangeAll = days === null;   // « All » : days vaut null
      loadPane(id);
      return;
    }
    applyRangeZoom(id, days);
  }

  /** Ajuste le zoom pour afficher exactement la plage demandée, avec une
      largeur de bougie plafonnée à ~10,6 px (plus fine s'il y a plus de
      bougies) — règle validée sur 1D/3D/1W, généralisée à toutes les plages. */
  function applyRangeZoom(id, days) {
    const p = state.panes[id];
    if (!p) return;
    if (TDRAW.clearEventState) TDRAW.clearEventState(id);   // poignées fantômes
    const c = p.chart, data = c.getDataList();
    if (!data.length) return;
    const last = data.length - 1;
    let from = 0;
    if (days !== null) {
      const cutoff = data[last].timestamp - days * 86400000;
      while (from < last && data[from].timestamp < cutoff) from++;
    }
    const count = Math.max(1, data.length - from);
    const totalW = c.getContainer().clientWidth || c.getSize().width || 800;
    let axisW = 72;
    try {
      const yw = c.getDrawPaneById("candle_pane").getYAxisWidget();
      if (yw && yw.getBounding().width) axisW = yw.getBounding().width;
    } catch (e) {}
    // La largeur est calculée sur les bougies visibles + le vide demandé ;
    // la marge droite en est le reliquat (au moins les jours ajoutés).
    const extraDays = RANGE_EXTRA_DAYS[days === null ? "all" : days] || 0;
    const extraBars = Math.round(extraDays * (BARS_PER_DAY[p.interval] || 1));
    const space = Math.max(1, Math.min(10.6, (totalW - axisW) / (count + extraBars)));
    const margin = Math.max(0, totalW - axisW - count * space);
    c.setBarSpace(space);
    c.setOffsetRightDistance(margin);
    try { c.scrollToRealTime(); } catch (e) { c.scrollToDataIndex(data.length - 1); }
    saveZoom(p.sym, space);
  }

  /** Commit groupé de la géométrie des charts visibles : un seul resize()
      et une seule marge recalculée par changement de taille. Les appels
      redondants (messages, chargement, vue, resize, panneaux) passent par
      scheduleGeometry() et se fondent dans la même frame. */
  function commitChartGeometry() {
    paneIds().forEach(id => {
      const p = state.panes[id];
      if (!p || !p.chart) return;
      const el = p.chart.getContainer();
      const w = el && el.clientWidth, h = el && el.clientHeight;
      if (!w || !h) return;   // panneau révélé pas encore mesuré : on retentera
      const prev = p._geomSig;
      const widthChanged = !prev || prev.w !== w;
      const heightChanged = !prev || prev.h !== h;
      p._geomSig = { w, h };
      if (widthChanged || heightChanged) {
        try { p.chart.resize(); } catch (e) {}
        if (heightChanged) applyPriceGap(id);   // marge verticale exprimée en pixels
        if (widthChanged) {
          // la marge « futur » reste proportionnelle à la largeur disponible
          try { p.chart.setOffsetRightDistance(futureMargin(p.chart)); } catch (e) {}
        }
        positionIndicatorControls(id);
      }
    });
  }

  /** Changement de vue : commit immédiat (le panneau révélé doit être
      dimensionné avant le premier rendu) puis un seul au frame suivant pour
      le cas Firefox où la taille n'est pas encore connue. */
  function resizeVisibleCharts() {
    commitChartGeometry();
    scheduleGeometry();
  }

  /** Un seul bouton : « + » en vue 1 chart, « − » en vue 2 charts. */
  function updateViewButton() {
    const b = $("#btn-view");
    if (!b) return;
    b.textContent = state.view === "1" ? "+" : "−";
    b.title = b.disabled ? "Two charts need more space. Enlarge the window or close a panel."
      : state.view === "1" ? "Show 2 charts" : "Show 1 chart";
    b.setAttribute("aria-label", b.title);
    b.setAttribute("aria-expanded",String(state.view==="2"));
  }

  /** Deux panneaux sur le même symbole (timeframes indépendants). */
  function updateSyncButton() {
    const b = $("#btn-sync");
    if (!b) return;
    b.classList.toggle("on", state.sameSym);
    b.setAttribute("aria-pressed", String(state.sameSym));
    b.title = state.sameSym
      ? "Same symbol on both charts — click to unlink"
      : "Same symbol on both charts — sync crosshairs";
    b.setAttribute("aria-label", state.sameSym ? "Unlink charts" : "Sync charts");
  }

  function copySymbolTo(id, src) {
    const p = state.panes[id];
    if (!p || !src || !src.sym) return;
    if(p.sym!==src.sym||p.cls!==src.cls){p.chart.clearData();p.meta=null;p.fallback?.remove();p.fallback=null;}
    p.sym = src.sym; p.cls = src.cls; p.name = src.name; p.currency = src.currency;
    prepareFirstRange(id);
    updatePaneHead(id);
    TDRAW.cancel(id);
    if (TDRAW.clearEventState) TDRAW.clearEventState(id);
    loadPane(id);
    TDRAW.focus(id);
  }

  function setSameSym(on) {
    state.sameSym = !!on;
    updateSyncButton();
    if (state.sameSym) {
      if (state.view !== "2") setView("2");
      const a = state.panes.A, b = state.panes.B;
      if (a && b && a.sym && (b.sym !== a.sym || b.cls !== a.cls)) copySymbolTo("B", a);
    }
    saveLayoutSoon();
  }

  /** Crosshair lié entre A et B : on aligne par timestamp, pas par pixel
      (les bar spaces et les timeframes diffèrent).
      Les mousemove arrivent jusqu'à 120 Hz : on ne garde que le dernier et on
      applique une seule synchro par frame. `notInvalidate` empêche KLineChart
      de redessiner le chart destination dès le setCrosshair ; on ne déclenche
      ensuite qu'un seul redessin, et seulement si la position a changé. */
  let crossRaf = 0;
  let crossPending = null;
  const crossLast = { A: "", B: "" };

  function applyCrosshairSync(pending) {
    if (!state.sameSym || state.view !== "2" || state.syncingCrosshair) return;
    const { id, dataIndex } = pending;
    const src = state.panes[id], otherId = id === "A" ? "B" : "A";
    const dst = state.panes[otherId];
    if (!src || !dst || !dst.chart) return;
    const srcBar = src.chart.getDataList()[dataIndex];
    const dstData = dst.chart.getDataList();
    if (!srcBar || !dstData.length) return;
    const ts = srcBar.timestamp;
    let lo = 0, hi = dstData.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (dstData[mid].timestamp < ts) lo = mid + 1; else hi = mid;
    }
    if (lo > 0 && Math.abs(dstData[lo - 1].timestamp - ts) < Math.abs(dstData[lo].timestamp - ts)) lo--;
    const x = dst.chart.getChartStore().getTimeScaleStore().dataIndexToCoordinate(lo);
    if (!Number.isFinite(x)) return;
    // Même barre, même pixel, mêmes données/zoom → rien à redessiner.
    const key = [otherId, lo, Math.round(x * 2) / 2, dstData.length,
      dst.chart.getBarSpace()].join("|");
    if (key === crossLast[otherId]) return;
    crossLast[otherId] = key;
    state.syncingCrosshair = true;
    try {
      const tip = dst.chart.getChartStore().getTooltipStore();
      tip.setCrosshair({ x, y: tip.getCrosshair().y, paneId: "candle_pane" },
        { notInvalidate: true, notExecuteAction: true });
      dst.chart.updatePane(1);
    } catch (e) {} finally { state.syncingCrosshair = false; }
  }

  function onCrosshairChange(id, ch) {
    if (!state.sameSym || state.view !== "2" || state.syncingCrosshair) return;
    if (!ch || !Number.isFinite(ch.dataIndex)) return;
    crossPending = { id, dataIndex: ch.dataIndex };
    if (crossRaf) return;
    crossRaf = requestAnimationFrame(() => {
      crossRaf = 0;
      const pending = crossPending;
      crossPending = null;
      if (pending) applyCrosshairSync(pending);
    });
  }

  // A split is a layout preference, not a guarantee that two charts fit.
  // Measure only the usable pane rectangle, after insets, docks and replay.
  function fitChartLayout() {
    const panes = $(".panes");
    if (!panes.clientWidth || !panes.clientHeight) return; // Portfolio is open
    const split = viewport.split(panes.clientWidth, panes.clientHeight);
    const view = state.preferredView === "2" && split ? "2" : "1";
    panes.classList.toggle("stacked", split === "rows");
    $("#btn-view").disabled = !split;
    $("#btn-sync").disabled = !split && !state.sameSym;
    $("#paneB").classList.toggle("hidden", view === "1");
    $("#paneB").inert = view === "1";
    const changed = state.view !== view;
    state.view = view;
    updateViewButton();
    if (changed && view === "1" && TDRAW.getFocus() === "B") TDRAW.focus("A");
    if (changed) renderWatchlist(true);
    resizeVisibleCharts();
  }
  function setView(v) {
    state.preferredView = v === "2" ? "2" : "1";
    $("#results").classList.add("hidden");
    fitChartLayout();
    saveLayoutSoon();
  }

  /** Échelle de prix d'un chart : normale → log → pourcentage (YAxisType). */
  const SCALES = ["normal", "log", "percentage"];
  const SCALE_LABEL = { normal: "S", log: "L", percentage: "%" };
  const SCALE_TITLE = {
    normal: "Standard price scale — click: logarithmic",
    log: "Logarithmic scale — click: percentage",
    percentage: "Percentage scale — click: standard"
  };

  function setScale(id, scale) {
    const p = state.panes[id];
    if (!p) return;
    const value = SCALES.includes(scale) ? scale : "normal";
    p.scale = value;
    p.chart.setStyles({ yAxis: { type: value } });   // fusion profonde (grille conservée)
    const b = $("#scale" + id);
    if (b) {
      b.textContent = SCALE_LABEL[value];   // le mode actif, pas la prochaine action
      b.title = SCALE_TITLE[value];
      b.setAttribute("aria-label", b.title + ", pane " + id);
    }
    saveLayoutSoon();
  }

  function cycleScale(id) {
    const p = state.panes[id];
    if (!p) return;
    setScale(id, SCALES[(SCALES.indexOf(p.scale) + 1) % SCALES.length]);
  }

  /** Type d'affichage de la figure principale : bougies pleines/creuses,
      barres OHLC, ligne.
      KLineChart n'a pas de type « line » : on utilise « area » avec un fond
      transparent, ce qui donne une simple courbe (close). */
  const DTYPES = ["candle_solid", "candle_up_stroke", "ohlc", "area"];
  const DTYPE_LABEL = {
    candle_solid: "Candles", candle_up_stroke: "Hollow Candles",
    ohlc: "Bars", area: "Line"
  };

  /** Bouton-icône unique (monochrome) qui ouvre la liste des types de figure.
      Le select caché reste la source de vérité : layout, setChartType et tests. */
  function setupDTypeDropdown(id) {
    const btn = $("#dtype-btn" + id);
    const list = $("#dtype-list" + id);
    if (!btn || !list) return;
    const p = state.panes[id];
    btn.setAttribute("aria-expanded","false");
    if (p) p.dtypeDD = { btn, list };
    DTYPES.forEach(type => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "dtype-item";
      b.textContent = DTYPE_LABEL[type];
      b.dataset.type = type;
      b.classList.toggle("on", type === (p ? p.dtype : "candle_solid"));
      b.addEventListener("click", ev => {
        ev.stopPropagation();
        closeIndDropdowns();
        const sel = $("#dtype" + id);
        sel.value = type;
        sel.dispatchEvent(new Event("change", { bubbles: true }));
      });
      list.appendChild(b);
    });
    btn.addEventListener("click", ev => {
      ev.stopPropagation();
      const willOpen = list.classList.contains("hidden");
      closeIndDropdowns();   // ferme indicateurs ET l'autre liste de type
      if (willOpen) {
        list.classList.remove("hidden");
        btn.classList.add("open");
        btn.setAttribute("aria-expanded","true");
      }
    });
  }

  function setChartType(id, type, noSave) {
    const p = state.panes[id];
    if (!p || !DTYPES.includes(type)) return;
    p.dtype = type;
    if (TD.isForex(p.sym,p.cls)&&!window.TradeItForex?.isIntraday(p.interval)) type = "area";
    if (type === "area") {
      p.chart.setStyles({ candle: {
        type: "area",
        area: {
          value: "close", smooth: false, lineColor: "#e1d8cf", lineSize: 2,
          backgroundColor: [
            { offset: 0, color: "rgba(225,216,207,0)" },
            { offset: 1, color: "rgba(225,216,207,0)" }
          ],
          point: { show: false }
        }
      } });
    } else {
      p.chart.setStyles({ candle: { type } });
    }
    const sel = $("#dtype" + id);
    if (sel) sel.value = type;
    const list = $("#dtype-list" + id);
    if (list) [...list.children].forEach(b => b.classList.toggle("on", b.dataset.type === type));
    if (!noSave) saveLayoutSoon();
  }

  // ── chargement des données ────────────────────────────────────
  /** Nouveau symbole : première vue en 1 an (bougies journalières). */
  function prepareFirstRange(id) {
    const p = state.panes[id];
    if (!p) return;
    p.interval = "1d";
    updateTfSelect(id);
    p.pendingRange = 365;
    p.pendingRangeAll = false;
    setActiveRange(id, 365);
    lockRangeZoom(id);
  }

  function applyPricePrecision(id, sym, close) {
    const p=state.panes[id], market=TD.isForex(sym,p.cls)?"forex":p.cls;
    p.priceDigits=window.TradeItChartFeed.priceDigits(close,market);
    p.chart.setPriceVolumePrecision(p.priceDigits,1);
  }
  function cryptoCurrency(sym) {
    const pair=(sym || "").split(":").at(-1);
    return (pair.match(/(?:-|\/)([A-Z0-9]{2,5})$/) || pair.match(/.+?(USDT|USDC|BUSD|USD|EUR|GBP|CHF|JPY|BTC|ETH|BNB)$/) || [])[1] || "";
  }

  let propagatingSymbol = false;
  function setSymbol(id, sym, name, cls) {
    if (state.sameSym && !propagatingSymbol) {
      const other = id === "A" ? "B" : "A";
      propagatingSymbol = true;
      try { setSymbol(other, sym, name, cls); } finally { propagatingSymbol = false; }
    }
    const p = state.panes[id];
    if (p.sym === sym && p.cls === cls) { loadPane(id); return; }
    p.fallback?.remove(); p.fallback=null;
    if (p.sym && p.sym!==sym) {
      p.drawingSymbol=null; p.drawingBaseline=null; p.drawingSyncPending=false;
      TDRAW.cancel(id); TDRAW.apply(p.chart,[],id); p.chart.clearData(); p.meta=null;
    }
    p.sym = sym;
    p.cls = cls || (TD.isCrypto(sym) ? "crypto" : TD.isIndex(sym) ? "index"
      : TD.isForex(sym) ? "forex" : "stock");
    p.name = name || sym;
    p.currency = p.cls === "crypto" ? cryptoCurrency(sym) : "";
    applyPricePrecision(id, sym);
    prepareFirstRange(id);
    updatePaneHead(id);
    TDRAW.cancel(id);                        // les dessins du symbole précédent n'ont plus de sens
    if (TDRAW.clearEventState) TDRAW.clearEventState(id);   // poignées fantômes
    loadPane(id);
    saveLayoutSoon();
    renderWatchlist(true);                   // la ligne mise à jour est re-rendue
  }

  /** « Afficher le graphique » — clic sur le nom (watchlist) ou sur la
      ligne de recherche :
      - si la valeur est déjà dans un panneau VISIBLE → ce panneau est
        simplement focalisé ;
      - sinon → chargement dans le panneau focalisé (toujours A en vue
        « 1 chart » ; le dernier cliqué en vue « 2 charts »). */
  function showValue(sym, name, cls) {
    const vis = paneIds().filter(pid => state.panes[pid].sym === sym);
    if (vis.length) { TDRAW.focus(vis[0]); return; }
    let pid = TDRAW.getFocus();
    if (!paneIds().includes(pid)) pid = "A";
    setSymbol(pid, sym, name, cls);
    TDRAW.focus(pid);
  }

  function syncChartTools(id) {
    const p=state.panes[id], blocked=!!(p.issue||p.fallback);
    // Keep symbol/timeframe and data settings available to get back to a
    // native feed; other controls only act on the now-hidden local chart.
    $("#pane"+id).classList.toggle("no-native-chart",blocked);
    p.el.inert=blocked;
    if(blocked){
      TDRAW.cancel(id);
      if(TDRAW.getFocus()===id)TDRAW.hideStylePopup();
    }
    TDRAW.refreshAvailability();
    updateIndicatorLegend(id);
    scheduleGeometry();
  }
  function showChartIssue(id,message) {
    const p=state.panes[id];
    p.fallback?.remove();p.fallback=null;
    p.issue?.remove();
    const box=document.createElement("div"),text=document.createElement("span"),retry=document.createElement("button");
    box.className="chart-feed-issue";
    text.setAttribute("role","status");text.textContent=message;
    retry.type="button";retry.textContent="Retry chart";
    retry.onclick=()=>{ if(!p.loading)loadPane(id); };
    box.append(text,retry);
    p.el.parentElement.append(box);p.issue=box;
    syncChartTools(id);
  }

  function externalChart(p,id) {
    if(navigator.onLine===false)return false;
    const cfg=window.TradeItYahooChart?.config(p.sym,p.cls);
    if(!cfg)return false;
    if(p.fallback?.dataset.src===cfg.link&&p.fallback.dataset.interval===p.interval)return true;
    p.fallback?.remove();
    const box=document.createElement("div"); box.className="stock-chart-fallback"; box.dataset.src=cfg.link; box.dataset.interval=p.interval;
    const intradayFX=TD.isForex(p.sym,p.cls)&&!p.sym.includes(":")&&window.TradeItForex?.isIntraday(p.interval);
    const text=document.createElement("p");text.setAttribute("role","status");
    text.textContent=intradayFX ? p.interval.toUpperCase()+" candles are unavailable for this pair. ECB reference rates are daily only." : "TradeIt’s chart is unavailable for this symbol and timeframe. Open the interactive chart on Yahoo Finance.";
    if(cfg.approximate)text.append(" Yahoo Finance may use a different venue.");
    const bar=document.createElement("div");
    const link=document.createElement("a"); link.href=cfg.link; link.target="_blank"; link.rel="noopener noreferrer"; link.textContent="Open chart on Yahoo Finance ↗";
    const btn=document.createElement("button"); btn.type="button"; btn.textContent="Retry TradeIt chart";
    btn.onclick=()=>{if(!p.loading)loadPane(id);};
    if(intradayFX){
      const daily=document.createElement("button");daily.type="button";daily.textContent="Show daily ECB";
      daily.onclick=()=>{
        if(p.fallback!==box)return;
        const tf=$("#tf"+id);tf.value="1d";tf.dispatchEvent(new Event("change",{bubbles:true}));
      };
      bar.append(daily);
    }
    bar.append(link,btn);
    const stock= !TD.isForex(p.sym,p.cls) && !TD.isCrypto(p.sym,p.cls) && !TD.isIndex(p.sym);
    if(stock){
      const brief=document.createElement("p");
      brief.textContent="Watchlist quotes can still work when chart history is down. Drawings need history.";
      const local=document.createElement("details"),summary=document.createElement("summary");
      summary.textContent="Add free chart data";
      local.className="stock-history-options";
      const settings=document.createElement("button");settings.type="button";settings.textContent="Use a free Alpha Vantage key";
      settings.onclick=()=>$("#btn-data-settings").click();
      const form=document.createElement("form"), note=document.createElement("p"), status=document.createElement("span");
      note.textContent="Or load your own daily OHLC CSV for "+p.sym+". Its history stays on this device.";
      const field=(caption,input)=>{const label=document.createElement("label");label.append(caption,input);return label};
      const file=document.createElement("input");file.type="file";file.accept=".csv,text/csv";file.required=true;
      const currency=document.createElement("input");currency.required=true;currency.placeholder="USD";currency.pattern="[A-Za-z]{3}";currency.maxLength=3;
      const add=document.createElement("button");add.type="submit";add.textContent="Load CSV";
      status.setAttribute("role","status");
      form.append(note,field("Daily CSV",file),field("Quote currency",currency),add,status);
      const exact=p.sym;
      form.onsubmit=async e=>{
        e.preventDefault();
        if(!file.files?.[0]||p.sym!==exact)return;
        add.disabled=true;
        try{
          const f=file.files[0],store=window.TradeItLocalHistory;
          if(f.size>800000)throw Error("Use a CSV smaller than 800 KB.");
          const value=store.csv(await f.text(),exact,currency.value.trim().toUpperCase());
          if(p.sym!==exact)return;
          if(!store.remember(exact,"1d",value,true))throw Error("Couldn’t store chart history on this device.");
          p.interval="1d";updatePaneHead(id);updateTfSelect(id);saveLayoutSoon();loadPane(id);
        }catch(err){status.textContent=err.message||"Could not load this file.";}
        finally{add.disabled=false;}
      };
      local.append(summary);
      if(window.TradeItEuronextLocal?.supports(exact,p.interval)){
        const eu=document.createElement("form"), how=document.createElement("p"), rights=document.createElement("p");
        const download=document.createElement("a");download.href="https://marketdata.euronext.com/data-reporting-service/trades-file/download/EQUITIES/SINCE_PREVIOUS_TRADING_DAY/PAR";
        download.target="_blank";download.rel="noopener noreferrer";
        download.textContent="1. Download the Euronext Paris ZIP";
        how.textContent="Free delayed LVMH order-book trades for recent sessions. Load the ZIP as-is; TradeIt builds the 1H and 4H candles on this device.";
        const tradeFile=document.createElement("input");tradeFile.type="file";tradeFile.required=true;tradeFile.accept=".zip,.csv,application/zip,text/csv";
        const parse=document.createElement("button");parse.type="submit";parse.textContent="3. Build LVMH candles";
        const result=document.createElement("span");result.setAttribute("role","status");
        rights.textContent="Source: Euronext Paris. Delayed data, not a live quote.";
        eu.append(how,download,field("2. Choose the downloaded ZIP or CSV",tradeFile),parse,result,rights);
        eu.onsubmit=async e=>{
          e.preventDefault();
          const upload=tradeFile.files?.[0],selected=p.interval;
          if(!upload||!window.TradeItEuronextLocal.supports(exact,selected))return;
          parse.disabled=true;result.textContent="Reading trade records on this device…";
          let worker,timer;
          try{
            const parsed=await new Promise((resolve,reject)=>{
              worker=new Worker("js/euronext-local.js?build=merge28");
              timer=setTimeout(()=>reject(Error("This file took too long. Try the current session instead.")),35000);
              worker.onmessage=({data})=>data?.ok?resolve(data):reject(Error(data?.error||"Couldn’t read the exchange file."));
              worker.onerror=()=>reject(Error("The exchange file reader could not start."));
              worker.postMessage({file:upload,sym:exact,interval:selected});
            });
            if(p.sym!==exact||p.interval!==selected||p.fallback!==box)return;
            if(!window.TradeItLocalHistory.remember(exact,selected,parsed.series[selected],true))throw Error("Couldn’t save chart history on this device.");
            const other=selected==="4h"?"1h":"4h";
            window.TradeItLocalHistory.remember(exact,other,parsed.series[other],true);
            loadPane(id);
          }catch(err){result.textContent=err.message||"Could not import the exchange file.";}
          finally{clearTimeout(timer);worker?.terminate();parse.disabled=false;}
        };
        local.append(eu);
        // Keep the right timeframe available while separating daily-only tools.
        summary.textContent="Load free LVMH intraday data";
        local.open=true;
      }else local.append(settings,form);
      box.append(text,brief,bar,local);
    }else box.append(text,bar);
    p.el.parentElement.append(box);p.fallback=box;return true;
  }

  function refreshPositionLine(p) {
    const layer=window.TradeItPositionLine, link=window.TradeItPortfolioChartPosition, portfolio=window.TradeItPortfolio;
    if(!layer||!link||!p?.chart)return;
    if(!p.nativeResearchKey||p.loading||p.nativeResearchKey!==p.sym+"|"+p.interval){layer.remove(p.chart);return;}
    const info={symbol:p.sym,cls:p.cls,meta:p.meta,fallback:!!p.fallback,replay:replayTarget?.pane===p,currency:p.meta?.currency};
    try{layer.apply(p.chart,link.line(portfolio,link.local(portfolio),info),info);}catch{layer.remove(p.chart);}
  }
  function refreshPositionLines(){if(!document.body.classList.contains("portfolio-open"))Object.values(state.panes).forEach(refreshPositionLine);}
  window.addEventListener("tradeit:portfolio-changed",refreshPositionLines);
  window.addEventListener("storage",ev=>{if(ev.key===null||ev.key===window.TradeItPortfolioChartPosition?.key)refreshPositionLines();});

  const chartFeed = window.TradeItChartFeed.create({load:async(sym,cls,interval)=>{
    const local=window.TradeItLocalHistory;
    const stock=!TD.isForex(sym,cls)&&!TD.isCrypto(sym,cls);
    const cached=stock?local?.get(sym,interval):null;

    try{
      const data=await TD.loadCandles(sym,cls,interval);
      if(stock)local?.remember(sym,interval,data);
      return data;
    }catch(error){if(cached)return cached;throw error;}
  }});
  async function loadPane(id) {
    const p = state.panes[id];
    if (!p.sym) return;
    const { sym, cls, interval } = p;
    if(p.issue){p.issue.remove();p.issue=null;syncChartTools(id);}
    if(!p.fallback&&p.el.inert)syncChartTools(id);
    const forex = TD.isForex(sym,cls), crypto = TD.isCrypto(sym,cls);
    document.dispatchEvent(new CustomEvent("tradeit:replay-feed", {detail:{paneId:id}}));
    if(replayTarget?.pane===p){researchReplay(null);document.dispatchEvent(new Event("tradeit:replay-invalidated"));}
    p.loading = true;
    p.nativeResearchKey=null;
    refreshPositionLine(p);
    setPriceContext(id,null,"Loading price…");
    setPaneStatus(id, "loading…");
    const feed = await chartFeed.request(p,sym,cls,interval,{
      retry:crypto||(forex&&!window.TradeItForex?.isIntraday(interval)), onRetry:()=>setPaneStatus(id,"retry…")
    });
    if (!feed.current()) return;
    if (feed.kind === "unavailable") {
      p.loading=false;
      p.chart.clearData();p.meta=null;
      if (externalChart(p,id)) {
        syncChartTools(id);
        setPriceContext(id,null,"TradeIt price unavailable · external chart");
        setPaneStatus(id,"Yahoo Finance chart");
        return;
      }
      const message = navigator.onLine===false ? "You’re offline. Reconnect to load this chart."
        : sym.includes(":") ? "No history for this venue and interval. Try another timeframe."
        : forex&&window.TradeItForex?.isIntraday(interval) ? "Intraday FX is unavailable. Select D for the daily ECB rate."
        : forex ? "No ECB reference rates for this pair and interval."
        : "No market data for this symbol and interval. Check your connection or try another timeframe.";
      showChartIssue(id,message);
      setPriceContext(id,null,"Price unavailable · source and time unknown");
      setPaneStatus(id,message,"err");
      msg(message,"err");
      return;
    }

    try {
      if (p.fallback) {p.fallback.remove(); p.fallback = null; syncChartTools(id);}
      const { meta, bars } = feed.value;
      p.meta = meta;
      if (meta.currency) { p.currency=meta.currency; updatePaneHead(id); }
      applyPricePrecision(id,sym,bars.at(-1)?.close);
      p.chart.applyNewData(bars);
      p.nativeResearchKey=sym+"|"+interval;
      if (p.dtype) setChartType(id, p.dtype, true);
      p.chart.setOffsetRightDistance(futureMargin(p.chart));
      if (!document.getElementById("pane" + id).classList.contains("hidden")) scheduleGeometry();
      if (p.pendingRange != null || p.pendingRangeAll) {
        const days = p.pendingRange;
        p.pendingRange = null;
        p.pendingRangeAll = false;
        applyRangeZoom(id, days);
      }
      setPriceContext(id,window.TradeItChartFeed.priceLine(meta,bars.at(-1),interval,cls));
      setPaneStatus(id,meta.imported?"Imported chart":meta.cached?"Saved chart · not live":"Native chart");
      state.lastUpdate = Date.now();
      stamp();
      try { await loadDrawings(id); }
      catch { if (feed.current()) msg("The chart loaded, but its saved drawings could not be loaded.","warn"); }
    } catch {
      if (feed.current()){
        p.nativeResearchKey=null;
        setPriceContext(id,null,"Price unavailable");setPaneStatus(id,"Could not display this chart","err");
        showChartIssue(id,"This chart could not be displayed. Retry or choose another timeframe.");
      }
    } finally {
      if (feed.current()) {p.loading = false;refreshPositionLine(p);}
    }
  }

  // Read/migrate a symbol once, even if linked panes finish loading together.
  // Always cache under the captured symbol, never the pane's later selection.
  const drawingLoads = new Map();
  async function drawingFile(sym, cls) {
    if (state.valueCache[sym]) return state.valueCache[sym];
    if (drawingLoads.has(sym)) return drawingLoads.get(sym);
    const task = (async () => {
      const vf = await TD.loadValueFile(sym) ?? await TD.migrateValueFile(sym, cls);
      if (vf?.symbol !== sym || !vf.tf || typeof vf.tf !== "object" ||
          Array.isArray(vf.tf) || !Object.values(vf.tf).every(Array.isArray))
        throw Error("Unrecognized drawings file. Nothing was overwritten.");
      if (!vf.tf["*"] && Object.values(vf.tf).some(a => a.length)) {
        const seen = new Set(), merged = [];
        for (const d of Object.values(vf.tf).flat()) {
          if (d?.id && !seen.has(d.id)) { seen.add(d.id); merged.push(d); }
        }
        vf.tf = { "*": merged };
        await saveWorkspace("drawings/"+sym+".json", JSON.stringify(vf)).catch(()=>null);
      }
      return state.valueCache[sym] = vf;
    })();
    drawingLoads.set(sym, task);
    try { return await task; } finally { drawingLoads.delete(sym); }
  }
  function displayDrawings(id, vf) {
    const p = state.panes[id];
    TDRAW.apply(p.chart, vf.tf["*"] || [], id);
    p.drawingBaseline = TDRAW.serialize(p.chart, true);
    p.drawingSymbol = vf.symbol;
    p.drawingSyncPending = false;
  }
  async function loadDrawings(id) {
    const p = state.panes[id], {sym,cls,interval} = p;
    if (!sym) return;
    const vf = await drawingFile(sym, cls);
    if (p.sym !== sym || p.interval !== interval || p.fallback ||
        p.nativeResearchKey !== sym+"|"+interval) return;
    displayDrawings(id, vf);
  }
  window.TD.syncDrawings = function(id) {
    const p = state.panes[id];
    if (!p?.drawingSyncPending || p.drawingSymbol !== p.sym || p.fallback ||
        TDRAW.st(id).inDrawing || p.chart.getChartStore().getOverlayStore().getPressedInstanceInfo?.()?.instance) return;
    displayDrawings(id, state.valueCache[p.sym]);
  };

  // ── persistance ───────────────────────────────────────────────
  let wlTimer = null, layoutTimer = null;
  const workspaceDrafts=new Set();
  let watchReadError = false;
  function showWorkspaceState() {
    const status=$("#workspace-status");
    if (status) status.textContent=workspaceDrafts.size
      ? "Some edits in this window are not saved. Export a backup to keep both the saved copy and this draft."
      : "";
  }
  async function saveWorkspace(file,content) {
    try {
      const resolved=await TD.postSave(file,content);
      if(!resolved?.ok)throw Error("Could not save this workspace on this device.");
      workspaceDrafts.delete(file);
      showWorkspaceState();
      return resolved;
    } catch(error) {
      workspaceDrafts.add(file);
      showWorkspaceState();
      msg(error.message||"Could not save this workspace on this device.","warn");
      throw error;
    }
  }
  async function workspaceSnapshot(portable=false) {
    // Settings can be opened immediately after a layout or preference change.
    // Finish those debounced writes before capturing or previewing a backup.
    const writes=[];
    if(layoutTimer){clearTimeout(layoutTimer);layoutTimer=null;writes.push(saveLayoutNow());}
    if(prefsTimer){clearTimeout(prefsTimer);prefsTimer=null;writes.push(saveWorkspace("prefs.json",JSON.stringify(TDRAW.getPrefs())).catch(()=>null));}
    await Promise.all(writes);
    const doc=await TD.exportWorkspace({portable});
    if(portable && !doc.files["watchlist.json"] && !watchReadError && !doc.unsavedDrafts?.["watchlist.json"]){
      // Include an untouched initial list without forcing a write on startup.
      doc.files["watchlist.json"]=JSON.parse(JSON.stringify(watchCollection()));
    }
    return doc;
  }
  async function exportWorkspace() {
    const b=$("#workspace-export"), status=$("#workspace-export-result");
    b.disabled=true;status.textContent="";
    try {
      const backup=await workspaceSnapshot(true);
      const text=window.TradeItWorkspaceRestore.encode(backup);
      const url=URL.createObjectURL(new Blob([text],{type:"application/json"}));
      const a=document.createElement("a");
      a.href=url;a.download="TradeIt-backup-"+new Date().toISOString().slice(0,10)+".json";
      document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),3000);
      status.textContent="Workspace file checked and prepared. Keep it private. Export Portfolio separately.";
    } catch(error) {status.textContent="No backup created. "+(error.message || "Could not export the workspace.")+" Your saved data was not changed.";}
    finally {b.disabled=false;}
  }

  async function offerEarlierWatchlists(restore) {
    const candidate = await TD.legacyWatchlistBackup().catch(()=>null);
    if (!candidate) return;
    const button=$("#workspace-recover"), confirmation=$("#workspace-recovery-confirm");
    const apply=$("#workspace-recover-apply"), cancel=$("#workspace-recover-cancel");
    const status=$("#workspace-export-result"), bad=candidate.recoveryReason==="primary-invalid";
    const settings=$("#data-settings");
    button.hidden=false;
    const hide=()=>{confirmation.hidden=true;};
    cancel.onclick=hide;
    settings.addEventListener("close",hide);
    button.onclick=()=>{
      status.textContent="";
      if (bad) {
        const data=candidate.files["watchlist.json"];
        const n=data.lists?.length||1;
        $("#workspace-recovery-summary").textContent="Found "+n+" earlier local "+(n===1?"watchlist":"watchlists")+". Recovering will keep the unreadable copy on this device and reload the app.";
        confirmation.hidden=false;
        apply.focus();
        return;
      }
      const {recoveryReason, ...portable}=candidate;
      void restore.preview(portable,"Earlier on-device watchlists");
    };
    $("#workspace-restore").addEventListener("click",hide);
    apply.onclick=async()=>{
      apply.disabled=cancel.disabled=true;
      try { await TD.recoverInvalidLegacyWatchlist(candidate); location.reload(); }
      catch(e) { status.textContent=e.message||"Could not recover the earlier copy."; }
      finally { apply.disabled=cancel.disabled=false; }
    };
    if (bad||candidate.recoveryReason==="legacy-newer") {
      $("#wl-local-status").hidden=false;
      if(!bad) $("#wl-local-message").textContent="An older TradeIt tab saved a more recent local copy. You can review it without replacing your current lists.";
      const review=$("#wl-local-review");review.hidden=false;
      review.onclick=()=>{
        $("#btn-data-settings").click();
        button.click();
        button.scrollIntoView({block:"center"});
      };
    }
  }

  function saveWatchlistSoon() {
    if (wlTimer) clearTimeout(wlTimer);
    wlTimer = setTimeout(saveWatchlistNow, 600);
  }
  const watchCollection=()=>({lists:state.watchlists,listNames:state.watchNames,grouping:state.watchMeta,active:state.wlActive});
  async function persistWatchCollection(data) {
    if (watchReadError) throw Error("TradeIt could not read the saved watchlists. Nothing was overwritten.");
    const content=JSON.stringify({symbols:data.lists[0],...data,updated:new Date().toISOString()});
    return saveWorkspace("watchlist.json",content);
  }
  function saveWatchlistNow() {
    return persistWatchCollection(watchCollection()).catch(()=>null);
  }
  function mountWatchCollection(data){
    clearWatchUndo();
    state.watchlists=data.lists;state.watchNames=data.listNames;state.watchMeta=data.grouping;
    state.wlActive=data.active;state.watchlist=data.lists[data.active];
    state.foldedGroups=data.lists.map(()=>new Set());
  }

  // Préférences d'interface (couleurs outils/bougies, thème, style de dessin)
  // — fichier serveur, donc conservation même après nettoyage du navigateur.
  let prefsTimer = null;
  function savePrefsSoon() {
    if (prefsTimer) clearTimeout(prefsTimer);
    prefsTimer = setTimeout(async () => {
      prefsTimer=null;
      await saveWorkspace("prefs.json",JSON.stringify(TDRAW.getPrefs(),null,2)).catch(()=>null);
    }, 600);
  }

  function saveLayoutSoon() {
    if (layoutTimer) clearTimeout(layoutTimer);
    layoutTimer = setTimeout(()=>{layoutTimer=null;void saveLayoutNow();}, 800);
  }
  async function saveLayoutNow() {
    const content = JSON.stringify({
      panes: ["A", "B"].map(id => {
        const p = state.panes[id];
        return { sym: p.sym, cls: p.cls, interval: p.interval, scale: p.scale, dtype: p.dtype,
                 indicators: Array.from(p.indicators),
                 params: Object.keys(p.indParams || {}).length ? p.indParams : undefined,
                 styles: Object.keys(p.indStyles || {}).length ? p.indStyles : undefined };
      }),
      auto: state.auto,
      view: state.preferredView,
      sameSym: state.sameSym
    }, null, 2);
    await saveWorkspace("layout.json", content).catch(() => null);
  }

  window.TD.saveDrawingsNow = async function(paneId) {
    const p=state.panes[paneId];
    if (!p?.sym || p.drawingSymbol !== p.sym || p.fallback || !p.drawingBaseline) return false;
    const sym=p.sym, vf=state.valueCache[sym];
    let current;
    try { current=TDRAW.serialize(p.chart, true); }
    catch (error) { msg(error.message || "Could not save these drawings.", "warn"); return false; }
    const old=vf.tf["*"] || [], next=TDRAW.mergeChanges(old,p.drawingBaseline,current);
    p.drawingBaseline=current;
    if (JSON.stringify(old) === JSON.stringify(next)) {
      TD.syncDrawings(paneId);
      return true;
    }
    vf.tf={"*":next};
    // Commit the complete, immutable snapshot before yielding to another edit.
    const saved=saveWorkspace("drawings/"+sym+".json",JSON.stringify(vf)).catch(()=>null);
    for (const [id,other] of Object.entries(state.panes)) {
      if (other.sym !== sym || other.drawingSymbol !== sym || other.fallback) continue;
      if (id !== paneId) other.drawingSyncPending=true;
      TD.syncDrawings(id);
    }
    return !!(await saved);
  };

  // ── thème clair/sombre des charts (les couleurs DOM sont dans styles.css)
  const CHART_THEME_DARK = {
    grid: { horizontal: { color: "#263348" }, vertical: { color: "#1d2a3d" } },
    candle: {
      priceMark: { high: { color: "#929aa5" }, low: { color: "#929aa5" } },
      tooltip: {
        rect: { color: "rgba(10,10,10,.6)", borderColor: "rgba(10,10,10,.6)" },
        text: { color: "#929aa5" }
      }
    },
    indicator: { tooltip: { text: { color: "#929aa5" } } },
    xAxis: { axisLine: { color: "#2b3950" }, tickText: { color: "#929aa5" }, tickLine: { color: "#2b3950" } },
    yAxis: { axisLine: { color: "#2b3950" }, tickText: { color: "#929aa5" }, tickLine: { color: "#2b3950" } },
    separator: { color: "#2b3950" },
    crosshair: {
      horizontal: { line: { color: "#929aa5" }, text: { borderColor: "#373a40", backgroundColor: "#373a40", color: "#d1d4dc" } },
      vertical: { line: { color: "#929aa5" }, text: { borderColor: "#373a40", backgroundColor: "#373a40", color: "#d1d4dc" } }
    }
  };
  const CHART_THEME_LIGHT = {
    grid: { horizontal: { color: "#d0d9e6" }, vertical: { color: "#dae2ed" } },
    candle: {
      priceMark: { high: { color: "#5f6774" }, low: { color: "#5f6774" } },
      tooltip: {
        rect: { color: "rgba(225,228,234,.94)", borderColor: "#aab1bb" },
        text: { color: "#444c58" }
      }
    },
    indicator: { tooltip: { text: { color: "#444c58" } } },
    xAxis: { axisLine: { color: "#aab1bb" }, tickText: { color: "#616977" }, tickLine: { color: "#aab1bb" } },
    yAxis: { axisLine: { color: "#aab1bb" }, tickText: { color: "#616977" }, tickLine: { color: "#aab1bb" } },
    separator: { color: "#aab1bb" },
    crosshair: {
      horizontal: { line: { color: "#616977" }, text: { borderColor: "#d9dde3", backgroundColor: "#d9dde3", color: "#252a33" } },
      vertical: { line: { color: "#616977" }, text: { borderColor: "#d9dde3", backgroundColor: "#d9dde3", color: "#252a33" } }
    }
  };

  // ── paramètres de l'application (roue dentée du menu) ──────────
  /** Applique un paramètre du menu aux charts (le dernier choix est
      persisté en localStorage par drawings.js). */
  function applyParam(id, value) {
    if (id === "theme") {
      const light = !!value;
      document.documentElement.classList.toggle("theme-light", light);
      const styles = light ? CHART_THEME_LIGHT : CHART_THEME_DARK;
      Object.keys(state.panes).forEach(pid => state.panes[pid].chart.setStyles(styles));
      return;
    }
    if (id === "grid") {
      const on = !!value;
      const styles = {
        grid: { show: on, horizontal: { show: on }, vertical: { show: on } }
      };
      Object.keys(state.panes).forEach(pid => state.panes[pid].chart.setStyles(styles));
      return;
    }
    if (id === "rightSpace") {
      const pct = Number(value);
      futureRatio = Number.isFinite(pct) ? Math.max(0, Math.min(pct, 50)) / 100 : 0.20;
      paneIds().forEach(pid => {
        const p = state.panes[pid];
        if (p && p.chart) p.chart.setOffsetRightDistance(futureMargin(p.chart));
      });
      return;
    }
    if (id === "upColor" || id === "downColor") {
      const c = value;
      const bar = id === "upColor"
        ? { upColor: c, upBorderColor: c, upWickColor: c }
        : { downColor: c, downBorderColor: c, downWickColor: c };
      const styles = { candle: { bar } };
      Object.keys(state.panes).forEach(pid => state.panes[pid].chart.setStyles(styles));
    }
  }

  // ── recherche ─────────────────────────────────────────────────
  let searchTimer = null;
  let watchAdd = null;
  const viewport = window.TradeItViewport, watchPhone = viewport.phone;
  function beginWatchAdd(after=null) {
    watchAdd={after:typeof after==="string"?after:null,list:state.wlActive,reopen:watchPhone.matches&&!state.sideCollapsed};
    if(watchAdd.reopen)setSide(false);
    setSearchText("");
    searchEl().setAttribute("data-placeholder","Add ticker to "+state.watchNames[watchAdd.list]+"…");
    searchEl().setAttribute("aria-label","Add ticker to watchlist");
    searchEl().focus();
    const box=$("#results"); box.textContent="";
    const tip=document.createElement("p");tip.className="wl-search-tip";tip.textContent="Search for a ticker, then tap a result to add it.";
    box.append(tip);box.classList.remove("hidden");
  }
  function finishWatchAdd(reopen) {
    const mode=watchAdd; watchAdd=null;
    searchEl().setAttribute("data-placeholder","Search a symbol: AAPL, VOO, MC.PA, BTC…");
    searchEl().setAttribute("aria-label","Search a symbol");
    if(reopen && mode?.reopen){searchEl().blur();setSide(true);}
  }
  let searchSeq = 0;   // annule le rendu d'une recherche supplantée
  function dismissTickerSearch() {
    clearTimeout(searchTimer);
    searchTimer = null;
    searchSeq++; // Ignore responses that arrive after the picker closes.
    const box=$("#results");
    box.classList.add("hidden");
    box.dataset.query="";
    box.replaceChildren();
  }
  function openTickerChart(sym, name, cls) {
    dismissTickerSearch();
    searchEl().blur(); // Dismiss the phone's onscreen keyboard as well.
    if (!$("#portfolio-view").hidden && !document.dispatchEvent(
      new CustomEvent("tradeit:portfolio-view",{detail:{open:false},cancelable:true})
    )) return;
    showValue(sym, name, cls);
    if (!watchPhone.matches) {
      const overlay = viewport.overlay();
      if ((overlay || $("#side").dataset.floating === "true") && !state.sideCollapsed) setSide(false);
      if (overlay && !state.toolsCollapsed) setToolsMenu(false);
    }
    document.dispatchEvent(new Event("tradeit:chart-selected"));
  }

  // (recherche tapée pendant un fetch en cours : la réponse de la
  // requête antérieure arrive plus tard — on la jette)
  async function doSearch(q, box, chooseFirst=false) {
    const seq = ++searchSeq;
    box.classList.remove("hidden");
    let j;
    try {
      j = await TD.search(q);
    } catch (e) {
      if (seq !== searchSeq) return;
      // textContent plutôt qu'innerHTML : aucun message du serveur n'est injecté
      box.textContent = "";
      const row = document.createElement("div");
      row.className = "res-row";
      const span = document.createElement("span");
      span.className = "res-name";
      span.textContent = e.message === "Failed to fetch"
        ? "Market data unavailable. Check your connection and try Refresh."
        : "search failed: " + (e.message || e);
      row.appendChild(span);
      box.appendChild(row);
      return;
    }
    if (seq !== searchSeq) return;   // une recherche plus récente a pris la main
    const rows = (j.results || []).slice(0, 10);
    if (!rows.length) {
      box.textContent = "";
      const row = document.createElement("div");
      row.className = "res-row";
      const span = document.createElement("span");
      span.className = "res-name";
      span.textContent = "no result";
      row.appendChild(span);
      box.appendChild(row);
      return;
    }
    box.innerHTML = "";
    rows.forEach(r => {
      const type = (r.t || "").toUpperCase();
      const crypto = type.includes("CRYPTO");
      const index = type.includes("INDEX");     // ^GSPC, ^FCHI… (Yahoo)
      const forex = type.includes("CURRENCY") || r.e === "CCY" || TD.isForex(r.s);
      const sym = crypto ? TD.mapCrypto(r.s)
        : forex ? TD.mapForex(r.s) : r.s;
      const cls = crypto ? "crypto" : (index ? "index"
        : (forex ? "forex" : (r.t === "ETF" ? "etf" : "stock")));
      const row = document.createElement("div");
      row.className = "res-row";
      row.title = (watchAdd?"Add to watchlist":"Show chart") + (r.e ? " — " + r.e : "");
      row.tabIndex = 0;
      row.addEventListener("keydown",e=>{if(e.target===row&&(e.key==="Enter"||e.key===" ")){e.preventDefault();row.click();}});
      const s = document.createElement("span");
      s.className = "res-sym";
      s.textContent = sym;
      const n = document.createElement("span");
      n.className = "res-name";
      n.textContent = r.n + (r.e ? " · " + r.e : "");
      const t = document.createElement("span");
      t.className = "res-type";
      t.textContent = (crypto ? "crypto" : (index ? "index"
        : (forex ? "forex" : (r.t || ""))));
      row.appendChild(s); row.appendChild(n); row.appendChild(t);
      const wl = document.createElement("button");
      wl.className = "res-btn";
      wl.textContent = "★";
      wl.title = "Add "+sym+" to watchlist";
      wl.setAttribute("aria-label",wl.title);
      const add = () => {
        const mode=watchAdd;
        addToWatchlist({id:sym,name:r.n,cls},mode?.list,mode?.after);
        if(mode){setSearchText("");finishWatchAdd(true);}
        box.classList.add("hidden");
      };
      wl.addEventListener("click", ev => {ev.stopPropagation();add();});
      row.appendChild(wl);
      // clic sur la ligne (hors ★) = afficher le graphique dans le
      // panneau focalisé — le choix A/B se fait dans la watchlist
      row.addEventListener("click", () => {
        if(watchAdd){add();return;}
        setSearchText(sym);
        openTickerChart(sym, r.n, cls);
      });
      box.appendChild(row);
    });
    box.dataset.query=q;
    if(chooseFirst)box.querySelector(".res-row")?.click();
  }
  // Champ de recherche en `contenteditable` : le gestionnaire de mots de
  // passe de Firefox ne cible que les <input>, plus de popup « Manage
  // Passwords » au-dessus des résultats. On garde une API textuelle simple.
  const searchEl = () => $("#search");
  const searchText = () => (searchEl().textContent || "").trim();
  function setSearchText(txt) { searchEl().textContent = txt || ""; }
  function selectSearchText() {
    const el = searchEl(), r = document.createRange();
    r.selectNodeContents(el);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    el.focus();
  }

  function initSearch() {
    const input = searchEl();
    const box = $("#results");
    input.addEventListener("input", () => {
      if (searchTimer) clearTimeout(searchTimer);
      searchSeq++;
      box.dataset.query="";box.textContent="";
      const q = searchText();
      if (q.length < 1) { box.classList.add("hidden"); return; }
      searchTimer = setTimeout(() => doSearch(q, box), 300);
    });
    input.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); dismissTickerSearch(); if(watchAdd)finishWatchAdd(true); input.blur(); }
      if (e.key === "Enter") {
        e.preventDefault();   // pas de <div>/<br> inséré dans le contenteditable
        const q=searchText();if(!q)return;
        if(searchTimer)clearTimeout(searchTimer);
        const first = box.dataset.query===q?box.querySelector(".res-row"):null;
        if(first)first.click();else doSearch(q,box,true);
      }
    });
    input.addEventListener("paste", e => {
      e.preventDefault();   // texte brut uniquement
      const txt = (e.clipboardData || window.clipboardData).getData("text/plain");
      document.execCommand("insertText", false, txt);
    });
    document.addEventListener("click", e => {
      if (!box.contains(e.target) && e.target !== input && !e.target.closest?.("#wl-add, #wl-row-menu")) {
        if (!box.classList.contains("hidden") || searchTimer) dismissTickerSearch();
        if(watchAdd)finishWatchAdd(false);
      }
    });
  }

  // ── favoris (panneau droit, cotations du jour) ────────────────
  function fmtPrice(v,market) {
    return v==null?"…":window.TradeItChartFeed.formatPrice(v,market,"fr-FR",true);
  }

  function fmtChg(c) {
    if (c == null) return "—";
    const pct = c * 100;
    return (pct >= 0 ? "+" : "") + pct.toFixed(2).replace(".", ",") + " %";
  }

  /** Variation ABSOLUE (en prix) déduite de p et de la variation 1j chg :
      clôture précédente = p / (1 + chg), donc delta = p × chg / (1 + chg). */
  function fmtDelta(q,market) {
    if (!q || q.p == null || q.chg == null) return "";
    const p = Number(q.p), c = Number(q.chg);
    if (!isFinite(p) || !isFinite(c) || (1 + c) === 0) return "";
    const d = p - p / (1 + c);
    if (!isFinite(d)) return "";
    return (d >= 0 ? "+" : "") + fmtPrice(d,market);
  }

  const watchQuotes=window.TradeItWatchlistQuotes.create({load:(...args)=>TD.loadQuotes(...args)});
  let quotesListKey=Symbol(), quoteScrollTimer;
  function invalidateWatchQuotes() {
    quotesListKey=Symbol();
    watchQuotes.switchTo(quotesListKey);
    state.quotes=Object.create(null);
  }
  function refreshQuotes(force=false) {
    const ul=$("#wl-list");
    const lineById=new Map(state.watchlist.map(w=>[w.id,w]));
    const rows=[...ul.querySelectorAll(".wl-row")].map(row=>{
      const w=lineById.get(row.dataset.id);
      if (!w) return null;
      const rect=row.getBoundingClientRect();
      return {id:w.id,cls:w.cls,top:rect.top,bottom:rect.bottom};
    }).filter(Boolean);
    const bounds=ul.getBoundingClientRect();
    const ordered=rows.length ? rows : state.watchlist.slice(0,60);
    const windowRows=window.TradeItWatchlistQuotes.visibleWindow(ordered,bounds.top,bounds.bottom);
    return watchQuotes.refresh(quotesListKey,windowRows,{force,apply:quotes=>{
      Object.assign(state.quotes,quotes);
      renderWatchlist();
    }});
  }
  function queueVisibleQuotes() {
    clearTimeout(quoteScrollTimer);
    quoteScrollTimer=setTimeout(()=>refreshQuotes(),180);
  }

  /** Tri de la watchlist : sans cotation → toujours en bas.
      key === 'manual' : ordre choisi par l'utilisateur (state.watchlist). */
  function sortWatchlist(tickers=state.watchlist) {
    const { key, dir } = state.sideSort;
    if (key === "manual") return tickers.slice();
    const val = w => {
      if (key === "code") return w.id.toLowerCase();
      const q = state.quotes[w.id];
      if (key === "price") return q ? q.p : null;
      if (key === "delta")
        return (q && q.p != null && q.chg != null)
          ? q.p - q.p / (1 + q.chg) : null;
      return q ? q.chg : null;   // chg = variation en %
    };
    return tickers.slice().sort((a, b) => {
      const va = val(a), vb = val(b);
      if (va == null && vb == null) return a.id.localeCompare(b.id);
      if (va == null) return 1;
      if (vb == null) return -1;
      return (typeof va === "string" ? va.localeCompare(vb) : va - vb) * dir;
    });
  }

  // A single gesture owns the current rows until it ends. Quote refreshes
  // must not replace the pressed row while a finger or mouse is holding it.
  let wlDrag = null, wlDragEndAt = 0;
  function setupWatchlistDrag(ul) {
    const rowOf = target => {
      const row = target?.closest?.(".wl-row");
      return row && row.parentElement === ul ? row : null;
    };
    const point = (e, d) => d.kind === "touch"
      ? Array.from(e.changedTouches).find(t => t.identifier === d.pointer)
      : e.pointerId === d.pointer ? e : null;
    function mark(d, target) {
      d.target?.row.classList.remove("drop-before", "drop-after");
      d.target = target;
      if (target) target.row.classList.add(target.after ? "drop-after" : "drop-before");
    }
    function targetAt(d) {
      const b = ul.getBoundingClientRect();
      if (d.x < b.left || d.x >= b.right || d.y < b.top || d.y >= b.bottom) return null;
      const row = rowOf(document.elementFromPoint(d.x, d.y));
      if (!row || row === d.row) return null;
      const r = row.getBoundingClientRect();
      return { row, after: d.y >= r.top + r.height / 2 };
    }
    function frame(d) {
      if (wlDrag !== d || !d.active) return;
      const b = ul.getBoundingClientRect();
      if (!b.width || !b.height) { finish(false); return; }
      if (d.moved && d.x >= b.left && d.x < b.right && d.y >= b.top && d.y < b.bottom) {
        const edge = Math.min(35, b.height / 3);
        const step = d.y < b.top + edge ? -Math.ceil((b.top + edge - d.y) / 4)
          : d.y > b.bottom - edge ? Math.ceil((d.y - b.bottom + edge) / 4) : 0;
        if (step) ul.scrollTop += step;
      }
      const target = d.moved ? targetAt(d) : null;
      if (target?.row !== d.target?.row || target?.after !== d.target?.after) mark(d, target);
      d.frame = requestAnimationFrame(() => frame(d));
    }
    function activate(d) {
      if (wlDrag !== d || d.active) return;
      clearTimeout(d.timer);
      d.active = true;
      d.row.classList.add("dragging");
      ul.classList.add("reordering");
      if (d.kind === "mouse") window.getSelection()?.removeAllRanges();
      d.frame = requestAnimationFrame(() => frame(d));
    }
    function finish(drop) {
      const d = wlDrag;
      if (!d) return;
      clearTimeout(d.timer);
      cancelAnimationFrame(d.frame);
      const same = d.list === state.watchlist && d.sort === state.sideSort;
      const t = drop && d.active && same && d.moved ? targetAt(d) : null;
      const showMenu = drop && d.active && same && !d.moved;
      wlDrag = null;
      if (d.active) {
        wlDragEndAt = Date.now();
        mark(d, null);
        d.row.classList.remove("dragging");
        ul.classList.remove("reordering");
      }
      if (t) reorderWatchlist(d.row.dataset.id, t.row.dataset.id, t.after, d.order);
      else {
        if (d.deferred) renderWatchlist(d.reveal);
        if (showMenu) showWatchRowMenu(d.row.dataset.id);
      }
    }
    function begin(target, p, kind, pointer) {
      if (wlDrag || target.closest(".wl-btn, button, a, input, select")) return;
      const row = rowOf(target);
      if (!row) return;
      const d = wlDrag = { row, kind, pointer, list: state.watchlist, sort: state.sideSort,
        x: p.clientX, y: p.clientY, x0: p.clientX, y0: p.clientY, order: displayedWatchOrder() };
      d.timer = setTimeout(() => activate(d), kind === "touch" ? 320 : 180);
    }
    function move(e, kind) {
      const d = wlDrag;
      if (!d || d.kind !== kind) return;
      const p = point(e, d);
      if (!p) return;
      d.x = p.clientX; d.y = p.clientY;
      if (!d.active && Math.hypot(d.x - d.x0, d.y - d.y0) > 8) {
        if (kind === "touch") { finish(false); return; } // normal swipe scroll
        activate(d);
      }
      if (d.active && Math.hypot(d.x - d.x0, d.y - d.y0) > 8) d.moved = true;
      if (d.active && e.cancelable) e.preventDefault();
    }
    function end(e, kind, drop) {
      const d = wlDrag;
      if (!d || d.kind !== kind) return;
      const p = point(e, d);
      if (!p) return;
      if (d.active && e.cancelable) e.preventDefault();
      d.x = p.clientX; d.y = p.clientY;
      finish(drop);
    }
    ul.addEventListener("pointerdown", e => {
      if (e.pointerType !== "touch" && e.button === 0 && e.isPrimary) begin(e.target, e, "mouse", e.pointerId);
    });
    window.addEventListener("pointermove", e => move(e, "mouse"));
    window.addEventListener("pointerup", e => end(e, "mouse", true));
    window.addEventListener("pointercancel", e => end(e, "mouse", false));
    ul.addEventListener("touchstart", e => {
      if (e.touches.length > 1) { if (wlDrag?.kind === "touch") finish(false); return; }
      const t = e.changedTouches[0]; if (t) begin(e.target, t, "touch", t.identifier);
    }, { passive: true });
    ul.addEventListener("touchmove", e => move(e, "touch"), { passive: false });
    ul.addEventListener("touchend", e => end(e, "touch", true), { passive: false });
    ul.addEventListener("touchcancel", e => end(e, "touch", false));
    ul.addEventListener("contextmenu", e => {
      const row=rowOf(e.target);
      if (!row || e.target.closest("button,a")) return;
      e.preventDefault();
      if (!wlDrag && Date.now() - wlDragEndAt >= 350) showWatchRowMenu(row.dataset.id);
    });
    window.addEventListener("blur", () => finish(false));
    window.addEventListener("keydown", e => { if (e.key === "Escape" && wlDrag) finish(false); });
  }

  let wlFlagFilter = "";
  function initWatchFlagFilters() {
    const bar=$("#wl-flag-filters");
    const choices=[["","All"], ...watchModel().FLAG_COLORS.map(color=>[color,color.charAt(0).toUpperCase()+color.slice(1)])];
    for (const [color,title] of choices) {
      const b=document.createElement("button");
      b.type="button"; b.dataset.filter=color;
      if(color){b.dataset.flag=color;b.setAttribute("aria-label",title+" flags");}
      else b.textContent=title;
      b.onclick=()=>{
        if(wlFlagFilter===color&&!color)return;
        wlFlagFilter=wlFlagFilter===color?"":color;
        renderWatchlist();
        $("#wl-list").scrollTop=0;
        queueVisibleQuotes();
      };
      bar.append(b);
    }
  }
  function showWatchFlagFilters(meta) {
    const bar=$("#wl-flag-filters");
    const counts=watchModel().flagCounts(state.watchlist,meta);
    if(wlFlagFilter&&!counts[wlFlagFilter])wlFlagFilter="";
    bar.hidden=!Object.keys(counts).length;
    for(const b of bar.querySelectorAll("button")){
      const color=b.dataset.filter;
      b.hidden=Boolean(color&&!counts[color]);
      b.setAttribute("aria-pressed",String(color===wlFlagFilter));
      if(color&&counts[color])b.title=b.getAttribute("aria-label")+" ("+counts[color]+")";
    }
    $("#wl-filter-status").textContent=wlFlagFilter ? counts[wlFlagFilter]+" symbols with "+wlFlagFilter+" flags" : "";
  }
  function renderWatchlist(revealActive) {
    if (watchReadError) return;
    if (wlDrag && wlDrag.list === state.watchlist && wlDrag.sort === state.sideSort) {
      wlDrag.deferred = true;
      wlDrag.reveal ||= revealActive;
      return;
    }
    syncWatchlistSelector();
    document.querySelectorAll("#side-cols button").forEach(b => {
      const on = b.dataset.sort === state.sideSort.key;
      b.classList.toggle("active", on);
      b.querySelector("i").textContent = on
        ? (state.sideSort.key === "manual" ? "●" : (state.sideSort.dir > 0 ? "↑" : "↓")) : "";
    });
    const ul = $("#wl-list");
    const previousScroll=ul.scrollTop;
    const focusedRow = document.activeElement?.closest?.("#wl-list .wl-row")?.dataset.id;
    const focusedAction = document.activeElement?.classList.contains("wl-row-options");
    ul.innerHTML = "";
    // Symbole du panneau focalisé + symboles visibles dans les autres panneaux.
    const focusSym = state.panes[TDRAW.getFocus()] && state.panes[TDRAW.getFocus()].sym;
    const shownIds = new Set(paneIds().map(id => state.panes[id] && state.panes[id].sym)
      .filter(Boolean));
    const meta=watchMeta();
    showWatchFlagFilters(meta);
    const groups=watchModel().groups(state.watchlist,meta,wlFlagFilter);
    const sectioned=meta.sections.length>0;
    const renderTicker=(w,groupId) => {
      const q = state.quotes[w.id] || null;
      const li = document.createElement("li");
      li.className = "wl-row"
        + (w.id === focusSym ? " active" : "")
        + (shownIds.has(w.id) && w.id !== focusSym ? " shown" : "");
      li.dataset.id = w.id; li.dataset.group = groupId;
      li.title=(w.name || w.id)+(w.id.includes(":") ? " · "+w.id.split(":")[0] : "")+
        (q?.source ? " · "+q.source : "")+
        " · Hold and release for actions, or hold and drag to reorder";
      const flag=meta.flags?.[w.id];
      if (flag) li.dataset.flag=flag;
      li.tabIndex = 0;
      li.setAttribute("aria-describedby","wl-key-help");
      li.setAttribute("aria-keyshortcuts","Enter Space Alt+ArrowUp Alt+ArrowDown");
      li.addEventListener("keydown", e => {
        if (e.target !== li) return;
        if (e.key==="ContextMenu" || e.shiftKey&&e.key==="F10") {e.preventDefault();showWatchRowMenu(w.id);return;}
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (!e.repeat) openTickerChart(w.id, w.name, w.cls);
          return;
        }
        if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
        e.preventDefault();
        const delta = e.key === "ArrowUp" ? -1 : 1;
        if (e.altKey) moveWatchlist(w.id, delta);
        else {
          const rows = [...ul.querySelectorAll(".wl-row")];
          rows[rows.indexOf(li)+delta]?.focus();
        }
      });
      const box = document.createElement("div");
      box.className = "wl-symbox";
      box.title = "Show chart";
      const s = document.createElement("span");
      s.className = "wl-sym";
      s.textContent = w.id;
      const n = document.createElement("span");
      n.className = "wl-name";
      n.textContent = w.name || "";
      if (flag) {
        const mark=document.createElement("span");
        mark.className="wl-flag-marker";
        mark.setAttribute("role","img");
        mark.setAttribute("aria-label",flag+" flag");
        mark.title=flag.charAt(0).toUpperCase()+flag.slice(1)+" flag";
        box.append(mark);
      }
      box.append(s,n);
      box.addEventListener("click", () => {
        // Un glisser qui vient de finir ne doit pas aussi charger le graphe.
        if (Date.now() - wlDragEndAt < 350) return;
        openTickerChart(w.id, w.name, w.cls);
      });
      const pr = document.createElement("span");
      pr.className = "wl-price";
      pr.textContent = fmtPrice(q?.p,w.cls);
      if(q){
        const amount=window.TradeItChartFeed.formatPrice(q.p,w.cls,"fr-FR");
        pr.title = amount+(q.currency?" "+q.currency:"")+" · "+window.TradeItChartFeed.quoteDetails(q);
        pr.setAttribute("aria-label",pr.title);
      }
      const ds = document.createElement("span");
      ds.className = "wl-delta" + (q && q.chg != null ? (q.chg >= 0 ? " up" : " down") : "");
      ds.textContent = fmtDelta(q,w.cls) || "—";
      const ch = document.createElement("span");
      ch.className = "wl-chg" + (q && q.chg != null ? (q.chg >= 0 ? " up" : " down") : "");
      ch.textContent = fmtChg(q ? q.chg : null);
      // Variation et % empilés dans la même colonne (le % passe en 2ᵉ ligne
      // pour ne pas élargir le panneau).
      const change = document.createElement("div");
      change.className = "wl-change";
      change.appendChild(ds); change.appendChild(ch);
      const acts = document.createElement("div");
      acts.className = "wl-acts";
      const x = document.createElement("button");
      x.className = "wl-btn";
      x.type = "button";
      x.className += " wl-row-options";
      x.textContent = "⋯";
      x.title = "Actions for "+w.id;
      x.setAttribute("aria-label",x.title);
      x.setAttribute("aria-haspopup","dialog");
      x.addEventListener("click", () => showWatchRowMenu(w.id));
      acts.appendChild(x);
      li.appendChild(box); li.appendChild(pr); li.appendChild(change);
      li.appendChild(acts);
      ul.appendChild(li);
    };
    for (const g of groups) {
      if(wlFlagFilter&&!g.tickers.length)continue;
      if(sectioned && (g.id || g.tickers.length)){
        const li=document.createElement("li"), btn=document.createElement("button"), label=document.createElement("span"), count=document.createElement("small"), chev=document.createElement("span");
        li.className="wl-group-heading"; li.dataset.section=g.id;
        btn.type="button"; const folded=state.foldedGroups[state.wlActive].has(g.id);
        btn.setAttribute("aria-expanded",String(!folded));
        label.textContent=g.name || "Ungrouped"; count.textContent=String(g.tickers.length);
        chev.textContent=folded?"▸":"▾"; chev.setAttribute("aria-hidden","true");
        btn.className="wl-section-toggle";
        btn.append(chev,label,count); li.append(btn);
        if (g.id) {
          const more=document.createElement("button");
          more.type="button";more.className="wl-header-action wl-section-actions";
          more.textContent="⋯";more.title="Actions for section "+g.name;
          more.setAttribute("aria-label",more.title);more.setAttribute("aria-haspopup","dialog");
          more.onclick=()=>showWatchSectionMenu(g.id,li);
          li.append(more);
        }
        ul.append(li);
        btn.onclick=()=>{const set=state.foldedGroups[state.wlActive];if(folded)set.delete(g.id);else set.add(g.id);renderWatchlist();queueVisibleQuotes();};
        if(folded)continue;
      }
      sortWatchlist(g.tickers).forEach(w=>renderTicker(w,g.id));
    }
    ul.scrollTop=previousScroll;
    if (focusedRow && !state.sideCollapsed) {
      const row=[...ul.querySelectorAll(".wl-row")].find(item=>item.dataset.id===focusedRow);
      (focusedAction?row?.querySelector(".wl-row-options"):row)?.focus({preventScroll:true});
    }
    if(!state.watchlist.length&&!sectioned){
      const li=document.createElement("li"); li.className="wl-empty";li.textContent="No tickers yet. Use Add ticker to start this list.";ul.append(li);
    }
    // Fiche du symbole focalisé (panneau ajustable en bas de la watchlist).
    if (window.TDINFO) TDINFO.update();
    // Après un rechargement / changement de symbole, amener la ligne active
    // dans la zone visible sans forcer le défilement à chaque cotation.
    if (revealActive) {
      const active = ul.querySelector(".wl-row.active");
      // Scroll the watchlist only. scrollIntoView can also scroll the clipped
      // phone workspace and put the fixed drawer above the wrong footer.
      if(active&&ul.clientHeight&&ul.scrollHeight>ul.clientHeight){
        const line=active.getBoundingClientRect(),list=ul.getBoundingClientRect();
        if(line.top<list.top)ul.scrollTop+=line.top-list.top;
        else if(line.bottom>list.bottom)ul.scrollTop+=line.bottom-list.bottom;
      }
    }
  }

  function watchModel(){return window.TradeItWatchlistModel;}
  function watchMeta(idx=state.wlActive) {
    return state.watchMeta[idx] || (state.watchMeta[idx]=watchModel().normalize(null,state.watchlists[idx]));
  }
  function storeTickers(idx,arr){state.watchlists[idx]=arr;if(idx===state.wlActive)state.watchlist=arr;}
  let undoGeneration=0,undoToast=null,undoTimer=0;
  function clearWatchUndo(){undoGeneration++;clearTimeout(undoTimer);undoToast?.remove();undoToast=null;}
  const undoView=()=>JSON.stringify([watchCollection(),state.sideSort,state.foldedGroups.map(f=>[...f])]);
  function captureWatchUndo(label){return {label,idx:state.wlActive,collection:JSON.parse(JSON.stringify(watchCollection())),sort:{...state.sideSort},fold:[...state.foldedGroups[state.wlActive]]};}
  function watchCommit(priceUpdate=false,undo=null){
    clearWatchUndo();const ticket=undoGeneration,signature=undo&&undoView();renderWatchlist();const saved=saveWatchlistNow();if(priceUpdate)refreshQuotes();
    if(!undo)return;
    void saved.then(result=>{
      const valid=()=>ticket===undoGeneration&&signature===undoView();if(!result?.ok||!valid())return;
      const bar=document.createElement('aside');bar.className='wl-undo-toast';bar.setAttribute('aria-label','Watchlist change');
      const text=document.createElement('span');text.setAttribute('role','status');const button=document.createElement('button');button.type='button';button.textContent='Undo';button.setAttribute('aria-label','Undo: '+undo.label);
      bar.append(text,button);document.body.append(bar);undoToast=bar;text.textContent=undo.label;
      const expire=()=>{clearTimeout(undoTimer);undoTimer=setTimeout(clearWatchUndo,10000);};
      bar.onpointerenter=bar.onfocusin=()=>clearTimeout(undoTimer);bar.onpointerleave=bar.onfocusout=expire;expire();
      button.onclick=async()=>{
        if(!valid()){clearWatchUndo();msg('Watchlist changed; undo was not applied.','warn');return;}
        button.disabled=true;clearTimeout(undoTimer);
        try{const data=undo.collection,content=JSON.stringify({symbols:data.lists[0],...data,updated:new Date().toISOString()});
          await TD.postSave('watchlist.json',content,{revision:result.revision,valid});
          if(!valid())return;
          const i=undo.idx;storeTickers(i,data.lists[i]);state.watchMeta[i]=data.grouping[i];state.foldedGroups[i]=new Set(undo.fold);
          state.sideSort=undo.sort;try{localStorage.setItem('tradeit.sideSort',JSON.stringify(undo.sort));}catch{}
          invalidateWatchQuotes();renderWatchlist();queueVisibleQuotes();msg('Watchlist change undone.');$('#wl-switch')?.focus({preventScroll:true});
        }catch(err){msg(err?.code==='WORKSPACE_CONFLICT'?'Watchlist changed; undo was not applied.':'Could not save undo. The change was not reverted.','warn');}
        finally{if(ticket===undoGeneration)clearWatchUndo();}
      };
    });
  }
  function removeWatchTicker(idx,symbol){
    if(!state.watchlists[idx].some(w=>w.id===symbol))return;
    const undo=captureWatchUndo(symbol+" removed");
    storeTickers(idx,state.watchlists[idx].filter(w=>w.id!==symbol));
    state.watchMeta[idx]=watchModel().forget(watchMeta(idx),symbol);
    watchCommit(false,undo);
  }
  function useManualOrder(){
    state.sideSort={key:"manual",dir:1};
    try{localStorage.setItem("tradeit.sideSort",JSON.stringify(state.sideSort));}catch{}
  }
  function displayedWatchOrder() {
    if (state.sideSort.key === "manual") return state.watchlist;
    return watchModel().groups(state.watchlist, watchMeta()).flatMap(g => sortWatchlist(g.tickers));
  }
  function moveWatchlist(id, delta) {
    const idx = state.wlActive, before = displayedWatchOrder();
    const meta=watchMeta(idx);
    const arr = watchModel().moveTicker(before, meta, id, delta, wlFlagFilter);
    if (arr.every((w,i) => w === before[i])) return;
    const undo=captureWatchUndo(id+" moved");useManualOrder();
    storeTickers(idx, arr);
    watchCommit(false,undo);
    [...document.querySelectorAll("#wl-list .wl-row")].find(row=>row.dataset.id===id)?.focus({preventScroll:true});
  }
  function reorderWatchlist(srcId, dstId, after, before) {
    const idx = state.wlActive, meta = watchMeta(idx);
    const next = watchModel().placeTicker(before, meta, srcId, dstId, after);
    if (!next) { renderWatchlist(); return; }
    const undo=captureWatchUndo(srcId+" moved");useManualOrder();
    state.watchMeta[idx] = next.meta;
    storeTickers(idx, next.tickers);
    watchCommit(false,undo);
  }
  function closeWithBackdrop(dialog) {
    let outside = false;
    dialog.addEventListener("pointerdown",e=>{outside=e.target===dialog;});
    dialog.addEventListener("click",e=>{if(outside&&e.target===dialog)dialog.close();outside=false;});
  }
  function openWatchSection({above="", rename=""}={}) {
    const prompt=$("#wl-new-section"), input=$("#wl-new-section-name"), note=$("#wl-new-section-feedback");
    const idx=state.wlActive, model=watchModel();
    const existing=rename&&watchMeta(idx).sections.find(section=>section.id===rename);
    if (rename&&!existing) return;
    input.value=existing?.name||"";note.textContent="";
    $("#wl-new-section-title").textContent=rename?"Rename section":above?"Add section above":"New section";
    $("#wl-new-section-around").textContent=above?"The new section starts with "+above+".":"";
    $("#wl-section-submit").textContent=rename?"Save section":"Create section";
    prompt.querySelector("form").onsubmit=e=>{
      e.preventDefault();
      if (state.wlActive!==idx) {prompt.close();return;}
      const meta=watchMeta(idx);
      const name=Array.from(input.value.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim());
      if (!name.length || name.length>model.MAX_NAME) {note.textContent="Enter a section name up to "+model.MAX_NAME+" characters.";return;}
      const val=name.join("");
      if (meta.sections.some(g=>g.id!==rename&&g.name.toLowerCase()===val.toLowerCase())) {
        note.textContent="A section already has that name.";return;
      }
      if (!rename && meta.sections.length>=model.MAX_SECTIONS) {note.textContent="This list already has the maximum number of sections.";return;}
      const before=above?displayedWatchOrder():null;
      const next=rename?model.rename(meta,rename,val):above?model.sectionAbove(before,meta,above,val):model.create(meta,val);
      if (!next) {note.textContent="That ticker is no longer in the list.";return;}
      if (above) {useManualOrder();storeTickers(idx,before);}
      state.watchMeta[idx]=next;
      prompt.close();
      watchCommit();
    };
    prompt.showModal();input.focus();if(rename)input.select();
  }
  function openWatchActionMenu(anchor,title,stillValid) {
    const dialog=$("#wl-row-menu");
    if (!anchor || dialog.open || document.querySelector("dialog[open]")) return null;
    const content=$("#wl-row-menu-items");
    $("#wl-row-menu-caption").textContent=title;
    content.replaceChildren();
    const action=(label,icon,run,opts={})=>{
      const b=document.createElement("button"),glyph=document.createElement("span");
      b.type="button";b.className="wl-menu-action"+(opts.danger?" danger":"");b.disabled=!!opts.disabled;
      glyph.textContent=icon;glyph.setAttribute("aria-hidden","true");b.append(document.createTextNode(label),glyph);
      b.onclick=()=>{dialog.close();if(stillValid())run();};
      content.append(b);return b;
    };
    return {dialog,content,action,show(){
      const rect=anchor.getBoundingClientRect();
      dialog.showModal();
      const width=dialog.offsetWidth,height=dialog.offsetHeight;
      const x=Math.max(8,Math.min(innerWidth-width-8,rect.right-width));
      const below=rect.bottom+5;
      const safeTop=8+Math.max(0,document.querySelector(".topbar")?.getBoundingClientRect().top||0);
      const y=below+height<innerHeight-8?below:rect.top-height-5>=safeTop
        ?rect.top-height-5:Math.max(safeTop,Math.min(innerHeight-height-8,rect.top+8));
      dialog.style.left=x+"px";dialog.style.top=y+"px";
      $("#wl-row-menu-close").focus({preventScroll:true});
    }};
  }
  function openTickerSectionMove(id) {
    const idx=state.wlActive, meta=watchMeta(idx), prompt=$("#wl-move-section"), select=$("#wl-move-section-select");
    $("#wl-move-section-title").textContent="Move "+id+" to section";
    select.replaceChildren(...[{id:"",name:"Ungrouped"},...meta.sections].map(g=>{
      const o=document.createElement("option");o.value=g.id;o.textContent=g.name;return o;
    }));
    select.value=meta.byTicker[id]||"";
    prompt.querySelector("form").onsubmit=e=>{
      e.preventDefault();
      if (state.wlActive===idx && state.watchlist.some(w=>w.id===id)) {
        const target=select.value, current=watchMeta(idx);
        if((current.byTicker[id]||"")===target){prompt.close();return;}const undo=captureWatchUndo(id+" moved");
        state.watchMeta[idx]=watchModel().assign(current,id,target);
        state.foldedGroups[idx].delete(target);
        watchCommit(false,undo);queueVisibleQuotes();
      }
      prompt.close();
    };
    prompt.showModal();select.focus();
  }
  function confirmWatchSectionDelete(id,name) {
    const idx=state.wlActive, prompt=$("#wl-delete-section");
    $("#wl-delete-section-title").textContent="Delete section “"+name+"”?";
    prompt.querySelector("form").onsubmit=e=>{
      e.preventDefault();
      if (state.wlActive===idx) {
        const undo=captureWatchUndo("Section “"+name+"” removed");state.watchMeta[idx]=watchModel().remove(watchMeta(idx),id);
        state.foldedGroups[idx].delete(id);
        watchCommit(false,undo);
      }
      prompt.close();
    };
    prompt.showModal();$("#wl-delete-section-cancel").focus();
  }
  function showWatchSectionMenu(id,anchor) {
    const idx=state.wlActive, sections=watchMeta(idx).sections, at=sections.findIndex(g=>g.id===id);
    if (at<0) return;
    const name=sections[at].name;
    const m=openWatchActionMenu(anchor,name,()=>state.wlActive===idx&&watchMeta(idx).sections.some(g=>g.id===id));
    if (!m) return;
    const move=delta=>{const undo=captureWatchUndo("Section “"+name+"” moved");state.watchMeta[idx]=watchModel().moveSection(watchMeta(idx),id,delta);watchCommit(false,undo);};
    m.action("Rename section","✎",()=>openWatchSection({rename:id}));
    m.action("Move section up","↑",()=>move(-1),{disabled:at===0});
    m.action("Move section down","↓",()=>move(1),{disabled:at===sections.length-1});
    m.action("Delete section","×",()=>confirmWatchSectionDelete(id,name),{danger:true});
    m.show();
  }
  function showWatchRowMenu(id) {
    const idx=state.wlActive,w=state.watchlist.find(w=>w.id===id);
    if (!w) return;
    const anchor=[...$("#wl-list").children].find(r=>r.dataset.id===id);
    const menu=openWatchActionMenu(anchor,id,()=>state.wlActive===idx&&state.watchlist.some(x=>x.id===id));
    if (!menu) return;
    const {action,dialog,content}=menu;
    const group = watchModel().groups(displayedWatchOrder(),watchMeta(idx),wlFlagFilter).find(g=>g.tickers.some(t=>t.id===id));
    const pos = group.tickers.findIndex(t=>t.id===id);
    action("Add section above","⊟",()=>openWatchSection({above:id}));
    action("Add symbol below","⊞",()=>beginWatchAdd(id));
    if(watchMeta(idx).sections.length)action("Move to section","☷",()=>openTickerSectionMove(id));
    action("Move up","↑",()=>moveWatchlist(id,-1),{disabled:pos===0});
    action("Move down","↓",()=>moveWatchlist(id,1),{disabled:pos===group.tickers.length-1});
    const flags = document.createElement("div");
    flags.className = "wl-menu-flags";
    flags.setAttribute("role","group"); flags.setAttribute("aria-label","Color flag");
    const current = watchMeta(idx).flags?.[id];
    for (const f of watchModel().FLAG_COLORS) {
      const b = document.createElement("button");
      b.type="button";b.dataset.flag=f;b.title=f.charAt(0).toUpperCase()+f.slice(1);
      b.setAttribute("aria-label",b.title+" flag");b.setAttribute("aria-pressed",String(current===f));
      b.onclick=()=>{
        dialog.close();
        if (state.wlActive!==idx || !state.watchlist.some(row=>row.id===id)) return;
        state.watchMeta[idx]=watchModel().flag(watchMeta(idx),id,current===f?"":f);watchCommit();
      };
      flags.append(b);
    }
    content.append(flags);
    const sep = () => content.append(document.createElement("hr"));
    sep();
    action("Add or edit price alert","◷",()=>window.TradeItWatchlistAlerts.open(id,state.quotes[id]?.p));
    const yahoo=window.TradeItYahooChart?.config(w.id,w.cls);
    if(yahoo){
      const external = document.createElement("a");
      external.className="wl-menu-action";external.href=yahoo.link;
      external.target="_blank";external.rel="noopener noreferrer";
      external.append(document.createTextNode("Open Yahoo Finance chart"));
      if(yahoo.approximate)external.title="Yahoo Finance may use a different venue";
      const indicator=document.createElement("span");indicator.textContent="↗";indicator.setAttribute("aria-hidden","true");
      external.append(indicator);external.onclick=()=>dialog.close();content.append(external);
    }
    action("Open chart","▧",()=>openTickerChart(w.id,w.name,w.cls));
    action("Open symbol details","▥",()=>{
      showValue(w.id,w.name,w.cls);
      if($("#wl-info").classList.contains("collapsed"))$("#wi-collapse").click();
      window.TDINFO?.update();
    });
    sep();
    action("Remove from watchlist","×",()=>removeWatchTicker(idx,id),{danger:true});
    menu.show();
  }

  let renameIndex=-1, creatingWatch=false;
  function dismissWatchRename(focus=false) {
    const opener=creatingWatch?"#wl-create":"#wl-rename";
    creatingWatch=false;renameIndex=-1;
    $("#wl-create").setAttribute("aria-expanded","false");
    $("#wl-rename-form").hidden=true;
    $("#wl-rename").setAttribute("aria-expanded","false");
    if(focus && !state.sideCollapsed)$(opener).focus({preventScroll:true});
  }
  function bindWatchlistRename() {
    const trigger=$("#wl-rename"), form=$("#wl-rename-form"), input=$("#wl-name-input");
    const note=$("#wl-name-feedback"), save=form.querySelector('button[type="submit"]'), cancel=$("#wl-rename-cancel");
    const create=$("#wl-create");
    function showForm(isNew){
      if(save.disabled)return;
      if(!form.hidden && creatingWatch===isNew){dismissWatchRename(true);return;}
      creatingWatch=isNew;renameIndex=state.wlActive;
      input.value=isNew?"":state.watchNames[renameIndex]||"";note.textContent="";
      form.querySelector("label").textContent=isNew?"New watchlist name":"Watchlist name";
      cancel.setAttribute("aria-label",isNew?"Cancel new watchlist":"Cancel rename");
      save.textContent=isNew?"Create":"Save";form.hidden=false;
      trigger.setAttribute("aria-expanded",String(!isNew));create.setAttribute("aria-expanded",String(isNew));
      input.focus();input.select();
    }
    trigger.onclick=()=>showForm(false);
    create.onclick=()=>showForm(true);
    cancel.onclick=()=>dismissWatchRename(true);
    form.addEventListener("keydown",e=>{
      if(e.key==="Escape"&&!save.disabled){e.preventDefault();e.stopPropagation();dismissWatchRename(true);}
    });
    form.onsubmit=async e=>{
      e.preventDefault();
      if(save.disabled||renameIndex!==state.wlActive)return;
      const idx=renameIndex, before=state.watchNames;
      try {
        if (creatingWatch) {
          const next=window.TradeItWatchlistStore.create(watchCollection(),input.value,watchModel());
          save.disabled=cancel.disabled=true;
          await applyWatchCollection(next);
          msg("Created "+next.listNames[next.active]+". Add a ticker to get started.");
          if(!state.sideCollapsed)$("#wl-add").focus({preventScroll:true});
          return;
        }
        const next=window.TradeItWatchlistStore.renameAt(watchCollection(),idx,input.value);
        if(next.listNames[idx]===before[idx]) {dismissWatchRename(true);return;}
        save.disabled=cancel.disabled=true;
        state.watchNames=next.listNames;syncWatchlistSelector();
        try {await persistWatchCollection(next);}
        catch(error) {
          if(state.watchNames===next.listNames){
            state.watchNames=before;syncWatchlistSelector();
          }
          throw error;
        }
        if(renameIndex===idx)dismissWatchRename(true);
      }catch(error){note.textContent=error.message||"Could not rename this watchlist.";}
      finally{save.disabled=cancel.disabled=false;}
    };
  }

  /** Replier / étendre le panneau Favoris (le chart gagne la place libérée). */
  function panelState(panel, toggle, destination, open, remember) {
    const button = $(toggle);
    if (!open && panel.contains(document.activeElement)) {
      const trigger = watchPhone.matches ? $("#mob-nav [data-dest="+destination+"]") : button;
      trigger.focus({preventScroll:true});
    }
    panel.inert = !open;
    panel.classList.toggle("collapsed", !open);
    button.classList.toggle("on", open);
    button.setAttribute("aria-expanded", String(open));
    // Never let an ephemeral phone sheet replace a saved desktop layout.
    if (remember && !viewport.overlay()) {
      try { localStorage.setItem(destination==="watch"?"tradeit.side":"tradeit.tools",open?"1":"0"); } catch {}
    }
  }
  function setSide(open, remember=true) {
    if (open && viewport.overlay() && !state.toolsCollapsed) setToolsMenu(false, false);
    state.sideCollapsed = !open;
    if(!open)dismissWatchRename();
    panelState($("#side"), "#btn-wl", "watch", open, remember);
    $("#side-collapse").textContent = open ? "»" : "«";
    if (open) queueVisibleQuotes();
    setTimeout(scheduleGeometry, 220);   // après la transition CSS de largeur
  }

  /** Replier / étendre le menu OUTILS DE DESSIN (gauche). Jumeau du
      panneau Favoris — chevron inversé (le panneau se replie vers la
      gauche : « = replier, » = étendre). */
  /** Redimensionnement du panneau Favoris par son bord gauche. */
  let resizeRaf = 0;
  function applySideWidth(w, persist) {
    const side = $("#side");
    const max = Math.max(260, window.innerWidth - 120);
    w = Math.round(Math.max(220, Math.min(w, max)));
    side.style.setProperty("--side-w", w + "px");
    if (persist) { try { localStorage.setItem("tradeit.sideWidth", String(w)); } catch (e) {} }
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      commitChartGeometry();
    });
  }

  function initSideResize() {
    const side = $("#side"), handle = $("#side-resize");
    if (!handle) return;
    let x0 = 0, w0 = 0, active = false;
    handle.addEventListener("pointerdown", e => {
      if (e.button !== 0) return;
      e.preventDefault();
      active = true; x0 = e.clientX;
      w0 = side.getBoundingClientRect().width || 280;
      side.classList.add("resizing");
      try { handle.setPointerCapture(e.pointerId); } catch (err) {}
    });
    handle.addEventListener("pointermove", e => {
      if (active) applySideWidth(w0 + (x0 - e.clientX), false);
    });
    const end = () => {
      if (!active) return;
      active = false;
      const w = side.getBoundingClientRect().width;  // avant de réactiver la transition
      side.classList.remove("resizing");
      applySideWidth(w, true);
    };
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  function setToolsMenu(open, remember=true) {
    if (open && viewport.overlay() && !state.sideCollapsed) setSide(false, false);
    state.toolsCollapsed = !open;
    panelState($("#toolsmenu"), "#btn-tools", "draw", open, remember);
    $("#tm-collapse").textContent = open ? "«" : "»";
    setTimeout(scheduleGeometry, 220);   // après la transition CSS de largeur
  }

  /** Bascule entre les trois listes de favoris. L'alias state.watchlist
      pointe toujours sur la liste affichée : tout le reste de l'app
      (tri, ajout, suppression, cotations) travaille sans changement. */
  function syncWatchlistSelector(){
    const select=$("#wl-switch");
    const old=[...select.options];
    if(old.length!==state.watchNames.length || state.watchNames.some((n,i)=>old[i]?.textContent!==n)){
      select.replaceChildren(...state.watchNames.map((n,i)=>{
        const option=document.createElement("option");option.value=String(i);option.textContent=n;return option;
      }));
    }
    select.value=String(state.wlActive);
  }
  function setWatchlist(idx) {
    if (!Number.isInteger(idx)||idx<0||idx>=state.watchlists.length) return;
    clearWatchUndo();dismissWatchRename();
    wlFlagFilter="";
    state.wlActive=idx;state.watchlist=state.watchlists[idx];
    invalidateWatchQuotes();
    $("#wl-list").scrollTop=0;
    renderWatchlist(true);void saveWatchlistNow();refreshQuotes();
  }
  async function applyWatchCollection(next){
    if(wlTimer){clearTimeout(wlTimer);wlTimer=null;}
    await persistWatchCollection(next);
    dismissWatchRename();
    wlFlagFilter="";
    mountWatchCollection(next);
    invalidateWatchQuotes();
    renderWatchlist(true);refreshQuotes();
  }
  function openWatchImport(){
    window.TradeItWatchlistImportUI.open({commit:async(parsed,selected)=>{
      const next=window.TradeItWatchlistStore.append(watchCollection(),parsed,selected,watchModel());
      await applyWatchCollection(next);
      msg(parsed.length+" "+(parsed.length===1?"watchlist":"watchlists")+" imported. Open: "+state.watchNames[state.wlActive]+".");
    }});
  }
  function bindDeleteWatchlist(){
    const dialog=$("#wl-delete-dialog"), title=$("#wl-delete-name"), body=$("#wl-delete-copy"),
      feedback=$("#wl-delete-feedback"), confirm=$("#wl-delete-confirm"), cancel=$("#wl-delete-cancel");
    let index=0;
    $("#wl-delete").addEventListener("click",()=>{
      index=state.wlActive;title.textContent="Delete "+state.watchNames[index]+"?";
      body.textContent="Other lists and drawings will be kept. Price alerts pause for symbols removed from every list.";
      feedback.textContent="";dialog.showModal();cancel.focus();
    });
    cancel.addEventListener("click",()=>dialog.close());
    dialog.addEventListener("cancel",e=>{if(confirm.disabled)e.preventDefault();});
    confirm.addEventListener("click",async()=>{
      if(confirm.disabled)return;
      confirm.disabled=cancel.disabled=true;
      const name=state.watchNames[index];
      try{
        const next=window.TradeItWatchlistStore.deleteAt(watchCollection(),index,watchModel());
        await applyWatchCollection(next);
        dialog.close();$("#wl-switch").focus();msg(name+" deleted.");
      }catch(e){feedback.textContent=e.message;}
      finally{confirm.disabled=cancel.disabled=false;}
    });
  }

  function initWatchlist() {
    initWatchFlagFilters();
    setupWatchlistDrag($("#wl-list"));
    $("#wl-list").addEventListener("scroll",queueVisibleQuotes,{passive:true});
    closeWithBackdrop($("#wl-row-menu"));
    closeWithBackdrop($("#wl-new-section"));
    closeWithBackdrop($("#wl-move-section"));
    closeWithBackdrop($("#wl-delete-section"));
    $("#wl-move-section-cancel").onclick=()=>$("#wl-move-section").close();
    $("#wl-delete-section-cancel").onclick=()=>$("#wl-delete-section").close();
    bindWatchlistRename();
    $("#wl-row-menu-close").onclick=()=>$("#wl-row-menu").close();
    $("#wl-new-section-cancel").onclick=()=>$("#wl-new-section").close();
    initSideResize();
    $("#wl-add").addEventListener("click",beginWatchAdd);
    $("#wl-add-section").addEventListener("click",()=>openWatchSection());
    $("#wl-import").addEventListener("click",openWatchImport);
    $("#wl-switch").addEventListener("change",e=>setWatchlist(+e.target.value));
    bindDeleteWatchlist();
    // bascule : « ouvert ? → replier : étendre »
    $("#btn-wl").addEventListener("click", () => setSide(state.sideCollapsed));
    $("#side-collapse").addEventListener("click", () => setSide(state.sideCollapsed));
    // menu outils (gauche) — même mécanique
    $("#btn-tools").addEventListener("click", () => setToolsMenu(state.toolsCollapsed));
    $("#tm-collapse").addEventListener("click", () => setToolsMenu(state.toolsCollapsed));
    document.querySelectorAll("#side-cols button").forEach(b => {
      b.addEventListener("click", () => {
        const key = b.dataset.sort;
        if (state.sideSort.key === key) {
          state.sideSort.dir *= -1;
        } else {
          state.sideSort = { key: key, dir: key === "code" ? 1 : -1 };
        }
        try { localStorage.setItem("tradeit.sideSort", JSON.stringify(state.sideSort)); } catch (e) {}
        renderWatchlist();
      });
    });
  }

  function addToWatchlist(w,idx=state.wlActive,after=null) {
    const list=state.watchlists[idx];
    if(!list || !w.id)return;
    if(list.some(e=>e.id===w.id)){msg(w.id+" is already in "+state.watchNames[idx]+".");return;}
    const max=window.TradeItWatchlistStore.MAX_TICKERS;
    if(list.length>=max){msg("This list is full ("+max+" tickers). Create another watchlist.", "warn");return;}
    const filtered=idx===state.wlActive && !!wlFlagFilter;
    if(filtered) wlFlagFilter="";
    const entry={id:w.id,name:(w.name||"").slice(0,80),cls:w.cls||"stock"};
    const meta=watchMeta(idx);
    if (after && idx===state.wlActive && list.some(t=>t.id===after)) {
      const ordered=displayedWatchOrder().slice();
      ordered.splice(ordered.findIndex(t=>t.id===after)+1,0,entry);
      const section=meta.byTicker[after] || "";
      state.watchMeta[idx]=watchModel().assign(meta,w.id,section);
      state.foldedGroups[idx].delete(section);
      wlFlagFilter="";
      useManualOrder();
      storeTickers(idx,ordered);
    } else {
      list.push(entry);
      state.foldedGroups[idx].delete("");
    }
    watchCommit(true);
    if(idx===state.wlActive) {
      const ul=$("#wl-list"), row=Array.from(ul.querySelectorAll(".wl-row")).find(r=>r.dataset.id===w.id);
      if(row && ul.clientHeight) {
        const item=row.getBoundingClientRect(), box=ul.getBoundingClientRect();
        if(item.top<box.top || item.bottom>box.bottom) ul.scrollTop+=item.top-box.top;
      }
    }
    msg(w.id+" added to "+state.watchNames[idx]+"."+(filtered?" Color filter cleared.":""));
  }

  // ── rafraîchissement ──────────────────────────────────────────
  function refreshAll(force=false) {
    // An automatic refresh must not silently replace a historical replay
    // with today's prices. A deliberate manual refresh still exits replay.
    for (const id of paneIds()) if (force || replayTarget?.id !== id) loadPane(id);
    refreshQuotes(force);
  }

  function initAuto() {
    const chk = $("#chk-auto");
    chk.checked = state.auto;
    chk.addEventListener("change", () => {
      state.auto = chk.checked;
      if (state.auto) {
        state.timer = setInterval(refreshAll, 15 * 60 * 1000);
        msg("Auto refresh every 15 minutes.");
      } else {
        if (state.timer) clearInterval(state.timer);
        state.timer = null;
      }
      saveLayoutSoon();
    });
  }

  // ── clavier / fenêtre ─────────────────────────────────────────
  function initGlobal() {
    $("#btn-refresh").addEventListener("click", () => refreshAll(true));
    $("#btn-view").addEventListener("click", () =>
      setView(state.view === "1" ? "2" : "1"));
    $("#btn-sync").addEventListener("click", () => setSameSym(!state.sameSym));
    $("#symA").addEventListener("click", selectSearchText);
    $("#symB").addEventListener("click", selectSearchText);
    document.addEventListener("click", e => {
      // Le sélecteur de couleur vit HORS du popup Pine : choisir une couleur
      // ou cliquer sur son bouton « Apply » ne doit pas refermer les
      // paramètres avant que l'utilisateur ait validé le panneau Style.
      if (e.target && e.target.closest && e.target.closest(".cp-pop")) return;
      closeIndDropdowns();
      if (Date.now() - paramPopupOpenedAt > 150) closeParamPopup();
    });
    document.addEventListener("keydown", e => {
      if (e.defaultPrevented || e.isComposing || document.querySelector("dialog[open]") ||
          document.body.classList.contains("portfolio-open")) return;
      if (e.key === "Escape") {
        closeIndDropdowns(); closeParamPopup(); TDRAW.cancel("A"); TDRAW.cancel("B");
        TDRAW.hideStylePopup();
        const cm = document.querySelector(".chart-menu");
        if (cm) cm.classList.add("hidden");
      }
      // Suppr du clavier (Suppr / Backspace) : efface le dessin sélectionné
      if (e.key === "Delete" || e.key === "Backspace") {
        const t = e.target, tag = t && t.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" ||
            (t && t.isContentEditable)) return;
        const cp = document.querySelector(".cp-pop");
        if (cp && !cp.classList.contains("hidden")) return;
        const id = TDRAW.getFocus();
        if (id && TDRAW.st(id).selId) {
          e.preventDefault();
          TDRAW.deleteSelected(id);
        }
      }
    });
    // panneau FOCALISÉ pour le menu outils : le chart cliqué en dernier
    document.addEventListener("mousedown", e => {
      const paneEl = e.target && e.target.closest ? e.target.closest(".pane") : null;
      if (paneEl) TDRAW.focus(paneEl.id === "paneB" ? "B" : "A");
    });
    // menu contextuel sur le chart : zoom et retour au dimensionnement initial
    const cmenu = document.createElement("div");
    cmenu.className = "chart-menu hidden";
    const MAGNIFIER = plus =>
      '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" ' +
      'stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="6.8" cy="6.8" r="4.3"/><path d="M10 10l3.8 3.8"/>' +
      (plus ? '<path d="M6.8 4.7v4.2M4.7 6.8h4.2"/>' : '<path d="M4.7 6.8h4.2"/>') +
      '</svg>';
    cmenu.innerHTML =
      '<button type="button" data-act="in" title="Zoom in">' + MAGNIFIER(true) + '</button>' +
      '<button type="button" data-act="out" title="Zoom out">' + MAGNIFIER(false) + '</button>' +
      '<button type="button" data-act="reset" title="Reset zoom">' +
      '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" ' +
      'stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="2.3" y="2.3" width="11.4" height="11.4" rx="1.5"/>' +
      '<text x="8" y="11.2" font-size="8.5" font-family="Arial" font-weight="700" ' +
      'text-anchor="middle" fill="currentColor" stroke="none">R</text></svg></button>';
    document.body.appendChild(cmenu);
    let menuPane = "A";
    document.querySelectorAll(".chart-wrap").forEach(wrap => {
      const el = wrap.querySelector(".chart");
      if (!el) return;
      const id = el.id.replace("chart", "");
      wrap.addEventListener("contextmenu", e => {
        e.preventDefault();
        e.stopPropagation();
        menuPane = id;
        // Toujours le menu zoom +/-/Reset : dès qu'un dessin est sélectionné,
        // l'ancien test ouvrait la popup de style à la place, ce qui rendait
        // les boutons de zoom inaccessibles.
        cmenu.classList.remove("hidden");
        const w = cmenu.offsetWidth, h = cmenu.offsetHeight;
        cmenu.style.left = Math.max(8, Math.min(e.clientX, window.innerWidth - w - 8)) + "px";
        cmenu.style.top = Math.max(8, Math.min(e.clientY, window.innerHeight - h - 8)) + "px";
      }, true);
    });
    cmenu.addEventListener("click", e => {
      const b = e.target.closest("button");
      if (!b) return;
      const p = state.panes[menuPane];
      if (b.dataset.act === "reset") applyDefaultZoom(menuPane);
      else zoomByCandles(menuPane, b.dataset.act === "out" ? 50 : -50);
      cmenu.classList.add("hidden");
    });
    document.addEventListener("pointerdown", e => {
      if (!cmenu.classList.contains("hidden") && !cmenu.contains(e.target))
        cmenu.classList.add("hidden");
    });

    // Une seule passe par frame pendant le redimensionnement de la fenêtre
    // (au lieu d'un débounce de 150 ms qui laissait le canvas étiré).
    window.addEventListener("resize", fitChartLayout);
    if (window.ResizeObserver) {
      const layoutObserver = new ResizeObserver(fitChartLayout);
      layoutObserver.observe($(".panes"));
      // The available drawing area can change even at a constant viewport,
      // for example when an error wraps or an indicator summary appears.
      const chartObserver = new ResizeObserver(scheduleGeometry);
      for (const el of document.querySelectorAll(".chart-wrap")) chartObserver.observe(el);
    }
  }

  // A native read-only view for research; never substitute iframe data or expose credentials.
  const focusedResearchId=()=>paneIds().includes(TDRAW.getFocus()) ? TDRAW.getFocus() : "A";
  let replayTarget=null;
  const researchChart=()=>{
    const p=state.panes[focusedResearchId()];
    if(!p)return null;
    const ready=p.nativeResearchKey===p.sym+"|"+p.interval&&!p.loading&&!p.fallback;
    // The unrevealed suffix belongs only to the transport. Every chart
    // consumer, including export and studies, gets the same visible snapshot.
    const dataset=ready?p.chart.getDataList():[];
    const replaying=ready&&replayTarget?.pane===p;
    return {paneId:focusedResearchId(),symbol:p.sym,class:p.cls,interval:p.interval,source:ready?p.meta?.source:null,
      referenceOnly:ready&&Boolean(p.meta?.referenceOnly),currency:p.currency,
      listing:ready?p.meta?.listing:null,replaying,
      bars:(dataset||[]).map(b=>({timestamp:b.timestamp,open:b.open,high:b.high,low:b.low,close:b.close,volume:b.volume})),
      trendlines:(ready?TDRAW.serialize(p.chart):[]).filter(x=>["segment","straightLine","rayLine"].includes(x.name)).map(x=>({name:x.name,points:x.points}))};
  };
  function replayPrice(id,p,bars,historical){
    const last=bars.at(-1);
    const meta=historical?{...p.meta,asOf:last?.timestamp/1000,source:"Historical replay"}:p.meta;
    const quote=window.TradeItChartFeed.priceLine(meta,last,p.interval,p.cls);
    setPriceContext(id,historical?{...quote,detail:"Historical candle, not a current quote."}:quote);
  }
  function pickReplayStart(onPick) {
    const id=focusedResearchId(),p=state.panes[id],widget=p?.chart.getDom("candle_pane","main");
    if(!widget||p.loading||p.fallback)return ()=>{};
    const bar=document.createElement("div");bar.className="replay-picker";bar.setAttribute("aria-hidden","true");widget.append(bar);
    const cleanup=()=>bar.remove();
    bar.addEventListener("pointermove",e=>{bar.style.setProperty("--local-x",(e.clientX-bar.getBoundingClientRect().left)+"px");bar.dataset.preview="true";});
    bar.addEventListener("pointerleave",()=>delete bar.dataset.preview);
    bar.addEventListener("click",e=>{
      e.stopPropagation();
      const x=e.clientX-bar.getBoundingClientRect().left;
      const {dataIndex}=p.chart.convertFromPixel({x},{paneId:"candle_pane"});
      const rows=p.chart.getDataList();
      if(Number.isInteger(dataIndex)&&dataIndex>=0&&dataIndex<rows.length-1)onPick(rows[dataIndex].timestamp);
    });
    return cleanup;
  }
  function researchReplay(bars) {
    if (!bars) {
      const target=replayTarget;replayTarget=null;
      if(target&&target.pane.nativeResearchKey===target.series&&!target.pane.loading&&!target.pane.fallback)
        {target.pane.chart.applyNewData(target.original);replayPrice(target.id,target.pane,target.original,false);refreshPositionLine(target.pane);}
      return;
    }
    const id=replayTarget?.id||focusedResearchId(),p=state.panes[id], series=p?.sym+"|"+p?.interval;
    if (!p||p.loading||p.fallback||p.nativeResearchKey!==series||!Array.isArray(bars))return;
    if(!replayTarget)replayTarget={id,pane:p,series,original:p.chart.getDataList().slice()};
    if(replayTarget.pane===p&&replayTarget.series===series){p.chart.applyNewData(bars);replayPrice(id,p,bars,true);refreshPositionLine(p);}
  }
  function bindResearch(workspaceRestore) {
    const hooks={
      chart:researchChart,
      applyReplay:researchReplay,
      pickReplayStart,
      simulationChart:researchChart,
      watchlist:()=>({name:state.watchNames[state.wlActive],symbols:state.watchlist.map(w=>({...w}))}),
      candles:(sym,cls,interval,options)=>TD.loadCandles(sym,cls,interval,options),
      backup:()=>workspaceSnapshot(true),
      previewTransfer:(doc,label)=>{
        if($("#research").open)$("#research").close();
        $("#btn-data-settings").click();
        return workspaceRestore.preview(doc,label);
      },
      announce:message=>msg(message),
      restoreLayout:async layout=>{
        if(layoutTimer){clearTimeout(layoutTimer);layoutTimer=null;}
        await saveWorkspace("layout.json",JSON.stringify(layout));location.reload();
      },
      addIndicator:async cfg=>{
        const id=focusedResearchId();
        if(!INDICATORS.some(x=>x.name===cfg.name)){INDICATORS.push(cfg);TD.rebuildIndicatorMenus();}
        if(!state.panes[id].indicators.has(cfg.name))toggleIndicator(id,cfg);
        if(layoutTimer){clearTimeout(layoutTimer);layoutTimer=null;}
        await saveLayoutNow();
      },
      removeIndicator:name=>{
        const index=INDICATORS.findIndex(x=>x.name===name&&x.name.startsWith("PINE_local_"));
        if(index<0)return;
        for(const id of ["A","B"])if(state.panes[id].indicators.has(name))toggleIndicator(id,INDICATORS[index]);
        INDICATORS.splice(index,1);TD.rebuildIndicatorMenus();
      }
    };
    const portfolio=$("#portfolio-view"), trigger=$("#btn-portfolio"), host=$("#portfolio-body");
    let activePortfolio=null;
    function openPortfolio(open){
      if(open===!portfolio.hidden)return;
      if(open){
        if(!window.TradeItPortfolio?.mount)return;
        document.dispatchEvent(new Event("tradeit:pause-replay"));
        portfolio.hidden=false;document.body.classList.add("portfolio-open");
        try{activePortfolio=window.TradeItPortfolio.mount(host,hooks);}
        catch{host.textContent="Could not open your local portfolio. Your data was not changed.";}
      }else{
        if(activePortfolio?.canLeave?.()===false)return false;
        try{activePortfolio?.dispose?.();}catch{}
        activePortfolio=null;host.replaceChildren();portfolio.hidden=true;
        document.body.classList.remove("portfolio-open");
        // A canvas redraw while Portfolio is visible may have measured 0px.
        // Force a fresh measurement even when the revealed pane is the same size.
        for(const pane of Object.values(state.panes))pane._geomSig=null;
        fitChartLayout();refreshPositionLines();
      }
      trigger.setAttribute("aria-pressed",String(open));
    }
    trigger.disabled = !window.TradeItPortfolio?.mount;
    $("#mob-nav [data-dest=portfolio]").disabled = trigger.disabled;
    trigger.onclick=()=>openPortfolio(portfolio.hidden);
    $("#portfolio-close").onclick=()=>{if(openPortfolio(false)!==false)trigger.focus();};
    document.addEventListener("tradeit:portfolio-view",e=>{
      if(openPortfolio(Boolean(e.detail?.open))===false)e.preventDefault();
    });
    window.TradeItResearchHub?.init(hooks);
    window.TradeItAdvancedAlerts?.start(hooks);
  }

  // ── démarrage ─────────────────────────────────────────────────
  async function start() {
    klinecharts.registerLocale("en-US", {
      time: "Time: ", open: "Open: ", high: "High: ", low: "Low: ",
      close: "Close: ", volume: "Volume: ", turnover: "Turnover: ",
      change: "Change: "
    });
    TDRAW.registerCustomOverlays();
    registerExtendedXAxis();
    // Préférences serveur chargées AVANT la construction du menu : les champs
    // de la roue dentée sont initialisés avec les couleurs/paramètres sauvés.
    try {
      const prefs = await TD.getSave("prefs.json");
      if (prefs && typeof prefs === "object") {
        // Thème d'abord : la couleur par défaut des outils en dépend.
        if (prefs.params && typeof prefs.params.theme === "boolean")
          document.documentElement.classList.toggle("theme-light", prefs.params.theme);
        TDRAW.setPrefs(prefs);
      }
    } catch (e) { /* pas encore de prefs.json */ }
    TDRAW.initMenu($("#tm-body"));
    TDRAW.onParamChange = applyParam;        // roue dentée → paramètres des charts
    TDRAW.onPrefsChange = savePrefsSoon;      // → data/prefs.json (moteur 8805)
    TDRAW.onFocusChange = () => renderWatchlist(true);   // symbole actif en surbrillance
    initPane("A");
    initPane("B");
    // dernier choix des paramètres (grille…) : appliqué aux charts
    const savedParams = TDRAW.getParams();
    Object.keys(savedParams).forEach(key => applyParam(key, savedParams[key]));
    // Vue par défaut : 1 chart — masquer B avant le premier rendu (pas de flash).
    $("#paneB").classList.add("hidden");
    $("#paneB").inert = true;
    initSearch();
    initWatchlist();
    initAuto();
    initGlobal();
    $("#workspace-export").addEventListener("click",exportWorkspace);
    const workspaceRestore = window.TradeItWorkspaceRestore.bind({backup:()=>workspaceSnapshot(), apply:c=>TD.applyWorkspaceRestore(c), current:watchCollection, done:()=>location.reload()});
    window.TradeItWatchlistAlerts?.start({
      loadQuotes:(stocks,crypto)=>TD.loadQuotes(stocks,crypto),
      classify:id=>TD.isForex(id)?"forex":TD.isCrypto(id)?"crypto":"stock",
      // Pausing rather than deleting preserves an alert across undo or re-add.
      watchlists:()=>watchReadError?[]:state.watchlists
    });
    window.TradeItFloatingPanels?.mount(scheduleGeometry);

    // A fresh device and an unreadable local record are different states.
    try {
      const saved = await TD.getSave("watchlist.json");
      if (saved !== null && !Array.isArray(saved?.symbols) &&
          !(Array.isArray(saved?.lists) && saved.lists.every(Array.isArray))) {
        throw Error("Unrecognized watchlist format");
      }
      mountWatchCollection(window.TradeItWatchlistStore.restore(saved,DEFAULT_WATCHLIST,watchModel(),TD.restoredClass));
    } catch {
      watchReadError = true;
      $("#wl-local-status").hidden = false;
      $("#wl-local-message").textContent = "TradeIt couldn’t read the watchlists saved on this device. It hasn’t replaced them.";
      $("#wl-local-reload").hidden = false;
      $("#wl-local-reload").onclick = () => location.reload();
      for (const key of ["wl-switch","wl-rename","wl-create","wl-add","wl-add-section","wl-import","wl-delete"]) $("#"+key).disabled = true;
    }
    void offerEarlierWatchlists(workspaceRestore);
    // mode de tri (y compris l'ordre manuel) mémorisé entre les sessions
    try {
      const ss = JSON.parse(localStorage.getItem("tradeit.sideSort") || "null");
      if (ss && ["code", "price", "delta", "chg", "manual"].includes(ss.key))
        state.sideSort = { key: ss.key, dir: ss.dir === -1 ? -1 : 1 };
    } catch (e) {}
    renderWatchlist(true);
    // panneau Favoris : état replié et largeur restaurés, cotations chargées
    try {
      const sw = parseInt(localStorage.getItem("tradeit.sideWidth"), 10);
      if (sw >= 220 && sw <= window.innerWidth - 120)
        $("#side").style.setProperty("--side-w", sw + "px");
    } catch (e) {}
    function restoreDocks() {
      let side = true, tools = window.innerWidth >= 1120;
      try {
        side = localStorage.getItem("tradeit.side") !== "0";
        const saved = localStorage.getItem("tradeit.tools");
        if (saved !== null) tools = saved === "1";
      } catch {}
      setSide(!viewport.overlay() && side, false);
      setToolsMenu(!viewport.overlay() && tools, false);
      fitChartLayout();
    }
    restoreDocks();
    viewport.phone.addEventListener("change", restoreDocks);
    viewport.tablet.addEventListener("change", restoreDocks);
    refreshQuotes();

    // Scripts Pine : lecture du dossier indicators/ et enregistrement des
    // indicateurs AVANT d'appliquer le layout (les noms sauvegardés doivent
    // exister dans INDICATORS). Sans serveur 8005, le menu reste sur VOL.
    if (window.PINEIND) {
      await PINEIND.load();
      PINEIND.list().forEach(cfg => INDICATORS.push(cfg));
      window.TradeItLocalPine?.load().forEach(cfg=>INDICATORS.push(cfg));
      TD.rebuildIndicatorMenus();
    }

    await TD.alphaKeyReady();
    let layout = null;
    try {
      layout = await TD.getSave("layout.json");
    } catch (e) { /* pas de layout encore */ }

    if (layout && Array.isArray(layout.panes) && layout.panes.length) {
      layout.panes.slice(0, 2).forEach((p, i) => {
        const id = i === 0 ? "A" : "B";
        const pane = state.panes[id];
        pane.sym = p.sym;
        pane.cls = ["crypto","forex","index","etf","stock"].includes(p.cls) ? p.cls
          : state.watchlist.find(w=>w.id===p.sym)?.cls || (TD.isCrypto(p.sym) ? "crypto" : TD.isIndex(p.sym) ? "index"
          : TD.isForex(p.sym) ? "forex" : "stock");
        pane.cls = TD.restoredClass(pane.sym,pane.cls);
        pane.name = (state.watchlist.find(w => w.id === p.sym) || {}).name || p.sym;
        pane.currency = pane.cls === "crypto" ? cryptoCurrency(p.sym) : "";
        applyPricePrecision(id, p.sym);
        pane.interval = p.interval || "1d";
        updateTfSelect(id);
        updatePaneHead(id);
        setScale(id, p.scale || "normal");   // bouton + style (normal ou log)
        setChartType(id, DTYPES.includes(p.dtype) ? p.dtype : "candle_solid");
        pane.indParams = (p.params && typeof p.params === "object" && !Array.isArray(p.params))
          ? p.params : {};
        pane.indStyles = (p.styles && typeof p.styles === "object" && !Array.isArray(p.styles))
          ? p.styles : {};
        applyIndicators(id, p.indicators || [], pane.indParams, pane.indStyles);
        loadPane(id);
      });
      state.sameSym = !!layout.sameSym;
      if (state.sameSym) {
        const a = state.panes.A, b = state.panes.B;
        if (a.sym && b) {
          b.sym = a.sym; b.cls = a.cls; b.name = a.name; b.currency = a.currency;
          updateTfSelect("B"); updatePaneHead("B"); loadPane("B");
        }
      }
      updateSyncButton();
      state.auto = !!layout.auto;
      $("#chk-auto").checked = state.auto;
      if (state.auto) state.timer = setInterval(refreshAll, 15 * 60 * 1000);
      if (String(layout.view) === "2") setView("2");
    } else {
      setSymbol("A", "BTCUSDT", "Bitcoin / Tether", "crypto");
      setSymbol("B", "AAPL", "Apple Inc.", "stock");
      applyIndicators("A", []);
      applyIndicators("B", []);
    }
    bindResearch(workspaceRestore);
    updateViewButton();
    updateSyncButton();
    // le chart de B a pu être initialisé masqué : on garantit sa taille finale
    resizeVisibleCharts();
    // Le symbole actif n'est connu qu'après le layout : on révèle sa ligne
    // ici (utile si le panneau était replié au premier rendu).
    if (!state.sideCollapsed) renderWatchlist(true);
    stamp();
  }

  document.getElementById("login")?.remove();
  document.getElementById("btn-account")?.remove();
  document.getElementById("account-pop")?.remove();
  start().catch(error => { console.error(error); msg("Could not start TradeIt. Reload to try again.", "err"); });
})();
