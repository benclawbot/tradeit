const {test:base,expect}=require('playwright/test');
const test=base.extend({site:async({},use)=>{const {originFixture}=await import('./worker-fixture.mjs');const site=await originFixture();try{await use(site)}finally{await site.close()}}});

test('upgrading the offline shell keeps the same local portfolio and watchlists',async({page,site})=>{
 const key='tradeit.personal-portfolio.v1';
 await page.addInitScript(({key})=>{
   if(localStorage.getItem('release-portfolio-seeded'))return;
   localStorage.setItem('release-portfolio-seeded','1');
   localStorage.setItem(key,JSON.stringify({version:1,base:'CHF',entries:[
    {id:'release-synthetic-cash',kind:'deposit',date:'2026-01-02',amount:713}
   ]}));
   localStorage.setItem('tradeit.workspace.v1:watchlist.json',JSON.stringify({
    lists:[[{id:'AAPL',name:'Apple',cls:'stock'}]],
    listNames:['My upgrade list'],active:0
   }));
 },{key});
 site.previous(true);
 await page.goto(site.url);
 await expect.poll(()=>page.evaluate(async()=>!!navigator.serviceWorker.controller&&(await caches.keys()).includes('tradeit-shell:/:legacy-smoke'))).toBe(true);
 site.previous(false);
 await page.evaluate(async()=>{await (await navigator.serviceWorker.ready).update()});
 await expect.poll(()=>page.evaluate(async()=>{const ids=await caches.keys();return ids.some(x=>x.startsWith('tradeit-shell:'))&&!ids.includes('tradeit-shell:/:legacy-smoke')})).toBe(true);
 await page.reload({waitUntil:'domcontentloaded'});
 const nav=page.locator('#mob-nav');
 if(await nav.isVisible())await nav.locator('[data-dest="watch"]').click();
 else if(!await page.locator('#wl-import').isVisible())await page.locator('#btn-wl').click();
 await expect(page.locator('#wl-switch option:checked')).toHaveText('My upgrade list');
 if(await nav.isVisible())await nav.locator('[data-dest="portfolio"]').click();
 else await page.locator('#btn-portfolio').click();
 await expect(page.locator('#portfolio-view')).toContainText('713 CHF');
});
