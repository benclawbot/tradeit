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
  // IndexedDB unavailable: do not silently persist a new secret in localStorage.
  await assert.rejects(a.set(" REPLACEMENT42 "),/couldn’t save/i);
  await a.set("SESSIONKEY42",{remember:false});assert.equal(a.get(),"SESSIONKEY42");
  assert.equal(a.mode(),"session");assert(!raw.has("tradeit.alphaVantageKey.v1"));
  const fresh=vault.open();await fresh.ready();assert.equal(fresh.get(),"");
  assert(!Array.from(raw.values()).some(value=>value.includes("SESSIONKEY42")));
  await a.set("");assert.equal(a.get(),"");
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

test("two open tabs invalidate immediately and reload replacement and clear; session-only never persists",async()=>{
 const p=mem(),b=mem(),listeners=[],sent=[];let writes=Promise.resolve();
 const wire={listen:fn=>listeners.push(fn),notify(){sent.push("invalidate");for(const f of listeners)f();},lock(fn){const n=writes.then(fn);writes=n.catch(()=>{});return n;}};
 const a=vault.create(p,b,()=>10,wire),c=vault.create(p,b,()=>10,wire);await Promise.all([a.ready(),c.ready()]);
 await Promise.all([a.set("FIRSTKEY123"),c.set("SECONDKEY123")]);await Promise.all([a.ready(),c.ready()]);assert.equal(a.get(),"SECONDKEY123");assert.equal(c.get(),"SECONDKEY123");
 await a.set("");await c.ready();assert.equal(c.get(),"");assert.equal(c.mode(),"none");
 await a.set("EPHEMERAL123",{remember:false});assert.equal(a.get(),"EPHEMERAL123");assert.equal(c.get(),"");assert(!JSON.stringify([await p.read(),await b.read(),sent]).includes("EPHEMERAL123"));
 await a.set("REMEMBERED123");await c.ready();await c.set("SESSIONDIFF123",{remember:false});await a.ready();assert.equal(a.get(),"");assert.equal(c.get(),"SESSIONDIFF123");assert(sent.every(x=>x==="invalidate"));
});
