import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
test("unified ticker search works without the hosted market relay",async()=>{
  let attempted=0;
  const sandbox={window:{},fetch:async()=>{attempted++;throw Error("relay down");},AbortController,URL,URLSearchParams,setTimeout,clearTimeout};
  const ctx=vm.createContext(sandbox);
  for(const s of ["forex-search","stock-directory","stock-search","key-vault","data"])vm.runInContext(await fs.readFile("dist/js/"+s+".js","utf8"),ctx);
  const td=sandbox.window.TD;
  for(const [q,id] of [["EUR/CHF","EURCHF=X"],["Swiss franc","USDCHF=X"],["pound swiss franc","GBPCHF=X"],["Apple","AAPL"],["Nestle","NESN.SW"],["Bitcoin","BTCUSDT"]]){
    const r=await td.search(q);assert(r.results.some(row=>row.s===id),q+" missing "+id);
  }
  assert.equal(attempted,0);
  const equal=await td.search("ZZQUUX");assert.equal(equal.results[0].s,"ZZQUUX");
  assert.equal(attempted,0);
  assert.match(equal.results[0].n,/unverified/i);
  const other=await td.search("ZZQUUXQ");assert.equal(other.results[0].s,"ZZQUUXQ");assert.equal(attempted,1);
});
