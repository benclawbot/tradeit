const {test:base,expect}=require('playwright/test');
const test=base.extend({site:async({},use)=>{const {originFixture}=await import('./worker-fixture.mjs'),s=await originFixture();try{await use(s)}finally{await s.close()}}});
async function swipe(loc,dx,dy){await loc.evaluate((el,[dx,dy])=>{let send=(type,x,y)=>{const e=new Event(type,{bubbles:true,cancelable:true}),t={identifier:7,clientX:x,clientY:y};Object.defineProperties(e,{touches:{value:type==='touchend'?[]:[t]},changedTouches:{value:[t]}});el.dispatchEvent(e)};send('touchstart',100,100);send('touchmove',100+dx*.55,100+dy*.55);send('touchend',100+dx,100+dy)},[dx,dy])}
test('mobile chart sheets dismiss down; not sideways, from controls, in confirmations, or while editing',async({page,site,isMobile})=>{
 test.skip(!isMobile,'touch-only sheets');
 await page.goto(site.url);await expect(page.locator('#symA')).not.toHaveText('—');
 const nav=page.locator('#mob-nav'),chart=nav.locator('[data-dest=chart]'),watch=nav.locator('[data-dest=watch]');
 if(await watch.getAttribute('aria-pressed')!=='true')await watch.click();const side=page.locator('#side');
 await expect(side).not.toHaveClass(/collapsed/);
 await swipe(side.locator('.side-title'),90,7);await expect(side).not.toHaveClass(/collapsed/);
 await swipe(side.locator('#wl-switch'),0,100);await expect(side).not.toHaveClass(/collapsed/);
 await swipe(side.locator('.side-title'),2,91);await expect(chart).toHaveAttribute('aria-pressed','true');
 await nav.locator('[data-dest=draw]').click();await swipe(page.locator('.tm-head'),1,92);await expect(chart).toHaveAttribute('aria-pressed','true');
 await page.locator('#mob-more').click();await page.locator('#btn-data-settings').click();const settings=page.locator('#data-settings');await page.locator('#alpha-key').fill('SYNTHETIC');await swipe(settings.locator('h2'),1,88);await expect(settings).toBeVisible();
 await page.locator('#alpha-key').fill('');await page.locator('#data-close').focus();await swipe(settings.locator('h2'),2,90);await expect(settings).not.toBeVisible();
});
