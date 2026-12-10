import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
const w={};const context=vm.createContext({window:w,setTimeout,clearTimeout});
vm.runInContext(await fs.readFile("dist/js/key-vault.js","utf8"),context);
const vault=w.TradeItKeyVault;
const mem=(start=null,fail=false)=>{
  let record=start,blocked=fail;
  return {
    allow:v=>{blocked=!v;},
    async read(){if(blocked)throw Error("blocked");return record;},
    async write(next){if(blocked)throw Error("blocked");record=next;},
    async clearBefore(rev){if(blocked)throw Error("blocked");if(record?.rev<rev)record=null;}
  };
};
test("preserves existing browser key and verifies replacement and removal across openings", async()=>{
  const raw=new Map([["tradeit.alphaVantageKey.v1","EXISTING123"]]);
  w.localStorage={getItem:k=>raw.get(k)??null,setItem:(k,v)=>raw.set(k,v),removeItem:k=>raw.delete(k)};
  const a=vault.open();await a.ready();assert.equal(a.get(),"EXISTING123");
  await a.set(" REPLACEMENT42 ");assert.equal(a.get(),"REPLACEMENT42");
  assert(!raw.has("tradeit.alphaVantageKey.v1"));
  const b=vault.open();await b.ready();assert.equal(b.get(),"REPLACEMENT42");
  await b.set("");const fresh=vault.open();await fresh.ready();assert.equal(fresh.get(),"");
  assert(!Array.from(raw.values()).some(value=>value.includes("REPLACEMENT42")));
});
test("backup works when primary storage is denied, with newest record surviving reload",async()=>{
  const p=mem({key:"OLDVALUE123",rev:1},true),b=mem(),a=vault.create(p,b,()=>100);
  await a.set("BACKUPKEY77");assert.equal(a.get(),"BACKUPKEY77");
  p.allow(true);
  const fresh=vault.create(p,b,()=>101);await fresh.ready();assert.equal(fresh.get(),"BACKUPKEY77");
  await fresh.set("");const removed=vault.create(p,b);await removed.ready();assert.equal(removed.get(),"");assert.equal(await b.read(),null);
});
test("storage failures do not claim success and leave existing key intact",async()=>{
  const p=mem({key:"EXISTING123",rev:1}),b=mem(null,true),a=vault.create(p,b);
  await a.ready();p.allow(false);
  await assert.rejects(a.set("NEWTOKEN123"),/couldn’t save/i);
  assert.equal(a.get(),"EXISTING123");
  await assert.rejects(a.set("invalid key"),/letters and numbers/);
});
