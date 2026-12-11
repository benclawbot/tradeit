const {test:base,expect}=require('playwright/test');
const test=base.extend({site:async({},use)=>{const {originFixture}=await import('./worker-fixture.mjs');const site=await originFixture();try{await use(site)}finally{await site.close()}}});

test('data settings distinguish temporary and remembered keys across reload',async({page,site})=>{
 const synthetic='SYNTHETIC123';
 const open=async()=>{
  if(!await page.locator('#btn-data-settings').isVisible())await page.locator('#mob-more').click();
  await page.locator('#btn-data-settings').click();
  await expect(page.locator('#data-settings')).toBeVisible();
 };
 const store=async remember=>{
   await page.locator('#alpha-key').fill(synthetic);
   await page.locator('#alpha-remember').setChecked(remember);
   await page.locator('#alpha-save').click();
   await expect(page.locator('#alpha-state')).toContainText(remember?'Key saved on this device':'Key active in this tab');
   await expect(page.locator('#alpha-key')).toHaveValue('');
 };
 await page.goto(site.url);
 await open(); await store(false);
 await page.reload(); await open();
 await expect(page.locator('#alpha-saved-badge')).toContainText('No key saved');
 await store(true);
 expect(await page.evaluate(s=>Object.values(localStorage).some(x=>String(x).includes(s)),synthetic)).toBe(false);
 await page.reload(); await open();
 await expect(page.locator('#alpha-saved-badge')).toContainText('Key saved in this browser');
 await page.locator('#alpha-remove').click();
 await expect(page.locator('#alpha-saved-badge')).toContainText('No key saved');
 await page.reload(); await open();
 await expect(page.locator('#alpha-saved-badge')).toContainText('No key saved');
});
