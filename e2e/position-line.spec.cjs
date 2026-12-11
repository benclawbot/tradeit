const {test:base,expect}=require('playwright/test');
const test=base.extend({site:async({},use)=>{const {originFixture}=await import('./worker-fixture.mjs');const s=await originFixture();try{await use(s)}finally{await s.close()}}});
test('native chart follows editable portfolio average and removes it after close',async({page,site})=>{
 await page.addInitScript(()=>{
  if(localStorage.getItem('positionFixture'))return;
  localStorage.setItem('positionFixture','1');
  localStorage.setItem('tradeit.workspace.v1:layout.json',JSON.stringify({panes:[{sym:'AAPL',cls:'stock',interval:'1d',indicators:[]}]}));
  localStorage.setItem('tradeit.personal-portfolio.v1',JSON.stringify({version:1,base:'USD',entries:[
   {id:'cash',kind:'deposit',date:'2025-03-01',amount:500},
   {id:'stock1',kind:'buy',date:'2025-03-02',amount:115,symbol:'NASDAQ:AAPL',qty:2,quoteCurrency:'USD',fxRate:1}
  ]}));
 });
 await page.goto(site.url);
 const avg=()=>page.evaluate(()=>window.TD?.state?.panes?.A?.chart?.getIndicatorByPaneId('candle_pane','TRADEIT_SYSTEM_AVERAGE_COST')?.extendData?.price??null);
 await expect.poll(avg).toBe(115);
 const open=async()=>{const nav=page.locator('#mob-nav [data-dest=portfolio]');if(await nav.isVisible())await nav.click();else await page.locator('#btn-portfolio').click();return page.locator('#portfolio-view');};
 const back=async()=>{const nav=page.locator('#mob-nav [data-dest=chart]');if(await nav.isVisible())await nav.click();else await page.getByRole('button',{name:'Back to chart'}).click();};
 const p=await open();
 await p.getByRole('button',{name:/View and edit NASDAQ:AAPL transactions/i}).click();
 await p.getByRole('button',{name:'Edit',exact:true}).first().click();
 await p.getByLabel('Price per unit (USD)',{exact:true}).fill('120');
 page.once('dialog',dialog=>dialog.accept());
 await p.getByRole('button',{name:'Save edited entry',exact:true}).click();
 await expect(p).toContainText('Entry saved on this device');
 await back();await expect.poll(avg).toBe(120);
 await open();await p.getByRole('button',{name:'Transactions',exact:true}).click();
 await p.getByRole('button',{name:'Add entry',exact:true}).click();
 await p.getByLabel('Entry type').selectOption('sell');
 await p.getByLabel('Ticker (include exchange if needed)',{exact:true}).fill('NASDAQ:AAPL');
 await p.getByLabel('Sell all available units',{exact:true}).check();
 await p.getByLabel('Price per unit (USD)',{exact:true}).fill('125');
 await p.getByRole('button',{name:'Save entry',exact:true}).click();
 await expect(p).toContainText('Entry saved on this device');
 await back();await expect.poll(avg).toBe(null);
 // The marker is removed without blanking the primary pane canvas.
 await expect.poll(()=>page.locator('#chartA').evaluate(el=>{
  const canvases=[...el.querySelectorAll('canvas')].filter(c=>c.width>=80&&c.height>=80);
  return canvases.some(c=>{
   const ctx=c.getContext('2d');if(!ctx)return false;
   const {data}=ctx.getImageData(0,0,c.width,c.height);
   for(let p=3;p<data.length;p+=4)if(data[p]>0)return true;
   return false;
  });
 })).toBe(true);
 await page.reload();await expect(page.locator('#stA')).toHaveText('Native chart');await expect.poll(avg).toBe(null);
});
