const {test:base,expect}=require('playwright/test');
const test=base.extend({site:async({},use)=>{const {originFixture}=await import('./worker-fixture.mjs');const site=await originFixture();try{await use(site)}finally{await site.close()}}});

test('the Yahoo Finance link describes its drawing limits and native tools return after recovery',async({page,site,isMobile})=>{
 await page.addInitScript(()=>{
   window.tradeitFixtureBlockNative=true;
   const original=window.fetch.bind(window);
   window.fetch=(input,options)=>{
     const url=new URL(typeof input==='string'?input:(input.url??input),location.href);
     if(window.tradeitFixtureBlockNative&&url.origin===location.origin&&url.pathname==='/q/AAPL')
       return Promise.resolve(Response.json({error:'Synthetic native-feed outage'},{status:503}));
     return original(input,options);
   };
 });
 await page.goto(site.url);
 await expect(page.locator('#stA')).toHaveText('Native chart');
 if(isMobile)await page.locator('#mob-nav [data-dest="watch"]').click();
 else if(!await page.locator('#wl-list').isVisible())await page.locator('#btn-wl').click();
 await page.locator('#wl-list [data-id="AAPL"] .wl-symbox').click();
 await expect(page.locator('#stA')).toHaveText('Yahoo Finance chart');
 const yahoo=page.locator('#paneA .stock-chart-fallback a');
 await expect(yahoo).toHaveAttribute('href','https://finance.yahoo.com/quote/AAPL/chart/');
 await expect(yahoo).toHaveAttribute('target','_blank');
 await expect(page.locator('#paneA .stock-chart-fallback iframe')).toHaveCount(0);
 const draw=async()=>{
   if(await page.locator('#toolsmenu').evaluate(el=>el.classList.contains('collapsed'))){
     if(isMobile)await page.locator('#mob-nav [data-dest="draw"]').click();
     else await page.locator('#btn-tools').click();
   }
 };
 await draw();
 await expect(page.getByText('Use the drawing tools in Yahoo Finance.',{exact:false})).toBeVisible();
 const line=page.locator('#toolsmenu').getByRole('button',{name:/horizontal line/i});
 await expect(line).not.toBeVisible();
 await page.evaluate(()=>window.tradeitFixtureBlockNative=false);
 if(isMobile)await page.locator('#mob-more').click();
 await page.locator('#btn-refresh').click();
 await expect(page.locator('#stA')).toHaveText('Native chart');
 await expect(page.locator('#paneA .stock-chart-fallback')).toHaveCount(0);
 await draw();
 await expect(line).toBeVisible();
 await expect(line).toBeEnabled();
});
