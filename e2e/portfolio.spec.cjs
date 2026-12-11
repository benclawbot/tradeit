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

// The same ticket controls, with only the market and local seed replaced.
async function ticket(page,site,{seed=false,slow=false,stale=false}={}){
 await page.goto(site.url);await expect(page.locator('#stA')).toHaveText('Native chart');
 await page.evaluate(({seed,slow,stale})=>{
  if(seed)localStorage.setItem('tradeit.personal-portfolio.v1',JSON.stringify({version:1,base:'CHF',entries:[
   {id:'held',kind:'buy',symbol:'NASDAQ:GOOGL',date:new Date().toLocaleDateString('sv-SE'),qty:2,amount:177,fee:3,quoteCurrency:'USD',fxRate:.9}
  ]}));
  const rows=[{symbol:'NASDAQ:GOOGL',name:'Alphabet',currency:'USD',price:182.5},{symbol:'NESN.SW',name:'Nestlé',currency:'CHF',price:81.25},{symbol:'NYSE:V',name:'Visa',currency:'USD',price:240}];
  window.TradeItPortfolioMarket={...window.TradeItPortfolioMarket,
   search:async input=>rows.filter(r=>r.symbol.includes(input.toUpperCase())),
   quote:async({symbol})=>{
    if(slow)await new Promise(r=>setTimeout(r,900));
    const row=rows.find(r=>r.symbol===symbol);if(!row)throw Error('Missing sample');
    return {...row,t:stale?1704067200:Math.floor(Date.now()/1000),source:'Test observation'};
   },
   fx:async(from,to,date)=>({from,to,date,rate:.9,source:'Test FX'})
  };
 },{seed,slow,stale});
 const p=await open(page),select=kind=>p.getByLabel('Entry type').selectOption(kind);
 const field=name=>p.getByLabel(name,{exact:true}),click=name=>p.getByRole('button',{name,exact:true}).first().click();
 const enter=async s=>{await field('Ticker (include exchange if needed)').fill(s);await p.locator('.pf-ticker-result').first().click();};
 const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('tradeit.personal-portfolio.v1')));
 return {p,select,field,click,enter,read};
}
test('a provider price never becomes a cash, dividend or fee amount',async({page,site})=>{
 const {p,select,field,click,enter,read}=await ticket(page,site);
 await click('Transactions');await click('Add entry');
 await select('dividend');await enter('GOOGL');
 await expect(field('Amount (USD)')).toHaveValue('');
 await click('Save entry');await expect(p).toContainText('Enter a positive amount');
 await field('Amount (USD)').fill('4.25');await click('Save entry');await expect(p.locator('article')).toHaveCount(1);
 expect((await read()).entries[0]).toMatchObject({amount:4.25,kind:'dividend',quoteCurrency:'USD',fxRate:.9});
 await click('Add entry');await enter('GOOGL');await expect(field('Price per unit (USD)')).toHaveValue('182.5');
 await select('deposit');await expect(field('Amount (CHF)')).toHaveValue('');
 await field('Amount (CHF)').fill('1000');await select('fee');await expect(field('Amount (CHF)')).toHaveValue('');
});
test('editing the ticker binds a fresh currency, price and rate; one-letter listings work',async({page,site})=>{
 const {p,field,click,enter,read}=await ticket(page,site,{seed:true});
 await click('Transactions');await click('Edit');await enter('NESN.SW');
 await expect(field('Price per unit (CHF)')).toHaveValue('81.25');
 await expect(field('Transaction fee (CHF)')).toHaveValue('0');
 page.once('dialog',d=>d.accept());await click('Save edited entry');
 await expect(p).toContainText('Entry saved on this device');
 expect((await read()).entries[0]).toMatchObject({symbol:'NESN.SW',amount:81.25,quoteCurrency:'CHF',fxRate:1});
 await click('Add entry');await enter('V');await expect(field('Price per unit (USD)')).toHaveValue('240');
 await field('Ticker (include exchange if needed)').fill('MISSING');
 await expect(field('Quote currency')).toHaveValue('');await expect(field('Price per unit (ticker currency)')).toHaveValue('');
 await field('Units').fill('1');await field('Price per unit (ticker currency)').fill('15');
 await click('Save entry');await expect(p).toContainText('Enter the ticker’s quote currency');
});
test('switching to Sell before the provider answers preserves the pending quote and available units',async({page,site})=>{
 const {p,select,field,click}=await ticket(page,site,{seed:true,slow:true});
 await p.getByRole('button',{name:/View and edit NASDAQ:GOOGL transactions/}).click();
 await click('Add entry');await select('sell');await field('Sell all available units').check();
 await expect(field('Price per unit (USD)')).toHaveValue('182.5');
 await expect(field('Units')).toHaveValue('2');
 await expect(p.locator('.pf-total')).toContainText('365 USD');
 await expect(p.locator('.pf-total')).toContainText('328.5 CHF');
});
test('an old valuation needs confirmation; its source date survives saving and reopening',async({page,site})=>{
 const {p,select,field,click,enter,read}=await ticket(page,site,{seed:true,stale:true});
 await click('Transactions');await click('Add entry');await select('mark');await enter('GOOGL');
 await expect(field('Price per unit (USD)')).toHaveValue('182.5');
 page.once('dialog',d=>d.dismiss());await click('Save entry');expect((await read()).entries).toHaveLength(1);
 page.once('dialog',d=>d.accept());await click('Save entry');await expect(p).toContainText('Entry saved on this device');
 expect((await read()).entries[1]).toMatchObject({kind:'mark',quoteDate:'2024-01-01',quoteSource:'Test observation'});
 await page.reload();await open(page);await expect(p).toContainText('Test observation · 2024-01-01 · stale');
});
test('backup exports the latest committed snapshot even before another tab’s change reaches the UI',async({page,site})=>{
 const {p,click}=await ticket(page,site,{seed:true});
 await click('Backup');
 const second=await page.context().newPage();
 try{
  await second.goto(site.url);
  await second.evaluate(()=>{
   const key='tradeit.personal-portfolio.v1',b=JSON.parse(localStorage.getItem(key));
   b.entries.push({id:'added',date:'2024-01-01',kind:'deposit',amount:1000});localStorage.setItem(key,JSON.stringify(b));
  });
  await page.bringToFront();
  const download=page.waitForEvent('download');await click('Export portfolio JSON');const dl=await download;
  expect(JSON.parse(await fs.readFile(await dl.path(),'utf8')).portfolio.entries).toHaveLength(2);
  await expect(p).toContainText('2 saved entries');
 }finally{await second.close();}
});
