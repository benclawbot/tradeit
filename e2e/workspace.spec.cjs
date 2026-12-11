const {test:base,expect}=require('playwright/test');
const test=base.extend({site:async({},use)=>{const {originFixture}=await import('./worker-fixture.mjs');const site=await originFixture();try{await use(site)}finally{await site.close()}}});
async function watch(page){
  if(await page.locator('#mob-nav').isVisible()){
    const button=page.locator('#mob-nav [data-dest="watch"]');
    if(await button.getAttribute('aria-pressed')!=='true')await button.click();
  }else if(!await page.locator('#wl-import').isVisible())await page.locator('#btn-wl').click();
  await expect(page.locator('#wl-import')).toBeVisible();
}
test('local TXT + CSV import: preview, ignore invalid file, choose list, preserve after restart',async({page,site})=>{
  const uploads=[];page.on('request',r=>{if(r.method()==='POST')uploads.push(r.url())});
  await page.goto(site.url);await watch(page);await page.locator('#wl-import').click();
  const dialog=page.getByRole('dialog',{name:'Import watchlists'});await expect(dialog).toBeVisible();
  await dialog.locator('input[type=file]').setInputFiles([
    {name:'Sample equities.txt',mimeType:'text/plain',buffer:Buffer.from('NASDAQ:AAPL,NASDAQ:MSFT,NASDAQ:AAPL')},
    {name:'Sample fund.csv',mimeType:'text/csv',buffer:Buffer.from('SPY,QQQ')},
    {name:'Invalid.txt',mimeType:'text/plain',buffer:Buffer.from('<BAD>')},
  ]);
  await expect(dialog).toContainText('2 ready');await expect(dialog).toContainText('1 duplicates');await expect(dialog).toContainText('No usable tickers');
  await dialog.locator('#wli-active').selectOption({label:'Sample fund · Sample fund.csv'});
  await dialog.getByRole('button',{name:'Import 2 watchlists'}).click();await expect(dialog).toHaveCount(0);
  await expect(page.locator('#wl-switch option:checked')).toHaveText('Sample fund');
  await expect(page.locator('#wl-list .wl-row')).toHaveCount(2);await expect(page.locator('#wl-list [data-id="QQQ"]')).toHaveCount(1);
  await page.reload();await watch(page);
  await expect(page.locator('#wl-switch option:checked')).toHaveText('Sample fund');
  await page.locator('#wl-switch').selectOption({label:'Sample equities'});
  await expect(page.locator('#wl-list [data-id="AAPL"]')).toHaveCount(1);await expect(page.locator('#wl-list [data-id="MSFT"]')).toHaveCount(1);
  expect(uploads).toEqual([]);
});
test('old installed release updates, retires old cache and can cold-reload its shell during outage',async({page,context,site,browserName})=>{
  // Model the actual pre-v2 on-device state on this same origin.
  await page.addInitScript(()=>{
    if(localStorage.getItem('legacyFixtureSeeded'))return;
    localStorage.setItem('legacyFixtureSeeded','1');
    localStorage.setItem('tradeit.workspace.v1:watchlist.json',JSON.stringify({
      lists:[[{id:'AAPL',name:'Apple',cls:'stock'}],[{id:'MSFT',name:'Microsoft',cls:'stock'}]],
      listNames:['Holdings','Ideas'],active:1
    }));
  });
  site.previous(true);await page.goto(site.url);
  await watch(page);await expect(page.locator('#wl-switch option:checked')).toHaveText('Ideas');
  await expect.poll(()=>page.evaluate(async()=>!!navigator.serviceWorker.controller && (await caches.keys()).includes('tradeit-shell:/:legacy-smoke'))).toBe(true);
  site.previous(false);await page.evaluate(async()=>{await (await navigator.serviceWorker.ready).update()});
  await expect.poll(()=>page.evaluate(async()=>{const n=await caches.keys();return !n.includes('tradeit-shell:/:legacy-smoke') && n.some(x=>x.startsWith('tradeit-shell:'))})).toBe(true);
  const out=await page.evaluate(async()=>{const j=await (await fetch('/q/AAPL?interval=1d')).json();const stored=await Promise.all((await caches.keys()).map(async n=>(await(await caches.open(n)).keys()).map(r=>new URL(r.url).pathname)));return {close:j.bars.at(-1).c,paths:stored.flat()}});
  expect(out.close).toBe(127.75);expect(out.paths).toContain('/index.html');expect(out.paths).toContain('/js/app.js');
  expect(out.paths.filter(p=>/^\/(q|b|s|wl|tv)(?:\/|$)/.test(p))).toEqual([]);
  site.outage(true);
  // WebKit checks a real 503 outage; Chromium also loses network transport entirely.
  if(browserName==='chromium')await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});await expect(page.locator('#symA')).not.toHaveText('—');await watch(page);
  await expect(page.locator('#wl-switch option:checked')).toHaveText('Ideas');
  await expect(page.locator('#wl-list [data-id="MSFT"]')).toHaveCount(1);
  await page.locator('#wl-import').click();await expect(page.getByRole('dialog',{name:'Import watchlists'})).toBeVisible();
});
test('phone drawers and dialogs fit without horizontal overflow; chart navigation recovers',async({page,isMobile,site})=>{
  test.skip(!isMobile,'Phone-only interaction and viewport assertions');await page.goto(site.url);
  const nav=page.locator('#mob-nav');await expect(nav).toBeVisible();
  const fit=async(locator)=>{const b=await locator.boundingBox(),v=page.viewportSize();expect(b).toBeTruthy();expect(b.x).toBeGreaterThanOrEqual(-1);expect(b.x+b.width).toBeLessThanOrEqual(v.width+1);expect(b.y+b.height).toBeLessThanOrEqual(v.height+2)};
  for(const landscape of [false,true]){
    await page.setViewportSize(landscape?{width:812,height:375}:{width:375,height:812});
    await fit(nav);await watch(page);await page.locator('#wl-import').click();
    const dlg=page.getByRole('dialog',{name:'Import watchlists'});await expect(dlg).toBeVisible();await fit(dlg);
    await dlg.getByRole('button',{name:'Cancel'}).click();await nav.locator('[data-dest="chart"]').click();
    await expect(nav.locator('[data-dest="chart"]')).toHaveAttribute('aria-pressed','true');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  }
});

test('a healthy native stock feed works without a key and workspace export stays local', async ({page,site})=>{
  await page.goto(site.url);
  await watch(page);
  await page.locator('#wl-list [data-id="AAPL"] .wl-symbox').click();
  await expect(page.locator('#price-context-A')).toContainText(/yahoo/i);
  await expect(page.locator('#paneA .stock-chart-fallback')).toHaveCount(0);
  const more=page.locator('#mob-more');
  if(await more.isVisible())await more.click();
  await page.locator('#btn-data-settings').click();
  const dialog=page.getByRole('dialog',{name:'Data settings'});
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#alpha-remember')).not.toBeChecked();
  const received=page.waitForEvent('download');
  await dialog.getByRole('button',{name:'Export workspace'}).click();
  const download=await received;
  expect(download.suggestedFilename()).toMatch(/^TradeIt-backup-.*\.json$/);
});


test('indicator summary can collapse per pane without removing plots, and stays collapsed',async({page,site})=>{
  await page.addInitScript(()=>{
    if(!localStorage.getItem('tradeit.workspace.v1:layout.json'))
      localStorage.setItem('tradeit.workspace.v1:layout.json',JSON.stringify({panes:[{sym:'BTCUSDT',cls:'crypto',interval:'1d',indicators:['VOL']}]}));
  });
  await page.goto(site.url);
  await expect(page.locator('#stA')).toHaveText('Native chart');
  const toggle=page.locator('#legend-A button');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveText('1 indicator');
  await expect(page.locator('#paneA .ind-legend-close')).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await expect(page.locator('#paneA .ind-legend-close')).toBeHidden();
  await expect(page.locator('#paneA .ind-legend-close')).toHaveCount(1);
  await page.reload();
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await toggle.click();
  await expect(page.locator('#paneA .ind-legend-close')).toBeVisible();
});

test('retired tools and endpoint are absent while workspace transfer and chart studies still open',async({page,site,isMobile})=>{
  await page.goto(site.url);await expect(page.locator('#stA')).toHaveText('Native chart');
  await expect(page.locator('#btn-research, #chart-paper, [data-dest=explore]')).toHaveCount(0);
  await expect(page.locator('#mob-nav [data-dest]')).toHaveCount(4);
  expect((await page.request.get(site.url+'/public-research/news')).status()).toBe(404);
  expect((await page.request.get(site.url+'/js/market-tools.js')).status()).toBe(404);
  if(isMobile)await page.locator('#mob-more').click();
  await page.locator('#btn-data-settings').click();
  await page.getByRole('button',{name:'Workspace export & transfer'}).click();
  const transfer=page.getByRole('dialog',{name:'Workspace export & transfer'});
  await expect(transfer.getByRole('button',{name:'Watchlist TXT'})).toBeVisible();
  await expect(transfer.getByRole('button',{name:'Chart OHLCV CSV'})).toBeVisible();
  await transfer.getByRole('button',{name:'Close panel'}).click();
  await page.getByRole('button',{name:'Studies',exact:true}).click();
  const hub=page.locator('#research');
  await hub.getByRole('button',{name:/^Indicator editor/}).click();
  await hub.getByRole('button',{name:'Save and plot'}).click();
  await expect(hub).not.toBeVisible();
  await expect(page.locator('#legend-A button')).toHaveText('1 indicator');
  await page.reload();
  await expect(page.locator('#legend-A button')).toHaveText('1 indicator');
});
test('native chart replay and strategy report remain available',async({page,site})=>{
  await page.goto(site.url);await expect(page.locator('#stA')).toHaveText('Native chart');
  const candles=()=>page.evaluate(()=>window.TD.state.panes.A.chart.getDataList().length);
  const total=await candles();
  await page.getByRole('button',{name:'Replay',exact:true}).click();
  const bar=page.locator('#chart-replay-transport');
  await expect(bar).toBeVisible();
  const picker=page.locator('.replay-picker');
  await expect(picker).toBeVisible();
  const box=await picker.boundingBox();
  // Use a known visible candle; the width of the empty margin varies by device.
  const x=await page.evaluate(width=>{
    const chart=window.TD.state.panes.A.chart,scale=chart.getChartStore().getTimeScaleStore();
    return chart.getDataList().slice(0,-2).map((_,i)=>scale.dataIndexToCoordinate(i))
      .filter(px=>px>8&&px<width-8).sort((a,b)=>Math.abs(a-width/2)-Math.abs(b-width/2))[0];
  },box.width);
  expect(Number.isFinite(x)).toBe(true);
  await picker.click({position:{x,y:box.height*.35}});
  await expect.poll(candles).toBeLessThan(total);
  const starting=await candles();
  await bar.getByRole('button',{name:'Step',exact:true}).click();
  await expect.poll(candles).toBe(starting+1);
  await bar.getByRole('button',{name:'Return to latest',exact:true}).click();
  await expect(bar).not.toBeVisible();
  await expect.poll(candles).toBe(total);
  await page.getByRole('button',{name:'Studies',exact:true}).click();
  const hub=page.locator('#research');
  await hub.getByRole('button',{name:/^Strategy Tester/}).click();
  await hub.getByRole('button',{name:'Run backtest',exact:true}).click();
  await expect(hub.getByRole('heading',{name:'Strategy report'})).toBeVisible();
  await expect(hub).toContainText('Ending equity');
  await hub.getByText(/^Trades \(/).click();
  await expect(hub.locator('.strategy-trades')).toBeVisible();
  await hub.getByRole('button',{name:'Close panel'}).click();
});
