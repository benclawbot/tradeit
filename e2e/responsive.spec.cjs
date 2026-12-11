// Exercise first paint on a new synthetic origin, not just rotation after a
// portrait session has already written preferences.
const {test:base,expect} = require("playwright/test");
const test = base.extend({
  site:async({},use)=>{
    const {originFixture}=await import("./worker-fixture.mjs");
    const s=await originFixture();
    try{await use(s)}finally{await s.close()}
  }
});

async function ready(page,site){
  await page.goto(site.url);
  await expect(page.locator("#chart-study")).toBeEnabled();
  await expect(page.locator("#stA")).toHaveText("Native chart");
}
async function fitted(page,pane,minimumHeight=96){
  const chart=page.locator("#chart"+pane);
  await expect.poll(()=>chart.evaluate(el=>el.clientWidth)).toBeGreaterThanOrEqual(300);
  await expect.poll(()=>chart.evaluate(el=>el.clientHeight)).toBeGreaterThanOrEqual(minimumHeight);
  await expect.poll(()=>page.locator("#pane"+pane+" .pane-head").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  expect(await chart.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  })).toBe(true);
}
for(const [width,height] of [[915,412],[812,375],[390,844],[320,568]]) {
  test("fresh phone "+width+" × "+height+" opens on a usable chart",async({page,isMobile,site})=>{
    test.skip(!isMobile,"touch layout");
    await page.setViewportSize({width,height});
    await page.addInitScript(()=>{
      // Reproduce a PWA/inset and an older release's saved open drawers.
      localStorage.setItem("tradeit.side","1");
      localStorage.setItem("tradeit.tools","1");
      document.addEventListener("DOMContentLoaded",()=>{
        document.documentElement.dataset.iosInstalled="phone";
      });
    });
    await ready(page,site);
    const nav=page.locator("#mob-nav");
    await expect(nav.locator("[data-dest=chart]")).toHaveAttribute("aria-pressed","true");
    await expect(page.locator("#side")).toHaveAttribute("inert","");
    await expect(page.locator("#toolsmenu")).toHaveAttribute("inert","");
    await fitted(page,"A");
    await nav.locator("[data-dest=watch]").click();
    await expect(page.locator("#wl-switch")).toBeFocused();
    await expect(page.locator("#wl-list")).toBeVisible();
    await expect(page.locator("#wl-list")).not.toHaveJSProperty("clientHeight",0);
    await nav.locator("[data-dest=draw]").click();
    await expect(page.locator("#side")).toHaveAttribute("inert","");
    await expect(page.locator("#tm-collapse")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(nav.locator("[data-dest=chart]")).toHaveAttribute("aria-pressed","true");
    await page.locator("#mob-more").click();
    if(width===320){
      await expect(page.locator("#btn-view")).toBeDisabled();
      return;
    }
    await page.locator("#btn-view").click();
    await expect(page.locator("#mob-more")).toHaveAttribute("aria-expanded","false");
    await fitted(page,"A");
    await fitted(page,"B");
    expect(await page.evaluate(()=>[localStorage.getItem("tradeit.side"),localStorage.getItem("tradeit.tools")])).toEqual(["1","1"]);
  });
}
for(const [width,height] of [[768,1024],[1024,768],[1280,800]]) {
  test("tablet and desktop "+width+" × "+height+" keep both chart headers within bounds",async({page,site})=>{
    await page.setViewportSize({width,height});
    await ready(page,site);
    if(width===768) {
      // Search stays usable from Portfolio even when the toolbar is narrow.
      await page.locator("#btn-portfolio").click();
      await expect(page.locator("#portfolio-view")).toBeVisible();
      await page.locator("#search").fill("AAPL");
      const star=page.locator("#results .res-btn").first();
      await expect(star).toBeVisible();
      expect(await star.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      })).toBe(true);
      await page.locator("#results .res-row").first().click();
      await expect(page.locator("#portfolio-view")).toBeHidden();
      await expect(page.locator("#symA")).toHaveText("AAPL");
      await expect(page.locator("#side")).toHaveAttribute("inert","");
      await expect(page.locator("#toolsmenu")).toHaveAttribute("inert","");
      await page.locator("#btn-wl").click();
      await page.locator("#btn-tools").click();
      await expect(page.locator("#side")).toHaveAttribute("inert","");
      await page.locator("#tm-collapse").click();
    }
    await page.locator("#btn-view").click();
    await fitted(page,"A");
    await fitted(page,"B");
  });
}
test("closed drawers are inert and keyboard navigation never silently reorders",async({page,isMobile,site})=>{
  test.skip(isMobile,"desktop keyboard");
  await ready(page,site);
  const row=page.locator('#wl-list .wl-row[data-id="AAPL"]');
  const order=()=>page.locator("#wl-list .wl-row").evaluateAll(rows=>rows.map(row=>row.dataset.id));
  const before=await order();
  await row.press("Enter");await expect(page.locator("#symA")).toHaveText("AAPL");
  await row.press("ArrowDown");expect(await order()).toEqual(before);
  await expect(page.locator("#wl-list .wl-row").nth(1)).toBeFocused();
  await page.keyboard.press("Space");await expect(page.locator("#symA")).toHaveText(before[1]);
  await row.press("Alt+ArrowDown");await expect.poll(order).not.toEqual(before);
  await page.locator("#btn-wl").click();
  await page.locator("#btn-tools").click();
  await expect(page.locator("#side")).toHaveAttribute("inert","");
  await expect(page.locator("#toolsmenu")).toHaveAttribute("inert","");
});
test("settings contain keyboard focus and return focus to the opening control",async({page,isMobile,site})=>{
  await ready(page,site);
  if(isMobile)await page.locator("#mob-more").click();
  await page.locator("#btn-data-settings").click();
  const dlg=page.locator("#data-settings");
  await page.locator("#data-close").focus();
  await page.keyboard.press("Shift+Tab");
  expect(await dlg.evaluate(el=>el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Tab");
  await expect(page.locator("#data-close")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dlg).toBeHidden();
  await expect(page.locator(isMobile?"#mob-more":"#btn-data-settings")).toBeFocused();
});
