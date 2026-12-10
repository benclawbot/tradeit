import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs/promises";
import vm from "node:vm";
const src = await fs.readFile(new URL("../dist/js/ios-safe-area.js", import.meta.url), "utf8");
function simulate(navigator, matches=false) {
  const dataset = {}, query = { matches, addEventListener(_,cb) { this.changed=cb; } };
  const window = {navigator,document:{documentElement:{dataset}},matchMedia:q=>(assert.equal(q,"(display-mode: standalone)"),query)};
  vm.runInNewContext(src,{window});
  return {dataset,query};
}
test("only installed iPhone and iPad get a minimum top inset, including desktop-style iPad UA",()=>{
  assert.equal(simulate({userAgent:"iPhone",standalone:true}).dataset.iosInstalled,"phone");
  assert.equal(simulate({userAgent:"iPad",standalone:true}).dataset.iosInstalled,"tablet");
  assert.equal(simulate({userAgent:"Macintosh",platform:"MacIntel",maxTouchPoints:5},true).dataset.iosInstalled,"tablet");
  assert.equal(simulate({userAgent:"Macintosh",platform:"MacIntel",maxTouchPoints:0},true).dataset.iosInstalled,undefined);
  assert.equal(simulate({userAgent:"Android Mobile"},true).dataset.iosInstalled,undefined);
  const tab=simulate({userAgent:"iPhone",standalone:false});
  assert.equal(tab.dataset.iosInstalled,undefined);
  tab.query.matches=true;tab.query.changed();assert.equal(tab.dataset.iosInstalled,"phone");
  tab.query.matches=false;tab.query.changed();assert.equal(tab.dataset.iosInstalled,undefined);
});
test("safe inset is global and iOS fallback script is loaded before CSS and precached",async()=>{
  const [html,styles,sw]=await Promise.all(["index.html","css/styles.css","sw.js"].map(p=>fs.readFile("dist/"+p,"utf8")));
  assert.match(html,/viewport-fit=cover/);
  assert.match(html,/ios-safe-area\.js[\s\S]*?<link rel="stylesheet"/);
  assert.match(styles,/--app-safe-top: max\(var\(--native-top\), var\(--app-top-min\)\)/);
  assert.match(styles,/body\s*\{[^}]*padding: var\(--app-safe-top\)/);
  assert.match(sw,/"js\/ios-safe-area\.js"/);
});
