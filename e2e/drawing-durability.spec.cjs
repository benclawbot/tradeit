const {test:base,expect}=require('playwright/test');
const test=base.extend({site:async({},use)=>{
  const {originFixture}=await import('./worker-fixture.mjs');
  const site=await originFixture();
  try{await use(site)}finally{await site.close()}
}});
const ready=page=>page.waitForFunction(()=> {
  const p=window.TD?.state?.panes?.A;
  return p?.sym && !p.loading && p.drawingSymbol===p.sym;
});
async function settings(page) {
  if(await page.locator('#mob-more').isVisible())await page.locator('#mob-more').click();
  await page.locator('#btn-data-settings').click();
  await expect(page.locator('#data-settings')).toBeVisible();
}
async function watch(page) {
  const button=page.locator('#mob-nav [data-dest="watch"]');
  if(await button.isVisible()){
    if(await button.getAttribute('aria-pressed')!=='true')await button.click();
  }else if(!await page.locator('#wl-create').isVisible())await page.locator('#btn-wl').click();
  await expect(page.locator('#wl-create')).toBeVisible();
}
test('blank list saves; restore preview can open a collision-safe list and the backed-up charts',async({page,site,isMobile})=>{
  await page.goto(site.url);await ready(page);await watch(page);
  await page.locator('#wl-create').click();
  await page.locator('#wl-name-input').fill('New ideas');
  await page.locator('#wl-rename-form button[type=submit]').click();
  const selected=page.locator('#wl-switch option:checked');
  await expect(selected).toHaveText('New ideas');
  await expect(page.locator('#wl-list .wl-row')).toHaveCount(0);
  await page.reload();await ready(page);await watch(page);
  await expect(selected).toHaveText('New ideas');
  if(isMobile)await page.locator('#mob-nav [data-dest="chart"]').click();
  const doc={format:'tradeit.workspace.backup',version:1,files:{
    'watchlist.json':{lists:[[{id:'MSFT',cls:'stock',name:'Microsoft'}]],listNames:['New ideas'],active:0},
    'layout.json':{panes:[{sym:'MSFT',cls:'stock',interval:'1d'},{sym:'AAPL',cls:'stock',interval:'1d'}],view:'1'}
  }};
  await settings(page);
  await page.locator('#restore-picker').setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))});
  await expect(page.locator('#restore-watch-name')).toHaveText('New ideas (2)');
  await expect(page.locator('#restore-layout')).not.toBeChecked();
  await page.locator('#restore-layout').check();
  await page.locator('#restore-watch').check();
  await expect(page.locator('#restore-summary')).toContainText('current chart layout will be replaced');
  await expect(selected).toHaveText('New ideas');
  await page.locator('#restore-apply').click();
  await expect(page.locator('#symA')).toContainText('MSFT');
  await watch(page);await expect(selected).toHaveText('New ideas (2)');
  await expect(page.locator('#wl-list [data-id=MSFT]')).toHaveCount(1);
  await page.locator('#wl-switch').selectOption({label:'New ideas'});
  await expect(page.locator('#wl-list .wl-row')).toHaveCount(0);
});

test('dragging an existing line saves its new price and linked panes keep both drawings',async({page,site,isMobile})=>{
  test.skip(isMobile,'Desktop pointer drag; separate touch test covers drawing placement.');
  await page.setViewportSize({width:1440,height:900});
  await page.goto(site.url);await ready(page);
  const drawings=id=>page.evaluate(id=>window.TDRAW.serialize(window.TD.state.panes[id].chart),id);
  const saved=()=>page.evaluate(async()=>{
    const doc=await window.TD.exportWorkspace();
    const asset=window.TD.state.panes.A.sym;
    return doc.files['drawings/'+asset+'.json']?.tf['*']||[];
  });
  const draw=async(id,tool,xf,yf)=>{
    const area=page.locator('#chart'+id);
    await area.click({position:{x:60,y:72}});
    // KLineCharts interprets two canvas clicks in quick succession as
    // a double click, even with an intervening toolbar activation.
    await page.waitForTimeout(600);
    await page.locator('.tm-ico[title^="'+tool+' ·"]').click();
    await page.waitForFunction(id=>window.TDRAW.st(id).inDrawing,id);
    const box=await area.boundingBox();
    const x=box.x+box.width*xf,y=box.y+box.height*yf;
    await page.mouse.move(x,y,{steps:10});await page.mouse.click(x,y);
    await page.waitForFunction(id=>!window.TDRAW.st(id).inDrawing,id);
  };
  await draw('A','Horizontal line',.50,.50);
  await expect.poll(async()=>(await saved()).length).toBe(1);
  const initial=(await saved())[0].points[0].value;
  await page.reload();await ready(page);
  const pos=await page.evaluate(price=>{
    const p=window.TD.state.panes.A.chart.getDrawPaneById('candle_pane');
    const box=p.getMainWidget().getContainer().getBoundingClientRect();
    return {x:box.x+box.width*.33,y:box.y+p.getAxisComponent().convertToPixel(price)};
  },initial);
  await page.mouse.move(pos.x,pos.y,{steps:10});await page.mouse.down();
  await page.mouse.move(pos.x+15,pos.y+70,{steps:16});await page.mouse.up();
  await expect.poll(async()=>(await saved())[0]?.points[0]?.value).not.toBe(initial);
  const moved=(await drawings('A'))[0].points[0].value;
  await page.reload();await ready(page);
  expect((await drawings('A'))[0].points[0].value).toBeCloseTo(moved,7);
  await page.locator('#btn-sync').click();
  await page.waitForFunction(()=> {
    const {A,B}=window.TD.state.panes;
    return B.sym===A.sym && B.drawingSymbol===A.sym && !B.loading;
  });
  await draw('A','Price ray',.41,.36);
  await expect.poll(async()=>(await drawings('B')).length).toBe(2);
  await draw('B','Price ray',.44,.66);
  await expect.poll(async()=>(await drawings('A')).length).toBe(3);
  await expect.poll(async()=>(await saved()).length).toBe(3);
  await page.reload();await ready(page);
  await expect.poll(async()=>(await drawings('B')).length).toBe(3);
  expect(await drawings('A')).toEqual(await drawings('B'));
});

test('drawing in empty future space keeps its anchor through export and reload',async({page,site,isMobile})=>{
  await page.goto(site.url);await ready(page);
  if(isMobile)await page.locator('#mob-nav [data-dest="draw"]').click();
  await page.locator('.tm-ico[title^="Vertical line ·"]').click();
  await page.waitForFunction(()=>window.TDRAW.st('A').inDrawing);
  if(isMobile)await expect(page.locator('#mob-nav [data-dest="chart"]')).toHaveAttribute('aria-pressed','true');
  const at=await page.evaluate(()=>{
    const chart=window.TD.state.panes.A.chart,scale=chart.getChartStore().getTimeScaleStore();
    const bounds=chart.getDrawPaneById('candle_pane').getMainWidget().getContainer().getBoundingClientRect();
    const data=chart.getDataList(),index=data.length+1,x=scale.dataIndexToCoordinate(index);
    return {x:bounds.x+x,y:bounds.y+bounds.height*.55,index,inside:x>0&&x<bounds.width,last:data.at(-1).timestamp};
  });
  expect(at.inside).toBe(true);
  if(isMobile)await page.touchscreen.tap(at.x,at.y);
  else {await page.mouse.move(at.x,at.y,{steps:10});await page.mouse.click(at.x,at.y);}
  const read=()=>page.evaluate(async()=>{
    const p=window.TD.state.panes.A,doc=await window.TD.exportWorkspace({portable:true});
    window.TradeItWorkspaceRestore.encode(doc);
    const key='drawings/'+p.sym+'.json';
    return {index:p.chart.getChartStore().getOverlayStore().getInstances()[0]?.points[0]?.dataIndex,
      time:doc.files[key]?.tf['*'][0]?.points[0]?.timestamp};
  });
  await expect.poll(async()=>(await read()).time).toBeGreaterThan(at.last);
  const captured=await read();
  expect(captured.index).toBe(at.index);
  await page.reload();await ready(page);
  expect(await read()).toEqual(captured);
});
