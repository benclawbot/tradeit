// Home Screen WebKit may report a zero/small safe inset for an overlaid status bar.
// Use a conservative minimum only for installed iOS/iPadOS, never desktop Safari.
(function(root) {
  "use strict";
  const n = root.navigator;
  const ua = n.userAgent || "";
  const phone = /iPhone|iPod/i.test(ua);
  const tablet = /iPad/i.test(ua) || (/Macintosh|MacIntel/i.test(ua + " " + (n.platform || "")) && n.maxTouchPoints > 1);
  if (!phone && !tablet) return;
  const mode = root.matchMedia("(display-mode: standalone)");
  const apply = () => {
    const data = root.document.documentElement.dataset;
    if (n.standalone === true || mode.matches) data.iosInstalled = phone ? "phone" : "tablet";
    else delete data.iosInstalled;
  };
  apply();
  mode.addEventListener?.("change", apply);
})(window);
