const {test:base,expect}=require('playwright/test');
const test=base.extend({site:async({},use)=>{const {originFixture}=await import('./worker-fixture.mjs');let site=await originFixture();try{await use(site)}finally{await site.close()}}});
test('Research chart studies and native drawings stay accessible on phone and desktop',async({page,site,isMobile})=>{
 await page.goto(site.url);await page.waitForFunction(()=>window.TD?.state?.panes?.A?.chart?.getDataList()?.length>5);
 if(isMobile)await page.locator('#mob-more').click();
 await page.locator('#btn-research').click();await page.locator('[data-tool="TradeItAdvancedCharts"]').click();
 const host=page.locator('#research-tool');await host.locator('summary').filter({hasText:'Compare & chart spreads'}).click();
 await host.getByRole('button',{name:'Compare on one chart'}).click();await expect(host.getByRole('img',{name:/common base 100/})).toBeVisible();
 await host.getByRole('button',{name:'Pin comparison on native chart'}).click();await expect(host.getByRole('status')).toContainText('Pinned');
 await host.locator('summary').filter({hasText:'Compare & chart spreads'}).click();
 await host.locator('summary').filter({hasText:'Heikin Ashi & volume profile'}).click();await host.getByRole('button',{name:'Show Heikin Ashi'}).click();
 await expect(host.getByRole('img',{name:/synthetic, not execution prices/})).toBeVisible();await host.getByRole('button',{name:'Show volume by price'}).click();await expect(host.getByRole('img',{name:/Not bid\/ask or order flow/})).toBeVisible();
 await host.locator('summary').filter({hasText:'Heikin Ashi & volume profile'}).click();await host.locator('summary').filter({hasText:'Risk / reward & chart objects'}).click();
 await host.getByLabel('Entry',{exact:true}).fill('120');await host.getByLabel('Stop',{exact:true}).fill('115');await host.getByLabel('Target',{exact:true}).fill('130');
 await host.getByRole('button',{name:'Add risk / reward drawing'}).click();await expect(host.getByRole('status')).toContainText('2R');
 await host.getByRole('button',{name:'Hide Risk / reward'}).click();await expect(host.getByRole('button',{name:'Show Risk / reward'})).toBeVisible();
 expect(await host.evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBe(true);
});
