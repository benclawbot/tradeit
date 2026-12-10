/* ════════════════════════════════════════════════════════════
   TradeIt — interpréteur Pine : moteur d'évaluation
   ============================================================
   Consomme l'AST produit par pine-parser.js et évalue un script
   sur un tableau de bougies KLineChart.

   Principe de performance : chaque expression est évaluée UNE seule
   fois sous forme de série (Float64Array sur toute la longueur), et
   les builtins ta.* / math.* calculent la série complète en une
   passe O(n) — aucun parcours AST par barre, aucun ré-parse à
   chaque refresh. Le coût d'un indicateur est donc ~O(n × nb
   d'appels), n = nombre de bougies.

   Les variables Pine sont des séries ; x[n] est un décalage de
   série, `var` une simple assignation (pas de réassignation dans
   les scripts ciblés), et les blocs `if` avec `:=` sont résolus
   par fusion élément par élément (blend).
   ════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  const N = NaN;

  // ── 1. Séries et opérations vectorisées ──────────────────────
  const isSeq = x => x instanceof Float64Array || Array.isArray(x);
  // Une couleur est soit une chaîne, soit un tableau de chaînes (série
  // de couleurs par barre). Les tableaux numériques restent des séries
  // Float64Array classiques.
  const isColor = x => typeof x === "string" ||
    (Array.isArray(x) && x.some(v => typeof v === "string"));

  function seqLen(vals) {
    let n = 0;
    for (const v of vals) if (isSeq(v) && v.length > n) n = v.length;
    return n;
  }
  function num(x) {
    if (typeof x === "number") return x;
    if (typeof x === "boolean") return x ? 1 : 0;
    return N;
  }
  function at(v, t) { return isSeq(v) ? v[t] : v; }
  function boolish(x) {
    if (typeof x === "string") return x !== "" && x !== "none";
    return !!x && !Number.isNaN(x);
  }
  function truthy(v, t) { return boolish(at(v, t)); }
  function S(v, ctx) {
    if (isSeq(v)) return v;
    const a = new Float64Array(ctx.n);
    a.fill(num(v));
    return a;
  }
  function numSeries(v, ctx) {
    if (isSeq(v)) {
      if (v instanceof Float64Array) return v;
      const a = new Float64Array(v.length);
      for (let t = 0; t < v.length; t++) a[t] = num(v[t]);
      return a;
    }
    return S(v, ctx);
  }
  function alloc(a, b, n) {
    return (isColor(a) || isColor(b)) ? new Array(n).fill(N) : new Float64Array(n);
  }
  function map1(a, f) {
    const n = seqLen([a]);
    if (!n) return f(a, 0);
    // Le premier résultat détermine le type de série : une fonction qui
    // renvoie des couleurs doit produire un Array, pas un Float64Array de NaN.
    const first = f(at(a, 0), 0);
    const out = (isColor(a) || typeof first === "string") ? new Array(n) : new Float64Array(n);
    for (let t = 0; t < n; t++) out[t] = t === 0 ? first : f(at(a, t), t);
    return out;
  }
  function map2(a, b, f) {
    const n = seqLen([a, b]);
    if (!n) return f(a, b, 0);
    const first = f(at(a, 0), at(b, 0), 0);
    const out = (isColor(a) || isColor(b) || typeof first === "string")
      ? new Array(n).fill(N) : new Float64Array(n);
    for (let t = 0; t < n; t++) out[t] = t === 0 ? first : f(at(a, t), at(b, t), t);
    return out;
  }
  function select(c, a, b) {
    const n = seqLen([c, a, b]);
    if (!n) return truthy(c, 0) ? a : b;
    const out = alloc(a, b, n);
    for (let t = 0; t < n; t++) out[t] = truthy(c, t) ? at(a, t) : at(b, t);
    return out;
  }
  function shift(a, off) {
    const n = seqLen([a]);
    if (!n) return a;                       // historique d'une constante = constante
    const out = isColor(a) ? new Array(n).fill(N) : new Float64Array(n);
    for (let t = 0; t < n; t++) out[t] = t >= off ? at(a, t - off) : N;
    return out;
  }
  function blend(oldV, newV, cond) {
    const n = seqLen([oldV, newV, cond]);
    if (!n) return truthy(cond, 0) ? newV : oldV;
    const out = (isColor(newV) || isColor(oldV)) ? new Array(n).fill(N) : new Float64Array(n);
    for (let t = 0; t < n; t++) out[t] = truthy(cond, t) ? at(newV, t) : at(oldV, t);
    return out;
  }
  function offsetSeries(v, off) {
    off = Math.round(num(off) || 0);
    if (!off || !isSeq(v)) return v;
    const n = v.length, out = isColor(v) ? new Array(n).fill(N) : new Float64Array(n);
    out.fill(N);
    for (let t = off; t < n; t++) out[t] = v[t - off];
    return out;
  }

  // ── 2. Couleurs ──────────────────────────────────────────────
  const NAMED = {
    black: "#000000", white: "#ffffff", red: "#f23645", green: "#089981",
    lime: "#00ff00", yellow: "#ffff00", blue: "#2962ff", orange: "#ff9800",
    gray: "#787b86", grey: "#787b86", silver: "#c0c0c0", aqua: "#00ffff",
    fuchsia: "#ff00ff", maroon: "#800000", navy: "#000080", olive: "#808000",
    purple: "#800080", teal: "#008080", transparent: "rgba(0,0,0,0)"
  };
  function rgbOf(c) {
    if (Array.isArray(c)) c = c.find(x => typeof x === "string" && x) || "#787b86";
    if (typeof c !== "string") return [120, 123, 134, 1];
    if (NAMED[c.toLowerCase()]) c = NAMED[c.toLowerCase()];
    let m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c);
    if (m) return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16),
      parseInt(m[1].slice(4, 6), 16), m[2] ? parseInt(m[2], 16) / 255 : 1];
    m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?\s*\)$/.exec(c);
    if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    return [120, 123, 134, 1];
  }
  function rgba(r, g, b, a) {
    return "rgba(" + Math.round(r) + "," + Math.round(g) + "," + Math.round(b) + ","
      + Math.max(0, Math.min(1, a)) + ")";
  }
  function colorNew(c, transp) {
    const p = rgbOf(c), t = Math.max(0, Math.min(100, num(transp) || 0));
    return rgba(p[0], p[1], p[2], p[3] * (1 - t / 100));
  }

  // ── 3. Builtins ta.* ─────────────────────────────────────────
  function rolling(src, L, f, needFull) {
    const n = src.length, out = new Float64Array(n);
    out.fill(N);
    for (let t = L - 1; t < n; t++) {
      let ok = true, acc = f.init();
      for (let i = t - L + 1; i <= t; i++) {
        const v = src[i];
        if (Number.isNaN(v)) { ok = false; break; }
        acc = f.step(acc, v, i - (t - L + 1));
      }
      if (ok && (!needFull || t >= L - 1)) out[t] = f.done(acc, L);
    }
    return out;
  }
  function taSma(src, L) {
    const n = src.length, out = new Float64Array(n); out.fill(N);
    let sum = 0, cnt = 0;
    for (let t = 0; t < n; t++) {
      const v = src[t];
      if (!Number.isNaN(v)) { sum += v; cnt++; }
      if (t >= L) { const o = src[t - L]; if (!Number.isNaN(o)) { sum -= o; cnt--; } }
      if (t >= L - 1 && cnt > 0) out[t] = sum / cnt;
    }
    return out;
  }
  function taEma(src, L, wilder) {
    // Amorçage sur la première valeur disponible : robuste aux `na`
    // initiaux (ex. ta.change(), ou un MACD qui démarre à la barre 25).
    const n = src.length, out = new Float64Array(n); out.fill(N);
    const alpha = wilder ? 1 / L : 2 / (L + 1);
    let prev = N, seen = 0;
    for (let t = 0; t < n; t++) {
      const v = src[t];
      if (Number.isNaN(v)) { out[t] = prev; continue; }
      if (Number.isNaN(prev)) { prev = v; seen = 1; }
      else { seen++; prev = alpha * v + (1 - alpha) * prev; }
      out[t] = prev;
    }
    return out;
  }
  function taRma(src, L) {
    // RMA de TradingView (= SMMA) : amorçage par la MOYENNE des L premières
    // valeurs, disponible seulement à la barre L-1. Tant qu'une fenêtre
    // complète de L valeurs finies n'existe pas, la sortie est na — contrairement
    // à taEma() qui démarre dès la 1ʳᵉ valeur (utile au MACD, pas au RSI).
    const n = src.length, out = new Float64Array(n); out.fill(N);
    let prev = N;
    for (let t = 0; t < n; t++) {
      const v = src[t];
      if (!Number.isNaN(prev)) {
        if (!Number.isNaN(v)) prev = (prev * (L - 1) + v) / L;
        out[t] = prev;
        continue;
      }
      if (t + 1 < L) continue;
      let s = 0, ok = true;
      for (let i = t - L + 1; i <= t; i++) {
        const x = src[i];
        if (Number.isNaN(x)) { ok = false; break; }
        s += x;
      }
      if (ok) { prev = s / L; out[t] = prev; }
    }
    return out;
  }
  function taWma(src, L) {
    let sw = 0; for (let i = 1; i <= L; i++) sw += i;
    return rolling(src, L, {
      init: () => 0, step: (a, v, i) => a + v * (i + 1), done: a => a / sw
    });
  }
  function taStdev(src, L) {
    const n = src.length, out = new Float64Array(n); out.fill(N);
    for (let t = L - 1; t < n; t++) {
      let m = 0, ok = true;
      for (let i = t - L + 1; i <= t; i++) { const v = src[i]; if (Number.isNaN(v)) { ok = false; break; } m += v; }
      if (!ok) continue;
      m /= L;
      let s = 0;
      for (let i = t - L + 1; i <= t; i++) { const d = src[i] - m; s += d * d; }
      out[t] = Math.sqrt(s / Math.max(1, L - 1));
    }
    return out;
  }
  function taExt(src, L, mode) {
    const n = src.length, out = new Float64Array(n); out.fill(N);
    for (let t = 0; t < n; t++) {
      let v = src[t], ok = !Number.isNaN(v);
      const w = Math.min(L, t + 1);
      for (let i = 1; i < w && ok; i++) {
        const x = src[t - i];
        if (Number.isNaN(x)) { ok = false; break; }
        v = mode > 0 ? Math.max(v, x) : Math.min(v, x);
      }
      if (ok) out[t] = v;
    }
    return out;
  }
  function taChange(src, L) {
    const n = src.length, out = new Float64Array(n); out.fill(N);
    for (let t = 0; t < n; t++) if (t >= L) out[t] = src[t] - src[t - L];
    return out;
  }
  function taCum(src) {
    const n = src.length, out = new Float64Array(n);
    let s = 0;
    for (let t = 0; t < n; t++) { if (!Number.isNaN(src[t])) s += src[t]; out[t] = s; }
    return out;
  }
  function taRsi(src, L) {
    const up = new Float64Array(src.length), dn = new Float64Array(src.length);
    for (let t = 0; t < src.length; t++) {
      const d = t ? src[t] - src[t - 1] : 0;
      up[t] = d > 0 ? d : 0;
      dn[t] = d < 0 ? -d : 0;
    }
    const ru = taEma(up, L, true), rd = taEma(dn, L, true);
    const out = new Float64Array(src.length); out.fill(N);
    for (let t = L; t < src.length; t++) {
      if (Number.isNaN(ru[t]) || Number.isNaN(rd[t])) continue;
      out[t] = rd[t] === 0 ? 100 : (ru[t] === 0 ? 0 : 100 - 100 / (1 + ru[t] / rd[t]));
    }
    return out;
  }
  function taAtr(ctx, L) {
    const tr = new Float64Array(ctx.n);
    for (let t = 0; t < ctx.n; t++) {
      tr[t] = t ? Math.max(ctx.high[t] - ctx.low[t],
        Math.abs(ctx.high[t] - ctx.close[t - 1]), Math.abs(ctx.low[t] - ctx.close[t - 1]))
        : ctx.high[t] - ctx.low[t];
    }
    return taEma(tr, L, true);
  }
  function taStoch(ctx, src, L) {
    const ll = taExt(ctx.low, L, -1), hh = taExt(ctx.high, L, 1);
    const out = new Float64Array(ctx.n); out.fill(N);
    for (let t = 0; t < ctx.n; t++) {
      const d = hh[t] - ll[t];
      if (!Number.isNaN(d) && d !== 0) out[t] = (src[t] - ll[t]) / d * 100;
    }
    return out;
  }
  function taVwma(src, L, ctx) {
    const n = src.length, out = new Float64Array(n); out.fill(N);
    let sv = 0, vv = 0;
    for (let t = 0; t < n; t++) {
      const v = Number.isNaN(src[t]) ? 0 : src[t] * ctx.volume[t];
      sv += v; vv += ctx.volume[t];
      if (t >= L) {
        const ov = Number.isNaN(src[t - L]) ? 0 : src[t - L] * ctx.volume[t - L];
        sv -= ov; vv -= ctx.volume[t - L];
      }
      if (t >= L - 1 && vv !== 0) out[t] = sv / vv;
    }
    return out;
  }
  function taLinreg(src, L) {
    const n = src.length, out = new Float64Array(n); out.fill(N);
    let sxx = 0, xbar = (L - 1) / 2;
    for (let i = 0; i < L; i++) sxx += (i - xbar) * (i - xbar);
    for (let t = L - 1; t < n; t++) {
      let sy = 0, sxy = 0, ok = true;
      for (let i = 0; i < L; i++) {
        const v = src[t - L + 1 + i];
        if (Number.isNaN(v)) { ok = false; break; }
        sy += v; sxy += i * v;
      }
      if (!ok) continue;
      const m = sy / L;
      out[t] = m + ((sxy - L * xbar * m) / sxx) * (L - 1 - xbar);
    }
    return out;
  }
  function taSar(ctx, start, inc, maxv) {
    const n = ctx.n, out = new Float64Array(n); out.fill(N);
    const sv = num(start), iv = num(inc), mv = num(maxv);
    const af0 = sv > 0 ? sv : 0.02, step = iv > 0 ? iv : 0.02, cap = mv > 0 ? mv : 0.2;
    let af = af0, ep = N, sar = N, bull = false;
    for (let t = 0; t < n; t++) {
      const h = ctx.high[t], l = ctx.low[t];
      if (!Number.isFinite(sar)) {
        // Première barre : sens donné par corps haussier/baissier.
        bull = ctx.close[t] >= ctx.open[t];
        ep = bull ? h : l;
        sar = bull ? l : h;
      } else {
        sar = sar + af * (ep - sar);
        if (bull) {
          // Plancher : SAR ne descend pas sous les 2 derniers creux.
          const p = Math.min(t > 0 ? ctx.low[t - 1] : l, t > 1 ? ctx.low[t - 2] : l);
          if (sar > p) sar = p;
          if (h > ep) { ep = h; af = Math.min(af + step, cap); }
          if (l < sar) { bull = false; sar = ep; ep = l; af = af0; }   // inversion
        } else {
          const p = Math.max(t > 0 ? ctx.high[t - 1] : h, t > 1 ? ctx.high[t - 2] : h);
          if (sar < p) sar = p;
          if (l < ep) { ep = l; af = Math.min(af + step, cap); }
          if (h > sar) { bull = true; sar = ep; ep = h; af = af0; }   // inversion
        }
      }
      out[t] = sar;
    }
    return out;
  }
  function taPivot(src, left, right, high) {
    const n = src.length, out = new Float64Array(n); out.fill(N);
    for (let t = right; t < n - left; t++) {
      let ext = src[t], ok = !Number.isNaN(ext);
      for (let i = -left; i <= right && ok; i++) {
        if (i === 0) continue;
        const v = src[t + i];
        if (Number.isNaN(v)) { ok = false; break; }
        ext = high ? (v > ext ? v : ext) : (v < ext ? v : ext);
      }
      if (ok && src[t] === ext) out[t] = src[t];
    }
    return out;
  }
  function taBarssince(cond) {
    const n = seqLen([cond]), out = new Float64Array(n);
    let since = N;
    for (let t = 0; t < n; t++) {
      if (truthy(cond, t)) since = 0;
      else if (!Number.isNaN(since)) since++;
      out[t] = since;
    }
    return out;
  }
  function taValuewhen(cond, src, occ) {
    const n = seqLen([cond, src]), out = new Float64Array(n); out.fill(N);
    const want = Math.max(1, Math.round(num(occ) || 1));
    let count = 0;
    for (let t = 0; t < n; t++) {
      if (truthy(cond, t)) count++;
      if (count >= want) out[t] = at(src, t);
    }
    return out;
  }

  // ── 3b. Bibliothèque Jurik (loxx/loxxjuriktools, MPL-2.0) ────
  // Port des fonctions publiques de loxx : jurik_filt (JMA adaptatif à
  // 3 étages) et jcfb (Composite Fractal Behavior). jcfbAux est calculé
  // avec des sommes préfixées → O(1) par barre et par profondeur, au lieu
  // de la double boucle Pine O(depth) par barre.
  function jurikFilt(src, len, phase) {
    const n = src.length, out = new Float64Array(n);
    len = Math.max(2, Math.round(num(len) || 2));
    const len1 = Math.max(Math.log(Math.sqrt(0.5 * (len - 1))) / Math.LN2 + 2, 0);
    const len2 = Math.sqrt(0.5 * (len - 1)) * len1;
    const pow1 = Math.max(len1 - 2, 0.5);
    const beta = 0.45 * (len - 1) / (0.45 * (len - 1) + 2);
    const div = 1 / (10 + 10 * Math.min(Math.max(len - 10, 0), 100) / 100);
    const ph = num(phase) || 0;
    const phaseRatio = ph < -100 ? 0.5 : (ph > 100 ? 2.5 : 1.5 + ph * 0.01);
    const bet = len2 / (len2 + 1);
    let bsmax = 0, bsmin = 0, vsum = 0, avolty = 0, ma1 = 0, det0 = 0, jma = 0, e2 = 0;
    const voltyArr = new Float64Array(n);
    for (let t = 0; t < n; t++) {
      const v = Number.isNaN(src[t]) ? 0 : src[t];                 // nz(src)
      const del1 = v - bsmax, del2 = v - bsmin;
      const volty = Math.abs(del1) > Math.abs(del2) ? Math.abs(del1) : Math.abs(del2);
      const old = t >= 10 ? voltyArr[t - 10] : 0;                  // nz(volty[10])
      vsum += div * (volty - old);
      avolty += (2 / (Math.max(4 * len, 30) + 1)) * (vsum - avolty);
      let dVolty = avolty > 0 ? volty / avolty : 0;
      dVolty = Math.max(1, Math.min(Math.pow(len1, 1 / pow1), dVolty));
      const pow2 = Math.pow(dVolty, pow1);
      const kv = Math.pow(bet, Math.sqrt(pow2));
      bsmax = del1 > 0 ? v : v - kv * del1;
      bsmin = del2 < 0 ? v : v - kv * del2;
      const alpha = Math.pow(beta, pow2);
      ma1 = (1 - alpha) * v + alpha * ma1;
      det0 = (v - ma1) * (1 - beta) + beta * det0;
      const ma2 = ma1 + phaseRatio * det0;
      e2 = (ma2 - jma) * Math.pow(1 - alpha, 2) + Math.pow(alpha, 2) * e2;
      jma = e2 + jma;
      out[t] = jma; voltyArr[t] = volty;
    }
    return out;
  }

  function jcfbAux(src, depth) {
    const n = src.length, out = new Float64Array(n);
    const s = new Float64Array(n), d = new Float64Array(n);
    const p0 = new Float64Array(n), p1 = new Float64Array(n), ps = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      s[i] = Number.isNaN(src[i]) ? 0 : src[i];                    // nz(src)
      d[i] = Math.abs(s[i] - (i ? s[i - 1] : 0));                  // |nz(src[k])-nz(src[k+1])|
      p0[i] = d[i] + (i ? p0[i - 1] : 0);
      p1[i] = i * d[i] + (i ? p1[i - 1] : 0);
      ps[i] = s[i] + (i ? ps[i - 1] : 0);
    }
    for (let t = 0; t < n; t++) {
      const lo = Math.max(0, t - depth + 1), hi = t;
      const sum = p0[hi] - (lo ? p0[lo - 1] : 0);
      const sumI = p1[hi] - (lo ? p1[lo - 1] : 0);
      const jrc05 = (depth + t) * sum - sumI;
      const l2 = Math.max(0, t - depth), h2 = t - 1;
      const jrc06 = h2 >= l2 ? ps[h2] - (l2 ? ps[l2 - 1] : 0) : 0;
      const jrc08 = Math.abs(depth * s[t] - jrc06);
      out[t] = jrc05 === 0 ? 0 : jrc08 / jrc05;
    }
    return out;
  }

  function jcfb(src, len, smth) {
    const n = src.length;
    len = Math.max(1, Math.min(10, Math.round(num(len) || 10)));
    smth = Math.max(1, Math.round(num(smth) || 8));
    // profondeurs CFB : [2,3,4,6,8,12,…,512,768,1024,1536]
    const depths = [];
    for (let i = 0; i < len; i++) { depths.push(Math.pow(2, i)); depths.push(Math.pow(2, i)); }
    const sizes = [];
    let cum = 2;
    for (const a of depths) { sizes.push(cum); cum += a; }
    const cnt = sizes.length;
    const baux = sizes.map(dp => jcfbAux(src, dp));
    const arrE = new Float64Array(cnt), arrX = new Float64Array(cnt);
    const out = new Float64Array(n);
    for (let t = 0; t < n; t++) {
      if (t <= smth) {
        for (let k = 0; k < cnt; k++) {
          let acc = 0;
          for (let j = 0; j < t; j++) acc += baux[k][t - j];
          arrE[k] = t ? acc / t : 0;
        }
      } else {
        for (let k = 0; k < cnt; k++) arrE[k] += (baux[k][t] - baux[k][t - smth]) / smth;
      }
      if (t > 5) {
        let a = 1, b = 1, sq = 0, sqw = 0;
        for (let k = 0; k < cnt; k++) {
          const e = Number.isNaN(arrE[k]) ? 0 : arrE[k];
          const x = (k % 2 === 0) ? b * e : a * e;
          if (k % 2 === 0) b *= (1 - x); else a *= (1 - x);
          arrX[k] = x;
          sq += x * x; sqw += x * x * sizes[k];
        }
        out[t] = sq === 0 ? 0 : sqw / sq;
      }
    }
    return out;
  }

  function mathSum(src, L) {
    const n = src.length, out = new Float64Array(n); out.fill(N);
    let sum = 0, cnt = 0;
    for (let t = 0; t < n; t++) {
      const v = num(src[t]);
      if (!Number.isNaN(v)) { sum += v; cnt++; }
      if (t >= L) { const o = num(src[t - L]); if (!Number.isNaN(o)) { sum -= o; cnt--; } }
      if (t >= L - 1 && cnt > 0) out[t] = sum;
    }
    return out;
  }
  /** math.sum dont la longueur varie barre par barre (ex. MOGALEF _rngcalc). */
  function mathSumVar(src, lens) {
    const n = src.length, out = new Float64Array(n); out.fill(N);
    const q = [];
    let sum = 0;
    for (let t = 0; t < n; t++) {
      const v = num(src[t]);
      q.push(v);
      if (!Number.isNaN(v)) sum += v;
      const L = Math.max(1, Math.round(num(lens[t]) || 1));
      while (q.length > L) {
        const o = q.shift();
        if (!Number.isNaN(o)) sum -= o;
      }
      if (q.length >= L) out[t] = sum;
    }
    return out;
  }

  // ── 4. Portée et évaluation de l'AST ─────────────────────────
  class Scope {
    constructor(parent) { this.parent = parent; this.vars = new Map(); this.writes = new Set(); }
    get(name) {
      if (this.vars.has(name)) return this.vars.get(name);
      return this.parent ? this.parent.get(name) : undefined;
    }
    set(name, value) { this.vars.set(name, value); this.writes.add(name); }
  }

  const BUILTIN_PATHS = {
    "ta.sma": a => taSma(numSeries(a[0], a.ctx), Math.max(1, Math.round(num(a[1]) || 1))),
    "ta.ema": a => taEma(numSeries(a[0], a.ctx), Math.max(1, Math.round(num(a[1]) || 1)), false),
    "ta.rma": a => taRma(numSeries(a[0], a.ctx), Math.max(1, Math.round(num(a[1]) || 1))),
    "ta.wma": a => taWma(numSeries(a[0], a.ctx), Math.max(1, Math.round(num(a[1]) || 1))),
    "ta.vwma": a => taVwma(numSeries(a[0], a.ctx), Math.max(1, Math.round(num(a[1]) || 1)), a.ctx),
    "ta.stdev": a => taStdev(numSeries(a[0], a.ctx), Math.max(1, Math.round(num(a[1]) || 1))),
    "ta.variance": a => map1(taStdev(numSeries(a[0], a.ctx), Math.max(1, Math.round(num(a[1]) || 1))), v => v * v),
    "ta.highest": a => taExt(numSeries(a.length > 1 || a[1] !== undefined ? a[0] : a.ctx.high, a.ctx),
      Math.max(1, Math.round(num(a.length > 1 ? a[1] : a[0]) || 1)), 1),
    "ta.lowest": a => taExt(numSeries(a.length > 1 || a[1] !== undefined ? a[0] : a.ctx.low, a.ctx),
      Math.max(1, Math.round(num(a.length > 1 ? a[1] : a[0]) || 1)), -1),
    "highest": a => taExt(a.ctx.high, Math.max(1, Math.round(num(a[0]) || 1)), 1),
    "lowest": a => taExt(a.ctx.low, Math.max(1, Math.round(num(a[0]) || 1)), -1),
    "ta.change": a => taChange(numSeries(a[0], a.ctx), Math.max(1, Math.round(num(a[1]) || 1))),
    "ta.cum": a => taCum(numSeries(a[0], a.ctx)),
    "ta.rsi": a => taRsi(numSeries(a[0], a.ctx), Math.max(1, Math.round(num(a[1]) || 1))),
    "ta.atr": a => taAtr(a.ctx, Math.max(1, Math.round(num(a[0]) || 14))),
    "ta.stoch": a => taStoch(a.ctx, numSeries(a[0], a.ctx), Math.max(1, Math.round(num(a[3] || a[1]) || 14))),
    "ta.sar": a => taSar(a.ctx, a[0], a[1], a[2]),
    "ta.linreg": a => taLinreg(numSeries(a[0], a.ctx), Math.max(1, Math.round(num(a[1]) || 1))),
    "ta.pivothigh": a => taPivot(numSeries(a[0], a.ctx), Math.round(num(a[1]) || 2), Math.round(num(a[2]) || 2), true),
    "ta.pivotlow": a => taPivot(numSeries(a[0], a.ctx), Math.round(num(a[1]) || 2), Math.round(num(a[2]) || 2), false),
    "ta.barssince": a => taBarssince(numSeries(a[0], a.ctx)),
    "ta.valuewhen": a => taValuewhen(numSeries(a[0], a.ctx), a[1], a[2]),
    "ta.crossover": a => map2(numSeries(a[0], a.ctx), numSeries(a[1], a.ctx),
      (x, y, t) => (t > 0 && x > y && at(a[0], t - 1) <= at(a[1], t - 1)) ? 1 : 0),
    "ta.crossunder": a => map2(numSeries(a[0], a.ctx), numSeries(a[1], a.ctx),
      (x, y, t) => (t > 0 && x < y && at(a[0], t - 1) >= at(a[1], t - 1)) ? 1 : 0),
    "math.abs": a => map1(numSeries(a[0], a.ctx), Math.abs),
    "math.sqrt": a => map1(numSeries(a[0], a.ctx), Math.sqrt),
    "math.exp": a => map1(numSeries(a[0], a.ctx), Math.exp),
    "math.log": a => map1(numSeries(a[0], a.ctx), Math.log),
    "math.round": a => map1(numSeries(a[0], a.ctx), Math.round),
    "math.floor": a => map1(numSeries(a[0], a.ctx), Math.floor),
    "math.ceil": a => map1(numSeries(a[0], a.ctx), Math.ceil),
    "math.sign": a => map1(numSeries(a[0], a.ctx), Math.sign),
    "math.max": a => map2(numSeries(a[0], a.ctx), numSeries(a[1], a.ctx), (x, y) => Math.max(x, y)),
    "math.min": a => map2(numSeries(a[0], a.ctx), numSeries(a[1], a.ctx), (x, y) => Math.min(x, y)),
    "math.pow": a => map2(numSeries(a[0], a.ctx), numSeries(a[1], a.ctx), Math.pow),
    "math.sum": a => isSeq(a[1])
      ? mathSumVar(numSeries(a[0], a.ctx), a[1])
      : mathSum(numSeries(a[0], a.ctx), Math.max(1, Math.round(num(a[1]) || 1))),
    "loxxjuriktools.jurik_filt": a => jurikFilt(numSeries(a[0], a.ctx),
      Math.round(num(a[1]) || 10), a[2]),
    "loxxjuriktools.jcfb": a => jcfb(numSeries(a[0], a.ctx),
      Math.round(num(a[1]) || 10), Math.round(num(a[2]) || 8)),
    "loxxjuriktools.jcfbaux": a => jcfbAux(numSeries(a[0], a.ctx),
      Math.round(num(a[1]) || 10)),
    "avg": a => map2(numSeries(a[0], a.ctx), numSeries(a[1], a.ctx), (x, y) => (x + y) / 2),
    "na": a => map1(a[0], v => (typeof v === "number" && Number.isNaN(v)) ? 1 : 0),
    "nz": a => map2(a[0], a[1] === undefined ? 0 : a[1],
      (v, d) => (typeof v === "number" && Number.isNaN(v)) ? d : v),
    "color.new": a => map1(a[0], c => colorNew(c, a[1])),
    "color.rgb": a => rgba(num(a[0]), num(a[1]), num(a[2]), a[3] === undefined ? 1 : num(a[3]) / 255),
    "color.rgba": a => rgba(num(a[0]), num(a[1]), num(a[2]), a[3] === undefined ? 1 : num(a[3])),
    // Interpolation réelle : value entre bottom_value et top_value,
    // bottom_color → top_color (alpha compris). Retourne une SÉRIE de couleurs.
    "color.from_gradient": a => {
      const v = numSeries(a[0], a.ctx), lo = num(a[1]), hi = num(a[2]);
      const c0 = rgbOf(a[3]), c1 = rgbOf(a[4]);
      return map1(v, (_, t) => {
        const x = at(v, t);
        const r = hi === lo ? 0 : Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
        return rgba(c0[0] + r * (c1[0] - c0[0]), c0[1] + r * (c1[1] - c0[1]),
          c0[2] + r * (c1[2] - c0[2]), c0[3] + r * (c1[3] - c0[3]));
      });
    },
    "timestamp": a => Date.parse(String(a[0])) || 0,
    "str.tostring": a => map1(a[0], v => String(v)),
    "abs": a => map1(numSeries(a[0], a.ctx), Math.abs)
  };

  // Alias Pine v3/v4 (sma(), cross(), highest()… sans préfixe ta.)
  ["sma", "ema", "rma", "wma", "vwma", "stdev", "change", "cum", "rsi",
    "atr", "stoch", "sar", "linreg", "pivothigh", "pivotlow", "barssince",
    "valuewhen", "crossover", "crossunder"].forEach(k => {
    BUILTIN_PATHS[k] = BUILTIN_PATHS["ta." + k];
  });
  BUILTIN_PATHS["cross"] = BUILTIN_PATHS["ta.crossover"];

  function evalExpr(node, scope, ctx) {
    if (!node) return N;
    switch (node.type) {
      case "num": return node.v;
      case "str": return node.v;
      case "hex": return node.v;
      case "bool": return node.v;
      case "na": return N;
      case "array": return node.items.map(x => evalExpr(x, scope, ctx));
      case "ident": {
        const v = scope.get(node.name);
        if (v !== undefined) return v;
        if (Object.prototype.hasOwnProperty.call(ctx.globals, node.name)) return ctx.globals[node.name];
        if (NAMED[node.name]) return NAMED[node.name];       // couleur nommée (lime, red…)
        if (node.name === "na") return N;
        ctx.warn("symbole inconnu « " + node.name + " »");
        return S(N, ctx);
      }
      case "member": {
        const key = node.path.join(".");
        const v = scope.get(key);
        if (v !== undefined) return v;
        if (Object.prototype.hasOwnProperty.call(ctx.globals, key)) return ctx.globals[key];
        if (key === "chart.fg_color") return "#d6d6d6";
        if (/^plot\.style/.test(key) || /^(display|shape|location|format|timeframe|barstate|syminfo|scale|size)\./.test(key))
          return key.split(".").pop();
        if (NAMED[key.split(".").pop()]) return NAMED[key.split(".").pop()];
        ctx.warn("membre inconnu « " + key + " »");
        return key;
      }
      case "bin": {
        const a = evalExpr(node.a, scope, ctx), b = evalExpr(node.b, scope, ctx);
        switch (node.op) {
          case "+": return map2(a, b, (x, y) => num(x) + num(y));
          case "-": return map2(a, b, (x, y) => num(x) - num(y));
          case "*": return map2(a, b, (x, y) => num(x) * num(y));
          case "/": return map2(a, b, (x, y) => num(y) === 0 ? N : num(x) / num(y));
          case "%": return map2(a, b, (x, y) => num(x) % num(y));
          case "<": return map2(a, b, (x, y) => num(x) < num(y) ? 1 : 0);
          case ">": return map2(a, b, (x, y) => num(x) > num(y) ? 1 : 0);
          case "<=": return map2(a, b, (x, y) => num(x) <= num(y) ? 1 : 0);
          case ">=": return map2(a, b, (x, y) => num(x) >= num(y) ? 1 : 0);
          case "==": return map2(a, b, (x, y) => (x === y || (typeof x === "number" && typeof y === "number" && Number.isNaN(x) && Number.isNaN(y))) ? 1 : 0);
          case "!=": return map2(a, b, (x, y) => (x !== y && !(Number.isNaN(x) && Number.isNaN(y))) ? 1 : 0);
          case "and": return map2(a, b, (x, y) => (boolish(x) && boolish(y)) ? 1 : 0);
          case "or": return map2(a, b, (x, y) => (boolish(x) || boolish(y)) ? 1 : 0);
          default: return N;
        }
      }
      case "un": {
        const a = evalExpr(node.a, scope, ctx);
        return map1(a, x => node.op === "-" ? -num(x) : (boolish(x) ? 0 : 1));
      }
      case "tern": {
        const c = evalExpr(node.c, scope, ctx);
        const a = evalExpr(node.a, scope, ctx), b = evalExpr(node.b, scope, ctx);
        return select(c, a, b);
      }
      case "index": {
        const base = evalExpr(node.base, scope, ctx);
        const off = Math.round(num(evalExpr(node.offset, scope, ctx)) || 0);
        return shift(base, off);
      }
      case "switch": {
        const test = evalExpr(node.expr, scope, ctx);
        for (const c of node.cases) {
          if (c.test === null) return evalExpr(c.body, scope, ctx);
          const t = evalExpr(c.test, scope, ctx);
          const n = seqLen([test, t]);
          if (n === 0) { if (test === t) return evalExpr(c.body, scope, ctx); }
          else {
            for (let i = 0; i < n; i++) {
              if (at(test, i) === at(t, i)) return evalExpr(c.body, scope, ctx);
            }
          }
        }
        return N;
      }
      case "call": return evalCall(node, scope, ctx);
      default:
        ctx.warn("nœud AST non géré : " + node.type);
        return N;
    }
  }

  function evalCall(node, scope, ctx) {
    const path = node.path.join(".");
    const args = node.pos.map(a => evalExpr(a, scope, ctx));
    const named = {};
    for (const k in node.named) named[k] = evalExpr(node.named[k], scope, ctx);
    args.ctx = ctx;
    args.named = named;

    // inputs : la valeur par défaut est le 1er argument (ou defval)
    if (isInputPath(path))
      return inputValue(node, args.length ? args[0] : (named.defval !== undefined ? named.defval : N), ctx);
    // fonctions de tracé : effet de bord = enregistrement d'une figure
    if (path === "plot" || path === "plotshape" || path === "plotchar" || path === "hline") {
      if (node.plotKey && ctx.plotValues && Object.prototype.hasOwnProperty.call(ctx.plotValues, node.plotKey))
        args[0] = ctx.plotValues[node.plotKey];
      const p = recordPlot(node, path, args, named, ctx);
      // La valeur de retour porte la clé du plot : `p1 = plot(...)` puis
      // `fill(p1, p2, …)` peuvent ainsi être reliés (Pine renvoie un id).
      return { plotKey: p ? p.key : null };
    }
    if (path === "fill") {
      const a = args[0], b = args[1];
      if (a && a.plotKey && b && b.plotKey) {
        let c = named.color !== undefined ? named.color : args[2];
        const dynamic = Array.isArray(c) && c.some(x => typeof x === "string");
        const gradient = named.top_color !== undefined || named.bottom_color !== undefined;
        // `color = na` (ex. showfill = false) : aucun remplissage.
        if (!dynamic && !gradient && typeof c !== "string" && Number.isNaN(num(c))) return 0;
        if (!dynamic && typeof c !== "string") c = "#eae2c4";
        ctx.fills.push({
          aKey: a.plotKey, bKey: b.plotKey,
          color: dynamic ? (c.find(x => typeof x === "string") || "#eae2c4") : c,
          colors: dynamic ? c.slice() : null,
          colorKey: dynamic ? a.plotKey + "_fillcolor" : null,
          gradient: gradient,
          topValue: gradient ? num(args[2]) : undefined,
          bottomValue: gradient ? num(args[3]) : undefined,
          topColor: named.top_color, bottomColor: named.bottom_color,
          title: named.title === undefined ? "" : String(named.title)
        });
      }
      return 0;
    }
    // barcolor() : on conserve la série de couleurs par barre (MOGALEF).
    // Le rendu est fait par le hook draw() du loader (KLineChart n'a pas de
    // couleur de bougie par barre).
    if (path === "barcolor") {
      const c = named.color !== undefined ? named.color : args[0];
      if (Array.isArray(c) && c.some(x => typeof x === "string")) ctx.barColors = c.slice();
      else if (typeof c === "string") ctx.barColors = new Array(ctx.n).fill(c);
      else ctx.barColors = null;   // na → aucune coloration
      return 0;
    }
    if (path === "alertcondition" ||
        path === "bgcolor" || path === "plotarrow" || path === "label.new" ||
        path === "line.new" || path === "box.new" || path === "table.new" ||
        path === "table.cell" || path === "array.new") return 0;
    if (BUILTIN_PATHS[path]) return BUILTIN_PATHS[path](args);
    if (ctx.functions[path]) return callUser(ctx.functions[path], args, ctx);
    ctx.warn("fonction non prise en charge : " + path);
    return S(N, ctx);
  }

  function callUser(fn, args, ctx) {
    if (++ctx.depth > 64) { ctx.depth--; ctx.warn("récursion trop profonde : " + fn.name); return S(N, ctx); }
    const scope = new Scope(ctx.global);
    fn.params.forEach((p, i) => scope.set(p, args[i] === undefined ? N : args[i]));
    const r = execBlock(fn.body, scope, ctx);
    ctx.depth--;
    return r === undefined ? S(N, ctx) : r;
  }

  function recordPlot(node, kind, args, named, ctx) {
    const display = named.display === undefined ? "all" : named.display;
    // display.none : la série reste calculée (utile pour un fill) mais elle
    // ne deviendra pas une figure Visible dans la légende.
    const hidden = typeof display === "string" && display === "none";
    const isShape = kind === "plotshape" || kind === "plotchar";
    let raw = hlineKind(kind) ? S(args[0], ctx) : numOrSeries(args[0], ctx);
    // plotshape booléen avec location.belowbar/abovebar : positionner le
    // marqueur sous/baudessus de la bougie plutôt qu'à la valeur 0/1.
    const loc = String(named.location === undefined ? "" : named.location);
    if (isShape && (loc === "belowbar" || loc === "abovebar")) {
      const n = seqLen([raw]) || ctx.n;
      const base = loc === "belowbar" ? ctx.low : ctx.high;
      const sign = loc === "belowbar" ? -1 : 1;
      // Écart du marqueur : 1 % au-dessus, 2 % en dessous — les triangles
      // de survente pointent vers le haut et leur pointe restait collée au
      // bas de la bougie.
      const gap = sign < 0 ? 0.02 : 0.01;
      const out = new Float64Array(n); out.fill(N);
      for (let t = 0; t < n; t++) {
        const v = at(raw, t);
        if (boolish(v)) out[t] = base[Math.min(t, ctx.n - 1)] * (1 + sign * gap);
      }
      raw = out;
    }
    const title = (named.title !== undefined ? named.title : (args[1] !== undefined ? args[1] : "")) || "";
    let color = named.color !== undefined ? named.color : (args[2] !== undefined ? args[2] : "#2962ff");
    // Une couleur dynamique (ternaire sur des couleurs, color.new d'une série,
    // color.from_gradient) est une série : on garde TOUTES les couleurs, et on
    // ne conserve qu'une couleur « representative » pour la légende.
    let colors = null;
    if (Array.isArray(color) && color.some(x => typeof x === "string")) {
      colors = color.slice();
      color = color.find(x => typeof x === "string") || "#2962ff";
    }
    if (!isSeq(color) && typeof color !== "string") color = "#2962ff";
    let type = "line";
    const style = String(named.style === undefined ? "" : named.style);
    if (isShape || style.indexOf("cross") >= 0 ||
        style.indexOf("shape") >= 0 || style.indexOf("label") >= 0) type = "circle";
    else if (style.indexOf("column") >= 0 || style.indexOf("histogram") >= 0) type = "bar";
    const off = hlineKind(kind) ? 0 : (named.offset === undefined ? 0 : named.offset);
    const lw = named.linewidth === undefined ? 1 : num(named.linewidth);
    const key = "f" + ctx.plots.length;
    node.plotKey = key;   // pour la surcharge de valeur (hline) depuis l'UI
    const plot = {
      key,
      title: String(title).replace(/^["']|["']$/g, ""),
      color, type, linewidth: Number.isFinite(lw) ? lw : 1,
      values: offsetSeries(raw, off),
      colors: colors,
      colorKey: colors ? key + "_color" : null,
      baseValue: type === "bar" ? 0 : undefined,
      isShape,
      shape: isShape ? String(named.style === undefined ? "" : named.style) : "",
      markerSize: isShape ? String(named.size === undefined ? "small" : named.size) : "",
      hlineValue: hlineKind(kind) ? scalarize(raw, 0) : undefined,
      hidden
    };
    ctx.plots.push(plot);
    if (node) ctx.plotByNode.set(node, plot);
    return plot;
  }
  function hlineKind(k) { return k === "hline"; }
  function numOrSeries(v, ctx) { return isSeq(v) ? v : S(v, ctx); }

  function execBlock(stmts, scope, ctx) {
    let last;
    for (const s of stmts) last = execStmt(s, scope, ctx);
    return last;
  }

  function execStmt(node, scope, ctx) {
    switch (node.type) {
      case "assign":
      case "varDecl": {
        const rhs = evalExpr(node.type === "varDecl" ? node.init : node.expr, scope, ctx);
        let value = rhs;
        if (node.op && node.op !== "=" && node.op !== ":=") {
          const old = scope.get(node.name);
          const f = {
            "+=": (x, y) => num(x) + num(y), "-=": (x, y) => num(x) - num(y),
            "*=": (x, y) => num(x) * num(y), "/=": (x, y) => num(x) / num(y)
          }[node.op];
          value = map2(old === undefined ? 0 : old, rhs, f);
        }
        // Une variable `var` est une série : même quand son initialisation
        // est un scalaire, on la stocke sous forme de Float64Array pour que
        // les affects `:=` séquentielles et les références x[n] fonctionnent.
        if (node.type === "varDecl") {
          ctx.varNames.add(node.name);
          if (!isSeq(value)) value = S(value, ctx);
        }
        scope.set(node.name, value);
        return value;
      }
      case "if": {
        const cond = evalExpr(node.cond, scope, ctx);
        if (containsReassign(node.then) || containsReassign(node.els)) {
          // Machine à états Pine (`var` + `:=` + x[n]) : le blend
          // vectorisé serait faux (l'historique de la variable doit être
          // mis à jour barre par barre). Exécution séquentielle dédiée.
          const discover = new Scope(scope);
          ctx.discovery++;
          execBlock(node.then, discover, ctx);                  // plots éventuels
          if (node.els) execBlock(node.els, new Scope(scope), ctx);
          ctx.discovery--;
          for (let t = 0; t < ctx.n; t++) {
            const barScope = new Scope(scope);
            if (truthy(cond, t)) execAtBlock(node.then, barScope, t, ctx);
            else if (node.els) execAtBlock(node.els, barScope, t, ctx);
            // Une variable `var` conserve sa valeur d'une barre sur l'autre :
            // sans réaffectation, on propage la valeur précédente.
            ctx.varNames.forEach(name => {
              const s = lookup(name, scope, ctx);
              if (isSeq(s) && t > 0 && Number.isNaN(s[t])) s[t] = s[t - 1];
            });
          }
          return N;
        }
        const thenScope = new Scope(scope);
        execBlock(node.then, thenScope, ctx);
        merge(thenScope, scope, cond);
        if (node.els) {
          const elseScope = new Scope(scope);
          execBlock(node.els, elseScope, ctx);
          merge(elseScope, scope, map1(cond, x => boolish(x) ? 0 : 1));
        }
        return N;
      }
      case "switch": return evalExpr(node, scope, ctx);
      case "funcDef": ctx.functions[node.name] = node; return N;
      case "decl": ctx.decl = node.decl || null; return N;
      case "import": ctx.imports.push(node.path); return N;
      case "bare": return evalExpr(node.expr, scope, ctx);
      default: return N;
    }
  }

  function merge(from, to, cond) {
    for (const name of from.writes) to.set(name, blend(to.get(name), from.vars.get(name), cond));
  }

  // ── 4b. Exécution séquentielle des machines à états ──────────
  // Certains scripts (MOGALEF…) utilisent `var x = …` puis `x := …`
  // dans un if, et relisent `x[1]`. Le résultat dépend donc de l'ordre
  // des barres : on rejoue le bloc une barre à la fois, en écrivant
  // directement dans la série de l'variable d'état.
  function containsReassign(stmts) {
    if (!stmts) return false;
    for (const s of stmts) {
      if (s.type === "assign" && s.op === ":=") return true;
      if (s.type === "if" && (containsReassign(s.then) || containsReassign(s.els))) return true;
    }
    return false;
  }

  function lookup(name, scope, ctx) {
    const v = scope.get(name);
    if (v !== undefined) return v;
    if (Object.prototype.hasOwnProperty.call(ctx.globals, name)) return ctx.globals[name];
    if (NAMED[name]) return NAMED[name];
    return S(N, ctx);
  }

  function scalarize(v, t) { return isSeq(v) ? at(v, t) : v; }

  function setAt(name, value, scope, t, ctx) {
    // Le passage « discovery » ne doit pas écrire les variables d'état :
    // il ne sert qu'à enregistrer les figures et déclarer les noms.
    if (ctx && ctx.discovery > 0 && ctx.varNames.has(name)) return;
    let s = scope;
    while (s) {
      if (s.vars.has(name)) {
        const cur = s.vars.get(name);
        if (isSeq(cur)) cur[t] = num(value);
        else s.set(name, value);
        s.writes.add(name);
        return;
      }
      s = s.parent;
    }
    scope.set(name, value);
  }

  function rawAt(node, scope, t, ctx) {
    if (node.type === "ident") return lookup(node.name, scope, ctx);
    if (node.type === "index") {
      const base = rawAt(node.base, scope, t, ctx);
      const off = Math.round(num(evalAt(node.offset, scope, t, ctx)) || 0);
      return isSeq(base) ? (t - off >= 0 ? at(base, t - off) : N) : base;
    }
    return scalarize(evalAt(node, scope, t, ctx), t);
  }

  function evalAt(node, scope, t, ctx) {
    if (!node) return N;
    switch (node.type) {
      case "num": case "str": case "hex": case "bool": return node.v;
      case "na": return N;
      case "array": return node.items.map(x => evalAt(x, scope, t, ctx));
      case "ident": return scalarize(lookup(node.name, scope, ctx), t);
      case "member": return scalarize(evalExpr(node, scope, ctx), t);
      case "bin": {
        const a = evalAt(node.a, scope, t, ctx), b = evalAt(node.b, scope, t, ctx);
        switch (node.op) {
          case "+": return num(a) + num(b);
          case "-": return num(a) - num(b);
          case "*": return num(a) * num(b);
          case "/": return num(b) === 0 ? N : num(a) / num(b);
          case "%": return num(a) % num(b);
          case "<": return num(a) < num(b) ? 1 : 0;
          case ">": return num(a) > num(b) ? 1 : 0;
          case "<=": return num(a) <= num(b) ? 1 : 0;
          case ">=": return num(a) >= num(b) ? 1 : 0;
          case "==": return a === b ? 1 : 0;
          case "!=": return a !== b ? 1 : 0;
          case "and": return boolish(a) && boolish(b) ? 1 : 0;
          case "or": return boolish(a) || boolish(b) ? 1 : 0;
          default: return N;
        }
      }
      case "un": {
        const a = evalAt(node.a, scope, t, ctx);
        return node.op === "-" ? -num(a) : (boolish(a) ? 0 : 1);
      }
      case "tern": return boolish(evalAt(node.c, scope, t, ctx))
        ? evalAt(node.a, scope, t, ctx) : evalAt(node.b, scope, t, ctx);
      case "index": {
        const base = rawAt(node.base, scope, t, ctx);
        const off = Math.round(num(evalAt(node.offset, scope, t, ctx)) || 0);
        return isSeq(base) ? (t - off >= 0 ? at(base, t - off) : N) : base;
      }
      case "switch": {
        const test = evalAt(node.expr, scope, t, ctx);
        for (const c of node.cases) {
          if (c.test === null) return evalAt(c.body, scope, t, ctx);
          if (evalAt(c.test, scope, t, ctx) === test) return evalAt(c.body, scope, t, ctx);
        }
        return N;
      }
      case "call": {
        const path = node.path.join(".");
        const args = node.pos.map(a => evalAt(a, scope, t, ctx));
        const named = {};
        for (const k in node.named) named[k] = evalAt(node.named[k], scope, t, ctx);
        args.ctx = ctx; args.named = named;
        if (isInputPath(path))
          return inputValue(node, args.length ? args[0] : (named.defval !== undefined ? named.defval : N), ctx);
        if (path === "plot" || path === "plotshape" || path === "plotchar" || path === "hline") {
          if (node.plotKey && ctx.plotValues && Object.prototype.hasOwnProperty.call(ctx.plotValues, node.plotKey))
            args[0] = ctx.plotValues[node.plotKey];
          const p = ctx.plotByNode.get(node);
          if (p && isSeq(p.values)) p.values[t] = num(args[0]);
          if (p && p.colors) {
            const c = named.color !== undefined ? named.color : args[2];
            if (typeof c === "string") p.colors[t] = c;
          }
          return N;
        }
        if (BUILTIN_PATHS[path]) return scalarize(BUILTIN_PATHS[path](args), t);
        if (ctx.functions[path]) return scalarize(callUser(ctx.functions[path], args, ctx), t);
        return N;
      }
      default: return N;
    }
  }

  function execAtStmt(node, scope, t, ctx) {
    switch (node.type) {
      case "assign":
      case "varDecl": {
        let value = evalAt(node.type === "varDecl" ? node.init : node.expr, scope, t, ctx);
        if (node.op && node.op !== "=" && node.op !== ":=") {
          const old = lookup(node.name, scope, ctx);
          const f = {
            "+=": (x, y) => num(x) + num(y), "-=": (x, y) => num(x) - num(y),
            "*=": (x, y) => num(x) * num(y), "/=": (x, y) => num(x) / num(y)
          }[node.op];
          value = f(scalarize(old, t), value);
        }
        setAt(node.name, value, scope, t, ctx);
        return value;
      }
      case "if": {
        const c = evalAt(node.cond, scope, t, ctx);
        if (boolish(c)) execAtBlock(node.then, new Scope(scope), t, ctx);
        else if (node.els) execAtBlock(node.els, new Scope(scope), t, ctx);
        return N;
      }
      case "switch": return evalAt(node, scope, t, ctx);
      case "bare": return evalAt(node.expr, scope, t, ctx);
      default: return N;
    }
  }

  function execAtBlock(stmts, scope, t, ctx) {
    let last;
    for (const s of stmts) last = execAtStmt(s, scope, t, ctx);
    return last;
  }

  // ── 5. Exécution publique ────────────────────────────────────
  function fakeBars(n) {
    // Date de départ >= 2020 : les scripts à filtre temporel (MOGALEF)
    // doivent produire des signaux lors de la phase de découverte.
    const t0 = Date.UTC(2020, 0, 2);
    const a = [];
    for (let t = 0; t < n; t++) a.push({
      timestamp: t0 + t * 86400000,
      open: 100 + Math.sin(t / 11) * 3, high: 102 + Math.sin(t / 11) * 3,
      low: 98 + Math.sin(t / 11) * 3, close: 101 + Math.cos(t / 13) * 3,
      volume: 1000 + t
    });
    return a;
  }

  // ── inputs Pine (paramètres modifiables depuis l'UI) ──────────
  const INPUT_SOURCES = ["open", "high", "low", "close", "hl2", "hlc3", "ohlc4", "hlcc4"];
  const isInputPath = p => p === "input" || p.indexOf("input.") === 0;

  function lit(node) {
    if (!node) return undefined;
    if (node.type === "num" || node.type === "str" || node.type === "bool") return node.v;
    if (node.type === "ident") return node.name;
    if (node.type === "member" && Array.isArray(node.path)) return node.path.join(".");
    if (node.type === "array" && Array.isArray(node.items))
      return node.items.map(lit).filter(v => v !== undefined);
    return undefined;
  }
  function numLit(v) {
    const x = Number(v);
    return Number.isFinite(x) ? x : undefined;
  }

  /** Parcourt l'AST, annote chaque appel input() avec le nom de sa variable
      et renvoie la description des paramètres (pour le menu de l'UI). */
  function scanInputs(program) {
    const out = [], seen = new Set();
    const walk = node => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) { node.forEach(walk); return; }
      const rhs = node.type === "varDecl" ? node.init : (node.type === "assign" ? node.expr : null);
      if (rhs && rhs.type === "call" && isInputPath(rhs.path.join("."))) {
        rhs.inputId = node.name;
        if (!seen.has(node.name)) { seen.add(node.name); out.push(inputMeta(node.name, rhs)); }
        return;
      }
      for (const k in node) if (k !== "inputId") walk(node[k]);
    };
    walk(program);
    return out;
  }

  function inputMeta(id, call) {
    const path = call.path.join(".");
    let kind = path === "input" ? "auto" : path.slice(6);
    const d0 = lit(call.pos[0]), dv = lit(call.named.defval);
    let defval = d0 !== undefined ? d0 : dv;
    let type = kind;
    if (type === "auto")
      type = typeof defval === "boolean" ? "bool"
        : typeof defval === "string" ? (INPUT_SOURCES.indexOf(defval) >= 0 ? "source" : "string")
          : "number";
    if (kind === "source") type = "source";
    if (kind === "int" || kind === "float") type = "number";
    if (kind === "color" || kind === "timeframe" || kind === "symbol") type = "string";
    const title = lit(call.named.title) || (typeof lit(call.pos[1]) === "string" ? lit(call.pos[1]) : id);
    const opts = lit(call.named.options), display = lit(call.named.display);
    const options = Array.isArray(opts) ? opts.map(String)
      : (type === "source" ? INPUT_SOURCES.slice() : null);
    return {
      id, title: String(title), type,
      defval: defval === undefined ? (type === "bool" ? false : type === "number" ? 0 : "close") : defval,
      minval: numLit(lit(call.named.minval)), maxval: numLit(lit(call.named.maxval)),
      step: numLit(lit(call.named.step)), options,
      group: String(lit(call.named.group) || ""),
      hidden: !!display && String(display).indexOf("none") >= 0
    };
  }

  function inputValue(node, fallback, ctx) {
    if (!node.inputId || !ctx.inputs || !Object.prototype.hasOwnProperty.call(ctx.inputs, node.inputId))
      return fallback;
    const v = ctx.inputs[node.inputId];
    // input.source : la valeur sauvegardée est le NOM ("close", "hl2"…), mais
    // le script attend la série — on la résout depuis ctx.globals.
    if (isSeq(fallback)) {
      const s = typeof v === "string" && ctx.globals ? ctx.globals[v] : v;
      return isSeq(s) ? s : fallback;
    }
    if (typeof fallback === "boolean") return !!v;
    if (typeof fallback === "number") return num(v);
    return v;
  }

  function run(program, dataList, opts) {
    if (!program.__inputs) program.__inputs = scanInputs(program);
    const inputs = program.__inputs;
    const overrides = (opts && opts.inputs) || {};
    const bars = (dataList && dataList.length) ? dataList : fakeBars(3);
    const n = bars.length;
    const ctx = {
      n, bars, inputs: overrides, plotValues: (opts && opts.plotValues) || {},
      varNames: new Set(), discovery: 0,
      functions: Object.assign({}, program.functions || {}),
      imports: (program.imports || []).slice(), plots: [], fills: [], barColors: null,
      plotByNode: new Map(), warnings: [], depth: 0,
      // decl/import sont stockés à part dans l'AST (pas dans statements)
      decl: program.decl ? (program.decl.decl || program.decl) : null,
      warn: m => { if (ctx.warnings.length < 20) ctx.warnings.push(m); }
    };
    const col = k => Float64Array.from(bars, b => num(b[k]));
    ctx.close = col("close"); ctx.open = col("open"); ctx.high = col("high");
    ctx.low = col("low"); ctx.volume = col("volume");
    const time = Float64Array.from(bars, b => num(b.timestamp));
    const barIndex = Float64Array.from({ length: n }, (_, t) => t);
    ctx.globals = {
      close: ctx.close, open: ctx.open, high: ctx.high, low: ctx.low, volume: ctx.volume,
      time, bar_index: barIndex,
      hl2: map2(ctx.high, ctx.low, (h, l) => (h + l) / 2),
      hlc3: Float64Array.from({ length: n }, (_, t) => (ctx.high[t] + ctx.low[t] + ctx.close[t]) / 3),
      ohlc4: Float64Array.from({ length: n }, (_, t) => (ctx.open[t] + ctx.high[t] + ctx.low[t] + ctx.close[t]) / 4),
      hlcc4: Float64Array.from({ length: n }, (_, t) => (ctx.high[t] + ctx.low[t] + 2 * ctx.close[t]) / 4),
      last_bar_index: n - 1,
      "barstate.islast": Float64Array.from({ length: n }, (_, t) => t === n - 1 ? 1 : 0),
      "barstate.isfirst": Float64Array.from({ length: n }, (_, t) => t === 0 ? 1 : 0),
      "barstate.isconfirmed": Float64Array.from({ length: n }, () => 1),
      "timeframe.multiplier": 1, "timeframe.isdaily": 1, "timeframe.isminutes": 0,
      "timeframe.isintraday": 0, "timeframe.period": "1d",
      "syminfo.ticker": ""
    };
    ctx.global = new Scope(null);
    execBlock(program.statements || [], ctx.global, ctx);
    return { plots: ctx.plots, fills: ctx.fills, barColors: ctx.barColors,
      warnings: ctx.warnings, decl: ctx.decl, imports: ctx.imports, inputs };
  }

  function describe(program) {
    // 400 barres d'essai : couvre les périodes longues (SMA 200, ichimoku
    // 180) et permet d'écarter les plots désactivés par défaut (divergences,
    // bandes de lissage) qui ne produisent que des `na`.
    const res = run(program, fakeBars(400));
    const plots = res.plots.filter(p => {
      if (p.hidden) return false;
      if (p.isShape) return true;   // un signal peut n'apparaître que sur de vraies données
      for (const v of p.values) if (typeof v === "number" && Number.isFinite(v)) return true;
      return false;
    });
    const d = res.decl || {};
    const title = d.title || "";
    const short = d.shorttitle || title || "Pine";
    return {
      title, shorttitle: short,
      overlay: !!d.overlay,
      precision: d.precision === null || d.precision === undefined ? 2 : d.precision,
      plots: plots.map(p => ({
        key: p.key, title: p.title, color: p.color, type: p.type,
        linewidth: p.linewidth, baseValue: p.baseValue,
        value: Number.isFinite(p.hlineValue) ? p.hlineValue : undefined,
        colorKey: p.colorKey || null,
        isShape: !!p.isShape, shape: p.shape || "", markerSize: p.markerSize || ""
      })),
      warnings: res.warnings,
      imports: res.imports,
      inputs: res.inputs,
      fills: res.fills,
      barColors: res.barColors ? true : false
    };
  }

  window.PINEE = { run, describe, _shift: shift, _select: select };
})();
