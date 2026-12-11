/* ════════════════════════════════════════════════════════
   TradeIt — outils de dessin (KLineChart v9.8, API « overlay »)
   ============================================================
   Menu GAUCHE (#toolsmenu, repliable — logique dans app.js) :
   outils + ÉPAISSEUR + COULEUR. Le menu agit sur le panneau
   « focalisé » (le chart cliqué en dernier, défaut A).

   Set d'outils = barre TradingView de l'utilisateur
   (le PNG d'origine examples/outils.png a été retiré le
   28/11/2026 ; examples/ ne contient plus que la référence
   d'icône barre_horizontale.png — stop S / limit L, mesure,
   notes, fibo extension et étiquette retirés à la demande —
   12/11/2026) :
     rayon, canal de prix, fibonacci.
   + verticale, prix. (10 outils, sans séparateur « annexes »)
   Icônes alignées sur les dessins du chart (28/11/2026) :
   hline = barre seule sans point, price = point à gauche,
   la ligne partant vers la droite.

   Épaisseur / couleur : en v9 les styles passés à createOverlay
   sont fusionnés par type de figure (line, text, point, rect,
   polygon, circle) avec les styles globaux du chart → chaque
   dessin porte sa propre couleur/épaisseur (styles.serializés).

   Sélection : cliquer UN dessin existant le sélectionne
   (callbacks onSelected/onDeselected passés à createOverlay).
   Un choix de couleur/épaisseur s'applique alors AU dessin
   sélectionné (inst.setStyles) — sinon c'est le style par
   défaut des prochains dessins. ✕ du chip le supprime.

   Persistance : UN FICHIER PAR SYMBOLE
   data/drawings/<SYM>.json → {symbol, notes, tf:{'*':[dessins]}}
   — « * » = dessinés une fois, visibles sur TOUS les timeframes
   (choix 12/11/2026) ; les fichiers legacy (tf:{<TF>:…}) sont migrés
   automatiquement à la première lecture (cf. app.js loadDrawings).
   (moteur 8805, immédiat — cf. app.js saveDrawingsNow).
   Sémantique removeOverlay() :
      - removeOverlay() sans argument → supprime TOUS les dessins,
        y compris le dessin en cours ;
      - removeOverlay(id)             → supprime un dessin précis.
   ════════════════════════════════════════════════════════ */
window.TDRAW = (() => {
  "use strict";

  // ── overlays personnalisés ────────────────────────────────────

  /** Étiquette de prix sur l'axe Y (fond plein couleur du trait), commune à
      la ligne horizontale et à la ligne de prix. */
  function priceBadgeFigure({ overlay, coordinates, bounding, precision,
                             defaultStyles, yAxis }) {
    if (!coordinates.length || !overlay.points || !overlay.points[0]) return [];
    const value = overlay.points[0].value;
    if (!Number.isFinite(value)) return [];
    const digits = precision && Number.isFinite(precision.price)
      ? precision.price : 2;
    const fromZero = yAxis && typeof yAxis.isFromZero === "function"
      && yAxis.isFromZero();
    const color = (overlay.styles && overlay.styles.line
      && overlay.styles.line.color) || defaultToolColor();
    const textStyle = (defaultStyles && defaultStyles.candle &&
      defaultStyles.candle.priceMark && defaultStyles.candle.priceMark.last &&
      defaultStyles.candle.priceMark.last.text) || {};
    // Texte lisible quel que soit le fond (trait clair → texte sombre).
    const hex = /^#?([0-9a-f]{6})$/i.exec(color);
    let fg = "#ffffff";
    if (hex) {
      const n = parseInt(hex[1], 16);
      const lum = (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255)
        + 0.114 * (n & 255)) / 255;
      if (lum > 0.6) fg = "#131722";
    }
    return [{
      type: "text",
      attrs: {
        x: fromZero ? 0 : bounding.width,
        y: coordinates[0].y,
        text: value.toFixed(digits),
        align: fromZero ? "left" : "right",
        baseline: "middle"
      },
      styles: Object.assign({}, textStyle,
        { backgroundColor: color, color: fg })
    }];
  }

  // Couleur par défaut des nouveaux dessins : gris pâle en sombre, bleu
  // d'accent en clair (comme l'ancien défaut).
  const TOOL_COLOR_DARK = "#9aa0a6";
  const TOOL_COLOR_LIGHT = "#2962ff";
  function isLightTheme() {
    return document.documentElement.classList.contains("theme-light");
  }
  function defaultToolColor() {
    return isLightTheme() ? TOOL_COLOR_LIGHT : TOOL_COLOR_DARK;
  }
  /** Migration : l'ancien défaut bleu devient le gris du thème sombre, et
      réciproquement si on repasse en clair. Une couleur choisie à la main
      (autre que ces deux valeurs) n'est pas touchée. */
  function migratedToolColor(c) {
    if (typeof c !== "string") return null;
    const v = c.toLowerCase();
    if (!isLightTheme() && v === TOOL_COLOR_LIGHT) return TOOL_COLOR_DARK;
    if (isLightTheme() && v === TOOL_COLOR_DARK) return TOOL_COLOR_LIGHT;
    return null;
  }

  function registerCustomOverlays() {
    // Esthétique (12/11/2026) : redéfinition de deux overlays NATIFS
    // (registerOverlay écrase la définition du même nom dans le
    // registre — à faire avant tout createOverlay) :
    // - horizontalStraightLine : plus de point — la seule barre
    //   (libellé de prix sur l'axe conservé) ;
    // - priceLine : le point passe à gauche — la ligne part du
    //   point vers la droite (avant : ligne depuis le bord gauche
    //   jusqu'au point à droite).
    klinecharts.registerOverlay({
      name: "horizontalStraightLine",
      totalStep: 2,           // = points + 1 (complet au 1er clic, comme le natif)
      needDefaultPointFigure: false,
      needDefaultYAxisFigure: false,   // étiquette maison toujours visible
      createPointFigures: ({ coordinates, bounding }) => {
        if (!coordinates.length) return [];
        return [{
          type: "line",
          attrs: { coordinates: [{ x: 0, y: coordinates[0].y },
                                  { x: bounding.width, y: coordinates[0].y }] }
        }];
      },
      createYAxisFigures: priceBadgeFigure
    });
    klinecharts.registerOverlay({
      name: "priceLine",
      totalStep: 2,           // = points + 1 (complet au 1er clic, comme le natif)
      needDefaultPointFigure: true,
      needDefaultYAxisFigure: false,   // étiquette maison avec fond carré
      createPointFigures: ({ coordinates, bounding }) => {
        if (!coordinates.length) return [];
        const x = coordinates[0].x, y = coordinates[0].y;
        return [{
          type: "line",
          attrs: { coordinates: [{ x, y }, { x: bounding.width, y }] }
        }];
      },
      // Même look que le prix courant : texte sur un fond plein, couleur du trait.
      createYAxisFigures: priceBadgeFigure
    });

    // Rectangle (2 clics) — totalStep = points + 1 (convention v9, comme
    // segment/straightLine : 2 points → 3, complété au 2e clic). Avec 2,
    // le dessin se « terminait » au 1er clic avec un seul point et
    // createPointFigures (qui exige 2 coordonnées) ne rendait rien.
    klinecharts.registerOverlay({
      name: "rect",
      totalStep: 3,
      needDefaultPointFigure: true,
      createPointFigures: ({ coordinates }) => {
        if (coordinates.length < 2) return [];
        const a = coordinates[0], b = coordinates[1];
        return [{
          type: "rect",
          attrs: {
            x: Math.min(a.x, b.x),
            y: Math.min(a.y, b.y),
            width: Math.abs(a.x - b.x),
            height: Math.abs(a.y - b.y)
          }
        }];
      }
    });

    // Fibonacci : même géométrie que le natif, mais une couleur par niveau.
    klinecharts.registerOverlay({
      name: "fibonacciLine",
      totalStep: 3,
      needDefaultPointFigure: true,
      needDefaultXAxisFigure: true,
      needDefaultYAxisFigure: true,
      createPointFigures: ({ coordinates, overlay, precision, yAxis, defaultStyles }) => {
        if (coordinates.length < 2 || !overlay.points) return [];
        const p0 = overlay.points[0], p1 = overlay.points[1];
        if (!p0 || !p1 || !Number.isFinite(p0.value) || !Number.isFinite(p1.value)) return [];
        const priceDigits = (yAxis && yAxis.isInCandle && yAxis.isInCandle())
          ? precision.price : precision.excludePriceVolumeMax;
        const digits = Number.isFinite(priceDigits) ? priceDigits : 2;
        const dy = coordinates[0].y - coordinates[1].y;
        const dv = p0.value - p1.value;
        const xa = Math.min(coordinates[0].x, coordinates[1].x);
        const xb = Math.max(coordinates[0].x, coordinates[1].x);
        const textBase = (defaultStyles && defaultStyles.text) || {};
        const figures = [];
        FIB_LEVELS.forEach((level, i) => {
          const y = coordinates[1].y + dy * level;
          const value = p1.value + dv * level;
          const color = params[FIB_COLORS[i].id];
          figures.push({
            type: "line", isCheckEvent: false,
            attrs: { coordinates: [{ x: xa, y }, { x: xb, y }] },  // entre les 2 points seulement
            styles: { color, size: 1 }
          });
          const textStyles = Object.assign({}, textBase, {
            color, backgroundColor: "transparent", borderColor: "transparent",
            borderSize: 0, paddingTop: 0, paddingBottom: 0,
            paddingLeft: 0, paddingRight: 0
          });
          // niveau Fibonacci à gauche, montant (prix) à droite
          figures.push({
            type: "text", isCheckEvent: false,
            attrs: { x: xa + 4, y: y - 2, baseline: "bottom", align: "left",
                     text: "(" + level + ")" },
            styles: textStyles
          });
          figures.push({
            type: "text", isCheckEvent: false,
            attrs: { x: xb - 4, y: y - 2, baseline: "bottom", align: "right",
                     text: value.toFixed(digits) },
            styles: textStyles
          });
        });
        return figures;
      }
    });

    // Canal de prix (3 clics) : même tracé que le natif, mais la ligne
    // MÉDIANE est en tirets (les deux canaux restent pleins).
    klinecharts.registerOverlay({
      name: "priceChannelLine",
      totalStep: 4,
      needDefaultPointFigure: true,
      needDefaultXAxisFigure: true,
      needDefaultYAxisFigure: true,
      createPointFigures: ({ coordinates, bounding, overlay, defaultStyles }) => {
        if (coordinates.length < 2) return [];
        const pts = coordinates, w = bounding.width, h = bounding.height;
        const lines = [];
        if (pts[0].x === pts[1].x) {
          lines.push([{ x: pts[0].x, y: 0 }, { x: pts[0].x, y: h }]);
          if (pts.length > 2) {
            lines.push([{ x: pts[2].x, y: 0 }, { x: pts[2].x, y: h }]);
            const xm = (pts[0].x + pts[2].x) / 2;
            lines.push([{ x: xm, y: 0 }, { x: xm, y: h }]);
          }
        } else {
          const k = (pts[1].y - pts[0].y) / (pts[1].x - pts[0].x);
          const b0 = pts[0].y - k * pts[0].x;
          lines.push([{ x: 0, y: b0 }, { x: w, y: k * w + b0 }]);
          if (pts.length > 2) {
            const b1 = pts[2].y - k * pts[2].x;
            lines.push([{ x: 0, y: b1 }, { x: w, y: k * w + b1 }]);
            const bm = (b0 + b1) / 2;
            lines.push([{ x: 0, y: bm }, { x: w, y: k * w + bm }]);
          }
        }
        const base = Object.assign({}, (defaultStyles && defaultStyles.line) || {});
        base.color = (overlay.styles && overlay.styles.line && overlay.styles.line.color)
          || base.color || "#2962ff";   // couleur choisie pour ce dessin
        return lines.map((coordinates, i) => ({
          type: "line",
          attrs: { coordinates },
          styles: i === 2
            ? Object.assign({}, base, { style: "dashed", dashedValue: [4, 4] })
            : base
        }));
      }
    });

    // Mesure de hauteur (2 clics) : deux guides + flèche verticale + écart
    // de prix (absolu et en %). Les `points` portent déjà leur valeur prix,
    // calculée par KLineChart au moment du clic.
    klinecharts.registerOverlay({
      name: "priceRange",
      totalStep: 3,
      needDefaultPointFigure: true,
      needDefaultYAxisFigure: false,
      createPointFigures: ({ coordinates, overlay, precision, defaultStyles, bounding }) => {
        if (coordinates.length < 2 || !overlay.points) return [];
        const p0 = overlay.points[0], p1 = overlay.points[1];
        if (!p0 || !p1 || !Number.isFinite(p0.value) || !Number.isFinite(p1.value)) return [];
        const diff = p1.value - p0.value;
        const pct = p0.value ? (diff / p0.value) * 100 : 0;
        const digits = Number.isFinite(precision) ? precision : 2;
        const num = n => Number(n).toFixed(digits);
        const sign = n => (n >= 0 ? "+" : "") + num(n);
        // Deux lignes centrées l'une sous l'autre (KLineChart ne gère pas les
        // retours à la ligne dans un figure « text ») : écart de prix, puis
        // pourcentage — sans parenthèses.
        const textPrice = sign(diff);
        const textPct = (pct >= 0 ? "+" : "") + pct.toFixed(2) + "%";
        const ds = defaultStyles || {};
        // Les traits suivent le style choisi au moment de la création du dessin.
        const color = (overlay.styles && overlay.styles.line && overlay.styles.line.color)
          || (ds.line && ds.line.color) || drawStyle.color;
        const x0 = coordinates[0].x, x1 = coordinates[1].x;
        const xa = Math.min(x0, x1), xb = Math.max(x0, x1);
        const xm = (x0 + x1) / 2;                  // barre centrée entre les points
        const y0 = coordinates[0].y, y1 = coordinates[1].y;
        const guide = y => ({
          type: "line", isCheckEvent: false,
          attrs: { coordinates: [{ x: xa, y }, { x: xb, y }] },  // entre les 2 points seulement
          styles: { style: "dashed", dashedValue: [4, 4], color, size: 1 }
        });
        const ym = (y0 + y1) / 2;
        // Les deux lignes partent du même bord gauche, à 8 px de la
        // verticale (alignement à gauche, comme le texte d'origine).
        const tx = xm + 8;
        const textStyles = Object.assign({}, ds.text, {
          // Blanc cassé en thème sombre, encre foncée en thème clair.
          color: (getComputedStyle(document.documentElement)
            .getPropertyValue("--text") || "").trim() || "#d5ccc4",
          backgroundColor: "transparent",
          borderColor: "transparent",
          borderSize: 0,
          paddingTop: 0, paddingBottom: 0, paddingLeft: 0, paddingRight: 0
        });
        const label = (y, text) => ({
          type: "text", isCheckEvent: false,
          attrs: { x: tx, y, text, align: "left", baseline: "middle" },
          styles: textStyles
        });
        return [
          guide(y0), guide(y1),
          {
            // KLineChart plafonne l'épaisseur à 1 px (size 0,5 est ramené à 1)
            // : la verticale passe donc en pointillés très fins (1 px allumé,
            // 3 px éteints), distincts des guides horizontaux en tirets 4/4.
            type: "line", isCheckEvent: false,
            attrs: { coordinates: [{ x: xm, y: y0 }, { x: xm, y: y1 }] },
            styles: { style: "dashed", dashedValue: [1, 3], color, size: 1 }
          },
          label(ym - 7, textPct), label(ym + 7, textPrice)
        ];
      }
    });

    // Profil de volume (2 clics) : histogramme horizontal du volume réparti
    // par niveaux de prix sur la période sélectionnée, ancré dans la zone.
    klinecharts.registerOverlay({
      name: "volumeProfile",
      totalStep: 3,
      needDefaultPointFigure: true,
      needDefaultXAxisFigure: true,
      needDefaultYAxisFigure: false,
      createPointFigures: ({ coordinates, overlay, yAxis }) => {
        if (coordinates.length < 2 || !overlay.points || !yAxis) return [];
        try {
          const panes = window.TD && TD.state && TD.state.panes;
          let chart = null;
          if (panes) {
            for (const id of Object.keys(panes)) {
              const c = panes[id] && panes[id].chart;
              if (!c) continue;
              const list = c.getChartStore().getOverlayStore().getInstances();
              if (list.some(o => o.id === overlay.id)) { chart = c; break; }
            }
          }
          const data = chart && chart.getDataList();
          if (!data || !data.length) return [];
          const p0 = overlay.points[0], p1 = overlay.points[1];
          if (!p0 || !p1) return [];
          const idx = p => {
            const d = p.dataIndex;
            if (Number.isFinite(d)) return d;
            const t = p.timestamp;
            const i = data.findIndex(x => x.timestamp >= t);
            return i < 0 ? data.length - 1 : i;
          };
          const a = Math.max(0, Math.min(idx(p0), idx(p1)));
          const b = Math.min(data.length - 1, Math.max(idx(p0), idx(p1)));
          const bars = [];
          for (let i = a; i <= b; i++) {
            const d = data[i];
            if (d && Number.isFinite(d.volume)) bars.push(d);
          }
          if (!bars.length) return [];
          let lo = Infinity, hi = -Infinity;
          bars.forEach(d => { lo = Math.min(lo, d.low); hi = Math.max(hi, d.high); });
          if (!(hi > lo)) return [];
          const N = 24, step = (hi - lo) / N;
          const ups = new Array(N).fill(0), downs = new Array(N).fill(0);
          bars.forEach(d => {
            const from = Math.max(0, Math.floor((d.low - lo) / step));
            const to = Math.min(N - 1, Math.floor((d.high - lo) / step));
            const n = to - from + 1;
            // volume « de fermeture » : hausse si close >= open, baisse sinon
            const target = (d.close >= d.open) ? ups : downs;
            for (let i = from; i <= to; i++) target[i] += d.volume / n;
          });
          const vols = ups.map((v, i) => v + downs[i]);
          const max = Math.max.apply(null, vols);
          if (!(max > 0)) return [];
          const xa = Math.min(coordinates[0].x, coordinates[1].x);
          const xb = Math.max(coordinates[0].x, coordinates[1].x);
          const zoneW = Math.max(24, xb - xa);
          // En fenêtre étroite, le menu Dessin est en superposition à gauche :
          // on décale les barres juste après son bord droit pour qu'elles
          // restent visibles quand il est ouvert.
          let xStart = 0;
          const menu = document.getElementById("toolsmenu");
          const box = chart && chart.getContainer ? chart.getContainer() : null;
          if (menu && box && !menu.classList.contains("collapsed") &&
              getComputedStyle(menu).position === "fixed") {
            xStart = Math.max(0, menu.getBoundingClientRect().right - box.getBoundingClientRect().left);
          }
          const figures = [{
            type: "line", isCheckEvent: false,
            attrs: { coordinates: [coordinates[0], coordinates[1]] },
            styles: {
              style: "dashed", dashedValue: [1, 3], size: 1,
              color: (overlay.styles && overlay.styles.line && overlay.styles.line.color)
                || params.upColor
            }
          }];
          for (let i = 0; i < N; i++) {
            const priceHi = hi - i * step, priceLo = priceHi - step;
            const yHi = yAxis.convertToPixel(priceHi);
            const yLo = yAxis.convertToPixel(priceLo);
            const w = Math.max(1, (vols[i] / max) * zoneW);
            // couleur selon le volume de fermeture dominant dans la barre
            const dir = ups[i] >= downs[i] ? params.upColor : params.downColor;
            const top = Math.min(yHi, yLo);
            const h = Math.abs(yLo - yHi);
            const gap = Math.min(1, h / 4);          // espace entre deux niveaux
            figures.push({
              type: "rect", isCheckEvent: false,
              attrs: { x: xStart, y: top + gap, width: w,   // après le panneau Dessin
                       height: Math.max(1, h - gap * 2) },
              styles: { color: alpha(dir, 0.15), borderColor: dir,
                        borderSize: 1, borderStyle: "solid", style: "fill" }
            });
          }
          return figures;
        } catch (e) { return []; }
      }
    });

  }

  // ── outils + icônes (ordre = barre TradingView, cf. TOOLS) ─────
  const I = inner =>
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" ' +
    'stroke-linecap="round" stroke-linejoin="round">' + inner + "</svg>";
  const DOT = (x, y, r) =>
    '<circle cx="' + x + '" cy="' + y + '" r="' + (r || 1.8) + '" fill="currentColor" stroke="none"/>';
  const TXT = (x, y, t) =>
    '<text x="' + x + '" y="' + y + '" font-size="7" font-family="Arial" fill="currentColor" stroke="none">' + t + "</text>";
  // Sous-chemin « rectangle arrondi » pour les icônes pleines à découper
  // (fill-rule:evenodd) — couvercle, poignée et fentes de la poubelle.
  const RP = (x, y, w, h, r) => {
    const rw = (w - 2 * r).toFixed(2), rh = (h - 2 * r).toFixed(2);
    return 'M' + (x + r).toFixed(2) + ' ' + y.toFixed(2)
      + 'h' + rw + 'a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + r
      + 'v' + rh + 'a' + r + ' ' + r + ' 0 0 1 ' + (-r) + ' ' + r
      + 'h-' + rw + 'a' + r + ' ' + r + ' 0 0 1 ' + (-r) + ' ' + (-r)
      + 'v-' + rh + 'a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + (-r) + 'z';
  };

  const ICONS = {
    trend:    I('<line x1="8" y1="4.5" x2="8" y2="11.5"/>' + DOT(8, 3) + DOT(8, 13)),
    hline:    I('<line x1="3.5" y1="8" x2="14" y2="8"/>'),   // barre seule, sans point (comme le dessin sur le chart)
    rect:     I('<rect x="4" y="4.5" width="8.5" height="7.5"/>'
               + '<circle cx="4" cy="4.5" r="1.4"/><circle cx="12.5" cy="4.5" r="1.4"/>'
               + '<circle cx="4" cy="12" r="1.4"/><circle cx="12.5" cy="12" r="1.4"/>'),
    line:     I('<line x1="4.5" y1="11.5" x2="11.5" y2="4.5"/>' + DOT(3, 13) + DOT(13, 3)),
    channel:  I('<line x1="2.5" y1="13.5" x2="9" y2="4.5"/><line x1="7" y1="13.5" x2="13.5" y2="4.5"/>'
               + DOT(2.5, 13.5, 1.4) + DOT(13.5, 4.5, 1.4)),
    ray:      I('<line x1="4" y1="12" x2="10.5" y2="5.5"/>' + DOT(3, 13)
               + '<polyline points="9.5,4.5 12,4 11.5,6.5"/>'),
    pchannel: I('<line x1="2.5" y1="4.5" x2="13.5" y2="4.5"/>'
               + '<line x1="2.5" y1="8" x2="13.5" y2="8" stroke-dasharray="2 1.5"/>'
               + '<line x1="2.5" y1="11.5" x2="13.5" y2="11.5"/>'),
    fibo:     I('<path d="M2.5 13.5 H6.5 V10 H9.5 V6.5 H12.5 V3.5"/>'),
    vline:    I('<line x1="8" y1="3" x2="8" y2="13"/>'),
    price:    I('<line x1="4.5" y1="8" x2="13.5" y2="8"/>' + DOT(3, 8)),   // point à gauche, la ligne part vers la droite (comme le dessin sur le chart)
    range:    I('<path d="M8 2.5v11"/><path d="M5.5 5L8 2.5 10.5 5M5.5 11L8 13.5 10.5 11"/>'
               + '<path d="M2.5 2.5h3M2.5 13.5h3"/>'),
    volume:   I('<g transform="rotate(90 8 8)">'
               + '<path d="M2.5 13.5h11"/><rect x="3.4" y="9" width="2" height="4.5"/>'
               + '<rect x="6.8" y="5.5" width="2" height="8"/>'
               + '<rect x="10.2" y="3" width="2" height="10.5"/></g>'),
    // Réticule : édition des coordonnées (prix / position) du dessin.
    coords: I('<circle cx="8" cy="8" r="3.2"/>' +
             '<path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3"/>'),
    // Roue dentée (tracé Feather « settings », 8 dents + moyeu)
    // Poubelle pleine (modèle fourni) : couvercle aussi large que le corps,
    // poignée évidée et trois fentes verticales découpées (fill-rule evenodd).
    trashAll: '<svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd">'
        + '<path d="'
        + RP(4.4, 4.2, 15.2, 3.4, 1.6)       // couvercle (aligné sur le corps)
        + RP(7.8, 1.4, 8.4, 2.8, 1.4)        // poignée
        + RP(9.4, 2.2, 5.2, 1.6, 0.7)        // évidement de la poignée
        + 'M4.6 7.6h14.8l-1.3 11.7a2.3 2.3 0 0 1-2.3 2.2H8.2a2.3 2.3 0 0 1-2.3-2.2z'
        + RP(7.1, 10, 1.9, 7.6, 0.95)        // 3 fentes
        + RP(11.05, 10, 1.9, 7.6, 0.95)
        + RP(15, 10, 1.9, 7.6, 0.95)
        + '"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" '
        + 'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'
        + '<circle cx="12" cy="12" r="3"/>'
        + '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 '
        + '2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>'
        + '</svg>'
  };

  // Ordre choisi par l'utilisateur (12 outils).
  const TOOLS = [
    { id: "segment",                icon: "trend",    label: "Tendance (2 clics)" },
    { id: "straightLine",           icon: "line",     label: "Ligne de tendance (2 clics)" },
    { id: "verticalStraightLine",   icon: "vline",    label: "Ligne verticale (1 clic)" },
    { id: "horizontalStraightLine", icon: "hline",    label: "Ligne horizontale (1 clic)" },
    { id: "rayLine",                icon: "ray",      label: "Rayon (2 clics)" },
    { id: "priceRange",             icon: "range",    label: "Mesure de hauteur (2 clics)" },
    { id: "priceLine",              icon: "price",    label: "Ligne de prix (1 clic)" },
    { id: "rect",                   icon: "rect",     label: "Rectangle (2 clics)" },
    { id: "parallelStraightLine",   icon: "channel",  label: "Canal parallèle (3 clics)" },
    { id: "priceChannelLine",       icon: "pchannel", label: "Canal de prix (3 clics)" },
    { id: "fibonacciLine",          icon: "fibo",     label: "Fibonacci (2 clics)" },
    { id: "volumeProfile",          icon: "volume",   label: "Profil de volume (2 clics)" }
  ];

  // Placement counts follow KLineCharts' totalStep = number of anchors + 1.
  const GUIDE = {
    segment:["Trend segment","Connect two points; stop at each end.",2],
    straightLine:["Trend line","Extend a slope in both directions.",2],
    verticalStraightLine:["Vertical line","Mark a date or time.",1],
    horizontalStraightLine:["Horizontal line","Mark a price across the chart.",1],
    rayLine:["Ray","Extend a line past its second point.",2],
    priceRange:["Price change","Measure the price and percentage change.",2],
    priceLine:["Price ray","Mark a price from one point to the right.",1],
    rect:["Rectangle","Mark a zone using opposite corners.",2],
    parallelStraightLine:["Parallel lines","Set a slope, then place a parallel line.",3],
    priceChannelLine:["Price channel","Set a channel with a dashed midpoint.",3],
    fibonacciLine:["Fibonacci retracement","Show retracement levels between two prices.",2],
    volumeProfile:["Volume profile","Estimate volume by price over a span.",2]
  };

  // Palette courte : 4 couleurs « points » (clic = ouvrir le sélecteur
  // maison sur ce point) + code hex.
  const COLORS = ["#2962ff", "#089981", "#f23645", "#ff9800"];
  const SIZES = [1, 2, 3];

  // ── état ──────────────────────────────────────────────────────
  const state = {};        // paneId → {activeTool, inDrawing, selId, lastId}
  let focusPane = "A";
  let drawStyle = { color: defaultToolColor(), size: 2, dashed: false, dotted: false };
  let lastPointer = { x: 0, y: 0 };   // dernier clic, pour ancrer la popup flottante
  let stylePop = null;
  let coordPanel = null;             // panneau « coordonnées » (fils de stylePop)
  // Dernière couleur utilisée PAR OUTIL (ex. « priceLine ») — persistée.
  let toolColors = (() => {
    try {
      const o = JSON.parse(localStorage.getItem("tradeit.toolcolors") || "null");
      return o && typeof o === "object" && !Array.isArray(o) ? o : {};
    } catch (e) { return {}; }
  })();
  // Les 4 points de la palette sont modifiables : cliquer un point ouvre le
  // sélecteur maison sur ce point. Persistance côté serveur (prefs.json).
  let palette = (() => {
    try {
      const a = JSON.parse(localStorage.getItem("tradeit.palette") || "null");
      if (Array.isArray(a) && a.length === 4 &&
          a.every(c => /^#[0-9a-f]{6}$/i.test(c))) return a.slice();
    } catch (e) {}
    return COLORS.slice();
  })();
  function applyPalette(a) {
    if (Array.isArray(a) && a.length === 4 &&
        a.every(c => /^#[0-9a-f]{6}$/i.test(c))) palette = a.slice();
  }
  /** Toutes les préférences partent dans UN fichier serveur, via app.js.
      Les anciennes valeurs localStorage servent de migration unique. */
  function getPrefs() {
    return { params: Object.assign({}, params), toolColors: Object.assign({}, toolColors),
             palette: palette.slice(), drawStyle: Object.assign({}, drawStyle) };
  }
  function persistPrefs() {
    if (prefsCb) { try { prefsCb(getPrefs()); } catch (e) {} }
  }
  function persistPalette() { persistPrefs(); }
  let menuRefs = null;     // refs DOM du menu gauche

  // ── paramètres de l'application (roue dentée, bas du menu) ─────
  // Premier paramètre : Grille (grille du graphique on/off). Le dernier
  // choix est persisté en localStorage « tradeit.params » (rechargement
  // → dernier choix conservé). Néo paramètre = 1 ligne dans PARAMS.
  const FIB_LEVELS = [2.618, 1.618, 1.414, 1.272, 1, 0.786, 0.618, 0.5, 0.382, 0.236, 0];
  // Palette Fibonacci atténuée de 15 % par rapport aux couleurs vives.
  const FIB_COLORS = [
    { id: "fib2618", label: "Fib 2.618", color: "#b50000" },
    { id: "fib1618", label: "Fib 1.618", color: "#d94a1d" },
    { id: "fib1414", label: "Fib 1.414", color: "#be36d6" },
    { id: "fib1272", label: "Fib 1.272", color: "#00a0b4" },
    { id: "fib100", label: "Fib 1", color: "#ce2e3b" },
    { id: "fib786", label: "Fib 0.786", color: "#d98100" },
    { id: "fib618", label: "Fib 0.618", color: "#d9c832" },
    { id: "fib500", label: "Fib 0.5", color: "#07826e" },
    { id: "fib382", label: "Fib 0.382", color: "#208d83" },
    { id: "fib236", label: "Fib 0.236", color: "#2353d9" },
    { id: "fib000", label: "Fib 0", color: "#852196" }
  ];
  const PARAM_COLORS = ["upColor", "downColor"].concat(FIB_COLORS.map(c => c.id));
  const PARAMS = [
    { id: "theme", label: "LIGHT THEME" },
    { id: "grid", label: "GRID" },
    { id: "rightSpace", label: "RIGHT SPACE", type: "number", min: 1, max: 50 },
    { id: "upColor", label: "UP", type: "color" },
    { id: "downColor", label: "DOWN", type: "color" }
  ].concat(FIB_COLORS.map(c => ({ id: c.id, label: c.label, type: "color" })));
  // Valeurs par défaut = couleurs natives KLineChart + palette Fibonacci.
  const PARAM_DEFAULTS = { theme: false, grid: true, rightSpace: 20, upColor: "#2dc08e", downColor: "#f92855" };
  FIB_COLORS.forEach(c => { PARAM_DEFAULTS[c.id] = c.color; });
  let params = Object.assign({}, PARAM_DEFAULTS);
  let settingsOwner = null;   // panneau A/B ayant ouvert les réglages
  let onParamChangeCb = null;
  let onFocusChangeCb = null; // app.js → surbrillance du symbole actif (favoris)
  let prefsCb = null;         // app.js → écriture de prefs.json sur le serveur
  loadStyle();                // migration depuis l'ancien localStorage si besoin
  loadParams();

  function closeSettings() {
    const box = document.querySelector(".tm-settings");
    if (box) box.classList.add("hidden");
    document.querySelectorAll(".pane-head .tm-gear").forEach(b => b.classList.remove("on"));
    settingsOwner = null;
  }

  function openSettings(id, anchor) {
    const box = document.querySelector(".tm-settings");
    if (!box) return;
    closeSettings();
    box.classList.remove("hidden");
    settingsOwner = id;
    anchor.classList.add("on");
    const r = anchor.getBoundingClientRect();
    const w = box.offsetWidth, h = box.offsetHeight;
    let x = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
    let y = r.bottom + 4;
    if (y + h > window.innerHeight - 8) y = Math.max(8, r.top - h - 4);
    box.style.left = x + "px";
    box.style.top = y + "px";
  }

  function loadParams(s) {
    if (!s) {
      try { s = JSON.parse(localStorage.getItem("tradeit.params") || "null"); }
      catch (e) { s = null; }
    }
    try {
      PARAMS.forEach(p => {
        if (!s) return;
        if (p.type === "color") {
          if (typeof s[p.id] === "string" && /^#[0-9a-f]{6}$/i.test(s[p.id]))
            params[p.id] = s[p.id].toLowerCase();
        } else if (p.type === "number") {
          const n = Number(s[p.id]);
          if (Number.isFinite(n))
            params[p.id] = Math.max(p.min, Math.min(p.max, Math.round(n)));
        } else if (typeof s[p.id] === "boolean") params[p.id] = s[p.id];
      });
    } catch (e) {}
  }
  function persistParams() { persistPrefs(); }
  function getParams() { return Object.assign({}, params); }
  /** Change un paramètre (persisté) → app.js l'applique (charts…). */
  function setParam(id, value) {
    if (PARAM_COLORS.includes(id)) {
      if (!/^#[0-9a-f]{6}$/i.test(value || "")) return;
      value = value.toLowerCase();
    }
    const def = PARAMS.find(p => p.id === id);
    if (def && def.type === "number") {
      const n = Number(value);
      if (!Number.isFinite(n)) return;
      value = Math.max(def.min, Math.min(def.max, Math.round(n)));
    }
    if (params[id] === value) return;
    params[id] = value;
    persistParams();
    if (onParamChangeCb) onParamChangeCb(id, value);
  }

  function st(paneId) {
    if (!state[paneId]) state[paneId] = { activeTool: null, inDrawing: false, selId: null, lastId: null };
    return state[paneId];
  }
  function pane(id) {
    const p = window.TD.state && window.TD.state.panes ? window.TD.state.panes[id] : null;
    return (p && p.chart) ? p : null;
  }
  function toolLabel(id) {
    return GUIDE[id]?.[0] || id;
  }
  function findInst(paneId, id) {
    const p = pane(paneId);
    if (!p || !id) return null;
    try {
      return p.chart.getChartStore().getOverlayStore()
        .getInstances().find(o => o.id === id) || null;
    } catch (e) { return null; }
  }

  /** KLineChart ne vide PAS son état clic/survol quand on supprime des
      overlays. Au rechargement (changement de vue/TF), les dessins sont
      recréés avec le MÊME id : le vieux « clickInstanceInfo » correspond
      alors au nouvel overlay et ses poignées de points réapparaissent — le
      dessin paraît « ouvert pour re-sélection ». On remet donc ces infos
      à zéro après chaque removeOverlay() global. */
  function clearOverlayEventState(chart) {
    try {
      const store = chart.getChartStore().getOverlayStore();
      const empty = { paneId: "", instance: null, figureType: 0,
                      figureKey: "", figureIndex: -1, attrsIndex: -1 };
      if (store.setClickInstanceInfo) store.setClickInstanceInfo(empty, {});
      if (store.setHoverInstanceInfo) store.setHoverInstanceInfo(empty, {});
      if (store.setPressedInstanceInfo) store.setPressedInstanceInfo(empty);
    } catch (e) {}
  }

  // ── styles (épaisseur / couleur par dessin) ────────────────────
  function persistStyle() { persistPrefs(); }
  function persistToolColors() { persistPrefs(); }
  function applyToolColors(o) {
    if (!o || typeof o !== "object" || Array.isArray(o)) return;
    const clean = {};
    Object.keys(o).forEach(k => {
      if (typeof k === "string" && /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(k) &&
          typeof o[k] === "string" && /^#[0-9a-f]{6}$/i.test(o[k])) {
        const fixed = migratedToolColor(o[k]);
        clean[k] = (fixed || o[k]).toLowerCase();
      }
    });
    toolColors = clean;
  }
  function loadStyle(s) {
    if (!s) {
      try { s = JSON.parse(localStorage.getItem("tradeit.drawstyle") || "null"); }
      catch (e) { s = null; }
    }
    try {
      // Couleur arbitraire acceptée (sélecteur maison), pas seulement la palette.
      if (s && /^#[0-9a-f]{6}$/i.test(s.color))
        drawStyle.color = (migratedToolColor(s.color) || s.color).toLowerCase();
      if (s && SIZES.includes(s.size)) drawStyle.size = s.size;
      if (s && typeof s.dashed === "boolean") drawStyle.dashed = s.dashed;
      if (s && typeof s.dotted === "boolean") drawStyle.dotted = s.dotted;
    } catch (e) {}
  }
  /** Applique les préférences lues dans data/prefs.json (serveur 8005). */
  function setPrefs(o) {
    if (!o || typeof o !== "object") return;
    // Le thème doit être connu avant la migration de la couleur par défaut.
    if (o.params && typeof o.params.theme === "boolean")
      document.documentElement.classList.toggle("theme-light", o.params.theme);
    loadStyle(o.drawStyle);
    loadParams(o.params);
    applyToolColors(o.toolColors);
    applyPalette(o.palette);
  }
  /** couleur hex → rgba() pour les fonds (remplissage rectangle…). */
  function alpha(color, a) {
    const m = /^#([0-9a-f]{6})$/i.exec(color || "");
    if (!m) return color;
    const n = parseInt(m[1], 16);
    return "rgba(" + (n >> 16 & 255) + ", " + (n >> 8 & 255) + ", " + (n & 255) + ", " + a + ")";
  }
  /** Styles v9 par type de figure — fusionnés avec les défauts du
      chart à chaque rendu (line, text, point, rect, polygon, circle). */
  function buildStyles() {
    const c = drawStyle.color, s = drawStyle.size;
    // Pointillé = tirets longs ; « ligne à points » = mêmes tirets très courts.
    const style = (drawStyle.dashed || drawStyle.dotted) ? "dashed" : "solid";
    const dash = drawStyle.dotted ? [1, 3] : [4, 3];
    return {
      line:    { color: c, size: s, style, dashedValue: dash },
      text:    { color: c, size: 11 + s, backgroundColor: "transparent",
                 borderColor: "transparent", borderSize: 0 },
      point:   { color: c, borderColor: alpha(c, 0.4),
                 activeColor: c, activeBorderColor: alpha(c, 0.7) },
      rect:    { color: alpha(c, 0.15), borderColor: c, borderSize: s,
                 style: "stroke_fill", borderStyle: style,
                 borderDashedValue: dash },   // « fill » seul = remplissage
                 // sans bordure (rendu v9) → le contour choisi au menu
                 // ne serait pas dessiné
      polygon: { color: c, borderColor: c, borderSize: s, style: "fill",
                 borderStyle: style, borderDashedValue: dash },
      circle:  { color: alpha(c, 0.2), borderColor: c, borderSize: s }
    };
  }

  // ── redimensionnement du panneau OUTILS (bord droit) ───────────
  // Symétrique du panneau Favoris (bord gauche).
  let toolsRaf = 0;
  function resizeCharts() {
    // Passe par le commit groupé de l'app : un seul resize par changement de
    // taille, et seulement pour les panneaux visibles.
    if (window.TD && TD.commitGeometry) TD.commitGeometry();
  }
  function applyToolsWidth(w, persist) {
    const el = document.querySelector("#toolsmenu");
    if (!el) return;
    w = Math.round(Math.max(panelWidth(1), Math.min(w, window.innerWidth - 24)));
    el.style.setProperty("--tools-w", w + "px");
    if (persist) { try { localStorage.setItem("tradeit.toolsWidth", String(w)); } catch (e) {} }
    if (toolsRaf) return;
    // Pendant le glisser : on ne réécrit PAS la largeur choisie, mais on
    // réduit les colonnes si elle ne peut plus les contenir.
    toolsRaf = requestAnimationFrame(() => { toolsRaf = 0; resizeCharts(); updateToolsLayout(true); });
  }
  function initToolsResize() {
    const el = document.querySelector("#toolsmenu"), handle = document.querySelector("#tools-resize");
    if (!el || !handle) return;
    let x0 = 0, w0 = 0, active = false;
    handle.addEventListener("pointerdown", e => {
      if (e.button !== 0) return;
      e.preventDefault();
      active = true; x0 = e.clientX;
      w0 = el.getBoundingClientRect().width || 132;
      el.classList.add("resizing");
      try { handle.setPointerCapture(e.pointerId); } catch (err) {}
    });
    handle.addEventListener("pointermove", e => {
      if (active) applyToolsWidth(w0 + (e.clientX - x0), false);
    });
    const end = () => {
      if (!active) return;
      active = false;
      const w = el.getBoundingClientRect().width;  // avant de réactiver la transition
      el.classList.remove("resizing");
      applyToolsWidth(w, true);
    };
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  // A named guide needs a readable column. Remember manual desktop widths;
  // phone sheets use their own fluid CSS width.
  const panelWidth = () => 216;
  function updateToolsLayout() {
    const menu = document.querySelector("#toolsmenu");
    if (!menu) return;
    menu.classList.add("wide", "drawing-guide");
    if (!menu.style.getPropertyValue("--tools-w")) {
      let w = 270;
      try { const saved=Number(localStorage.getItem("tradeit.toolsWidth")); if(saved>=216) w=saved; } catch (_) {}
      menu.style.setProperty("--tools-w", Math.min(w, Math.max(216,window.innerWidth-24))+"px");
    }
  }
  let layoutHookAdded = false;
  // La hauteur du panneau peut changer sans événement resize (barre d'état,
  // panneaux, etc.) : on surveille #tm-body directement. On ignore les
  // changements de largeur (le glisser est géré par applyToolsWidth).
  if (typeof ResizeObserver !== "undefined") {
    let lastH = -1;
    const ro = new ResizeObserver(entries => {
      const h = Math.round(entries[0].contentRect.height);
      if (Math.abs(h - lastH) < 2) return;
      lastH = h;
      updateToolsLayout();
    });
    const watch = () => {
      const b = document.querySelector("#tm-body");
      if (b) ro.observe(b);
    };
    if (document.readyState === "loading")
      document.addEventListener("DOMContentLoaded", watch, { once: true });
    else watch();
  }

  // ── menu gauche ────────────────────────────────────────────────
  function initMenu(container) {
    document.addEventListener("pointerdown", e => {
      lastPointer = { x: e.clientX, y: e.clientY };
    }, true);
    initToolsResize();
    container.innerHTML = "";
    menuRefs = { toolBtns: {} };
    // Le panneau gauche ne garde que les outils : couleur et style de trait
    // sont gérés par la barre flottante du dessin sélectionné.
    const cols = document.createElement("div");
    cols.className = "tm-cols";
    menuRefs.cols=cols;
    // The embedded chart is isolated: TradeIt cannot place or persist its
    // drawings there. Replace the tool grid instead of leaving dead controls.
    const notice=document.createElement("section"),title=document.createElement("strong");
    const help=document.createElement("p"),back=document.createElement("button");
    notice.className="tm-feed-notice hidden";help.setAttribute("role","status");
    back.type="button";back.textContent="Back to chart";
    back.addEventListener("click",()=>{
      document.getElementById("tm-collapse")?.click();
      const p=pane(focusPane),target=p?.fallback?.querySelector("iframe")||p?.issue?.querySelector("button")||document.getElementById("sym"+focusPane);
      target?.focus({preventScroll:true});
    });
    notice.append(title,help,back);
    Object.assign(menuRefs,{notice,title,help});
    container.append(notice,cols);

    const section = label => {
      const sec = document.createElement("div");
      sec.className = "tm-section";
      if (label) {
        const lab = document.createElement("div");
        lab.className = "tm-label";
        lab.textContent = label;
        sec.appendChild(lab);
      }
      cols.appendChild(sec);
      return sec;
    };

    // Outils (icônes, 3 colonnes — 10 outils)
    const grid = document.createElement("div");
    grid.className = "tm-grid";
    TOOLS.forEach(t => {
      const b = document.createElement("button");
      b.className = "tm-ico";
      const [name,detail,taps]=GUIDE[t.id], count=taps===1?"1 tap":taps+" taps";
      b.type="button"; b.title=name+" · "+count+". "+detail;
      const mark=document.createElement("span"),copy=document.createElement("span"),head=document.createElement("span"),title=document.createElement("strong"),badge=document.createElement("small"),hint=document.createElement("span");
      mark.className="dg-mark"; mark.setAttribute("aria-hidden","true"); mark.innerHTML=ICONS[t.icon]||"";
      copy.className="dg-copy"; head.className="dg-heading"; title.textContent=name; badge.textContent=count; hint.className="dg-detail"; hint.textContent=detail;
      head.append(title,badge); copy.append(head,hint); b.append(mark,copy);
      b.addEventListener("click", () => activate(focusPane, t.id));
      grid.appendChild(b);
      menuRefs.toolBtns[t.id] = b;
    });
    // Pas de sous-titre « TOOLS » : le titre du panneau le dit déjà.
    section("").appendChild(grid);

    // Chip « dessin sélectionné » (apparaît au clic sur un dessin)
    const selBox = document.createElement("div");
    selBox.className = "tm-sel hidden";
    selBox.title = "Selected drawing — the style above applies to it";
    const chip = document.createElement("span");
    chip.className = "tm-sel-chip";
    const del = document.createElement("button");
    del.className = "tm-sel-del";
    del.textContent = "✕";
    del.title = "Delete selected drawing";
    del.addEventListener("click", () => deleteSelected(focusPane));
    selBox.appendChild(chip);
    selBox.appendChild(del);
    container.appendChild(selBox);
    menuRefs.selBox = selBox;
    menuRefs.selChip = chip;

    // Suppression globale uniquement (✕ LAST retiré à la demande) :
    // le dessin sélectionné reste supprimable par Suppr / Backspace.
    const acts = document.createElement("div");
    acts.className = "tm-actions";
    menuRefs.actions=acts;
    // Compteur des dessins du symbole affiché, juste au-dessus de la poubelle.
    const count = document.createElement("div");
    count.className = "tm-count";
    acts.appendChild(count);
    menuRefs.count = count;
    const bClr = document.createElement("button");
    bClr.innerHTML = ICONS.trashAll;   // poubelle seule, aucun libellé texte
    bClr.title = "Delete all drawings in the focused pane";
    bClr.addEventListener("click", () => clearAll(focusPane));
    acts.appendChild(bClr);
    container.appendChild(acts);

    updateToolsLayout();
    if (!layoutHookAdded) {
      window.addEventListener("resize", () => updateToolsLayout());
      layoutHookAdded = true;
    }

    // Paramètres : panneau popup ouvert depuis la roue dentée de l'en-tête
    // des charts (les nouveaux paramètres s'ajoutent dans PARAMS, cf. plus haut).
    const foot = document.getElementById("tm-foot");
    if (foot) foot.innerHTML = "";
    const setBox = document.createElement("div");
    setBox.className = "tm-settings hidden";
    document.body.appendChild(setBox);
    PARAMS.forEach(p => {
        if (p.type === "color") {
          const row = document.createElement("div");
          row.className = "tm-param tm-param-color";
          const name = document.createElement("span");
          name.textContent = p.label;
          const ctrl = document.createElement("span");
          ctrl.className = "tm-param-ctrl";
          const sw = document.createElement("button");
          sw.type = "button";
          sw.className = "tm-param-swatch";
          sw.style.backgroundColor = params[p.id];
          sw.title = p.label + " — click to choose color";
          sw.addEventListener("click", () => {
            if (!window.TDCOLOR) return;
            window.TDCOLOR.open({
              color: params[p.id], anchor: sw, title: "Candle " + p.label,
              onPick: c => {
                setParam(p.id, c);
                sw.style.backgroundColor = c;
              }
            });
          });
          const reset = document.createElement("button");
          reset.type = "button";
          reset.className = "tm-param-reset";
          reset.textContent = "R";
          reset.title = "Restore original color " + PARAM_DEFAULTS[p.id];
          reset.addEventListener("click", () => {
            setParam(p.id, PARAM_DEFAULTS[p.id]);
            sw.style.backgroundColor = PARAM_DEFAULTS[p.id];
          });
          ctrl.appendChild(sw);
          ctrl.appendChild(reset);
          row.appendChild(name);
          row.appendChild(ctrl);
          setBox.appendChild(row);
          return;
        }
        if (p.type === "number") {
          const row = document.createElement("div");
          row.className = "tm-param tm-param-number";
          const name = document.createElement("span");
          name.textContent = p.label;
          name.title = "Espace vide à droite du chart, en % de sa largeur";
          const ctrl = document.createElement("span");
          ctrl.className = "tm-param-ctrl";
          const input = document.createElement("input");
          input.type = "number";
          input.min = p.min; input.max = p.max; input.step = "1";
          input.value = params[p.id];
          input.title = name.title;
          input.addEventListener("change", () => {
            const n = Math.round(Number(input.value));
            if (!Number.isFinite(n)) { input.value = params[p.id]; return; }
            const v = Math.max(p.min, Math.min(p.max, n));
            input.value = v;
            setParam(p.id, v);
          });
          const unit = document.createElement("span");
          unit.className = "tm-param-unit";
          unit.textContent = "%";
          const reset = document.createElement("button");
          reset.type = "button";
          reset.className = "tm-param-reset";
          reset.textContent = "R";
          reset.title = "Restore default " + PARAM_DEFAULTS[p.id] + "%";
          reset.addEventListener("click", () => {
            setParam(p.id, PARAM_DEFAULTS[p.id]);
            input.value = PARAM_DEFAULTS[p.id];
          });
          ctrl.appendChild(input);
          ctrl.appendChild(unit);
          ctrl.appendChild(reset);
          row.appendChild(name);
          row.appendChild(ctrl);
          setBox.appendChild(row);
          return;
        }
        const row = document.createElement("div");
        row.className = "tm-param tm-param-toggle";
        const name = document.createElement("span");
        name.textContent = p.label;
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = !!params[p.id];
        cb.addEventListener("change", () => setParam(p.id, cb.checked));
        const box = document.createElement("span");
        box.className = "tm-param-check";
        box.appendChild(cb);
        const ctrl = document.createElement("span");
        ctrl.className = "tm-param-ctrl";
        ctrl.appendChild(box);
        row.appendChild(name);
        row.appendChild(ctrl);
        setBox.appendChild(row);
      });
    const gearBtns = [];
    ["A", "B"].forEach(id => {
      const host = document.getElementById("set" + id);
      if (!host) return;
      const gear = document.createElement("button");
      gear.type = "button";
      gear.className = "tm-gear";
      gear.title = "Application settings";
      gear.innerHTML = ICONS.gear;   // logo seul, sans texte
      gear.addEventListener("click", e => {
        e.stopPropagation();
        if (!setBox.classList.contains("hidden") && settingsOwner === id) closeSettings();
        else openSettings(id, gear);
      });
      host.appendChild(gear);
      gearBtns.push(gear);
    });
    document.addEventListener("pointerdown", e => {
      if (setBox.classList.contains("hidden")) return;
      if (setBox.contains(e.target)) return;
      if (gearBtns.some(b => b.contains(e.target))) return;
      // Le sélecteur de couleur est un popup à part (hors .tm-settings) :
      // choisir une couleur ne doit pas refermer les paramètres.
      const cp = document.querySelector(".cp-pop");
      if (cp && cp.contains(e.target)) return;
      closeSettings();
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") closeSettings();
    });

    renderMenuState();
  }

  /** Rafraîchit l'affichage du menu (outil actif, sélection) pour le panneau
      FOCALISÉ. Couleur et style sont gérés par la barre flottante. */
  function renderMenuState() {
    if (!menuRefs) return;
    const s = st(focusPane), current=pane(focusPane);
    const unavailable=!!(current?.fallback||current?.issue);
    menuRefs.cols.classList.toggle("hidden",unavailable);
    menuRefs.actions.classList.toggle("hidden",unavailable);
    menuRefs.notice.classList.toggle("hidden",!unavailable);
    if(unavailable){
      menuRefs.title.textContent=current.fallback?"TradingView chart":"Chart unavailable";
      menuRefs.help.textContent=current.fallback?
        "Use the tools inside the TradingView chart. Drawings made there aren’t saved in TradeIt.":
        "Retry the chart or choose a different symbol to use TradeIt drawings.";
    }
    Object.entries(menuRefs.toolBtns).forEach(([key,button])=>{
      button.disabled=unavailable;
      const selected=!unavailable&&key===s.activeTool;
      button.classList.toggle("on",selected);
      button.setAttribute("aria-pressed",String(selected));
    });
    if (s.selId&&!unavailable) {
      const inst = findInst(focusPane, s.selId);
      menuRefs.selChip.textContent = toolLabel(inst ? inst.name : "dessin");
      menuRefs.selBox.classList.remove("hidden");
    } else {
      menuRefs.selBox.classList.add("hidden");
    }
    if (menuRefs.count) {
      const p = pane(focusPane);
      let n = 0;
      try {
        n = p.chart.getChartStore().getOverlayStore().getInstances().length;
      } catch (e) {}
      menuRefs.count.textContent = String(n);
      menuRefs.count.title = "Dessins sur " + (p && p.sym ? p.sym : "ce symbole") +
        " : " + n;
    }
  }

  /** Le panneau focalisé change (clic sur un chart) → menu resynchronisé. */
  function focus(paneId) {
    if (paneId !== "A" && paneId !== "B") return;
    if (focusPane === paneId) return;
    focusPane = paneId;
    renderMenuState();
    if (onFocusChangeCb) onFocusChangeCb(paneId);
  }


  // ── popup flottante de style (dessin sélectionné / clic droit) ──
  function initStylePopup() {
    if (stylePop) return;
    const pop = document.createElement("div");
    pop.className = "draw-style-pop hidden";
    const GRIP = '<svg viewBox="0 0 16 16" fill="currentColor" stroke="none">' +
      '<circle cx="5" cy="3" r="1.3"/><circle cx="11" cy="3" r="1.3"/>' +
      '<circle cx="5" cy="8" r="1.3"/><circle cx="11" cy="8" r="1.3"/>' +
      '<circle cx="5" cy="13" r="1.3"/><circle cx="11" cy="13" r="1.3"/></svg>';
    pop.innerHTML =
      '<button type="button" class="dsp-drag" title="Move">' + GRIP + '</button>' +
      '<button type="button" class="dsp-color-main" title="Color"></button>' +
      '<span class="dsp-sizes"></span>' +
      '<span class="dsp-lines"></span>' +
      '<button type="button" class="dsp-del" title="Delete drawing">✕</button>';
    document.body.appendChild(pop);

    // Coordonnées : un bouton ouvre un panneau avec un champ PRIX et un
    // champ POSITION (UTC) par point du dessin sélectionné.
    const coordBtn = document.createElement("button");
    coordBtn.type = "button";
    coordBtn.className = "dsp-coord";
    coordBtn.title = "Edit coordinates (exact price / bar offset)";
    coordBtn.innerHTML = ICONS.coords;
    coordBtn.addEventListener("click", e => {
      e.stopPropagation();
      if (coordPanel.classList.contains("hidden")) openCoordPanel();
      else closeCoordPanel();
    });
    pop.insertBefore(coordBtn, pop.querySelector(".dsp-sizes"));

    coordPanel = document.createElement("div");
    coordPanel.className = "dsp-coord-panel hidden";
    coordPanel.innerHTML =
      '<div class="dsp-coord-head"><span>COORDINATES</span>' +
      '<button type="button" class="dsp-coord-close" title="Close">✕</button></div>' +
      '<div class="dsp-coord-rows"></div>' +
      '<div class="dsp-coord-foot"><span class="dsp-coord-hint">Bars from P1 · P1 moves the whole drawing</span>' +
      '<button type="button" class="dsp-coord-apply">Apply</button></div>';
    pop.appendChild(coordPanel);
    coordPanel.querySelector(".dsp-coord-close").addEventListener("click", closeCoordPanel);
    coordPanel.querySelector(".dsp-coord-apply").addEventListener("click", applyCoordEdits);
    coordPanel.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); applyCoordEdits(); }
      else if (e.key === "Escape") { e.preventDefault(); closeCoordPanel(); }
    });

    // Une seule couleur par dessin : la couleur courante, cliquable.
    pop.querySelector(".dsp-color-main").addEventListener("click", e => {
      if (!window.TDCOLOR) return;
      window.TDCOLOR.open({
        color: drawStyle.color, anchor: e.currentTarget,
        title: "Line color", onPick: c => { setColor(c); syncStylePopup(); }
      });
    });

    // Mince / moyenne / grande — juste l'icône, pas de libellé.
    const sizeNames = { 1: "Mince", 2: "Moyenne", 3: "Grande" };
    const sizes = pop.querySelector(".dsp-sizes");
    SIZES.forEach(s => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "dsp-size";
      b.dataset.size = s; b.title = sizeNames[s] || (s + " px");
      b.innerHTML = '<i style="height:' + s + 'px"></i>';
      b.addEventListener("click", () => { setSize(s); syncStylePopup(); });
      sizes.appendChild(b);
    });

    const LINE_ICONS = {
      dashed: '<path d="M2 8h4M8 8h4M14 8h4"/>',
      dotted: '<path d="M3 8h.6M7 8h.6M11 8h.6M15 8h.6M19 8h.6"/>'
    };
    const lines = pop.querySelector(".dsp-lines");
    [["dashed", "Tirets"], ["dotted", "Points"]].forEach(([kind, label]) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "dsp-line"; b.dataset.line = kind;
      b.title = label;
      b.innerHTML = '<svg viewBox="0 0 22 16" fill="none" stroke="currentColor" ' +
        'stroke-width="' + (kind === "dotted" ? 2.4 : 1.6) +
        '" stroke-linecap="round">' + LINE_ICONS[kind] + '</svg>';
      b.addEventListener("click", () => {
        // Re-cliquer sur l'option active repasse en trait plein.
        if (kind === "dashed") setDashed(!drawStyle.dashed || drawStyle.dotted);
        else setDotted(!drawStyle.dotted || drawStyle.dashed);
        syncStylePopup();
      });
      lines.appendChild(b);
    });

    pop.querySelector(".dsp-del").addEventListener("click", () => {
      deleteSelected(focusPane); hideStylePopup();
    });

    // Déplacement par le gros bouton de gauche ; position mémorisée.
    const handle = pop.querySelector(".dsp-drag");
    let drag = null;
    handle.addEventListener("pointerdown", e => {
      const r = pop.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      pop.classList.add("dragging");
      try { handle.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    });
    handle.addEventListener("pointermove", e => {
      if (drag) placeStylePopup(e.clientX - drag.dx, e.clientY - drag.dy);
    });
    const endDrag = () => {
      if (!drag) return;
      drag = null; pop.classList.remove("dragging");
      saveStylePopPos();
    };
    handle.addEventListener("pointerup", endDrag);
    handle.addEventListener("pointercancel", endDrag);

    document.addEventListener("pointerdown", e => {
      lastPointer = { x: e.clientX, y: e.clientY };
      const cp = document.querySelector(".cp-pop");
      if (cp && cp.contains(e.target)) return;   // choix de couleur en cours
      if (!pop.contains(e.target) && !pop.classList.contains("hidden")) hideStylePopup();
    }, true);
    stylePop = pop;
  }

  // ── édition des coordonnées du dessin sélectionné ────────────────
  // Le champ horizontal n'est plus une date mais un DÉCALAGE EN BARRES
  // depuis le 1er point (P1 = ancre 0 ; négatif = avant, positif = après).
  // La conversion utilise les timestamps réels des bougies : 1 unité =
  // 1 barre à l'échelle (timeframe) courante ; les valeurs fractionnaires
  // sont interpolées entre deux bougies.
  function coordBarPos(data, ts) {
    if (!data || !data.length || !Number.isFinite(ts)) return 0;
    const first = data[0].timestamp;
    const last = data[data.length - 1].timestamp;
    const step = data.length > 1 ? data[1].timestamp - first : 86400000;
    if (ts <= first) return (ts - first) / (step || 86400000);
    const lastStep = data.length > 1 ? last - data[data.length - 2].timestamp : step;
    if (ts >= last) return data.length - 1 + (ts - last) / (lastStep || 86400000);
    let lo = 0, hi = data.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (data[mid].timestamp <= ts) lo = mid; else hi = mid;
    }
    const span = data[hi].timestamp - data[lo].timestamp;
    return span > 0 ? lo + (ts - data[lo].timestamp) / span : lo;
  }
  function coordTsAt(data, pos) {
    if (!data || !data.length || !Number.isFinite(pos)) return NaN;
    const first = data[0].timestamp;
    const lastIdx = data.length - 1;
    const last = data[lastIdx].timestamp;
    if (pos <= 0) {
      const step = data.length > 1 ? data[1].timestamp - first : 86400000;
      return first + pos * (step || 86400000);
    }
    if (pos >= lastIdx) {
      const step = lastIdx > 0 ? last - data[lastIdx - 1].timestamp : 86400000;
      return last + (pos - lastIdx) * (step || 86400000);
    }
    const i = Math.floor(pos), f = pos - i;
    const a = data[i].timestamp, b = data[i + 1].timestamp;
    return a + (b - a) * f;
  }
  function fmtCoordDate(ts) {
    if (!Number.isFinite(ts)) return "—";
    const d = new Date(ts);
    return isNaN(d.getTime()) ? "—" : d.toISOString().slice(5, 16).replace("T", " ");
  }

  function openCoordPanel() {
    if (!stylePop || !coordPanel) return;
    const s = st(focusPane);
    const inst = s.selId && findInst(focusPane, s.selId);
    if (!inst) return;
    const rows = coordPanel.querySelector(".dsp-coord-rows");
    rows.textContent = "";
    const pts = (inst.points || []).slice();
    const pp = pane(focusPane);
    const data = pp ? pp.chart.getDataList() : [];
    const refPos = pts.length ? coordBarPos(data, anchorTime(pts[0],data)) : 0;
    if (!pts.length) {
      const empty = document.createElement("div");
      empty.className = "dsp-coord-empty";
      empty.textContent = "No point";
      rows.appendChild(empty);
    }
    pts.forEach((pt, i) => {
      const row = document.createElement("div");
      row.className = "dsp-coord-row";
      const n = document.createElement("span");
      n.className = "dsp-coord-n";
      n.textContent = "P" + (i + 1);
      const price = document.createElement("input");
      price.type = "number"; price.step = "any"; price.className = "dsp-coord-price";
      price.title = "Price (value)";
      // Affichage à 3 décimales ; la valeur exacte est gardée en data-orig
      // pour ne pas l'arrondir quand l'utilisateur ne touche pas au champ.
      price.dataset.orig = Number.isFinite(pt.value) ? String(pt.value) : "";
      // Au moins 3 décimales, et la précision du chart (4 pour les paires BTC).
      const pp = pane(focusPane);
      const chartDigits = pp && pp.chart.getPriceVolumePrecision
        ? Number(pp.chart.getPriceVolumePrecision().price) : NaN;
      const digits = Math.max(3, Number.isFinite(chartDigits) ? chartDigits : 3);
      price.value = Number.isFinite(pt.value) ? pt.value.toFixed(digits) : "";
      const offset = coordBarPos(data, anchorTime(pt,data)) - refPos;
      const bars = document.createElement("input");
      bars.type = "number"; bars.step = "any"; bars.className = "dsp-coord-bars";
      bars.dataset.orig = String(offset);
      bars.value = i === 0 ? "0" : String(+offset.toFixed(2));
      bars.title = i === 0
        ? "Origin: bar offset (moves the whole drawing)" :
        "Bar offset from P1 (negative = before)";
      // P1 reste éditable : le décaler translate tout le dessin. Après
      // application, la nouvelle position redevient l'origine (champ à 0).
      if (i === 0) bars.classList.add("dsp-coord-anchor");
      const date = document.createElement("span");
      date.className = "dsp-coord-date";
      date.title = "Converted date (UTC, MM-DD HH:mm)";
      date.textContent = fmtCoordDate(anchorTime(pt,data));
      bars.addEventListener("input", () => {
        const v = Number(bars.value);
        if (!Number.isFinite(v)) { date.textContent = "—"; return; }
        const origin = coordPanel.querySelector(".dsp-coord-row .dsp-coord-bars");
        const shift = i === 0 ? 0 : (Number(origin && origin.value) || 0);
        date.textContent = fmtCoordDate(coordTsAt(data, refPos + shift + v));
      });
      row.appendChild(n); row.appendChild(price); row.appendChild(bars); row.appendChild(date);
      rows.appendChild(row);
    });
    coordPanel.classList.remove("hidden");
    // La barre peut être collée à un bord : on rentre le panneau dans l'écran.
    coordPanel.style.left = "0px";
    coordPanel.style.top = "calc(100% + 6px)";
    coordPanel.style.bottom = "auto";
    const r = coordPanel.getBoundingClientRect();
    if (r.right > window.innerWidth - 8) {
      coordPanel.style.left = -(r.right - window.innerWidth + 8) + "px";
    }
    if (r.bottom > window.innerHeight - 8) {
      coordPanel.style.top = "auto";
      coordPanel.style.bottom = "calc(100% + 6px)";
    }
    const btn = stylePop.querySelector(".dsp-coord");
    if (btn) btn.classList.add("on");
  }

  function closeCoordPanel() {
    if (!coordPanel) return;
    coordPanel.classList.add("hidden");
    const btn = stylePop && stylePop.querySelector(".dsp-coord");
    if (btn) btn.classList.remove("on");
  }

  function applyCoordEdits() {
    if (!coordPanel || coordPanel.classList.contains("hidden")) return;
    const s = st(focusPane);
    const p = pane(focusPane);
    const inst = s.selId && findInst(focusPane, s.selId);
    if (!inst || !p) { closeCoordPanel(); return; }
    const rows = [...coordPanel.querySelectorAll(".dsp-coord-row")];
    if (rows.length !== (inst.points || []).length) {
      window.TD.msg("Coordinates: number of points unchanged.");
      return;
    }
    const data = p.chart.getDataList();
    const refPos = coordBarPos(data, anchorTime(inst.points[0],data));
    // Champ inchangé → valeur exacte (pas l'arrondi affiché). Le champ de P1
    // décale l'ORIGINE : toute la position de référence est translatée ; les
    // autres points gardent leur décalage depuis cette origine.
    const readBars = r => {
      const f = r.querySelector(".dsp-coord-bars");
      const raw = f.value.trim();
      return raw === "" ? NaN
        : Number(raw === f.dataset.orig ? f.dataset.orig : raw);
    };
    const originShift = readBars(rows[0]);
    if (!Number.isFinite(originShift)) {
      window.TD.msg("Invalid coordinates (origin offset).");
      return;
    }
    const pts = [];
    for (let i = 0; i < rows.length; i++) {
      const field = rows[i].querySelector(".dsp-coord-price");
      const rawPrice = field.value.trim();
      const value = Number(rawPrice === field.dataset.orig ? field.dataset.orig : rawPrice);
      const offset = i === 0 ? originShift : readBars(rows[i]);
      const ts = coordTsAt(data, refPos + (i === 0 ? originShift : originShift + offset));
      if (rawPrice === "" || !Number.isFinite(value) ||
          !Number.isFinite(offset) || !Number.isFinite(ts)) {
        window.TD.msg("Invalid coordinates (price or bar offset).");
        return;
      }
      pts.push(projectPoint({ timestamp: ts, value }, data));
    }
    inst.setPoints(pts);
    p.chart.updatePane(1);
    closeCoordPanel();
    syncStylePopup();
    window.TD.saveDrawingsNow(focusPane);
    window.TD.msg("Drawing « " + toolLabel(inst.name) + " »: " +
      pts.length + " point(s) updated (" + pts.map(pt => pt.value).join(", ") + ").");
  }

  function placeStylePopup(x, y, above) {
    if (!stylePop) return;
    const w = stylePop.offsetWidth, h = stylePop.offsetHeight;
    // Position « naturelle » : au-dessus du point cliqué (pas en dessous).
    const top = above ? y - h - 8 : y;
    stylePop.style.left = Math.max(8, Math.min(x, window.innerWidth - w - 8)) + "px";
    stylePop.style.top = Math.max(8, Math.min(top, window.innerHeight - h - 8)) + "px";
  }

  /** Mémorise la position effective (déplacement manuel ou position initiale). */
  function saveStylePopPos() {
    if (!stylePop) return;
    try {
      localStorage.setItem("tradeit.drawStylePopPos", JSON.stringify({
        left: parseFloat(stylePop.style.left), top: parseFloat(stylePop.style.top)
      }));
    } catch (err) {}
  }

  function syncStylePopup() {
    if (!stylePop || stylePop.classList.contains("hidden")) return;
    const s = st(focusPane);
    const inst = s.selId && findInst(focusPane, s.selId);
    const line = (inst && inst.styles && inst.styles.line) || {};
    // KLineChart encode « points » comme des tirets très courts ([1,3]).
    const dv = line.dashedValue;
    const style = line.style === "dotted" ||
      (line.style === "dashed" && dv && dv[0] <= 1) ? "dotted"
      : line.style === "dashed" ? "dashed" : "solid";
    const color = line.color || drawStyle.color;
    stylePop.querySelector(".dsp-color-main").style.backgroundColor = color;
    stylePop.querySelectorAll(".dsp-size").forEach(b =>
      b.classList.toggle("on", +b.dataset.size === (line.size || drawStyle.size)));
    stylePop.querySelectorAll(".dsp-line").forEach(b =>
      b.classList.toggle("on", b.dataset.line === style));
  }

  function showStylePopup(paneId, x, y) {
    const p = pane(paneId);
    if (!p || p.fallback || p.issue) return false;
    initStylePopup();
    const s = st(paneId);
    const inst = s.selId && findInst(paneId, s.selId);
    if (!inst) return false;
    if (paneId !== focusPane) focus(paneId);
    stylePop.classList.remove("hidden");
    syncStylePopup();
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem("tradeit.drawStylePopPos") || "null"); }
    catch (e) {}
    const useSaved = saved && Number.isFinite(saved.left) && Number.isFinite(saved.top);
    placeStylePopup(useSaved ? saved.left : x,
                    useSaved ? saved.top : y, !useSaved);
    saveStylePopPos();   // la barre reste là où elle a été placée en dernier
    return true;
  }
  function hideStylePopup() {
    closeCoordPanel();
    if (stylePop) stylePop.classList.add("hidden");
  }

  // ── sélection d'un dessin existant ─────────────────────────────
  function select(paneId, id) {
    const s = st(paneId);
    if (!id || s.selId === id) {
      renderMenuState();
      if (id) showStylePopup(paneId, lastPointer.x, lastPointer.y);
      return;
    }
    s.selId = id;
    closeCoordPanel();               // le panneau appartient à l'ancien dessin
    renderMenuState();
    showStylePopup(paneId, lastPointer.x, lastPointer.y);
  }
  function deselect(paneId) {
    const s = st(paneId);
    s.selId = null;
    closeCoordPanel();
    renderMenuState();
    hideStylePopup();
  }
  /** Applique la couleur/épaisseur courantes AU dessin sélectionné. */
  function applyStyleToSelected() {
    const s = st(focusPane);
    const p = pane(focusPane);
    if (!s.selId || !p) return;
    const inst = findInst(focusPane, s.selId);
    if (!inst) { s.selId = null; renderMenuState(); return; }
    inst.setStyles(buildStyles());     // fusion profonde dans les styles du dessin
    p.chart.updatePane(1);
    syncStylePopup();
    window.TD.saveDrawingsNow(focusPane);
  }
  function setColor(color) {
    // La couleur choisie sur un dessin devient celle de son outil.
    const s = st(focusPane);
    const inst = s.selId && findInst(focusPane, s.selId);
    if (inst && inst.name) {
      toolColors[inst.name] = color;
      persistToolColors();
    }
    if (drawStyle.color === color) return;
    drawStyle.color = color;
    persistStyle();
    applyStyleToSelected();
    renderMenuState();
  }
  function setSize(size) {
    if (drawStyle.size === size) return;
    drawStyle.size = size;
    persistStyle();
    applyStyleToSelected();
    renderMenuState();
  }
  function setDashed(dashed) {
    if (drawStyle.dashed === dashed && (!dashed || !drawStyle.dotted)) return;
    drawStyle.dashed = dashed;
    if (dashed) drawStyle.dotted = false;
    persistStyle();
    applyStyleToSelected();
    renderMenuState();
  }
  function setDotted(dotted) {
    if (drawStyle.dotted === dotted && (!dotted || !drawStyle.dashed)) return;
    drawStyle.dotted = dotted;
    if (dotted) drawStyle.dashed = false;
    persistStyle();
    applyStyleToSelected();
    renderMenuState();
  }

  // ── actions de dessin ──────────────────────────────────────────
  // In KLineChart v9 the normal touch recognizer drops a second tap within 500 ms
  // and treats 5 px of finger travel as scrolling. While placing a drawing, use
  // the same native overlay widget events directly, not synthetic DOM clicks.
  const touchDrawHosts = new WeakSet();
  function installTouchDrawing(p, s) {
    const host = p.el;
    if (!host || touchDrawHosts.has(host)) return;
    touchDrawHosts.add(host);
    let touch = null, blocked = false;
    const eat = e => { if (e.cancelable) e.preventDefault(); e.stopImmediatePropagation(); };
    const opts = {capture:true, passive:false};
    const find = (t, node) => { const r=node.getBoundingClientRect();
      return t.clientX >= r.left && t.clientX < r.right && t.clientY >= r.top && t.clientY < r.bottom
        ? {x:t.clientX-r.left, y:t.clientY-r.top, pageX:t.pageX, pageY:t.pageY,
           clientX:t.clientX, clientY:t.clientY, isTouch:true} : null; };
    const send = (kind, t) => { if (!touch || !t || !s.inDrawing || s.progressId !== touch.overlay) return false;
      const pos=find(t,touch.node);if(!pos)return false;
      lastPointer = {x:t.clientX,y:t.clientY};
      touch.widget.dispatchEvent(kind,pos);p.chart.updatePane(1);return true; };
    host.addEventListener("touchstart", e => {
      if(blocked){eat(e);return;}
      if(touch){blocked=true;touch=null;eat(e);return;}
      if(!s.inDrawing || e.touches.length!==1)return;
      const t=e.touches[0];
      for(const pane of p.chart.getAllDrawPanes()){
        if(!pane.getYAxisWidget?.())continue; // never take input on the time axis
        const widget=pane.getMainWidget(),node=widget.getContainer();
        if(!node.contains(e.target)||!find(t,node))continue;
        touch={id:t.identifier,widget,node,overlay:s.progressId};eat(e);
        send("mouseMoveEvent",t);return;
      }
    },opts);
    host.addEventListener("touchmove", e=>{
      if(!touch&&!blocked)return;eat(e);if(blocked)return;
      if(e.touches.length!==1){touch=null;blocked=true;return;}
      send("mouseMoveEvent",Array.from(e.changedTouches).find(t=>t.identifier===touch.id));
    },opts);
    host.addEventListener("touchend", e=>{
      if(!touch&&!blocked)return;eat(e);
      if(blocked){if(!e.touches.length)blocked=false;return;}
      const t=Array.from(e.changedTouches).find(t=>t.identifier===touch.id);
      if(t && !e.touches.length)send("mouseClickEvent",t);
      touch=null;blocked=e.touches.length>0;
    },opts);
    host.addEventListener("touchcancel",e=>{if(!touch&&!blocked)return;eat(e);touch=null;blocked=e.touches.length>0;},opts);
  }
  /** Active un outil sur le panneau donné : l'utilisateur clique sur le
      chart pour poser les points. Le style = couleur/épaisseur courantes
      du menu. */
  function activate(paneId, toolId) {
    const p = pane(paneId);
    const s = st(paneId);
    if (!p) return;
    if (p.fallback || p.issue) {renderMenuState();return;}
    if (p.loading || !p.chart.getDataList()?.length) {window.TD.msg("Wait for chart data to load, then pick a drawing tool.");return;}
    if (p.drawingSymbol !== p.sym) {window.TD.msg("Could not load saved drawings. Refresh the chart before drawing.", "warn");return;}
    if (s.activeTool === toolId) {           // re-clic sur l'outil actif → désactive
      cancel(paneId);
      return;
    }
    if (s.inDrawing) cancel(paneId);         // annule le dessin en cours
    // Chaque outil reprend SA dernière couleur ; un outil jamais utilisé
    // repart de la couleur de base, sans hériter du dernier outil employé.
    drawStyle.color = /^#[0-9a-f]{6}$/i.test(toolColors[toolId] || "")
      ? toolColors[toolId].toLowerCase() : defaultToolColor();
    persistStyle();
    const progressId = p.chart.createOverlay({
      ...persistenceHandlers(paneId),
      name: toolId,
      styles: buildStyles(),
      onDrawEnd: (e) => {
        s.inDrawing = false;
        s.progressId = null;
        s.activeTool = null;   // outil relâché après la pose → outil suivant direct
        s.lastId = (e && e.overlay && e.overlay.id) || s.lastId;
        // KLineChart réécrit clickInstanceInfo APRÈS ce callback (dans son
        // gestionnaire de clic) : le tracé resterait « ouvert » avec ses
        // poignées dès qu'on quitte le chart (recherche, plage, molette…).
        // On nettoie à la frame suivante puis on réapplique notre sélection.
        requestAnimationFrame(() => {
          clearOverlayEventState(p.chart);
          if (s.lastId) {
            s.selId = s.lastId;
            showStylePopup(paneId, lastPointer.x, lastPointer.y);
          }
          renderMenuState();
        });
        renderMenuState();
        window.TD.saveDrawingsNow(paneId);
      },
      onSelected: (info) => {
        if (st(paneId).inDrawing) return;    // les clics de POSITION ne sélectionnent pas
        select(paneId, info && info.overlay ? info.overlay.id : null);
      },
      onDeselected: () => {
        if (st(paneId).inDrawing) return;
        deselect(paneId);
      }
    });
    if (!progressId) {window.TD.msg("This drawing tool is unavailable.", "err");return;}
    s.progressId = progressId;
    s.activeTool = toolId;
    s.inDrawing = true;
    installTouchDrawing(p,s);
    renderMenuState();
    window.TD.msg("Drawing « " + toolLabel(toolId) + " »: tap or click the chart to place each point.");
  }

  /** Annule le dessin EN COURS (ne touche pas aux dessins terminés). */
  function cancel(paneId) {
    const s = st(paneId);
    const p = pane(paneId);
    if (!p) return;
    if (s.inDrawing) {
      if (s.progressId) p.chart.removeOverlay(s.progressId); // never clear finished drawings
      s.progressId = null;
      clearOverlayEventState(p.chart);
      s.inDrawing = false;
    }
    s.activeTool = null;
    renderMenuState();
    window.TD.syncDrawings?.(paneId);
  }

  /** Supprime le dernier dessin (ou annule le dessin en cours). */
  function deleteLast(paneId) {
    const s = st(paneId);
    const p = pane(paneId);
    if (!p || p.fallback || p.issue) return;
    if (s.inDrawing) {
      cancel(paneId);
    } else {
      // id du dernier dessin : mémoire locale (dernier onDrawEnd), sinon
      // repli sur le dernier du store (après rechargement de la page).
      let id = s.lastId;
      if (!id) {
        const inst = p.chart.getChartStore().getOverlayStore().getInstances();
        if (inst.length) id = inst[inst.length - 1].id;
      }
      if (id) {
        p.chart.removeOverlay(id);
        clearOverlayEventState(p.chart);
        if (s.selId === id) s.selId = null;
        s.lastId = null;
      }
    }
    renderMenuState();
    window.TD.saveDrawingsNow(paneId);
  }

  /** Supprime le dessin SÉLECTIONNÉ (chip du menu). */
  function deleteSelected(paneId) {
    const s = st(paneId);
    const p = pane(paneId);
    if (!p || p.fallback || p.issue || !s.selId) return;
    const id = s.selId;
    p.chart.removeOverlay(id);
    clearOverlayEventState(p.chart);
    if (s.lastId === id) s.lastId = null;
    s.selId = null;
    renderMenuState();
    window.TD.saveDrawingsNow(paneId);
  }

  /** Supprime TOUS les dessins du panneau. */
  function clearAll(paneId) {
    const s = st(paneId);
    const p = pane(paneId);
    if (!p || p.fallback || p.issue) return;
    p.chart.removeOverlay();                 // sans argument → tous
    clearOverlayEventState(p.chart);
    s.inDrawing = false;
    s.activeTool = null;
    s.selId = null;
    s.lastId = null;
    renderMenuState();
    window.TD.saveDrawingsNow(paneId);
  }

  // ── persistance ────────────────────────────────────────────────

  // KLineChart has no timestamp beyond the last candle. Use the same
  // extrapolation as the extended axis for storage, then re-project that
  // timestamp into blank chart space rather than snapping it to the last bar.
  const anchorTime = (pt, data) => Number.isFinite(pt.timestamp)
    ? pt.timestamp : coordTsAt(data, pt.dataIndex);
  function projectPoint(pt, data) {
    if (data.length && (pt.timestamp < data[0].timestamp || pt.timestamp > data.at(-1).timestamp)) {
      return { dataIndex: coordBarPos(data, pt.timestamp), value: pt.value };
    }
    return { timestamp: pt.timestamp, value: pt.value };
  }
  function persistenceHandlers(paneId) {
    return {
      // A completed overlay no longer fires onDrawEnd when dragged.
      onPressedMoveEnd: () => window.TD.saveDrawingsNow(paneId),
      // The app owns the zoom context menu. Do not let KLineChart also
      // delete a drawing without going through a saved, explicit action.
      onRightClick: () => true
    };
  }
  function serialize(chart, strict=false) {
    let instances;
    try { instances = chart.getChartStore().getOverlayStore().getInstances(); }
    catch (error) { if (strict) throw error; return []; }
    const data = chart.getDataList();
    const completed = [];
    for (const o of instances) {
      if (o.currentStep >= 0 && o.points.length < (o.totalStep || 1)) continue;
      const points = o.points.map(pt => ({timestamp:anchorTime(pt,data),value:pt.value}));
      if (!points.length || points.some(pt => !Number.isFinite(pt.timestamp) || !Number.isFinite(pt.value))) {
        if (strict) throw Error("A drawing has an invalid anchor. Move it onto the chart before saving.");
        continue;
      }
      const d = {id:o.id, groupId:o.groupId, name:o.name, points};
      if (o.styles && Object.keys(o.styles).length) d.styles = o.styles;
      if (o.extendData != null) d.extendData = o.extendData;
      d.lock = !!o.lock;
      d.visible = o.visible !== false;
      completed.push(d);
    }
    // KLineChart mutates its point/style objects during subsequent edits;
    // the captured baseline and the linked pane must not alias these objects.
    return JSON.parse(JSON.stringify(completed));
  }

  // Merge only what actually changed in this pane. This also retains edits
  // made by a linked pane while the user was placing a multi-point drawing.
  function mergeChanges(latest, baseline, current) {
    const before = new Map(baseline.map(d => [d.id, JSON.stringify(d)]));
    const after = new Map(current.map(d => [d.id, d]));
    const next = new Map(latest.map(d => [d.id, d]));
    for (const id of before.keys()) if (!after.has(id)) next.delete(id);
    for (const d of current) if (before.get(d.id) !== JSON.stringify(d)) next.set(d.id, d);
    return [...next.values()];
  }

  /** Rétablit les dessins sauvegardés sur le chart (remplace l'existant)
      — avec les callbacks de sélection (cliquer un dessin le sélectionne). */
  function apply(chart, arr, paneId) {
    paneId = paneId || focusPane;
    chart.removeOverlay();                   // nettoie (dessins précédents, en cours)
    clearOverlayEventState(chart);           // sinon poignées de points fantômes
    const data = chart.getDataList();
    JSON.parse(JSON.stringify(arr || [])).forEach(d => {
      try {
      // createOverlay renvoie un ID (pas l'instance) : récupérer la vraie
      // instance pour détecter un dessin incomplet resté « ouvert ».
      const createdId = chart.createOverlay({
        id: d.id,
        groupId: d.groupId,
        name: d.name,
        points: d.points.map(pt => projectPoint(pt, data)),
        ...persistenceHandlers(paneId),
        styles: d.styles,
        extendData: d.extendData,
        lock: d.lock,
        visible: d.visible,
        onSelected: (info) => {
          if (st(paneId).inDrawing) return;
          select(paneId, info && info.overlay ? info.overlay.id : null);
        },
        onDeselected: () => {
          if (st(paneId).inDrawing) return;
          deselect(paneId);
        }
      });
      const store = chart.getChartStore().getOverlayStore();
      const progress = store.getProgressInstanceInfo && store.getProgressInstanceInfo();
      const inst = (chart.getOverlayById && chart.getOverlayById(createdId)) ||
        (store.getInstanceById && store.getInstanceById(createdId)) ||
        (progress && progress.instance && progress.instance.id === createdId
          ? progress.instance : null);
      if (inst && typeof inst.isDrawing === "function" && inst.isDrawing()) {
        // Dessin incomplet (1 point sauvegardé) : supprimé, sinon il reste
        // « ouvert » avec ses poignées et capte le prochain clic du chart.
        chart.removeOverlay(createdId);
        console.warn("dessin incomplet supprimé au chargement :", d.name,
          (d.points || []).length + " point(s)");
      }
      } catch (e) {
        // dessin d'un outil retiré (fichier ancien) → sauté, la suite
        // est restaurée quand même
        console.warn("dessin non restauré (outil inconnu) :", d.name, e);
      }
    });
    const s = st(paneId);
    s.inDrawing = false;
    s.activeTool = null;
    s.selId = null;
    s.lastId = null;
    if (paneId === focusPane) hideStylePopup();   // la barre du dessin précédent ne suit pas le nouveau symbole
    renderMenuState();  // sinon la puce ✕ du dessin précédent reste affichée
    // KLineChart recalcule le SURVOL juste après la création des overlays
    // (updatePane) et peut poser hoverInstanceInfo sur un point : les poignées
    // réapparaissent alors au chargement, sans clic. On nettoie à la frame
    // suivante, une fois tous les redessins déclenchés.
    requestAnimationFrame(() => {
      if (!s.inDrawing && !chart.getChartStore().getOverlayStore().getPressedInstanceInfo?.()?.instance)
        clearOverlayEventState(chart);
    });
  }

  const api = {
    registerCustomOverlays, initMenu, focus, refreshAvailability:renderMenuState,
    activate, cancel, deleteLast, deleteSelected, clearAll,
    serialize, apply, st, mergeChanges, persistenceHandlers,
    clearEventState: paneId => {
      const p = pane(paneId);
      if (p) clearOverlayEventState(p.chart);
    },
    toolLabel,
    getFocus: () => focusPane,
    getColors: () => palette.slice(),
    getSIZES: () => SIZES.slice(),
    getStyle: () => ({ color: drawStyle.color, size: drawStyle.size,
                       dashed: drawStyle.dashed, dotted: drawStyle.dotted }),
    openStylePopup: showStylePopup, hideStylePopup,
    openCoordPanel, closeCoordPanel,
    getParams, setParam, getPrefs, setPrefs
  };
  Object.defineProperty(api, "onParamChange", {
    get: () => onParamChangeCb,
    set: (fn) => { onParamChangeCb = fn; }
  });
  Object.defineProperty(api, "onPrefsChange", {
    get: () => prefsCb,
    set: (fn) => { prefsCb = fn; }
  });
  Object.defineProperty(api, "onFocusChange", {
    get: () => onFocusChangeCb,
    set: (fn) => { onFocusChangeCb = fn; }
  });
  return api;
})();
