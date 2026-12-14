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

test('a bounded on-device CSV restores chart tools during a stock history outage',async({page,site,isMobile})=>{
 await page.addInitScript(()=>{
   const real=window.fetch.bind(window);
   window.fetch=(input,opts)=>{
     const url=new URL(typeof input==='string'?input:(input.url??input),location.href);
     if(url.origin===location.origin&&url.pathname==='/q/AAPL')
       return Promise.resolve(Response.json({error:'Synthetic native-feed outage'},{status:503}));
     return real(input,opts);
   };
 });
 await page.goto(site.url);
 await expect(page.locator('#stA')).toHaveText('Native chart');
 if(isMobile)await page.locator('#mob-nav [data-dest="watch"]').click();
 else if(!await page.locator('#wl-list').isVisible())await page.locator('#btn-wl').click();
 await page.locator('#wl-list [data-id="AAPL"] .wl-symbox').click();
 const blank=page.locator('#paneA .stock-chart-fallback');
 await expect(blank).toBeVisible();
 await blank.getByText('Add free chart data',{exact:true}).click();
 await blank.getByLabel('Daily CSV').setInputFiles({name:'sample.csv',mimeType:'text/csv',
   buffer:Buffer.from('Date,Open,High,Low,Close\n2026-11-30,100,102,99,101\n2026-12-01,101,104,100,103\n')});
 await blank.getByLabel('Quote currency').fill('USD');
 await blank.getByRole('button',{name:'Load CSV'}).click();
 await expect(page.locator('#stA')).toHaveText('Imported chart');
 await expect(page.locator('#price-context-A')).toContainText('Device CSV');
 await expect(blank).toHaveCount(0);
 await page.reload();
 // Reload can restore an earlier active layout if its debounced save did
 // not finish. Verify the chart imported data is readable when reselected.
 if(isMobile)await page.locator('#mob-nav [data-dest="watch"]').click();
 else if(!await page.locator('#wl-list').isVisible())await page.locator('#btn-wl').click();
 await page.locator('#wl-list [data-id="AAPL"] .wl-symbox').click();
 await expect(page.locator('#stA')).toHaveText('Imported chart');
});

test('LVMH 4H renders from a local delayed Paris trade file when Yahoo is unavailable',async({page,site,isMobile})=>{
 await page.addInitScript(()=>{
   const real=window.fetch.bind(window);
   window.fetch=(input,opts)=>{
     const url=new URL(typeof input==='string'?input:(input.url??input),location.href);
     if(url.origin===location.origin&&url.pathname==='/q/MC.PA')return Promise.resolve(Response.json({error:'Synthetic history outage'},{status:502}));
     return real(input,opts);
   };
 });
 await page.goto(site.url);
 await expect(page.locator('#stA')).toHaveText('Native chart');
 if(isMobile)await page.locator('#mob-nav [data-dest="watch"]').click();
 else if(!await page.locator('#wl-list').isVisible())await page.locator('#btn-wl').click();
 await page.locator('#wl-list [data-id="MC.PA"] .wl-symbox').click();
 await page.locator('#tfA').selectOption('4h');
 const f=page.locator('#paneA .stock-chart-fallback');
 await expect(f.getByText('Load free LVMH intraday data')).toBeVisible();
 const head="TradingDateTime,MifidInstrumentID,MifidPrice,MifidQuantity,MifidPriceNotation,MifidCurrency,MmtMarketMechanism,MmtModificationIndicator,Venue,TradeUniqueIdentifier";
 const rows=[head,"2026-01-07T08:00:00Z,FR0000121014,100,3,MONE,EUR,1,-,XPAR,A","2026-01-07T12:00:00Z,FR0000121014,103,3,MONE,EUR,1,-,XPAR,B"];
 await f.getByLabel("2. Choose the downloaded ZIP or CSV").setInputFiles({name:"Trades_Equities.csv",mimeType:"text/csv",buffer:Buffer.from(rows.join("\n"))});
 await f.getByRole('button',{name:"3. Build LVMH candles"}).click();
 await expect(page.locator('#stA')).toHaveText('Imported chart');
 await expect(page.locator('#price-context-A')).toContainText('Euronext Paris');
 await expect(page.locator('#tfA')).toHaveValue('4h');
});
