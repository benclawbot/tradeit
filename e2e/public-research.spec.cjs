const {test:base,expect}=require('playwright/test');
const test=base.extend({site:async({},use)=>{const {originFixture}=await import('./worker-fixture.mjs');const site=await originFixture();try{await use(site)}finally{await site.close()}}});
async function open(page){
 const more=page.locator('#mob-more');
 if(await more.isVisible())await more.click();
 await page.getByRole('button',{name:'Research',exact:true}).click();
 const dlg=page.locator('#research');
 await dlg.getByRole('button',{name:/Company research/i}).click();
 return dlg;
}
test('Company research stays opt-in, switches statement and news, shows failures without inventing data',async({page,site})=>{
 await page.route('**/public-research/**',async r=>{
   const u=new URL(r.request().url());
   if(u.pathname.endsWith('/issuer'))return r.fulfill({json:{cik:'0000000042'}});
   if(u.pathname.endsWith('/financials')){
     if(u.searchParams.get('statement')==='cash')return r.fulfill({status:429,json:{error:'Public source rate limit'}});
     return r.fulfill({json:{issuer:'QA issuer',kind:'income',period:'annual',rows:[{end:'2024-12-31',unit:'USD',filed:'2025-02-01',values:{revenue:{value:24000,filed:'2025-02-01'}}},{end:'2023-12-31',unit:'USD',filed:'2024-02-01',values:{revenue:{value:16000,filed:'2024-02-01'}}}]}});
   }
   return r.fulfill({json:{rows:[{title:'Real-source fixture',date:'2025-02-12',url:'https://www.federalreserve.gov/newsevents/a.htm'},{title:'Untrusted URL',date:'2025-02-12',url:'javascript:alert(1)'}]}});
 });
 const requested=[];page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/public-research/'))requested.push(r.url())});
 await page.goto(site.url);const dlg=await open(page);
 await expect(dlg.getByRole('button',{name:'Load public data'})).toBeVisible();expect(requested).toEqual([]);
 await dlg.getByRole('textbox',{name:'US ticker or SEC CIK'}).fill('QA');
 await dlg.getByRole('button',{name:'Load public data'}).click();
 await expect(dlg.getByRole('heading',{name:'QA issuer · Income statement'})).toBeVisible();
 await expect(dlg.getByRole('img',{name:/Revenue trend in USD/})).toBeVisible();
 await dlg.getByRole('combobox',{name:'Research report'}).selectOption('cash');
 await dlg.getByRole('button',{name:'Load public data'}).click();await expect(dlg.getByText('Public source rate limit')).toBeVisible();
 await expect(dlg.getByRole('heading',{name:'QA issuer · Income statement'})).toHaveCount(0);
 await dlg.getByRole('combobox',{name:'Research report'}).selectOption('news');
 await dlg.getByRole('button',{name:'Load public data'}).click();
 await expect(dlg.getByRole('link',{name:'Real-source fixture'})).toBeVisible();await expect(dlg.getByText('Untrusted URL')).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
