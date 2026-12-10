import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
test("all 12 drawing tools have visible guide metadata and the style is in the PWA shell",async()=>{
 const [js,html,sw,css]=await Promise.all(["js/drawings.js","index.html","sw.js","css/drawing-guide.css"].map(p=>fs.readFile("dist/"+p,"utf8")));
 const tools=[...js.match(/const TOOLS = \[([\s\S]*?)\];/)[1].matchAll(/id:\s*"([^"]+)"/g)].map(m=>m[1]);
 const guide=[...js.match(/const GUIDE = \{([\s\S]*?)\};/)[1].matchAll(/(\w+):\["[^"]+","[^"]+.",([1-3])\]/g)].map(m=>m[1]);
 assert.equal(tools.length,12);
 assert.deepEqual(guide,tools);
 assert.match(html,/css\/drawing-guide\.css/);
 assert.match(sw,/"css\/drawing-guide\.css"/);
 assert.match(css,/align-items:center;justify-content:start;text-align:left/);
});
