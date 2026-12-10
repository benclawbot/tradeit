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
 await expect(p.getByLabel('Entry type')).toHaveValue('buy');await p.getByLabel('Entry type').selectOption('deposit');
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

test('a holding opens only that asset’s editable transactions on desktop and phone',async({page,site})=>{
 await page.addInitScript(()=>{
  if(localStorage.getItem('portfolioAxisFixture'))return;
  localStorage.setItem('portfolioAxisFixture','1');
  localStorage.setItem('tradeit.personal-portfolio.v1',JSON.stringify({version:1,base:'CHF',entries:[
   {id:'c1',kind:'deposit',date:'2025-01-01',amount:2000},
   {id:'b1',kind:'buy',date:'2025-01-02',amount:100,qty:1,symbol:'NESN.SW'},
   {id:'b2',kind:'buy',date:'2025-01-03',amount:80,qty:1,symbol:'SPY'},
   {id:'m1',kind:'mark',date:'2025-01-04',amount:105,symbol:'NESN.SW'}
  ]}));
 });
 await page.goto(site.url);const p=await open(page);
 await expect(p.getByRole('img',{name:/on 2025-01-01 to .* on 2025-01-04/})).toBeVisible();
 await p.getByRole('button',{name:/NESN\.SW/}).click();
 await expect(p.locator('article')).toHaveCount(2);
 await expect(p.locator('article').first()).toContainText('NESN.SW');
 await p.locator('article').first().getByRole('button',{name:'Edit',exact:true}).click();
 await expect(p.getByRole('heading',{name:'Edit entry'})).toBeVisible();
 await expect(p.getByLabel('Price per unit (CHF)',{exact:true})).toHaveValue('105');
});

test('native quote is an editable Buy default and Sell all cannot exceed recorded units',async({page,site})=>{
 await page.addInitScript(()=>{
  const orig=window.fetch;
  window.fetch=(input,opts)=>{
   const u=new URL(typeof input==='string'?input:(input.url??input),location.origin);
   if(u.hostname==='scanner.tradingview.com'&&u.pathname==='/symbol'){
    const s=(u.searchParams.get('symbol')||'').split(':').at(-1);
    if(s==='GOOGL')return Promise.resolve(Response.json({name:s,description:'Alphabet',currency:'USD',exchange:'NASDAQ',close:182.5,time:Math.floor(Date.now()/1000)}));
   }
   if(u.hostname==='api.frankfurter.dev'&&u.pathname==='/v2/rates')return Promise.resolve(Response.json([{base:'USD',quote:'CHF',rate:.9,date:u.searchParams.get('to')}]));
   return orig(input,opts);
  };
 });
 await page.goto(site.url);let p=await open(page);
 await p.getByRole('button',{name:'Transactions',exact:true}).click();
 await p.getByRole('button',{name:'Add entry',exact:true}).click();
 await expect(p.getByLabel('Entry type')).toHaveValue('buy');
 const field=p.getByLabel('Ticker (include exchange if needed)',{exact:true});
 await field.fill('Goo');
 await p.getByRole('button',{name:/GOOGL.*Alphabet/i}).first().click();
 await expect(p.getByLabel('Price per unit (USD)',{exact:true})).toHaveValue('182.5');
 await p.getByLabel('Price per unit (USD)',{exact:true}).fill('180');
 await p.getByLabel('Units',{exact:true}).fill('2');
 await p.getByRole('button',{name:'Save entry',exact:true}).click();
 await expect(p.locator('article')).toContainText('2 × 180 USD');
 await p.getByRole('button',{name:'Overview',exact:true}).click();
 await p.getByRole('button',{name:/View and edit .*GOOGL transactions/}).click();
 await p.getByRole('button',{name:'Add entry',exact:true}).click();
 await p.getByLabel('Entry type').selectOption('sell');
 await expect(p.getByLabel('Units',{exact:true})).toHaveAttribute('max','2');
 await expect(p.getByLabel('Price per unit (USD)',{exact:true})).toHaveValue('182.5');
 await p.getByLabel('Units',{exact:true}).fill('3');
 await p.getByRole('button',{name:'Save entry',exact:true}).click();
 await expect(p).toContainText('You can sell at most 2 units');
 await p.getByLabel('Sell all available units',{exact:true}).check();
 await expect(p.getByLabel('Units',{exact:true})).toHaveValue('2');
 await p.getByRole('button',{name:'Save entry',exact:true}).click();
 await expect(p.locator('article')).toHaveCount(2);
 await expect(p.locator('article').first()).toContainText('2 × 182.5 USD');
 await p.getByRole('button',{name:'Overview',exact:true}).click();
 await expect(p).toContainText('No open positions.');
});
