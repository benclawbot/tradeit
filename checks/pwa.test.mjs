import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
import worker from "../dist/server/index.js";
const req=(path,init)=>worker.fetch(new Request("https://tradeit.example"+path,init),{},{});
test("install manifest, worker scope, icons and all offline shell files are served",async()=>{
  const root=await req("/");
  assert.match(await root.text(), /app\.webmanifest/);
  assert.match(root.headers.get("Content-Security-Policy"),/https:\/\/www\.alphavantage\.co/);
  const mr=await req("/app.webmanifest");
  assert.match(mr.headers.get("Content-Type"),/application\/manifest\+json/);
  const man=await mr.json();
  assert.equal(man.display,"standalone");
  for (const i of man.icons) {
    const r=await req("/"+i.src.replace(/^\.\//,""));
    assert.equal(r.status,200);
    const b=Buffer.from(await r.arrayBuffer());
    const size=Number(i.sizes.split("x")[0]); assert.equal(b.readInt32BE(16),size); assert.equal(b.readInt32BE(20),size);
  }
  const sw=await req("/sw.js");
  assert.equal(sw.headers.get("Service-Worker-Allowed"),"/");
  const shell=JSON.parse((await sw.text()).match(/^const PATHS=(\[.*?\]);/m)[1]);
  for (const p of shell) assert.equal((await req("/"+p)).status,200,p);
});
test("no key, accounts, save endpoints or source are served",async()=>{
  for (const p of ["/bin/alpha_vantage.key","/data/accounts.json","/auth/login-info","/js/save-token.js","/server/assets.mjs","/server/market.mjs"])
    assert.equal((await req(p)).status,404,p);
  assert.equal((await req("/save",{method:"POST"})).status,405);
});
test("key stays on device and is used exclusively as direct fallback",async()=>{
  const values=new Map(), calls=[];
  let failPrimary=false;
  const context=vm.createContext({window:{}, URL, URLSearchParams,AbortController,setTimeout,clearTimeout,
    localStorage:{setItem:(k,v)=>values.set(k,v),getItem:k=>values.get(k)??null,removeItem:k=>values.delete(k)},
    fetch:async(input,options)=>{calls.push([String(input),options]);return String(input).startsWith("/")
      ? failPrimary ? Response.json({error:"feed blocked"},{status:502}):Response.json({ok:true,bars:[{t:1,o:1,h:2,l:0,c:1,v:2}],source:"primary"})
      : Response.json({"Time Series (Daily)":{"2026-11-30":{"1. open":"1","2. high":"2","3. low":"1","4. close":"2","5. volume":"30"}}});}
  });
  context.window.localStorage=context.localStorage;
  context.window.navigator={locks:{request:async(_name,options,work)=>(work??options)()}};
  vm.runInContext(await fs.readFile("dist/js/key-vault.js","utf8"),context);
  vm.runInContext(await fs.readFile("dist/js/workspace-store.js","utf8"),context);
  vm.runInContext(await fs.readFile("dist/js/data.js","utf8"),context);
  const td=context.window.TD;
  await td.postSave("watchlist.json",'{"symbols":[]}'); assert.deepEqual(JSON.stringify(await td.getSave("watchlist.json")),'{"symbols":[]}');
  await assert.rejects(td.postSave("../key", "{}"),/Invalid/);
  await td.setAlphaKey("TESTKEY123",{remember:false});
  assert.equal((await td.loadCandles("IBM","stock","1d")).meta.source,"primary");
  assert.equal(calls.length,1);
  assert.doesNotMatch(calls[0][0],/TESTKEY123/);
  failPrimary=true;
  assert.equal((await td.loadCandles("IBM","stock","1d")).meta.source,"Alpha Vantage");
  assert.equal(calls.length,3);
  const [target,options]=calls.at(-1);
  assert.equal(new URL(target).origin,"https://www.alphavantage.co");
  assert.equal(new URL(target).searchParams.get("apikey"),"TESTKEY123");
  assert.equal(options.credentials,"omit");
  assert.equal(options.cache,"no-store");
  await assert.rejects(td.loadCandles("IBM","stock","15m"),/feed blocked/);
  assert.equal(calls.length,4);
  await td.setAlphaKey(""); assert.equal(td.alphaKeyMode(),"none");
  assert.equal(td.alphaKey,undefined,"the key is not exposed by the public data module");
});
