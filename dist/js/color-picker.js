/* ════════════════════════════════════════════════════════
   TradeIt — sélecteur de couleur « maison »
   ============================================================
   Remplace <input type="color"> (dialogue natif différent selon
   le navigateur — notamment Firefox) par un popup unique, identique
   partout : carré saturation/valeur + bande de teinte + code hex
   + palette de couleurs courantes.

   API : window.TDCOLOR.open({color, anchor, title, onPick})
         window.TDCOLOR.close()

   Un choix (pastille prédéfinie, glisser, hex) applique la couleur SANS
   fermer le popup, pour permettre d'ajuster. Fermeture explicite via
   « Appliquer », « Fermer », ✕, Échap ou clic hors popup.

   Aucune dépendance (ni <input type="color">, ni eval).
   ════════════════════════════════════════════════════════ */
window.TDCOLOR = (() => {
  "use strict";

  const PRESETS = [
    "#ffffff", "#d6d6d6", "#9aa0a6", "#5f6368", "#000000", "#ffebee",
    "#f8bbd0", "#ce93d8", "#9575cd", "#7986cb", "#bbdefb", "#4dd0e1",
    "#b9f6ca", "#fff176", "#ffe0b2", "#ffcdd2", "#f48fb1", "#9c27b0",
    "#512da8", "#2962ff", "#00bcd4", "#81c784", "#fbc02d", "#ff9800",
    "#f23645", "#e91e63", "#6a1b9a", "#1a237e", "#00838f", "#089981",
    "#33691e", "#ff6f00", "#bf360c", "#5d4037", "#263238"
  ];

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function normalizeHex(v) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(v == null ? "" : v).trim());
    return m ? "#" + m[1].toLowerCase() : null;
  }
  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(r, g, b) {
    const h = n => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, "0");
    return "#" + h(r) + h(g) + h(b);
  }
  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    return [h, max ? d / max : 0, max];
  }
  function hsvToRgb(h, s, v) {
    const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
    let r = 0, g = 0, b = 0;
    if (h < 60)       { r = c; g = x; b = 0; }
    else if (h < 120) { r = x; g = c; b = 0; }
    else if (h < 180) { r = 0; g = c; b = x; }
    else if (h < 240) { r = 0; g = x; b = c; }
    else if (h < 300) { r = x; g = 0; b = c; }
    else              { r = c; g = 0; b = x; }
    return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
  }

  // ── DOM (créé une seule fois, réutilisé) ───────────────────────
  let root = null, refs = null, opts = null, hsv = [216, 1, 1], current = null, drag = null;

  function ensure() {
    if (root) return;
    root = document.createElement("div");
    root.className = "cp-pop hidden";
    root.innerHTML =
      '<div class="cp-head"><span class="cp-title"></span>' +
      '<button type="button" class="cp-close" title="Close">✕</button></div>' +
      '<div class="cp-sv"><span class="cp-sv-cur"></span></div>' +
      '<div class="cp-hue"><span class="cp-hue-cur"></span></div>' +
      '<div class="cp-row"><span class="cp-preview"></span>' +
      '<input type="text" class="cp-hex" maxlength="7" spellcheck="false" ' +
      'placeholder="#RRGGBB" title="Hex color #RRGGBB"></div>' +
      '<div class="cp-presets"></div>' +
      '<div class="cp-foot"><button type="button" class="cp-close-btn">Close</button>' +
      '<button type="button" class="cp-apply">Apply</button></div>';
    document.body.appendChild(root);

    refs = {
      title: root.querySelector(".cp-title"),
      close: root.querySelector(".cp-close"),
      sv: root.querySelector(".cp-sv"),
      svCur: root.querySelector(".cp-sv-cur"),
      hue: root.querySelector(".cp-hue"),
      hueCur: root.querySelector(".cp-hue-cur"),
      preview: root.querySelector(".cp-preview"),
      hex: root.querySelector(".cp-hex"),
      presets: root.querySelector(".cp-presets")
    };

    PRESETS.forEach(c => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cp-preset";
      b.style.backgroundColor = c;
      b.dataset.color = c;
      b.title = c;
      b.addEventListener("click", () => {
        setFromHex(c, false);   // applique et ferme
      });
      refs.presets.appendChild(b);
    });

    refs.sv.addEventListener("pointerdown", e => startDrag("sv", e));
    refs.hue.addEventListener("pointerdown", e => startDrag("hue", e));
    document.addEventListener("pointermove", e => { if (drag) moveDrag(drag, e); });
    document.addEventListener("pointerup", endDrag);
    document.addEventListener("pointercancel", endDrag);

    refs.hex.addEventListener("input", () => {
      const c = normalizeHex(refs.hex.value);
      if (c) setFromHex(c, true);   // aperçu seulement
    });
    refs.hex.addEventListener("keydown", e => {
      if (e.key === "Enter") {
        e.preventDefault();
        const c = normalizeHex(refs.hex.value);
        if (c) setFromHex(c, false);
      }
    });
    refs.hex.addEventListener("change", () => {
      const c = normalizeHex(refs.hex.value);
      if (c) setFromHex(c, false);
      else refs.hex.value = current;
    });

    refs.close.addEventListener("click", close);
    root.querySelector(".cp-close-btn").addEventListener("click", close);
    root.querySelector(".cp-apply").addEventListener("click", applyAndClose);

    // Clic hors popup (mais pas sur le bouton qui l'a ouvert) → fermeture.
    document.addEventListener("pointerdown", e => {
      if (!root || root.classList.contains("hidden")) return;
      if (root.contains(e.target)) return;
      if (opts && opts.anchor && (opts.anchor === e.target || opts.anchor.contains(e.target))) return;
      close();
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && root && !root.classList.contains("hidden")) close();
    });
    window.addEventListener("resize", () => {
      if (root && !root.classList.contains("hidden")) close();
    });
  }

  // ── interactions ───────────────────────────────────────────────
  function pos(e, el) {
    const r = el.getBoundingClientRect();
    return {
      x: clamp((e.clientX - r.left) / r.width, 0, 1),
      y: clamp((e.clientY - r.top) / r.height, 0, 1)
    };
  }
  function startDrag(kind, e) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    drag = kind;
    moveDrag(kind, e);
  }
  function moveDrag(kind, e) {
    const p = pos(e, kind === "sv" ? refs.sv : refs.hue);
    if (kind === "sv") { hsv[1] = p.x; hsv[2] = 1 - p.y; }
    else hsv[0] = p.x * 360;
    const c = rgbToHex(...hsvToRgb(hsv[0], hsv[1], hsv[2]));
    current = c;
    paint();
  }
  function endDrag() {
    if (!drag) return;
    drag = null;
    apply();
  }
  function paint() {
    refs.preview.style.backgroundColor = current;
    refs.hex.value = current;
    refs.sv.style.backgroundColor = "hsl(" + hsv[0] + ", 100%, 50%)";
    refs.svCur.style.left = (hsv[1] * 100) + "%";
    refs.svCur.style.top = ((1 - hsv[2]) * 100) + "%";
    refs.hueCur.style.left = ((hsv[0] / 360) * 100) + "%";
  }
  function setFromHex(hex, preview) {
    current = hex;
    const [r, g, b] = hexToRgb(hex);
    hsv = rgbToHsv(r, g, b);
    paint();
    if (!preview) apply();
  }
  /** Applique la couleur courante et laisse le popup ouvert : l'utilisateur
      peut continuer à ajuster avant de valider. */
  function apply() {
    if (opts && opts.onPick) opts.onPick(current);
  }
  /** Valide et ferme le popup. */
  function applyAndClose() {
    const cb = opts && opts.onPick, c = current;
    close();
    if (cb) cb(c);
  }
  function close() {
    if (!root || root.classList.contains("hidden")) return;
    root.classList.add("hidden");
    drag = null;
    opts = null;
  }
  function place(anchor) {
    const r = anchor.getBoundingClientRect();
    const w = root.offsetWidth, h = root.offsetHeight;
    let x = r.right + 8, y = r.top - 4;
    if (x + w > window.innerWidth - 8) x = Math.max(8, r.left - w - 8);
    if (x < 8) x = 8;
    if (y + h > window.innerHeight - 8) y = Math.max(8, window.innerHeight - h - 8);
    if (y < 8) y = 8;
    root.style.left = x + "px";
    root.style.top = y + "px";
  }

  function open(o) {
    ensure();
    opts = o || {};
    current = normalizeHex(opts.color) || "#2962ff";
    const [r, g, b] = hexToRgb(current);
    hsv = rgbToHsv(r, g, b);
    refs.title.textContent = opts.title || "Color";
    root.classList.remove("hidden");
    paint();
    if (opts.anchor && typeof opts.anchor.getBoundingClientRect === "function") place(opts.anchor);
    else { root.style.left = "50%"; root.style.top = "50%"; }
  }

  return { open, close, PRESETS: PRESETS.slice() };
})();
