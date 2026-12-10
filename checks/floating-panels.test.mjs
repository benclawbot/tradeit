import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
const w={};vm.runInNewContext(await fs.readFile("dist/js/floating-panels.js","utf8"),{window:w});
const {eligible,measure,locate,fraction}=w.TradeItFloatingPanels;
test("movement is allowed for iPad and desktop, never Android or iPhone even with a mouse",()=>{
 for(const env of [
   {agent:"Mozilla iPad Mobile",touches:5,screenShort:768},
   {agent:"Mozilla Macintosh Intel Mac OS X",platform:"MacIntel",touches:5,screenShort:744},
   {agent:"Chrome X11; Linux x86_64",fine:true},
   {agent:"Windows NT",platform:"Win32",touches:10}
 ])assert.equal(eligible(env),true);
 for(const env of [
   {agent:"iPhone Safari Mobile",fine:true,screenShort:430},
   {agent:"Android Tablet",fine:true,screenShort:820},
   {agent:"Macintosh Desktop Mode",platform:"MacIntel",touches:5,screenShort:430},
   {agent:"Mobile Unknown",fine:true}
 ])assert.equal(eligible(env),false);
});
test("panels stay reachable and normalized positions survive viewport shrink and navigation margins",()=>{
 const v={x:0,y:0,width:1366,height:810},p={width:300,height:470};
 const a=measure(v,p,45,0),r=fraction(a,300,215),xy=locate(a,r);
 assert.equal(xy.x,300);assert.equal(xy.y,215);
 const tiny=measure({x:0,y:32,width:440,height:455},p,54,56);
 const down=locate(tiny,fraction(tiny,10000,10000));
 assert(down.x+tiny.width<=432);
 assert(down.y+tiny.height<=32+455-56-8);
 assert(down.y>=32+54+8);
 const corner=locate(tiny,{x:-2,y:-9});assert.equal(corner.x,tiny.left);assert.equal(corner.y,tiny.top);
});
