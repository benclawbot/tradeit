const {test:base,expect}=require('playwright/test');
const fs=require('node:fs/promises');
const test=base.extend({site:async({},use)=>{const {originFixture}=await import('./worker-fixture.mjs');const site=await originFixture();try{await use(site)}finally{await site.close()}}});
async function open(page){
 const nav=page.locator('#mob-nav [data-dest="portfolio"]');
 if(await nav.isVisible())await nav.click(); else await page.locator('#btn-portfolio').click();
 const view=page.locator('#portfolio-view');
 await expect(view).toBeVisible();
 return view;
}
test('Portfolio saves a cash entry, exports it, previews a merge, then reloads preserved values',async({page,site})=>{
 await page.goto(site.url);await expect(page.locator('#stA')).toHaveText('Native chart');
 let p=await open(page);
 await p.getByRole('button',{name:'Transactions',exact:true}).click();await p.getByRole('button',{name:'Add entry',exact:true}).click();
 await p.getByLabel('Date',{exact:true}).fill('2025-10-02');await p.getByLabel('Amount (CHF)',{exact:true}).fill('1500');
 await p.getByRole('button',{name:'Save entry',exact:true}).click();
 await expect(p).toContainText('Entry saved on this device');
 await page.reload();await open(page);await expect(p).toContainText('1,500 CHF');
 await p.getByRole('button',{name:'Backup',exact:true}).click();const down=page.waitForEvent('download');
 await p.getByRole('button',{name:'Export portfolio JSON',exact:true}).click();
 const dl=await down;const data=JSON.parse(await fs.readFile(await dl.path(),'utf8'));
 expect(data.portfolio.entries).toHaveLength(1);expect(data.portfolio.entries[0].amount).toBe(1500);
 data.portfolio.entries.push({id:'fixture-second',kind:'deposit',date:'2025-10-03',amount:500});
 const upload={name:'portfolio-fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))};
 await p.getByLabel('Select a portfolio JSON backup').setInputFiles(upload);await expect(p).toContainText('1 new entries');
 await p.getByRole('button',{name:'Confirm merge',exact:true}).click();await expect(p).toContainText('Merged 1 entries');
 await p.getByLabel('Select a portfolio JSON backup').setInputFiles(upload);
 await expect(p).toContainText('Nothing to import');await expect(p.getByRole('button',{name:'Confirm merge',exact:true})).toHaveCount(0);
 await page.reload();await open(page);await expect(p).toContainText('2,000 CHF');await expect(p.getByRole('img',{name:/Equity history/})).toBeVisible();
});
