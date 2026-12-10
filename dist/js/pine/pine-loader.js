/* ════════════════════════════════════════════════════════════
   TradeIt — interpréteur Pine : chargement des scripts
   ============================================================
   Lit indicators/manifest.json, récupère chaque script .pine,
   le parse, en déduit les figures (plot/hline/plotshape) et
   enregistre un indicateur KLineChart générique dont calc()
   exécute le script sur les bougies courantes.

   Un script est identifié dans KLineChart par « PINE_<fichier> »
   et dans le menu par son titre Pine (title / shorttitle).
   ════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  const scripts = [];
  let ready = null;

  function root() {
    return (window.TD && TD.dataRoot) ? TD.dataRoot() : "";
  }

  function fetchText(url, ms) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms || 10000);
    return fetch(url, { signal: ctrl.signal }).then(r => {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.text();
    }).finally(() => clearTimeout(timer));
  }

  const BAR_COLOR_KEY = "__barcolor";

  function colorOf(c) {
    if (Array.isArray(c)) c = c.find(x => typeof x === "string" && x) || "#2962ff";
    return typeof c === "string" ? c : "#2962ff";
  }

  function bandColor(c) {
    // Les nuances très transparentes (ex. nuage Ichimoku à 10 % d'opacité)
    // doivent rester telles quelles ; plancher bas à 10 % pour ne pas les
    // rendre plus opaques que demandé.
    const m = /^rgba\(([^)]+)\)$/.exec(c);
    if (!m) return c;
    const p = m[1].split(",");
    if (p.length === 4 && +p[3] < 0.10) { p[3] = "0.10"; return "rgba(" + p.join(",") + ")"; }
    return c;
  }

  /** Rendu des fill(a, b) Pine et de barcolor(). KLineChart appelle ce hook
      AVANT ses figures par défaut ; on retourne false pour que lignes et
      marqueurs soient dessinés par-dessus les bandes. */
  function drawHook(fills, barColorKey, shapePlots, valueLabels) {
    if ((!fills || !fills.length) && !barColorKey &&
        (!shapePlots || !shapePlots.length) && (!valueLabels || !valueLabels.length)) return null;
    return function (params) {
      const { ctx, indicator, visibleRange, xAxis, yAxis } = params;
      const result = indicator.result;
      const styleCfg = (indicator && indicator.calcParams && indicator.calcParams[1]) || {};
      if (!result || !result.length) return false;
      const from = Math.max(0, visibleRange.from | 0);
      const to = Math.min(result.length - 1, visibleRange.to | 0);

      // plotshape(style = shape.triangleup/triangledown) : KLineChart ne
      // connaît que les cercles — on dessine les triangles au canvas.
      for (const sp of shapePlots || []) {
        const up = String(sp.shape).indexOf("up") >= 0;
        const px = sp.markerSize === "tiny" ? 4 : sp.markerSize === "large" ? 11 : 7;
        ctx.fillStyle = colorOf(sp.color);
        for (let t = from; t <= to; t++) {
          const v = result[t] && result[t][sp.key];
          if (!Number.isFinite(v)) continue;
          const x = xAxis.convertToPixel(t), y = yAxis.convertToPixel(v);
          ctx.beginPath();
          if (up) {
            ctx.moveTo(x, y - px); ctx.lineTo(x + px, y + px); ctx.lineTo(x - px, y + px);
          } else {
            ctx.moveTo(x, y + px); ctx.lineTo(x + px, y - px); ctx.lineTo(x - px, y - px);
          }
          ctx.closePath();
          ctx.fill();
        }
      }

      // barcolor() : KLineChart n'a pas de couleur de bougie par barre — on
      // repaint le corps des bougies directement sur le canvas.
      if (barColorKey) {
        const bars = params.kLineDataList || [];
        const half = Math.max(1, (params.barSpace || 6) * 0.35);
        for (let t = from; t <= to; t++) {
          const col = result[t] && result[t][barColorKey];
          const d = bars[t];
          if (typeof col !== "string" || !d || !Number.isFinite(d.open) ||
              !Number.isFinite(d.close) || /,\s*0\s*\)$/.test(col)) continue;
          const x = xAxis.convertToPixel(t);
          const yo = yAxis.convertToPixel(d.open), yc = yAxis.convertToPixel(d.close);
          ctx.fillStyle = col;
          ctx.fillRect(x - half, Math.min(yo, yc), half * 2,
            Math.max(1, Math.abs(yc - yo)));
        }
      }

      for (let fi = 0; fi < (fills || []).length; fi++) {
        const f0 = fills[fi];
        const fo = styleCfg.fills && styleCfg.fills[fi];
        if (fo && fo.visible === false) continue;
        const f = fo ? Object.assign({}, f0, {
          color: fo.color || f0.color,
          topColor: fo.topColor || f0.topColor,
          bottomColor: fo.bottomColor || f0.bottomColor
        }) : f0;
        ctx.save();
        if (f.gradient && Number.isFinite(f.topValue) && Number.isFinite(f.bottomValue)) {
          // fill(a, b, topValue, bottomValue, top_color, bottom_color) :
          // on clip la bande entre les deux niveaux et on applique un vrai
          // dégradé vertical (haut = top_color, bas = bottom_color).
          const yt = yAxis.convertToPixel(f.topValue);
          const yb = yAxis.convertToPixel(f.bottomValue);
          const hi = Math.min(yt, yb), lo = Math.max(yt, yb);
          const g = ctx.createLinearGradient(0, hi, 0, lo);
          g.addColorStop(0, f.topColor || "rgba(0,0,0,0)");
          g.addColorStop(1, f.bottomColor || "rgba(0,0,0,0)");
          const xl = xAxis.convertToPixel(from), xr = xAxis.convertToPixel(to);
          ctx.beginPath();
          ctx.rect(xl - 12, hi, xr - xl + 24, lo - hi);
          ctx.clip();
          ctx.fillStyle = g;
          paintBand(ctx, result, f, from, to, xAxis, yAxis);
        } else if (f.colorKey) {
          // Couleur dynamique par barre (ex. nuage Ichimoku bicolore).
          for (let t = from; t < to; t++) {
            const a0 = result[t][f.aKey], b0 = result[t][f.bKey];
            const a1 = result[t + 1][f.aKey], b1 = result[t + 1][f.bKey];
            if (![a0, b0, a1, b1].every(Number.isFinite)) continue;
            const col = result[t][f.colorKey];
            ctx.fillStyle = bandColor(typeof col === "string" ? col : f.color);
            ctx.beginPath();
            ctx.moveTo(xAxis.convertToPixel(t), yAxis.convertToPixel(a0));
            ctx.lineTo(xAxis.convertToPixel(t + 1), yAxis.convertToPixel(a1));
            ctx.lineTo(xAxis.convertToPixel(t + 1), yAxis.convertToPixel(b1));
            ctx.lineTo(xAxis.convertToPixel(t), yAxis.convertToPixel(b0));
            ctx.closePath();
            ctx.fill();
          }
        } else {
          ctx.fillStyle = bandColor(f.color);
          paintBand(ctx, result, f, from, to, xAxis, yAxis);
        }
        ctx.restore();
      }
      // Valeur des bandes à leur extrémité (ex. MOGALEF Level Up/Down).
      if (valueLabels && valueLabels.length && result.length) {
        const last = result[result.length - 1];
        const dec = (indicator && indicator.precision) || 2;
        const w = (params.bounding && params.bounding.width) || 0;
        ctx.save();
        ctx.font = '11px "Helvetica Neue", Arial, sans-serif';
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        for (const lb of valueLabels) {
          const v = last[lb.key];
          if (!Number.isFinite(v)) continue;
          const y = yAxis.convertToPixel(v);
          const text = v.toFixed(dec);
          const tw = ctx.measureText(text).width + 10;
          ctx.fillStyle = lb.color;
          ctx.fillRect(w - tw, y - 9, tw, 18);
          ctx.fillStyle = "#131722";
          ctx.fillText(text, w - 5, y);
        }
        ctx.restore();
      }
      return false;   // continue avec les figures standard (lignes, points)
    };
  }

  /** Bande continue entre deux séries, avec une couleur fixe (ou un gradient
      déjà installé dans ctx.fillStyle par l'appelant). */
  function paintBand(ctx, result, f, from, to, xAxis, yAxis) {
    let seg = [];
    const paint = () => {
      if (seg.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(seg[0][0], seg[0][1]);
        for (let i = 1; i < seg.length; i++) ctx.lineTo(seg[i][0], seg[i][1]);
        for (let i = seg.length - 1; i >= 0; i--) ctx.lineTo(seg[i][0], seg[i][2]);
        ctx.closePath();
        ctx.fill();
      }
      seg = [];
    };
    for (let t = from; t <= to; t++) {
      const a = result[t][f.aKey], b = result[t][f.bKey];
      if (Number.isFinite(a) && Number.isFinite(b)) {
        seg.push([xAxis.convertToPixel(t), yAxis.convertToPixel(a), yAxis.convertToPixel(b)]);
      } else paint();
    }
    paint();
  }

  function register(entry) {
    const prog = PINEP.parse(entry.source);
    const desc = PINEE.describe(prog);
    if (!desc.plots.length) throw new Error("aucun plot() dans le script");

    const name = "PINE_" + entry.file.replace(/\.pine$/i, "").replace(/[^A-Za-z0-9_]/g, "_");
    const label = desc.shorttitle || desc.title || entry.file.replace(/\.pine$/i, "");
    // Les triangles Pine sont dessinés par drawHook : on ne crée pas de
    // figure cercle pour eux (sinon le marqueur serait doublé).
    const isTriangle = p => p.isShape && String(p.shape || "").indexOf("triangle") >= 0;
    const trianglePlots = desc.plots.filter(isTriangle);
    const styles = { lines: [], bars: [], circles: [] };
    const styleIndex = {};   // plot key → {kind, i} dans styles
    desc.plots.forEach(p => {
      if (isTriangle(p)) return;
      const c = colorOf(p.color);
      if (p.type === "line") {
        // Bandes MOGALEF et Basis Bollinger en tirets ; les autres restent pleines.
        const band = (entry.file === "mogalef.pine" && /^(Level Up|Level Down|Mid)$/.test(p.title || ""))
          || (entry.file === "bolinger.pine" && p.title === "Basis");
        styleIndex[p.key] = { kind: "line", i: styles.lines.length };
        styles.lines.push({
          style: band ? "dashed" : "solid", smooth: false,
          size: p.linewidth || 1, dashedValue: band ? [5, 4] : [2, 2], color: c
        });
      }
      else if (p.type === "bar") {
        styleIndex[p.key] = { kind: "bar", i: styles.bars.length };
        styles.bars.push({ noChangeColor: c, upColor: c, downColor: c });
      }
      else {
        styleIndex[p.key] = { kind: "circle", i: styles.circles.length };
        styles.circles.push({
          // KLineChart remplace TOUT le style circles : il faut fournir
          // noChangeColor/upColor/downColor, sinon la couleur passe en
          // undefined (points noirs sur fond sombre).
          style: "fill", borderStyle: "solid", borderSize: 1, borderDashedValue: [2, 2],
          color: c, noChangeColor: c, upColor: c, downColor: c,
          size: Math.max(2, (p.linewidth || 1) + 1)
        });
      }
    });

    // Étiquettes de prix au bout des bandes MOGALEF uniquement.
    const valueLabels = entry.file === "mogalef.pine"
      ? desc.plots.filter(p => /^(Level Up|Level Down)$/.test(p.title || ""))
        .map(p => ({ key: p.key, color: colorOf(p.color) }))
      : [];
    // Les hline() sont des niveaux fixes (70/50/30, zéro MACD, bandes…) :
    // inutiles dans la légende, on ne garde que les vraies séries tracées.
    const hlineKeys = new Set(desc.plots.filter(p => Number.isFinite(p.value))
      .map(p => p.key));
    let lastBars = null, lastResult = null, lastParams = "";
    klinecharts.registerIndicator({
      name,
      shortName: label,
      series: desc.overlay ? "price" : "normal",
      calcParams: [],
      precision: desc.precision,
      shouldOhlc: !!desc.overlay,
      minValue: desc.overlay ? undefined : undefined,
      figures: desc.plots.filter(p => !isTriangle(p)).map(p => {
        const f = { key: p.key, title: (p.title || p.key) + ": ", type: p.type };
        if (p.type === "bar") f.baseValue = p.baseValue === undefined ? 0 : p.baseValue;
        // Couleur par barre : KLineChart appelle ce callback pour chaque
        // figure (styles reçoit current.indicatorData).
        const idx = styleIndex[p.key];
        f.styles = function (c, cfg) {
          // KLineChart appelle (current, indicateur, styles du chart) :
          // les surcharges Pine sont dans indicator.styles.__pineOverrides.
          const pine = (cfg && cfg.styles && cfg.styles.__pineOverrides)
            || (cfg && cfg.__pineOverrides) || {};
          const ov = pine.plots ? pine.plots[p.key] : null;
          const out = {};
          const setColor = col => {
            out.color = col;
            if (idx && idx.kind === "circle") {
              out.noChangeColor = col; out.upColor = col; out.downColor = col;
            }
          };
          if (ov && ov.visible === false) { setColor("rgba(0,0,0,0)"); return out; }
          if (ov && ov.color) setColor(ov.color);
          else if (p.colorKey) {
            const d = c && c.current && c.current.indicatorData;
            const col = d && d[p.colorKey];
            if (typeof col === "string") setColor(col);
          }
          if (ov && ov.dash && ov.dash !== "native") {
            out.style = ov.dash === "solid" ? "solid" : "dashed";
            out.dashedValue = ov.dash === "dotted" ? [1, 3] : [4, 3];
          }
          // Épaisseur de trait (pas la taille des marqueurs cercle).
          if (ov && Number.isFinite(ov.width) && idx && idx.kind !== "circle")
            out.size = ov.width;
          return out;
        };
        return f;
      }),
      styles,
      draw: drawHook(desc.fills, desc.barColors ? BAR_COLOR_KEY : null, trianglePlots, valueLabels),
      // Tooltip maison : calcParams sont des objets (inputs + style), KLineChart
      // les afficherait comme « [object Object],[object Object] » — on fournit
      // un texte vide et on construit les valeurs soi-même. Sur RSI (test), seules
      // la valeur RSI et sa MA sont montrées.
      createTooltipDataSource: function (params) {
        const ind = params.indicator;
        const ch = params.crosshair || {};
        const idx = Number.isFinite(ch.dataIndex) ? ch.dataIndex
          : (ind.result ? ind.result.length - 1 : 0);
        const row = ind.result && ind.result[idx];
        const values = [];
        const ov = ind.styles.__pineOverrides && ind.styles.__pineOverrides.plots;
        // SAR : la valeur suit les couleurs hausse/baisse du tooltip des
        // bougies (mêmes couleurs que le volume au-dessus), d'après la
        // direction de la bougie survolée.
        const isSar = entry.file === "sar.pine";
        let upColor = null, downColor = null;
        if (isSar) {
          const panes = window.TD && window.TD.state && window.TD.state.panes;
          const chart = panes && panes.A && panes.A.chart;
          if (chart) {
            // Couleurs du priceMark.last : CE sont celles que le tooltip des
            // bougies utilise pour le volume (voir candleTooltipLegends).
            const mark = (chart.getStyles().candle || {}).priceMark || {};
            const last = mark.last || {};
            upColor = last.upColor || null;
            downColor = last.downColor || null;
          }
        }
        (ind.figures || []).forEach(f => {
          const title = String(f.title || "").replace(/:\s*$/, "");
          if (!title || hlineKeys.has(f.key)) return;
          if (entry.file === "rsi.pine" && title !== "RSI" && title !== "RSI-based MA") return;
          const v = row && row[f.key];
          if (!Number.isFinite(v)) return;
          const si = styleIndex[f.key];
          const arr = si && ind.styles[si.kind + "s"];
          const base = arr && arr[si.i];
          let col = (base && (base.noChangeColor || base.color)) || "#d1d4dc";
          if (ov && ov[f.key] && ov[f.key].color) col = ov[f.key].color;
          let valueColor = col;
          if (isSar && upColor) {
            const bar = params.kLineDataList && params.kLineDataList[idx];
            const up = Number(bar && bar.close) >= Number(bar && bar.open);
            valueColor = up ? upColor : downColor;
          }
          // KLineChart dessine le titre puis la valeur juste après (sans espace)
          // : on ajoute le séparateur dans le titre (« RSI 42.73 », pas « RSI42.73 »).
          values.push({
            title: { text: title + " ", color: col },
            value: { text: v.toFixed(ind.precision), color: valueColor }
          });
        });
        return { name: ind.shortName, calcParamsText: "", values, icons: [] };
      },
      calc: function (dataList, ind) {
        // calcParams[0] = valeurs des input() choisies dans le menu (par panneau)
        const params = (ind && ind.calcParams && ind.calcParams[0]) || {};
        const styleCfg = (ind && ind.calcParams && ind.calcParams[1]) || {};
        const pkey = JSON.stringify([params, styleCfg]);
        if (dataList === lastBars && pkey === lastParams && lastResult) return lastResult;
        const res = PINEE.run(prog, dataList, {
          inputs: params, plotValues: styleCfg.plotValues || {}
        });
        const out = dataList.map(() => ({}));
        for (const p of res.plots) {
          const v = p.values, cols = p.colors, ck = p.colorKey;
          for (let t = 0; t < out.length; t++) {
            out[t][p.key] = v[t];
            if (cols && ck) out[t][ck] = cols[t];
          }
        }
        for (const f of res.fills) {
          if (!f.colors || !f.colorKey) continue;
          for (let t = 0; t < out.length; t++) out[t][f.colorKey] = f.colors[t];
        }
        if (res.barColors) {
          for (let t = 0; t < out.length; t++) out[t][BAR_COLOR_KEY] = res.barColors[t];
        }
        lastBars = dataList; lastResult = out; lastParams = pkey;
        return out;
      }
    });

    const info = {
      name, label, main: !!desc.overlay, file: entry.file,
      inputs: desc.inputs || [],
      plots: desc.plots || [], fills: desc.fills || [],
      precision: desc.precision, styleIndex,
      warnings: desc.warnings, imports: desc.imports
    };
    scripts.push(info);
    return info;
  }

  function load() {
    if (ready) return ready;
    ready = fetchText(root() + "/indicators/manifest.json", 8000)
      .then(txt => JSON.parse(txt))
      .then(man => {
        const order = (man.files || []).map(f => f.file);
        return Promise.all((man.files || []).filter(f => f.enabled !== false).map(f =>
          fetchText(root() + "/indicators/" + encodeURIComponent(f.file), 10000)
            .then(source => register({ file: f.file, source }))
            .catch(e => {
              console.warn("[Pine] script « " + f.file + " » ignoré : " + e.message);
              return null;
            })
        )).then(results => results.filter(Boolean)).then(list => {
          // ordre stable du menu = ordre du manifeste (pas l'ordre des réponses)
          list.sort((a, b) => order.indexOf(a.file) - order.indexOf(b.file));
          scripts.sort((a, b) => order.indexOf(a.file) - order.indexOf(b.file));
          return list;
        });
      })
      .catch(e => {
        console.warn("[Pine] chargement des scripts impossible : " + e.message);
        return [];
      });
    return ready;
  }

  function registerLocal(id, source) {
    if (!/^local_[a-f0-9]{16}$/.test(id)) throw Error("Invalid local indicator identifier");
    const fresh = window.TradeItLocalPine.validate(source);
    const previous = scripts.find(x=>x.name==="PINE_"+id);
    return previous || register({file:id+".pine",source:fresh.source});
  }
  window.PINEIND = { load, registerLocal, list: () => scripts.slice(), loaded: () => !!ready };
})();
