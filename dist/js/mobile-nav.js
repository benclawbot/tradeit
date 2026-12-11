(() => {
  "use strict";
  const d = document, $ = id => d.getElementById(id);
  const nav = $("mob-nav"), more = $("mob-more"), scrim = $("mob-scrim"), actions = $("chart-actions");
  const side = $("side"), tools = $("toolsmenu"), settings = $("data-settings");
  // Both the chart controller and the bottom nav must make the same decision
  // when mounted sideways. An overlay is not a desktop dock preference.
  const phone = matchMedia("(max-width:760px), (max-width:950px) and (max-height:500px) and (pointer:coarse)");
  const tablet = matchMedia("(max-width:900px)");
  const overlay = () => phone.matches || tablet.matches;
  function split(width, height) {
    // Account for both pane toolbars, labels and axes. Short phones can fit
    // two panes horizontally but not vertically. Measure after the safe insets.
    if (width >= 640 && height >= 212) return "columns";
    if (width >= 308 && height >= 532) return "rows";
    return null;
  }
  globalThis.TradeItViewport = Object.freeze({phone, tablet, overlay, split});

  for (const id of ["A", "B"]) {
    const pane = $("pane"+id), symbol = $("sym"+id), name = $("name"+id), status = $("st"+id);
    const header = d.createElement("div");
    header.className = "mobile-market-header";
    const instrument = d.createElement("button"), description = d.createElement("span"), feed = d.createElement("small");
    instrument.type = "button";
    instrument.title = "Change symbol";
    instrument.onclick = () => symbol.click();
    header.append(instrument, description, feed);
    pane.insertBefore(header, pane.firstChild);
    function mirror() {
      instrument.textContent = symbol.textContent;
      const label = "Change symbol, pane " + id + ": " + symbol.textContent;
      instrument.setAttribute("aria-label", label);
      symbol.setAttribute("aria-label", label);
      description.textContent = name.textContent;
      feed.textContent = status.textContent;
      feed.title = status.textContent;
      feed.classList.toggle("err", status.classList.contains("err"));
    }
    const obs = new MutationObserver(mirror);
    for (const el of [symbol, name, status]) {
      obs.observe(el,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:["class"]});
    }
    mirror();
  }
  const buttons = [...nav.querySelectorAll("[data-dest]")];
  const panels = {watch:[side, $("btn-wl")], draw:[tools, $("btn-tools")]};
  const floating = el => el.getAttribute("data-floating") === "true";
  const shown = el => !el.classList.contains("collapsed");
  function menu(open) {
    actions.classList.toggle("mobile-open",open);
    more.setAttribute("aria-expanded",String(open));
  }
  function sync() {
    const watching = shown(side), drawing = shown(tools), open = settings.open;
    const portfolio = d.body.classList.contains("portfolio-open");
    const states = {
      portfolio:!open && portfolio, watch:!open && !portfolio && watching,
      draw:!open && !portfolio && drawing, chart:!open && !portfolio && !watching && !drawing
    };
    buttons.forEach(b => b.setAttribute("aria-pressed",String(states[b.dataset.dest])));
    const sheet = phone.matches && !portfolio && ((watching && !floating(side)) || (drawing && !floating(tools)));
    scrim.hidden = open || !sheet;
    // Keep the real navigation usable while keeping covered chart controls out
    // of the tab order. Native dialogs handle the rest of the page themselves.
    for (const el of d.querySelectorAll?.(".panes,.chart-study-bar,#chart-replay-transport") || []) el.inert = sheet;
    $("wi-collapse").setAttribute("aria-expanded",String(shown($("wl-info"))));
  }
  function go(dest) {
    menu(false);
    // A pending portfolio edit may veto this navigation. Do not change the
    // active view or flash a drawer behind the editor before that decision.
    const route = new CustomEvent("tradeit:portfolio-view",{detail:{open:dest==="portfolio"},cancelable:true});
    if (d.dispatchEvent(route) === false) return;
    for (const [id,[el,toggle]] of Object.entries(panels)) {
      if (floating(el) && id !== dest && dest !== "chart") continue;
      if (shown(el) !== (id === dest)) toggle.click();
    }
    sync();
    if (dest === "watch") $("wl-switch").focus?.({preventScroll:true});
    if (dest === "draw") $("tm-collapse").focus?.({preventScroll:true});
  }
  nav.addEventListener("click", e => {
    const b=e.target.closest("[data-dest]");
    if (b) go(b.getAttribute("aria-pressed") !== "true" ? b.dataset.dest : "chart");
  });
  // Bubble after the tool's click so only a successfully armed tool closes it.
  tools.addEventListener("click", e => {
    const btn = e.target.closest?.("button.tm-ico");
    if (!phone.matches || !shown(tools) || floating(tools) || !btn || !tools.contains(btn) || !btn.classList.contains("on")) return;
    go("chart");
  });
  d.addEventListener("tradeit:chart-selected", () => { if (phone.matches) go("chart"); });
  more.onclick = () => menu(!actions.classList.contains("mobile-open"));
  scrim.onclick = () => {
    for (const [el,toggle] of Object.values(panels)) if (shown(el) && !floating(el)) toggle.click();
    sync();
  };
  actions.addEventListener("click", e => {
    if (phone.matches && e.target.closest("button,input")) {
      menu(false);
      if (!d.querySelector("dialog[open]")) more.focus({preventScroll:true});
    }
  });
  d.addEventListener("pointerdown",e => {
    if (!actions.contains(e.target) && !more.contains(e.target)) menu(false);
  });
  function trapDialogTab(e, dialog) {
    const controls = [...dialog.querySelectorAll("a[href],button,input,textarea,select,summary,[tabindex],[contenteditable=true]")].filter(el =>
      el.tabIndex >= 0 && !el.matches(":disabled") && !el.closest("[inert]") &&
      el.getClientRects().length && getComputedStyle(el).visibility !== "hidden");
    if (!controls.length) { e.preventDefault(); return; }
    const index = controls.indexOf(d.activeElement);
    if (index === -1 || (e.shiftKey ? index === 0 : index === controls.length-1)) {
      e.preventDefault();
      controls[e.shiftKey ? controls.length-1 : 0].focus();
    }
  }
  d.addEventListener("keydown", e => {
    if (e.defaultPrevented || e.isComposing) return;
    const dialog = e.target.closest?.("dialog[open]") || d.querySelector("dialog[open]");
    if (dialog) {
      if (e.key === "Tab") trapDialogTab(e,dialog);
      return;
    }
    if (e.key !== "Escape" || !overlay()) return;
    if (actions.classList.contains("mobile-open")) {
      menu(false);
      more.focus({preventScroll:true});
      e.preventDefault();
    } else if (!d.body.classList.contains("portfolio-open") && (shown(side) || shown(tools))) {
      if (phone.matches) go("chart");
      else for (const [el,toggle] of Object.values(panels)) if (shown(el) && !floating(el)) toggle.click();
      e.preventDefault();
    }
  });
  for (const el of [side,tools,settings,d.body,$("wl-info")]) {
    new MutationObserver(sync).observe(el,{attributes:true,attributeFilter:["class","open","data-floating"]});
  }
  settings.addEventListener("close", () => {
    if (phone.matches && !d.querySelector("dialog[open]")) more.focus({preventScroll:true});
  });
  phone.addEventListener("change", () => {menu(false);sync();});
  sync();
})();
